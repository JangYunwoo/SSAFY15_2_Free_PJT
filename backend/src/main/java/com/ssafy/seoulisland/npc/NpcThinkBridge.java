package com.ssafy.seoulisland.npc;

import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import org.springframework.stereotype.Component;

/**
 * NPC 패키지 밖(AI 에이전트 유저, {@code agent} 패키지)이 주민 뇌와 같은 LLM 길을 쓰게 하는 얇은 문.
 *
 * <p>{@link NpcLlm#think} — 플레이어 대화보다 뒤로 밀리는 "한가할 때 생각" 줄 (릴레이면 GPU PC, 없으면 로컬 Ollama).
 * 쓸 수 있는 자리가 없으면({@link NpcLlm#capacity()} 0) 묻지 않고 비어 있는 값을 돌려준다 → 부르는 쪽이 규칙으로 고른다.
 */
@Component
public class NpcThinkBridge {

    private final NpcLlm llm;
    private org.springframework.beans.factory.ObjectProvider<NpcRelay> conversationRelay;

    @org.springframework.beans.factory.annotation.Autowired
    void conversationRelay(org.springframework.beans.factory.ObjectProvider<NpcRelay> relay) { this.conversationRelay = relay; }

    /** Explicit interactive requests use plan workers without switching the ordinary NPC LLM. */
    public PlanReply converse(List<String[]> messages, Map<String,Object> job, Duration timeout) {
        NpcRelay relay = conversationRelay == null ? null : conversationRelay.getIfAvailable();
        if (relay == null || !relay.planReady()) return new PlanReply(null, "RELAY_OFFLINE");
        try {
            String content=relay.converse(messages.stream().map(m -> new NpcLlm.Message(m[0],m[1])).toList(),job,timeout);
            return content==null || content.isBlank() ? new PlanReply(null,"MODEL_ERROR") : new PlanReply(content,null);
        } catch (NpcLlm.NpcLlmException e) { return new PlanReply(null,planCode(e)); }
        catch (RuntimeException e) { return new PlanReply(null,"MODEL_ERROR"); }
    }

    /** Seat intent uses the existing private plan transport, with its own purpose. */
    public PlanReply seat(List<String[]> messages, Map<String,Object> job, Duration timeout) {
        NpcRelay relay = conversationRelay == null ? null : conversationRelay.getIfAvailable();
        if (relay == null || !relay.seatReady(job == null ? null : (String) job.get("model"))) return new PlanReply(null, "RELAY_OFFLINE");
        try {
            String content = relay.seat(messages.stream().map(m -> new NpcLlm.Message(m[0],m[1])).toList(), job, timeout);
            return content == null || content.isBlank() ? new PlanReply(null,"MODEL_ERROR") : new PlanReply(content,null);
        } catch (NpcLlm.NpcLlmException e) { return new PlanReply(null,planCode(e)); }
        catch (RuntimeException e) { return new PlanReply(null,"MODEL_ERROR"); }
    }

    NpcThinkBridge(NpcLlm llm) {
        this.llm = llm;
    }

    /** 지금 생각을 맡길 LLM 자리가 있나 (릴레이 PC 가 켜져 있나) */
    public boolean available() {
        return llm.capacity() > 0;
    }

    /** system · user 두 줄을 보내고 모델이 만든 본문을 받는다. 자리가 없거나 실패하면 비어 있음 */
    public Optional<String> think(String system, String user) {
        if (!available()) {
            return Optional.empty();
        }
        try {
            String out = llm.think(List.of(new NpcLlm.Message("system", system), new NpcLlm.Message("user", user)));
            return out == null || out.isBlank() ? Optional.empty() : Optional.of(out);
        } catch (RuntimeException e) {
            return Optional.empty();
        }
    }

    /**
     * AI 시민 Planner 한 번의 결과. content 가 있으면 성공, 아니면 code 가 실패 이유
     * (RELAY_OFFLINE · MODEL_TIMEOUT · MODEL_BUSY · MODEL_ERROR). 메시지 · 대답 원문은 로그에 남기지 않는다.
     */
    public record PlanReply(String content, String code) {
        public boolean ok() {
            return content != null && code == null;
        }
    }

    /** Planner 작업을 받을 GPU PC(릴레이)가 붙어 있나. relay 모드가 아니면 false */
    public boolean planReady() {
        try {
            return llm.planReady();
        } catch (RuntimeException e) {
            return false;
        }
    }

    /**
     * AI 시민 Planner (docs/agents/ai-citizen-local-qwen-connection.md): messages = {role, content} 목록, job = 모델 · 형식 · 옵션.
     * 연결 실패와 모델 실패를 코드로 나눠 돌려준다 (던지지 않음).
     */
    public PlanReply plan(List<String[]> messages, Map<String, Object> job, Duration timeout) {
        try {
            String out = llm.plan(messages.stream().map(m -> new NpcLlm.Message(m[0], m[1])).toList(), job, timeout);
            return out == null || out.isBlank() ? new PlanReply(null, "MODEL_ERROR") : new PlanReply(out, null);
        } catch (NpcLlm.NpcLlmException e) {
            return new PlanReply(null, planCode(e));
        } catch (RuntimeException e) {
            return new PlanReply(null, "MODEL_ERROR");
        }
    }

    /** 릴레이 예외 → 코드 (연결 · 시간 · 줄 · 그 밖) */
    static String planCode(NpcLlm.NpcLlmException e) {
        String m = e.getMessage() == null ? "" : e.getMessage();
        if (e.getCause() instanceof java.util.concurrent.TimeoutException || m.contains("시간 초과")) return "MODEL_TIMEOUT";
        if (m.contains("연결돼 있지 않음") || m.contains("받지 않음")) return "RELAY_OFFLINE";
        if (m.contains("꽉 참")) return "MODEL_BUSY";
        return "MODEL_ERROR";
    }

    /** 말의 뜻 벡터 (bge-m3, 에이전트 대사 후보 검색 · 의미 중복용). 못 만들면 비어 있음 — 조건 검색으로 대신한다 */
    public Optional<float[]> embed(String text) {
        if (text == null || text.isBlank()) return Optional.empty();
        try {
            return llm.embed(text);
        } catch (RuntimeException e) {
            return Optional.empty();
        }
    }

    public String embedModel() {
        return NpcExamples.EMBED_MODEL;
    }
}
