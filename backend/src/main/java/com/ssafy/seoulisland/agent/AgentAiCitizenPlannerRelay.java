package com.ssafy.seoulisland.agent;

import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;
import java.util.regex.Pattern;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.npc.NpcThinkBridge;

/**
 * AI 시민 Planner 의 로컬 Qwen 연결 (docs/agents/ai-citizen-local-qwen-connection.md).
 *
 * <p>운영 실행기(EC2 Docker 안 agents/runner.mjs)는 GPU 가 없다. 실행기는 이미 로그인한 에이전트 세션으로 이 서버에 Planner 질문을 보내고,
 * 서버는 기존 NPC 릴레이의 <b>plan 전용 작업 종류</b>로 넣는다 (A안). 판단 전용 relay.py(NPC_RELAY_PLAN_ONLY)만 그 작업을 가져가
 * 그 PC 의 Ollama 에 묻는다. Ollama 포트는 어디에도 열지 않는다. NPC 대화 · 다른 시민 판단 · 벡터 · 목소리 작업과 섞이지 않는다.
 *
 * <ul>
 *   <li>기본 꺼짐 ({@code app.agents.ai-citizen.relay.enabled=false}). 켜도 허락한 시민 UUID({@code player-ids})의 에이전트 세션만.</li>
 *   <li>모델 · 옵션은 서버가 고정한다 (qwen3:8b · temperature 0 · seed 42 · think false 는 릴레이가 항상). 형식은 요청의 JSON Schema.</li>
 *   <li>{@link AgentAiGate} 코드를 그대로 쓰되 <b>Planner 전용 인스턴스</b>를 둔다: LOW 우선순위 · 분당 상한 · 장애 차단 · agent_ai_calls 기록.
 *       공용 관문(다른 시민 서버 AI)과 상태를 나누지 않는다 → 신일 판단의 지연 · 실패가 다른 시민 판단 · NPC 대화 차단에 닿지 않는다.</li>
 *   <li>판단 전용 PC 가 없으면 관문을 부르지 않고 바로 503.</li>
 *   <li>메시지 · 대답 원문은 로그 · DB 에 남기지 않는다 (agent_ai_calls 에는 글자 수만).</li>
 * </ul>
 */
@Component
public class AgentAiCitizenPlannerRelay {

    static final String PURPOSE = "ai_citizen_planner";
    static final String DEFAULT_MODEL = "qwen3:8b";
    /** local-model.mjs MODEL_OPTIONS 와 같다 (2단계 PASS 설정) */
    static final Map<String, Object> OPTIONS = Map.of("temperature", 0, "seed", 42, "num_predict", 400);
    static final String KEEP_ALIVE = "10m";
    static final int MAX_MESSAGES = 3;
    static final int MAX_CHARS = 24_000;
    static final int MAX_FORMAT_CHARS = 16_000;
    private static final Pattern PROMPT_VERSION = Pattern.compile("[a-z0-9][a-z0-9._-]{0,39}");

    private final AgentAccounts accounts;
    private AgentAiGate gate; // Planner 전용 (시험이 새것으로 바꿀 수 있게 final 아님)
    private final NpcThinkBridge brain;
    private final boolean enabled;
    private Set<UUID> players; // 시험이 바꿀 수 있게 final 아님
    private final String model;
    private final Duration timeout;

    /** Planner 전용 관문: 동시 1 · 대기 2 · 시민마다 분당 6 · 전체 분당 30 (공용 AgentAiGate 빈과 다른 인스턴스) */
    static AgentAiGate plannerGate(JdbcClient db) {
        return new AgentAiGate(db, 1, 2, 6, 30);
    }

    @Autowired
    public AgentAiCitizenPlannerRelay(AgentAccounts accounts, JdbcClient db, NpcThinkBridge brain,
            @Value("${app.agents.ai-citizen.relay.enabled:false}") boolean enabled,
            @Value("${app.agents.ai-citizen.relay.player-ids:}") String playerIds,
            @Value("${app.agents.ai-citizen.relay.model:" + DEFAULT_MODEL + "}") String model,
            @Value("${app.agents.ai-citizen.relay.timeout-ms:15000}") long timeoutMs) {
        this(accounts, plannerGate(db), brain, enabled, playerIds, model, timeoutMs);
    }

    /** 시험용: 관문을 직접 준다 */
    AgentAiCitizenPlannerRelay(AgentAccounts accounts, AgentAiGate gate, NpcThinkBridge brain, boolean enabled, String playerIds, String model,
            long timeoutMs) {
        this.accounts = accounts;
        this.gate = gate;
        this.brain = brain;
        this.enabled = enabled;
        this.players = uuids(playerIds);
        this.model = model == null || model.isBlank() ? DEFAULT_MODEL : model.trim();
        this.timeout = Duration.ofMillis(Math.clamp(timeoutMs, 1_000, 30_000));
    }

    public record Message(String role, String content) {
    }

    /** model · promptVersion 은 기록 대조용, messages 는 system 하나 + user 1~2개, format 은 home-plan-v1 JSON Schema */
    public record PlanRequest(String model, String promptVersion, List<Message> messages, Map<String, Object> format) {
    }

    static Set<UUID> uuids(String raw) {
        Set<UUID> out = new LinkedHashSet<>();
        for (String s : String.valueOf(raw == null ? "" : raw).split(",")) {
            try {
                if (!s.isBlank()) out.add(UUID.fromString(s.trim()));
            } catch (IllegalArgumentException ignored) {
                // UUID 가 아닌 값은 없는 것으로
            }
        }
        return Set.copyOf(out);
    }

