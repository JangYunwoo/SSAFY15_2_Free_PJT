package com.ssafy.seoulisland.npc;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Arrays;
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

    /** clock: 브라우저의 섬 시계 "HH:mm" (없거나 모양이 틀리면 서울 실제 시각) */
    /** 같이 가기 고르기: place 명소 id · mode walk(걸어서) | ride(내 차 타고) */
    public record Trip(String place, String mode) {
    }

    /** trip: NPC 가 같이 가자고 제안(offer)한 뒤 플레이어가 고른 방법 (없으면 보통 대화) */
    public record ChatRequest(String message, List<Turn> history, String clock, Trip trip) {
        public ChatRequest(String message, List<Turn> history, String clock) {
            this(message, history, clock, null);
        }

        public ChatRequest(String message, List<Turn> history) {
            this(message, history, null, null);
        }
    }

    /**
     * 대답. action 은 서버가 검사한 뒤의 행동이다 (못 하는 행동은 none).
     *
     * @param place    go_to 일 때 갈 곳 id, 아니면 빈 문자열
     * @param followId follow 일 때 따라갈 섬 주민 id, 아니면 null
     * @param seq      섬에 알린 번호. 말한 사람 화면이 같은 행동을 두 번 하지 않게 쓴다
     * @param speechId 이 대사를 목소리로 받을 id ({@link NpcVoiceService}). 컨트롤러가 붙인다
     */
    public record ChatReply(String npcCode, String speech, String emotion, String action, String place, String followId,
            long seq, String speechId) {
        ChatReply withSpeechId(String id) {
            return new ChatReply(npcCode, speech, emotion, action, place, followId, seq, id);
        }
    }

    /** 모델이 낸 그대로의 대답 (검사 전 행동). memory 는 다음에 기억할 사실 (없으면 빈 문자열) */
    record Said(String speech, String emotion, String action, String place, String memory) {
        Said(String speech, String emotion, String action, String place) {
            this(speech, emotion, action, place, "");
        }
    }

    static final int MAX_FACT = 40;
    static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");

    private final NpcStage stage;
    private final NpcMemoryStore memories;
    private final NpcSeats seats;
    private final NpcScene scene = new NpcScene();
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
        admit(me);

        String player = clean(me.nickname());
        List<Message> messages = new ArrayList<>();
        messages.add(new Message("system", persona.systemPrompt()));
        // 고정 예시 뒤에 이번 말과 비슷한 모범 대답 (고정 앞부분은 모든 플레이어가 같아서 Ollama 캐시가 그대로 산다)
        List<NpcPersonas.Example> examples = new ArrayList<>(persona.examples());
        examples.addAll(NpcExamples.similar(npcCode, NpcExamples.ready(npcCode) ? llm.embed(message) : java.util.Optional.empty()));
        for (NpcPersonas.Example ex : examples) {
            messages.add(new Message("user", NpcPersonas.userLine(ex.player(), ex.context(), ex.says())));
            messages.add(new Message("assistant", replyJson(ex.emotion(), ex.action(), ex.place(), ex.speech(), ex.memory())));
        }
        List<Turn> history = req.history() == null ? List.of() : req.history();
        for (Turn t : history.subList(Math.max(0, history.size() - MAX_HISTORY), history.size())) {
            String text = t == null ? "" : clean(t.text());
            if (text.isEmpty()) {
                continue;
            }
            String cut = text.substring(0, Math.min(text.length(), MAX_SPEECH));
            messages.add("npc".equals(t.who())
                    ? new Message("assistant", replyJson("neutral", "none", "", cut, ""))
                    : new Message("user", NpcPersonas.userLine(player, cut)));
        }
        NpcMemoryStore.Memory memory = memories.load(me.playerId(), npcCode);
        boolean full = GREETING.matcher(message).find() || SCENE_ASK.matcher(message).find();
        String now = scene.describe(npcCode, req.clock(), stage.population(), clock.instant(), full);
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
                if ("go_to".equals(said.action()) && placeIn(message) == null && req.trip() == null && attempt < MAX_ATTEMPTS) {
                    // 지도에 없는 곳(광장시장 등)으로 가자는 말에 따라나서려 하면 한 번 더 묻는다 ("흥인지문 쪽에서 만나자"처럼 가는 척하던 문제)
                    messages = new ArrayList<>(messages);
                    messages.add(new Message("assistant", raw));
                    messages.add(new Message("user", NOWHERE));
                    continue;
                }
                if (!FOREIGN.matcher(said.speech()).find()) {
                    said = trip(polish(said, message, player), req.trip());
                    ChatReply reply = act(me, npcCode, player, said);
                    if ("end".equals(reply.action())) {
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
     * 대화 자리 받기 (GPU 가 감당하는 만큼만). 붙어 있는 GPU 가 없거나 모두 버거우면 NPC_RESTING (NPC 는 미리 쓴 대사로 쉰다),
     * 자리가 꽉 찼으면 NPC_BUSY 와 줄 순서 · 예상 대기 (이미 앉은 사람은 끝까지 대화한다)
     */
    private void admit(PlayerPrincipal me) {
        int capacity = llm.capacity();
        if (capacity <= 0) {
            throw new ApiProblem(503, "NPC_RESTING", "NPC 가 잠깐 쉬는 중이에요.");
        }
        var line = seats.admit(me.playerId(), capacity);
        if (line.isPresent()) {
            throw new ApiProblem(429, "NPC_BUSY", "NPC 가 다른 주민과 이야기 중이에요.",
                    Map.of("position", line.getAsInt(), "etaSeconds", line.getAsInt() * NpcSeats.TURN_SECONDS));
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

    /** 지도에 없는 곳으로 가려 할 때 다시 물으며 덧붙이는 말 */
    static final String NOWHERE = "(알림: 그곳은 이 섬에 없는 곳이야. 그런 곳은 못 봤다고 짧게 말하고, 갈 수 있는 다른 곳을 권해. action 은 none 으로.)";

    /** 대답 한 번에 남기는 문장 수 (짧은 조각은 앞뒤 문장에 붙여 센다) */
    static final int MAX_SENTENCES = 2;
    /** 같이 가자 · 따라와 같은 부탁 (이게 없으면 follow · go_to 를 하지 않는다) */
    static final Pattern MOVE_ASK = Pattern.compile("가자|갈래|갈까|가\\s?볼|가\\s?보|가\\s?봐|가고\\s?싶|가요|가실|가\\s?줘|놀러|따라|데려|안내|걷자|구경|앞장");
    /** 같이 간다는 대답 ("내가 앞장설게" · "따라와" · "같이 가자") — 이렇게 말하고 행동을 안 고른 걸 go_to 로 고친다 */
    static final Pattern GO_SPEECH = Pattern.compile("앞장|따라와|따라 와|같이 가|가자|가 보자|가보자|출발|안내할게");

    /**
     * 모델 대답 다듬기. qwen3 8B 가 규칙 · 예시로도 못 고친 버릇을 코드로 막는다 (김싸피 진단 80개 기준):
     * <ul>
     *   <li>인사가 아닌데 "어, 지민이야."로 시작 (7번) → 그 머리를 뗀다</li>
     *   <li>3문장 이상 (44번, 셋째 문장은 대개 엉뚱한 이야기나 되묻기) → 앞 {@value #MAX_SENTENCES}문장만</li>
     *   <li>부탁하지 않았는데 따라가거나 걸어감 (5번, "지루하다" → 경복궁) → none</li>
     *   <li>"네는?" → "너는?"</li>
     * </ul>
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
        String action = said.action(), place = said.place();
        if (("follow".equals(action) || "go_to".equals(action)) && !MOVE_ASK.matcher(message).find()) {
            action = "none";
            place = "";
        }
        if (("none".equals(action) || "wave".equals(action)) && MOVE_ASK.matcher(message).find()
                && placeIn(message) != null && GO_SPEECH.matcher(speech).find()) {
            action = "go_to"; // "남산 갈까?" → "좋아, 내가 앞장설게."라고 하고 행동을 안 고르던 것 (말과 몸이 따로 놀았다)
        }
        if ("go_to".equals(action)) {
            // 플레이어가 말한 곳으로만 간다: "광장시장 가자"에 독립문으로 걸어가던 것 · 말은 흥인지문인데 다른 곳을 고르던 것을 막는다
            String asked = placeIn(message);
            place = asked == null ? "" : asked;
            action = asked == null ? "none" : "go_to";
        }
        return new Said(speech, said.emotion(), action, place, said.memory());
    }

    /**
     * 같이 가기는 두 번에 나눈다: 모델이 go_to 를 고르면 바로 걷지 않고 제안(offer)만 → 화면이 [걸어서 · 내 차 타고 · 다른 얘기]를 보여 주고,
     * 플레이어가 고른 방법(trip)이 오면 그 명소로 go_to(걸어서) · ride(차에 같이 탐)를 한다
     */
    static Said trip(Said said, Trip trip) {
        if (trip != null && trip.place() != null && NpcPersonas.PLACES.containsKey(trip.place())) {
            return new Said(said.speech(), said.emotion(), "ride".equals(trip.mode()) ? "ride" : "go_to", trip.place(), said.memory());
        }
        if ("go_to".equals(said.action())) {
            return new Said(said.speech(), said.emotion(), "offer", said.place(), said.memory());
        }
        return said;
    }

    /** 말에 나온 명소 id (부르는 말이 가장 긴 것부터 — "동대문디자인플라자"가 "동대문"보다 먼저). 없으면 null */
    static String placeIn(String message) {
        String best = null;
        int longest = 0;
        for (var e : NpcPersonas.PLACE_WORDS.entrySet()) {
            for (String word : e.getValue()) {
                if (message.contains(word) && word.length() > longest) {
                    best = e.getKey();
                    longest = word.length();
                }
            }
        }
        return best;
    }

    /**
     * 행동 검사 후 섬에 알린다. go_to 는 정해진 장소만, follow 는 말 건 회원이 지금 섬에 있을 때만.
     * 못 하는 행동은 none 으로 바꾸고 대사는 그대로 둔다.
     */
    ChatReply act(PlayerPrincipal me, String npcCode, String player, Said said) {
        String action = said.action(), place = "", followId = null;
        if (("go_to".equals(action) || "offer".equals(action) || "ride".equals(action)) && NpcPersonas.PLACES.containsKey(said.place())) {
            place = said.place();
        }
        if ("follow".equals(action) || "ride".equals(action)) {
            followId = stage.residentIdOf(me.playerId()); // 차에 같이 타려면 그 주민이 지금 섬에 있어야 한다
        }
        if ((List.of("go_to", "offer", "ride").contains(action) && place.isEmpty())
                || (("follow".equals(action) || "ride".equals(action)) && followId == null)) {
            action = "none";
        }
        // 대답마다 섬에 알린다: 행동은 모든 화면이 같이 하고, 대사는 근처 주민에게 말풍선으로 보인다 (플레이어가 한 말은 보내지 않음)
        long n = seq.incrementAndGet();
        Map<String, Object> msg = new LinkedHashMap<>();
        msg.put("t", "npc");
        msg.put("code", npcCode);
        msg.put("seq", n);
        msg.put("act", action);
        msg.put("place", place);
        msg.put("follow", followId);
        msg.put("by", player);
        msg.put("from", "follow".equals(action) || "ride".equals(action) ? followId : stage.residentIdOf(me.playerId()));
        msg.put("say", said.speech());
        msg.put("emo", said.emotion());
        stage.announce(msg);
        scene.record(npcCode, action, place, clock.instant());
        return new ChatReply(npcCode, said.speech(), said.emotion(), action, place, followId, n, null);
    }

    /** 모델이 내는 것과 같은 모양 · 같은 칸 순서의 대답 JSON (예시 · 지난 대화용) */
    private String replyJson(String emotion, String action, String place, String speech, String memory) {
        Map<String, String> m = new LinkedHashMap<>();
        m.put("emotion", emotion);
        m.put("action", action);
        m.put("place", place);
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

    /** 모델 응답 검사: JSON 객체 · speech 1~160자 · 정해진 감정 · 행동만 (모르는 감정은 neutral, 모르는 행동은 none) */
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
        String emotion = text(node, "emotion"), action = text(node, "action");
        return new Said(speech, EMOTIONS.contains(emotion) ? emotion : "neutral",
                NpcPersonas.ACTIONS.contains(action) ? action : "none", text(node, "place"), text(node, "memory"));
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
