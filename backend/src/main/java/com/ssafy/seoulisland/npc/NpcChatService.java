package com.ssafy.seoulisland.npc;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;
import java.util.regex.Pattern;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.npc.NpcLlm.Message;
import com.ssafy.seoulisland.npc.NpcLlm.NpcLlmException;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * LLM NPC 대화와 행동.
 *
 * <p>LLM 출력은 믿지 않는 외부 입력이다. JSON 모양 · 길이 · 감정 · 행동 값을 다시 검사하고, 틀리면 버린다.
 * 행동은 몸짓 · 걷기뿐이고 게임 상태(벨 · 아이템 · 퀘스트)는 바꾸지 않는다. 고른 행동은 섬의 모두에게 알려
 * 모든 화면에서 같은 NPC 가 같이 움직인다.
 */
@Service
@EnableConfigurationProperties(NpcProperties.class)
public class NpcChatService {

    private static final Logger log = LoggerFactory.getLogger(NpcChatService.class);

    static final List<String> EMOTIONS = List.of("happy", "surprised", "scared", "angry", "sad", "neutral");
    static final int MAX_MESSAGE = 80;
    static final int MAX_SPEECH = 160;
    static final int MAX_HISTORY = 6;
    static final int MAX_ATTEMPTS = 2;
    /** 한자 · 일본 글자 · 소문자 영어 낱말 (qwen3 가 가끔 "어 ton 뭐 했어?" 처럼 섞는다). KTX · K-팝 같은 대문자는 둔다 */
    static final Pattern FOREIGN = Pattern.compile("[\\u4E00-\\u9FFF\\u3040-\\u30FF]|\\b[a-z]{2,}\\b");

    private final NpcProperties props;
    private final NpcLlm llm;
    private final JsonMapper json;
    private final Clock clock;
    private final Map<UUID, Window> windows = new ConcurrentHashMap<>();

    /** 지난 대화 한 줄. who 는 {@code player} 또는 {@code npc} */
    public record Turn(String who, String text) {
    }

    public record ChatRequest(String message, List<Turn> history) {
    }

    /**
     * 대답. action 은 서버가 검사한 뒤의 행동이다 (못 하는 행동은 none).
     *
     * @param place    go_to 일 때 갈 곳 id, 아니면 빈 문자열
     * @param followId follow 일 때 따라갈 섬 주민 id, 아니면 null
     * @param seq      섬에 알린 행동 번호. 말한 사람 화면이 같은 행동을 두 번 하지 않게 쓴다 (행동이 없으면 0)
     */
    public record ChatReply(String npcCode, String speech, String emotion, String action, String place, String followId,
            long seq) {
    }

    /** 모델이 낸 그대로의 대답 (검사 전 행동) */
    record Said(String speech, String emotion, String action, String place) {
    }

    private final NpcStage stage;
    private final AtomicLong seq = new AtomicLong();

    @Autowired
    public NpcChatService(NpcProperties props, NpcLlm llm, JsonMapper json, NpcStage stage) {
        this(props, llm, json, stage, Clock.systemUTC());
    }

    NpcChatService(NpcProperties props, NpcLlm llm, JsonMapper json, NpcStage stage, Clock clock) {
        this.props = props;
        this.llm = llm;
        this.json = json;
        this.stage = stage;
        this.clock = clock;
    }

    public ChatReply chat(PlayerPrincipal me, String npcCode, ChatRequest req) {
        if (!props.enabled()) {
            throw new ApiProblem(503, "NPC_DISABLED", "NPC 대화가 꺼져 있어요.");
        }
        NpcPersonas.Persona persona = NpcPersonas.find(npcCode)
                .orElseThrow(() -> new ApiProblem(404, "NPC_NOT_FOUND", "그런 NPC 는 없어요."));
        String message = clean(req == null ? null : req.message());
        if (message.isEmpty() || message.length() > MAX_MESSAGE) {
            throw new ApiProblem(400, "INVALID_MESSAGE", "말은 1~" + MAX_MESSAGE + "자로 해 주세요.");
        }
        long retryAfter = acquire(me.playerId());
        if (retryAfter > 0) {
            throw new ApiProblem(429, "RATE_LIMITED", "말을 너무 빨리 걸고 있어요. 잠시 뒤에 다시 해 주세요.",
                    Map.of("retryAfterSeconds", retryAfter));
        }

        String player = clean(me.nickname());
        List<Message> messages = new ArrayList<>();
        messages.add(new Message("system", persona.systemPrompt()));
        for (NpcPersonas.Example ex : persona.examples()) {
            messages.add(new Message("user", NpcPersonas.userLine(ex.player(), ex.says())));
            messages.add(new Message("assistant", replyJson(ex.emotion(), ex.action(), ex.place(), ex.speech())));
        }
        List<Turn> history = req.history() == null ? List.of() : req.history();
        for (Turn t : history.subList(Math.max(0, history.size() - MAX_HISTORY), history.size())) {
            String text = t == null ? "" : clean(t.text());
            if (text.isEmpty()) {
                continue;
            }
            String cut = text.substring(0, Math.min(text.length(), MAX_SPEECH));
            messages.add("npc".equals(t.who())
                    ? new Message("assistant", replyJson("neutral", "none", "", cut))
                    : new Message("user", NpcPersonas.userLine(player, cut)));
        }
        messages.add(new Message("user", NpcPersonas.userLine(player, message)));

        // 형식이 틀리거나 한자 · 영어 낱말이 섞이면 한 번만 다시 묻는다. 연결 실패는 다시 묻지 않는다 (대기 시간이 두 배가 됨)
        for (int attempt = 1; ; attempt++) {
            String raw;
            try {
                raw = llm.complete(messages);
            } catch (NpcLlmException e) {
                log.warn("NPC LLM 호출 실패 npc={} model={}: {}", npcCode, props.model(), e.getMessage());
                throw unavailable();
            }
            try {
                Said said = parse(npcCode, raw);
                if (!FOREIGN.matcher(said.speech()).find()) {
                    return act(me, npcCode, player, said);
                }
                log.warn("NPC LLM 대사에 다른 글자가 섞임 npc={} attempt={}", npcCode, attempt);
            } catch (ApiProblem e) {
                if (attempt >= MAX_ATTEMPTS) {
                    throw e;
                }
                continue;
            }
            if (attempt >= MAX_ATTEMPTS) {
                throw unavailable();
            }
        }
    }

