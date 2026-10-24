package com.ssafy.seoulisland.npc;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.ArrayDeque;
import java.util.Arrays;
import java.util.Deque;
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
 * LLM NPC 대화와 버튼 행동.
 *
 * <p>LLM 출력은 믿지 않는 외부 입력이다. JSON 모양 · 길이 · 감정을 다시 검사하고, 틀리면 버린다.
 * <b>LLM 은 행동을 정하지 않는다</b> (D5): 말은 {@link NpcIntent} 가 의도와 제안 버튼으로 바꾸기만 하고, 주민이 움직이는 건
 * 버튼({@link #act})뿐이다. 행동은 몸짓 · 걷기뿐이고 게임 상태(벨 · 아이템 · 퀘스트)는 바꾸지 않는다.
 * 같이 가기 알림은 버튼을 누른 사람에게만 보낸다 (D10) — 다른 화면의 주민은 제자리에 있다. 대사는 섬에 말풍선으로 알린다.
 *
 * <p><b>두 모드</b> (설계 6-3, D2): 말마다 정한다. GPU 대화 자리가 있으면 <b>대화 모드</b>(LLM), 붙은 GPU 가 없거나({@code llm.capacity() == 0})
 * 자리가 꽉 차 줄을 서야 하면 <b>쉬는 모드</b> — 대화를 맺지 않고 미리 써 둔 노트({@link NpcNotes})로 바로 대답한다 (자리 · LLM · 벡터를 안 씀).
 * 줄에 선 사람도 다음 말에 자리가 나면 대화 모드로 돌아간다. 대답의 {@code mode} 로 화면이 같이 하기 버튼을 숨긴다 (D9).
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

    /** clock: 브라우저의 섬 시계 "HH:mm" (없거나 모양이 틀리면 서울 실제 시각) */
    public record ChatRequest(String message, List<Turn> history, String clock) {
        public ChatRequest(String message, List<Turn> history) {
            this(message, history, null);
        }
    }

    /**
     * 대답. 말로는 행동하지 않으므로 행동 칸이 없고, 의도와 띄울 제안 버튼만 있다.
     *
     * @param intent   {@link NpcIntent} 의도 (go_with · follow_me · bye · chat …)
     * @param place    go_with 일 때 말에 나온 명소 id, 아니면 빈 문자열
     * @param buttons  대화창에 띄울 제안 버튼 (없으면 빈 목록)
     * @param end      작별 인사 → 화면이 대답을 보여 준 뒤 대화창을 닫는다
     * @param speechId 이 대사를 목소리로 받을 id ({@link NpcVoiceService}). 컨트롤러가 붙인다
     * @param mode     talk(대화 모드, LLM) · rest(쉬는 모드, 노트) — rest 면 화면이 같이 하기 버튼을 숨긴다 (D9)
     * @param voice    미리 만든 목소리 주소 (쉬는 모드 노트 대답, 설계 6-5). 서비스는 "{code}/{파일 이름}" 을 넣고 컨트롤러가 파일이 있을 때만 주소로 바꾼다
     */
    public record ChatReply(String npcCode, String speech, String emotion, String intent, String place,
            List<NpcIntent.Button> buttons, boolean end, String speechId, String mode, String voice) {
        public ChatReply(String npcCode, String speech, String emotion, String intent, String place,
                List<NpcIntent.Button> buttons, boolean end, String speechId) {
            this(npcCode, speech, emotion, intent, place, buttons, end, speechId, TALK, null);
        }

        ChatReply withSpeechId(String id) {
            return new ChatReply(npcCode, speech, emotion, intent, place, buttons, end, id, mode, voice);
        }

        ChatReply withVoice(String url) {
            return new ChatReply(npcCode, speech, emotion, intent, place, buttons, end, speechId, mode, url);
        }

        ChatReply rest(String voiceKey) {
            return new ChatReply(npcCode, speech, emotion, intent, place, List.of(), end, speechId, REST, voiceKey);
        }

        boolean resting() {
            return REST.equals(mode);
        }
    }

    /** 대답 모드 (설계 6-3) */
    public static final String TALK = "talk", REST = "rest";
    /** (주민, 플레이어)마다 기억하는 최근 쓴 노트 변형 수 (같은 대답 되풀이 막기) */
    static final int RECENT = 20;

    /** 버튼 행동 요청: action {@link NpcAction} 이름 (go_walk · go_ride · follow · play · go_back · end) · place 명소 id · game 놀이 id · clock 섬 시계 */
    public record ActRequest(String action, String place, String game, String clock) {
    }

    /**
     * 버튼 행동 대답. ok=false 면 주민이 거절한 것이고 speech 가 거절 대사다 (오류가 아님).
     *
     * @param walk     화면이 받을 걷기 (go_to · ride · follow · go_home · end, 거절이면 none)
     * @param followId follow · ride 일 때 따라갈 섬 주민 id, 아니면 null
     * @param seq      알림 번호. 같은 사람 화면이 HTTP 대답과 알림으로 같은 행동을 두 번 하지 않게 쓴다
     * @param buttons  이어서 띄울 제안 버튼 (예: 동행 중이라 거절 → [그래, 가 봐])
     * @param end      대화를 맺음 → 화면이 대화창을 닫는다
     */
    public record ActReply(String npcCode, boolean ok, String action, String walk, String place, String followId, long seq,
            String speech, String emotion, List<NpcIntent.Button> buttons, boolean end, String speechId) {
        ActReply withSpeechId(String id) {
            return new ActReply(npcCode, ok, action, walk, place, followId, seq, speech, emotion, buttons, end, id);
        }
    }

    /** 모델이 낸 대답. memory 는 다음에 기억할 사실 (없으면 빈 문자열) */
    record Said(String speech, String emotion, String memory) {
    }

    /** 같이 다니는 중 (주민 · 플레이어마다 하나). until 이 지나면 끝난 것으로 본다 (화면의 걷기도 그 안에 끝남) */
    record Companion(NpcAction action, String place, Instant until) {
    }

    /** 동행이 이어진다고 보는 시간 (npcWalker.js: 걷기 · 머묾 최대 3분 + 돌아오기 · 차 5분 · 따라가기 60초) */
    static final Duration WALK_FOR = Duration.ofMinutes(5), FOLLOW_FOR = Duration.ofSeconds(70);

    static final int MAX_FACT = 40;
    static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");

    private final NpcStage stage;
    private final NpcMemoryStore memories;
    private final NpcSeats seats;
    private final NpcScene scene = new NpcScene();
    /** "{npc}:{playerId}" → 같이 다니는 중 */
    private final Map<String, Companion> companions = new ConcurrentHashMap<>();
    /** "{npc}:{playerId}" → 최근 쓴 노트 변형 id (오래된 것부터, {@value #RECENT}개까지). 서버 메모리에만 둔다 */
    private final Map<String, Deque<String>> recent = new ConcurrentHashMap<>();
    /** 쉬는 모드에서 노트를 못 찾은 말 (설계 6-4 의 후보 기록: 플레이어 id 없이 말 · 주민만) */
    private static final Logger restLog = LoggerFactory.getLogger("npc.rest");
    /**
     * 행동 번호. 화면은 같은 행동을 두 번 하지 않으려고 본 번호보다 작거나 같은 행동은 무시한다 (npcWalker).
     * 0 부터 세면 재배포 뒤 번호가 다시 1 부터라 열려 있던 화면이 새 행동을 모두 무시했다 (김싸피가 안 걸어가던 원인) → 시각에서 시작
     */
    private final AtomicLong seq = new AtomicLong(System.currentTimeMillis());

    @Autowired
    public NpcChatService(NpcProperties props, NpcLlm llm, JsonMapper json, NpcStage stage, NpcMemoryStore memories) {
        this(props, llm, json, stage, memories, Clock.systemUTC());
    }

    NpcChatService(NpcProperties props, NpcLlm llm, JsonMapper json, NpcStage stage, NpcMemoryStore memories, Clock clock) {
        this.props = props;
        this.llm = llm;
        this.json = json;
        this.stage = stage;
        this.memories = memories;
        this.clock = clock;
        this.seats = new NpcSeats(clock);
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
        NpcIntent.Result intent = NpcIntent.of(message);
        if (!talkMode(me)) {
            return rest(me, npcCode, player, message, intent);
        }

        List<Message> messages = new ArrayList<>();
        messages.add(new Message("system", persona.systemPrompt()));
        // 고정 예시 뒤에 이번 말과 비슷한 모범 대답 (고정 앞부분은 모든 플레이어가 같아서 Ollama 캐시가 그대로 산다)
        List<NpcPersonas.Example> examples = new ArrayList<>(persona.examples());
        examples.addAll(NpcExamples.similar(npcCode, NpcExamples.ready(npcCode) ? llm.embed(message) : java.util.Optional.empty()));
        for (NpcPersonas.Example ex : examples) {
            messages.add(new Message("user", NpcPersonas.userLine(ex.player(), ex.context(), ex.says())));
            messages.add(new Message("assistant", replyJson(ex.emotion(), ex.speech(), ex.memory())));
        }
        List<Turn> history = req.history() == null ? List.of() : req.history();
        for (Turn t : history.subList(Math.max(0, history.size() - MAX_HISTORY), history.size())) {
            String text = t == null ? "" : clean(t.text());
            if (text.isEmpty()) {
                continue;
            }
            String cut = text.substring(0, Math.min(text.length(), MAX_SPEECH));
            messages.add("npc".equals(t.who())
                    ? new Message("assistant", replyJson("neutral", cut, ""))
                    : new Message("user", NpcPersonas.userLine(player, cut)));
        }
        NpcMemoryStore.Memory memory = memories.load(me.playerId(), npcCode);
        boolean full = GREETING.matcher(message).find() || SCENE_ASK.matcher(message).find();
        String now = scene.describe(npcCode, req.clock(), stage.population(), clock.instant(), full, me.playerId());
        messages.add(new Message("user", now + " " + NpcPersonas.userLine(player, context(memory, message), message)));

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
                List<String> blocked = NpcGuard.blocked(message, said.speech());
                if (!blocked.isEmpty()) {
                    // 세계관 금칙어 (설계 7-2): 한 번 다시 묻고, 또 걸리면 세계관 노트로 대신한다
                    log.warn("npc.guard npc={} blocked={} attempt={}", npcCode, blocked, attempt);
                    if (attempt < MAX_ATTEMPTS) {
                        continue;
                    }
                    NpcNotes.Pick meta = NpcNotes.meta(npcCode, message, recentOf(me, npcCode));
                    if (meta == null) {
                        throw unavailable();
                    }
                    used(me, npcCode, meta.variant());
                    said = new Said(meta.reply().text().replace("{name}", player), emotion(meta.reply().emotion()), "");
                } else if (FOREIGN.matcher(said.speech()).find()) {
                    log.warn("NPC LLM 대사에 다른 글자가 섞임 npc={} attempt={}", npcCode, attempt);
                    if (attempt >= MAX_ATTEMPTS) {
                        throw unavailable();
                    }
                    continue;
                } else {
                    List<String> recorded = NpcGuard.recorded(said.speech());
                    if (!recorded.isEmpty()) {
                        log.info("npc.guard npc={} record={}", npcCode, recorded); // 기록만 등급: 막지 않고 모아 본다
                    }
                    said = polish(said, message, player);
                }
                {
                    ChatReply reply = say(me, npcCode, player, said, intent);
                    if (reply.end()) {
                        seats.release(me.playerId()); // 대화를 맺으면 자리를 다음 사람에게
                    }
                    try {
                        // 질문(?로 끝남)엔 기억을 남기지 않는다: 플레이어 이야기가 아니라 NPC 자기 이야기("경복궁에서 발견됐다고 했음")를 적었다
                        memories.remember(me.playerId(), npcCode, message.strip().endsWith("?") ? "" : fact(said.memory()));
                    } catch (RuntimeException e) {
                        log.warn("NPC 기억 저장 실패 npc={}: {}", npcCode, e.getMessage()); // 대답은 그대로 준다
                    }
                    return reply;
                }
            } catch (ApiProblem e) {
                if (attempt >= MAX_ATTEMPTS) {
                    throw e;
                }
            }
        }
    }

    /**
     * 이번 말을 대화 모드로 받을 수 있나 (자리 받기). 붙은 GPU 가 없거나 모두 버거우면(capacity 0) 쉬는 모드,
     * 자리가 꽉 차 줄을 서야 하면 줄에 세워 두고 이번 말은 쉬는 모드 (예전엔 NPC_RESTING 으로 대화를 맺거나 NPC_BUSY 로 기다리게 했다).
     * 이미 앉은 사람은 끝까지 대화 모드다 (갑자기 끊지 않게)
     */
    private boolean talkMode(PlayerPrincipal me) {
        int capacity = llm.capacity();
        return capacity > 0 && seats.admit(me.playerId(), capacity).isEmpty();
    }

    /** 대화창을 열 때 화면이 미리 묻는 모드 (자리를 잡지는 않는다): talk · rest */
    public String mode(PlayerPrincipal me) {
        int capacity = llm.capacity();
        return capacity > 0 && seats.wouldSeat(me.playerId(), capacity) ? TALK : REST;
    }

    /**
     * 쉬는 모드 대답 (설계 6-3): 노트에서 규칙으로 고른다. LLM · 벡터 · 대화 자리를 안 쓰고, 기억도 남기지 않는다.
     * 같이 하기 제안 버튼은 띄우지 않고 (D9), 같이 가자는 말엔 주민다운 미룸 노트({@code topic: resting})로 대답한다.
     */
    ChatReply rest(PlayerPrincipal me, String npcCode, String player, String message, NpcIntent.Result intent) {
        NpcNotes.Pick pick = NpcNotes.pick(npcCode, message, intent, recentOf(me, npcCode));
        if (pick == null) {
            throw unavailable();
        }
        used(me, npcCode, pick.variant());
        if (pick.fallback()) {
            restLog.info("npc.rest npc={} how=fallback says=\"{}\"", npcCode, message.replace('"', '\''));
        }
        String text = pick.reply().text().replace("{name}", player);
        ChatReply reply = say(me, npcCode, player, new Said(text, emotion(pick.reply().emotion()), ""), intent);
        if (reply.end()) {
            seats.release(me.playerId()); // 줄에 서 있었으면 빠진다
        }
        String key = NpcNotes.voiceKey(pick.variant(), text);
        return reply.rest(key == null ? null : npcCode + "/" + key);
    }

    private static String emotion(String e) {
        return EMOTIONS.contains(e) ? e : "neutral";
    }

    private List<String> recentOf(PlayerPrincipal me, String npcCode) {
        Deque<String> d = recent.get(npcCode + ":" + me.playerId());
        if (d == null) {
            return List.of();
        }
        synchronized (d) {
            return List.copyOf(d);
        }
    }

    /** 쓴 변형을 최근 목록에 (최근 {@value #RECENT}개) */
    private void used(PlayerPrincipal me, String npcCode, String variant) {
        if (recent.size() > 10_000) {
            recent.clear(); // 오래 켜 둔 서버에서 끝없이 늘지 않게 (되풀이 막기는 잠깐 잊어도 된다)
        }
        Deque<String> d = recent.computeIfAbsent(npcCode + ":" + me.playerId(), k -> new ArrayDeque<>());
        synchronized (d) {
            d.remove(variant);
            d.addLast(variant);
            while (d.size() > RECENT) {
                d.removeFirst();
            }
        }
    }

    /** 대화창을 닫음 → 자리를 비운다 */
    public void leave(PlayerPrincipal me) {
        seats.release(me.playerId());
    }

    /** 이번 대답에 서버 목소리를 붙여도 되나: 대화 중인 사람이 목소리 자리 안이고 목소리가 밀리지 않을 때 (목소리가 병목) */
    public boolean voiceOk() {
        return !llm.voiceSlow() && seats.used() <= llm.voiceCapacity();
    }

    /** 관리자 화면: 자리 · 쓰는 중 · 줄 */
    public Map<String, Object> seatStatus() {
        int capacity = llm.capacity();
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("capacity", capacity == Integer.MAX_VALUE ? null : capacity);
        int voice = llm.voiceCapacity();
        m.put("voiceCapacity", voice == Integer.MAX_VALUE ? null : voice);
        m.put("used", seats.used());
        m.put("waiting", seats.waiting());
        return m;
    }

    /** 대답 한 번에 남기는 문장 수 (짧은 조각은 앞뒤 문장에 붙여 센다) */
    static final int MAX_SENTENCES = 2;

    /**
     * 모델 대사 다듬기. qwen3 8B 가 규칙 · 예시로도 못 고친 버릇을 코드로 막는다 (김싸피 진단 80개 기준):
     * <ul>
     *   <li>인사가 아닌데 "어, 지민이야."로 시작 (7번) → 그 머리를 뗀다</li>
     *   <li>3문장 이상 (44번, 셋째 문장은 대개 엉뚱한 이야기나 되묻기) → 앞 {@value #MAX_SENTENCES}문장만</li>
     *   <li>"네는?" → "너는?"</li>
     * </ul>
     * 예전엔 여기서 LLM 이 고른 행동도 고쳤다. 이제 행동은 버튼뿐이라 대사만 다듬는다 (의도는 {@link NpcIntent}).
     */
    static Said polish(Said said, String message, String player) {
        String speech = said.speech();
        if (!GREETING.matcher(message).find() && player != null && !player.isBlank()) {
            String rest = Pattern.compile("^(?:(?:어|아|오)[,.!]?\\s*)?" + Pattern.quote(player) + "(?:이)?(?:야|구나|아)?[?.!,…]+\\s*")
                    .matcher(speech).replaceFirst("");
            if (!rest.isBlank()) {
                speech = rest;
            }
        }
        speech = speech.replaceAll("(^|\\s)네는", "$1너는"); // qwen3 가 자주 틀리는 맞춤법 ("네는?")
        List<String> parts = NpcVoiceService.sentences(speech);
        if (parts.size() > MAX_SENTENCES) {
            speech = String.join(" ", parts.subList(0, MAX_SENTENCES));
        }
        return new Said(speech, said.emotion(), said.memory());
    }

    /**
     * 대사를 섬에 말풍선으로 알린다 (근처 주민에게 보임, 플레이어가 한 말은 보내지 않음). 움직임은 알리지 않는다 —
     * 말로는 주민이 움직이지 않는다 (D5). 의도의 제안 버튼은 말한 사람 대화창에만 간다.
     */
    ChatReply say(PlayerPrincipal me, String npcCode, String player, Said said, NpcIntent.Result intent) {
        Map<String, Object> msg = new LinkedHashMap<>();
        msg.put("t", "npc");
        msg.put("code", npcCode);
        msg.put("by", player);
        msg.put("from", stage.residentIdOf(me.playerId()));
        msg.put("say", said.speech());
        msg.put("emo", said.emotion());
        stage.announce(msg);
        return new ChatReply(npcCode, said.speech(), said.emotion(), intent.intent(), intent.place(), intent.buttons(), intent.bye(), null);
    }

    /**
     * 버튼 행동 (설계 10-3). 사전조건 하나라도 아니면 주민다운 거절 대사로 ok=false (오류가 아님):
     * <ul>
     *   <li>같이 하기(같이 가기 · 따라와 · 놀자)는 GPU 대화 모드일 때만 (D9, {@code llm.capacity() > 0}). 끝내기 · 헤어지기는 언제나</li>
     *   <li>거절 조건 (1단계는 코드): 깊은 밤(섬 0~5시) · 물가 (물을 무서워하는 주민)</li>
     *   <li>같이 가기는 지도의 명소만 · 이미 같이 다니는 중이면 먼저 헤어져야 · 차 · 따라가기는 그 플레이어가 섬에 있어야</li>
     *   <li>놀이는 아직 봇이 없어서 (7단계) 다음으로 미룬다</li>
     * </ul>
     * 실행 알림은 누른 사람에게만 보낸다 (D10): 그 사람 화면에서만 주민이 같이 걷고, 다른 화면의 주민은 제자리에 있다.
     */
    public ActReply act(PlayerPrincipal me, String npcCode, ActRequest req) {
        if (!props.enabled()) {
            throw new ApiProblem(503, "NPC_DISABLED", "NPC 대화가 꺼져 있어요.");
        }
        NpcPersonas.find(npcCode).orElseThrow(() -> new ApiProblem(404, "NPC_NOT_FOUND", "그런 NPC 는 없어요."));
        NpcAction action = NpcAction.of(req == null ? null : req.action())
                .orElseThrow(() -> new ApiProblem(400, "INVALID_ACTION", "그런 행동은 없어요."));
        long retryAfter = acquire(me.playerId());
        if (retryAfter > 0) {
            throw new ApiProblem(429, "RATE_LIMITED", "말을 너무 빨리 걸고 있어요. 잠시 뒤에 다시 해 주세요.",
                    Map.of("retryAfterSeconds", retryAfter));
        }
        String place = req.place() == null ? "" : req.place().strip();
        String game = req.game() == null ? "" : req.game().strip();
        String key = npcCode + ":" + me.playerId();
        Instant now = clock.instant();
        Companion with = companions.get(key);
        if (with != null && !with.until().isAfter(now)) {
            companions.remove(key, with);
            with = null;
        }
        String refuse = null;
        String followId = null;
        if (action.together) {
            if (llm.capacity() <= 0) {
                refuse = "refuse.resting";
            } else if (night(req.clock(), now)) {
                refuse = "refuse.sleepy";
            } else if (action == NpcAction.PLAY) {
                refuse = !NpcIntent.GAMES.containsKey(game) ? "refuse.nowhere"
                        : NpcAction.WATER.contains(game) && NpcAction.FEARS_WATER.contains(npcCode) ? "refuse.water" : "refuse.play";
            } else if (action != NpcAction.FOLLOW && !NpcPersonas.PLACES.containsKey(place)) {
                refuse = "refuse.nowhere";
            } else if (with != null) {
                refuse = "refuse.busy";
            } else if (action != NpcAction.GO_WALK && (followId = stage.residentIdOf(me.playerId())) == null) {
                refuse = "refuse.away"; // 차에 같이 타거나 따라가려면 그 주민이 지금 섬에 있어야 한다
            }
        } else if (action == NpcAction.GO_BACK && with == null) {
            refuse = "refuse.here";
        }
        if (refuse != null) {
            boolean busy = "refuse.busy".equals(refuse);
            return new ActReply(npcCode, false, action.wire(), "none", "", null, 0, NpcAction.line(npcCode, refuse, place, game),
                    busy ? "neutral" : "sad", busy ? List.of(NpcIntent.Button.of("go_back", "👋 그래, 여기서 헤어지자")) : List.of(), false, null);
        }
        if (action != NpcAction.GO_WALK && action != NpcAction.GO_RIDE) {
            place = "";
        }
        switch (action) {
            case GO_WALK, GO_RIDE -> companions.put(key, new Companion(action, place, now.plus(WALK_FOR)));
            case FOLLOW -> companions.put(key, new Companion(action, "", now.plus(FOLLOW_FOR)));
            case GO_BACK -> companions.remove(key);
            default -> {
            }
        }
        if (action == NpcAction.END) {
            seats.release(me.playerId()); // 대화를 맺으면 자리를 다음 사람에게
        }
        // 누른 사람에게만 알린다 (D10). 같은 사람의 다른 창(탭)도 같이 움직인다
        long n = seq.incrementAndGet();
        Map<String, Object> msg = new LinkedHashMap<>();
        msg.put("t", "npc");
        msg.put("code", npcCode);
        msg.put("seq", n);
        msg.put("act", action.walk);
        msg.put("place", place);
        msg.put("follow", followId);
        msg.put("from", followId != null ? followId : stage.residentIdOf(me.playerId()));
        stage.tell(me.playerId(), msg);
        scene.record(npcCode, action.walk, place, now, me.playerId());
        return new ActReply(npcCode, true, action.wire(), action.walk, place, followId, n,
                NpcAction.line(npcCode, "accept." + action.wire(), place, game), "happy", List.of(), action == NpcAction.END, null);
    }

    /** 섬 시계로 깊은 밤 (0~5시) — 다들 자는 시간. 시계가 없거나 틀리면 서울 실제 시각 */
    static boolean night(String islandClock, Instant now) {
        int hour = now.atZone(SEOUL).getHour();
        var m = islandClock == null ? null : NpcScene.CLOCK.matcher(islandClock.strip());
        if (m != null && m.matches()) {
            hour = Integer.parseInt(m.group(1));
        }
        return hour < 5;
    }

    /** 모델이 내는 것과 같은 모양 · 같은 칸 순서의 대답 JSON (예시 · 지난 대화용) */
    private String replyJson(String emotion, String speech, String memory) {
        Map<String, String> m = new LinkedHashMap<>();
        m.put("emotion", emotion);
        m.put("speech", speech);
        m.put("memory", memory);
        return json.writeValueAsString(m);
    }

    /**
     * 만남 정보 · 기억 → "3번째 만남 · 마지막 대화 어제 · 네 기억: A / B". 기억은 이번 말과 이어지는 것만 ({@link #relevant}).
     * 30분 안에 다시 말하면 같은 만남 ("지금 이야기 중"), 더 쉬었다 오면 새 만남 (NpcMemories 도 같은 기준으로 센다)
     */
    String context(NpcMemoryStore.Memory m, String message) {
        if (m.talks() == 0 || m.lastTalkedAt() == null) {
            return "처음 만남";
        }
        List<String> related = relevant(m.facts(), message);
        String facts = related.isEmpty() ? "" : " · 네 기억: " + String.join(" / ", related);
        if (m.lastTalkedAt().isAfter(clock.instant().minus(NpcMemoryStore.SAME_MEETING))) {
            return (m.talks() == 1 ? "처음 만남" : m.talks() + "번째 만남") + " · 지금 이야기 중" + facts;
        }
        long days = ChronoUnit.DAYS.between(m.lastTalkedAt().atZone(SEOUL).toLocalDate(), clock.instant().atZone(SEOUL).toLocalDate());
        String ago = days <= 0 ? "오늘" : days == 1 ? "어제" : days + "일 전";
        return (m.talks() + 1) + "번째 만남 · 마지막 대화 " + ago + facts;
    }

    /** 시간 · 오늘 · 주변 사람을 묻는 말 (이때만 지금 세상을 다 준다, {@link NpcScene#describe}) */
    static final Pattern SCENE_ASK = Pattern.compile(
            "날씨|비 와|비가|비 올|비와|눈 와|더워|더운|추워|추운|몇 시|시간|오늘|지금|아침|점심|저녁|밤|낮|요즘|사람|주민|한산|붐비|뭐 했|뭐했|뭐 해|뭐해|어디야|어디 있");

    /** 인사 (오랜만에 만나 기억을 꺼내기 좋은 때) */
    static final Pattern GREETING = Pattern.compile("안녕|반가|오랜만|잘 지냈|나 왔|하이|ㅎㅇ|hi|hello", Pattern.CASE_INSENSITIVE);
    /** 기억 낱말 끝의 조사 · 어미 (앞 두 글자를 비교하기 전에 뗀다) */
    private static final Pattern ENDING = Pattern.compile("(에서|으로|이랑|다고|라고|을|를|이|가|은|는|에|로|와|과|도|랑|고)$");
    /** 낱말이 겹쳐도 같은 이야기라고 보기 어려운 앞 두 글자 */
    private static final List<String> COMMON = List.of("했음", "했다", "한다", "있다", "없다", "좋아", "싫어", "간다", "말했");

    /**
     * 이번 말과 이어지는 기억만 고른다. qwen3 8B 는 "어울릴 때만 꺼내"를 못 지키고 날씨를 물어도 기억(배고프다 등)을 끌어왔다
     * (평가 8번 중 8번). 그래서 인사면 기억을 다 주고, 아니면 기억 낱말(조사 뗀 앞 두 글자)이 이번 말에 들어 있는 것만 준다.
     */
    static List<String> relevant(List<String> facts, String message) {
        if (facts.isEmpty() || message == null) {
            return List.of();
        }
        if (GREETING.matcher(message).find()) {
            return facts;
        }
        return facts.stream().filter(fact -> Arrays.stream(fact.split("\\s+"))
                .map(word -> ENDING.matcher(word).replaceFirst(""))
                .filter(stem -> stem.length() >= 2)
                .map(stem -> stem.substring(0, 2))
                .anyMatch(head -> !COMMON.contains(head) && message.contains(head))).toList();
    }

    /** 기억할 사실 검사: 한 줄 · 40자 이하 · 다른 글자 없음. 아니면 버린다 (대답은 그대로) */
    static String fact(String memory) {
        String f = clean(memory);
        return f.length() > MAX_FACT || FOREIGN.matcher(f).find() || SMALL_TALK.matcher(f).find() ? "" : f;
    }

    /**
     * 기억이 아니라 대화 자체를 적은 것 ("날씨를 말했음" · "랑이에 대해 물어봤음" · "2일 전에 대화했음"). 평가에서 42번 중 5번 나와
     * 규칙만으로는 못 막아서 버린다. 상대의 자기 이야기("시험을 망쳤다고 했음")는 '~다고 했음'이라 걸리지 않는다
     */
    static final Pattern SMALL_TALK = Pattern.compile(
            "물어|물었|대화했|대화를 했|말했음|이야기했음|이야기를 했음|얘기했음|인사|날씨|배고프|배가 고프|졸리|졸려|심심|고맙|고마워|덕분");

    /** 모델 응답 검사: JSON 객체 · speech 1~160자 · 정해진 감정만 (모르는 감정은 neutral). action · place 칸이 와도 쓰지 않는다 (D5) */
    Said parse(String npcCode, String raw) {
        JsonNode node;
        try {
            // 형식을 강제하지 않는 모델은 JSON 뒤에 특수 토큰(<|eot_id|>)을 붙이기도 해서 첫 { ~ 마지막 } 만 읽는다
            String r = raw == null ? "" : raw;
            int a = r.indexOf('{'), b = r.lastIndexOf('}');
            node = json.readTree(a >= 0 && b > a ? r.substring(a, b + 1) : r);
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
        String emotion = text(node, "emotion");
        return new Said(speech, EMOTIONS.contains(emotion) ? emotion : "neutral", text(node, "memory"));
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