    /** 실행기의 연결 확인용 (질문 없이): 이 계정이 지금 Planner 를 쓸 수 있나 */
    public Map<String, Object> status(UUID playerId) {
        allow(playerId);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("relayOnline", brain.planReady());
        out.put("gateMode", String.valueOf(gate.status().get("mode")));
        out.put("model", model);
        return out;
    }

    /**
     * 한 번 묻는다. 성공이면 { content, model, latencyMs }. 실패는 ApiProblem (400 · 403 · 503 + code).
     */
    public Map<String, Object> ask(UUID playerId, PlanRequest req) {
        allow(playerId);
        List<String[]> messages = validate(req);
        if (!brain.planReady())
            throw new ApiProblem(503, "MODEL_UNAVAILABLE", "Planner 모델 PC 가 연결돼 있지 않습니다.", Map.of("reason", "RELAY_OFFLINE"));
        Map<String, Object> job = new LinkedHashMap<>();
        job.put("model", model);
        job.put("modelFamily", model.contains(":") ? model.substring(0, model.indexOf(':')) : model);
        job.put("keepAlive", KEEP_ALIVE);
        job.put("format", req.format());
        job.put("options", OPTIONS);
        String system = messages.get(0)[1];
        StringBuilder user = new StringBuilder();
        for (int i = 1; i < messages.size(); i++) user.append(messages.get(i)[1]);
        AtomicReference<String> code = new AtomicReference<>();
        long t0 = System.nanoTime();
        Optional<String> out = gate.think(playerId, PURPOSE, AgentAiGate.Priority.LOW, system, user.toString(), Duration.ZERO, () -> {
            NpcThinkBridge.PlanReply reply = brain.plan(messages, job, timeout);
            if (!reply.ok()) {
                code.set(reply.code());
                return Optional.empty();
            }
            return Optional.of(reply.content());
        });
        long latencyMs = Math.max(0, (System.nanoTime() - t0) / 1_000_000);
        if (out.isEmpty()) {
            String c = code.get() == null ? "MODEL_SKIPPED" : code.get(); // 관문이 건너뜀 (장애 차단 · 줄 · 분당 상한)
            String status = "RELAY_OFFLINE".equals(c) ? "MODEL_UNAVAILABLE" : c;
            throw new ApiProblem(503, status, "Planner 모델 응답 없음 → 규칙으로 진행합니다.", Map.of("reason", c, "latencyMs", latencyMs));
        }
        Map<String, Object> res = new LinkedHashMap<>();
        res.put("content", out.get());
        res.put("model", model);
        res.put("latencyMs", latencyMs);
        return res;
    }

    private void allow(UUID playerId) {
        if (!enabled) throw new ApiProblem(503, "AI_CITIZEN_RELAY_OFF", "AI 시민 Planner 연결이 꺼져 있습니다.");
        if (playerId == null || !accounts.isAgent(playerId)) throw new ApiProblem(403, "NOT_AN_AGENT", "에이전트 계정만 쓸 수 있습니다.");
        if (!players.contains(playerId)) throw new ApiProblem(403, "AI_CITIZEN_NOT_TARGET", "Planner 연결 대상 시민이 아닙니다.");
    }

    private List<String[]> validate(PlanRequest req) {
        if (req == null || req.messages() == null || req.messages().size() < 2 || req.messages().size() > MAX_MESSAGES)
            throw bad("messages 는 system 하나와 user 1~2개입니다.");
        if (req.model() != null && !req.model().isBlank() && !model.equals(req.model().trim()))
            throw new ApiProblem(400, "MODEL_NOT_ALLOWED", "이 연결은 " + model + " 만 씁니다.");
        if (req.promptVersion() != null && !PROMPT_VERSION.matcher(req.promptVersion()).matches()) throw bad("promptVersion 형식이 틀렸습니다.");
        List<String[]> out = new ArrayList<>();
        int chars = 0;
        for (int i = 0; i < req.messages().size(); i++) {
            Message m = req.messages().get(i);
            String want = i == 0 ? "system" : "user";
            if (m == null || !want.equals(m.role()) || m.content() == null || m.content().isBlank()) throw bad("messages 순서는 system, user 입니다.");
            chars += m.content().length();
            out.add(new String[] {m.role(), m.content()});
        }
        if (chars > MAX_CHARS) throw bad("messages 가 너무 깁니다.");
        if (!schema(req.format())) throw bad("format 은 JSON Schema 객체입니다.");
        return out;
    }

    /**
     * home-plan-v1 JSON Schema 모양: 후보가 하나면 { type: object, … }, 여럿이면 { anyOf: [ { type: object, … }, … ] } (planSchemaOf).
     * 그 밖의 값 · 너무 긴 형식은 거절한다.
     */
    static boolean schema(Map<String, Object> f) {
        if (f == null || String.valueOf(f).length() > MAX_FORMAT_CHARS) return false;
        if ("object".equals(f.get("type"))) return true;
        return f.get("anyOf") instanceof List<?> l && !l.isEmpty() && l.size() <= 32
                && l.stream().allMatch(b -> b instanceof Map<?, ?> m && "object".equals(m.get("type")));
    }

    private static ApiProblem bad(String message) {
        return new ApiProblem(400, "INVALID_PLANNER_REQUEST", message);
    }
}