    /**
     * 행동 검사 후 섬에 알린다. go_to 는 정해진 장소만, follow 는 말 건 회원이 지금 섬에 있을 때만.
     * 못 하는 행동은 none 으로 바꾸고 대사는 그대로 둔다.
     */
    ChatReply act(PlayerPrincipal me, String npcCode, String player, Said said) {
        String action = said.action(), place = "", followId = null;
        if ("go_to".equals(action) && NpcPersonas.PLACES.containsKey(said.place())) {
            place = said.place();
        } else if ("follow".equals(action)) {
            followId = stage.residentIdOf(me.playerId());
        }
        if (("go_to".equals(action) && place.isEmpty()) || ("follow".equals(action) && followId == null)) {
            action = "none";
        }
        long n = 0;
        Map<String, Object> msg = new LinkedHashMap<>();
        if (!"none".equals(action)) {
            n = seq.incrementAndGet();
            msg.put("t", "npc");
            msg.put("code", npcCode);
            msg.put("seq", n);
            msg.put("act", action);
            msg.put("place", place);
            msg.put("follow", followId);
            msg.put("by", player);
            stage.announce(msg);
        }
        return new ChatReply(npcCode, said.speech(), said.emotion(), action, place, followId, n);
    }

    /** 모델이 내는 것과 같은 모양 · 같은 칸 순서의 대답 JSON (예시 · 지난 대화용) */
    private String replyJson(String emotion, String action, String place, String speech) {
        Map<String, String> m = new LinkedHashMap<>();
        m.put("emotion", emotion);
        m.put("action", action);
        m.put("place", place);
        m.put("speech", speech);
        return json.writeValueAsString(m);
    }

    /** 모델 응답 검사: JSON 객체 · speech 1~160자 · 정해진 감정 · 행동만 (모르는 감정은 neutral, 모르는 행동은 none) */
    Said parse(String npcCode, String raw) {
        JsonNode node;
        try {
            node = json.readTree(raw == null ? "" : raw);
        } catch (JacksonException e) {
            log.warn("NPC LLM 응답이 JSON 이 아님 npc={}", npcCode);
            throw unavailable();
        }
        String speech = node.path("speech").isString() ? clean(node.path("speech").asString()) : "";
        if (speech.isEmpty()) {
            log.warn("NPC LLM 응답에 speech 가 없음 npc={}", npcCode);
            throw unavailable();
        }
        if (speech.length() > MAX_SPEECH) {
            speech = speech.substring(0, MAX_SPEECH - 1) + "…";
        }
        String emotion = text(node, "emotion"), action = text(node, "action");
        return new Said(speech, EMOTIONS.contains(emotion) ? emotion : "neutral",
                NpcPersonas.ACTIONS.contains(action) ? action : "none", text(node, "place"));
    }

    private static String text(JsonNode node, String field) {
        return node.path(field).isString() ? node.path(field).asString() : "";
    }

    private static ApiProblem unavailable() {
        return new ApiProblem(503, "NPC_UNAVAILABLE", "NPC 가 지금은 대답하기 어려워요.");
    }

    /** 제어 문자는 빼고 공백은 하나로 */
    private static String clean(String s) {
        return s == null ? "" : s.replaceAll("\\p{Cntrl}", " ").replaceAll("\\s+", " ").strip();
    }

    /** 회원별 말 수 제한 (고정 창). 허용하면 0, 막으면 남은 초 */
    long acquire(UUID playerId) {
        Instant now = clock.instant();
        Window w = windows.compute(playerId, (k, old) ->
                old == null || !now.isBefore(old.startedAt.plus(props.chatWindow())) ? new Window(now) : old);
        synchronized (w) {
            if (w.count >= props.chatLimit()) {
                return Math.max(1, Duration.between(now, w.startedAt.plus(props.chatWindow())).toSeconds());
            }
            w.count++;
            return 0;
        }
    }

    @Scheduled(fixedDelay = 60_000)
    void sweep() {
        Instant cutoff = clock.instant().minus(props.chatWindow());
        windows.entrySet().removeIf(e -> e.getValue().startedAt.isBefore(cutoff));
    }

    private static final class Window {
        private final Instant startedAt;
        private int count;

        private Window(Instant startedAt) {
            this.startedAt = startedAt;
        }
    }
}
