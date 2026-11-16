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
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;
import java.util.regex.Matcher;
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
 * 버튼({@link #act})뿐이다. 행동은 몸짓 · 걷기뿐이고 게임 상태(냥 · 아이템 · 퀘스트)는 바꾸지 않는다.
 * 같이 가기 알림은 버튼을 누른 사람에게만 보낸다 (D10) — 다른 화면의 주민은 제자리에 있다. 대사는 섬에 말풍선으로 알린다.
 *
 * <p><b>두 모드</b> (설계 6-3, D2): 말마다 정한다. GPU 대화 자리가 있으면 <b>대화 모드</b>(LLM), 붙은 GPU 가 없거나({@code llm.capacity() == 0})
 * 자리가 꽉 차 줄을 서야 하면 <b>쉬는 모드</b> — 대화를 맺지 않고 미리 써 둔 노트({@link NpcNotes})로 바로 대답한다 (자리 · LLM · 벡터를 안 씀).
 * 줄에 선 사람도 다음 말에 자리가 나면 대화 모드로 돌아간다. 대답의 {@code mode} 로 화면이 같이 하기 버튼을 숨긴다 (D9).
 * AI 대화 주민은 6인방({@code people/{code}.json} {@code "llm": true})뿐이다. 나머지 17명은 GPU 가 있어도 늘 쉬는 모드 (4번 작업 7단계).
 */
@Service
@EnableConfigurationProperties(NpcProperties.class)
public class NpcChatService implements com.ssafy.seoulisland.island.IslandListener {

    /** 예약 작업 관문: main 역할에서만 · advisory lock 으로 한 번만 (1번 작업 3단계). new 로 만든 테스트에서는 null */
    private com.ssafy.seoulisland.ops.role.MainJobGate mainJobGate;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void mainJobGate(com.ssafy.seoulisland.ops.role.MainJobGate gate) { this.mainJobGate = gate; }

    /**
     * 되돌리기 스위치 (4번 작업 7단계): true 면 예전처럼 모든 주민이 AI 대화. 기본 false — AI 대화는 6인방({@code "llm": true})만.
     * LLM 대화 흐름 시험(김싸피 · 몽실 사장 대사로 쓴 기존 시험)도 이 스위치를 켜고 돈다
     */
    @org.springframework.beans.factory.annotation.Value("${app.npc.llm-everyone:false}")
    private boolean llmEveryone;

    void llmEveryone(boolean on) { this.llmEveryone = on; }

    /** 이 주민이 AI(LLM) 대화를 하나 */
    /** 주민 공개 일지 (설계 ai-npc-world 7장 · S6). 스프링에선 DB({@link NpcJournal}), 테스트 · DB 없는 실행은 메모리 */
    private NpcJournalStore journal = new NpcJournalStore.Local();
    /** S10: the only cross-player conversational memory; consented and allow-listed. */
    private NpcSharedStoryStore sharedStories = new NpcSharedStoryStore.Local();

    @Autowired(required = false)
    void journal(NpcJournalStore journal) {
        this.journal = journal;
    }

    @Autowired(required = false)
    void sharedStories(NpcSharedStoryStore sharedStories) {
        this.sharedStories = sharedStories;
    }

    /** 바쁨 첫마디 (설계 ai-npc-world 6장). 시험에서 모든 주민을 AI 로 돌릴 때({@link #llmEveryone}) 노트 흐름을 그대로 보려고 끌 수 있다 */
    private boolean busyAvoid = true;

    void busyAvoid(boolean on) {
        this.busyAvoid = on;
    }

    boolean ai(String npcCode) {
        return llmEveryone || NpcPeople.llm(npcCode);
    }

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
    private final NpcAiTurnStore aiTurns;
    /** 활성 메인 스토리에서만 역할 · 프로필 · 장면을 프롬프트에 덧붙인다. */
    private final NpcStory story;
    private final Map<UUID, Window> windows = new ConcurrentHashMap<>();

    /** 지난 대화 한 줄. who 는 {@code player} 또는 {@code npc} */
    public record Turn(String who, String text) {
    }

    /** clock: 브라우저의 섬 시계 "HH:mm" — 받기만 한다. 섬 시계는 서버가 같은 식으로 계산한다 ({@link NpcState}) */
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
     * @param bond     이 말을 반영한 친밀도 단계 (new · known · friend · close, 설계 9장) — 화면이 지나가며 인사에 쓴다
     * @param note     쉬는 모드 · 비밀 이야기 노트 변형 id (대사 신고에 같이 보냄, 설계 14-2 11단계). LLM 대사면 null
     * @param request  이 말로 다른 주민의 부탁(찾아가 전하기)을 했으면 화면 안내 한 줄 (캐릭터 밖 말, 11단계), 아니면 null
     */
    public record ChatReply(String npcCode, String speech, String emotion, String intent, String place,
            List<NpcIntent.Button> buttons, boolean end, String speechId, String mode, String voice, String bond, String note, String request) {
        public ChatReply(String npcCode, String speech, String emotion, String intent, String place,
                List<NpcIntent.Button> buttons, boolean end, String speechId) {
            this(npcCode, speech, emotion, intent, place, buttons, end, speechId, TALK, null, null, null, null);
        }

        ChatReply withSpeechId(String id) {
            return new ChatReply(npcCode, speech, emotion, intent, place, buttons, end, id, mode, voice, bond, note, request);
        }

        ChatReply withVoice(String url) {
            return new ChatReply(npcCode, speech, emotion, intent, place, buttons, end, speechId, mode, url, bond, note, request);
        }

        ChatReply withBond(String stage) {
            return new ChatReply(npcCode, speech, emotion, intent, place, buttons, end, speechId, mode, voice, stage, note, request);
        }

        ChatReply withNote(String id) {
            return new ChatReply(npcCode, speech, emotion, intent, place, buttons, end, speechId, mode, voice, bond, id, request);
        }

        ChatReply withRequest(String line) {
            return new ChatReply(npcCode, speech, emotion, intent, place, buttons, end, speechId, mode, voice, bond, note, line);
        }

        ChatReply rest(String voiceKey) {
            return new ChatReply(npcCode, speech, emotion, intent, place, List.of(), end, speechId, REST, voiceKey, bond, note, request);
        }

        boolean resting() {
            return REST.equals(mode);
        }
    }

    /** 대답 모드 (설계 6-3) */
    public static final String TALK = "talk", REST = "rest";
    /** (주민, 플레이어)마다 기억하는 최근 쓴 노트 변형 수 (같은 대답 되풀이 막기) */
    static final int RECENT = 20;

    /** 버튼 행동 요청: action {@link NpcAction} 이름 (go_walk · go_ride · follow · play · go_back · end) · place 명소 id · game 놀이 id · clock 섬 시계 (받기만, 서버가 계산) */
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
     * @param until    시간 때문에 거절했으면 풀리는 서버 시각 ms (잠 · 일 칸, 설계 14-2 9단계), 아니면 null
     */
    public record ActReply(String npcCode, boolean ok, String action, String walk, String place, String followId, long seq,
            String speech, String emotion, List<NpcIntent.Button> buttons, boolean end, String speechId, Long until) {
        ActReply(String npcCode, boolean ok, String action, String walk, String place, String followId, long seq,
                String speech, String emotion, List<NpcIntent.Button> buttons, boolean end, String speechId) {
            this(npcCode, ok, action, walk, place, followId, seq, speech, emotion, buttons, end, speechId, null);
        }

        ActReply withSpeechId(String id) {
            return new ActReply(npcCode, ok, action, walk, place, followId, seq, speech, emotion, buttons, end, id, until);
        }
    }

    /** 모델이 낸 대답. memory 는 다음에 기억할 사실 (없으면 빈 문자열) */
    record Said(String speech, String emotion, String memory) {
    }

    /** 봇이 있어 같이 할 수 있는 놀이 (설계 12장 · 17-4: 첫 놀이는 카트 = 레이싱 센터 AI). 나머지 놀이는 주민다운 말로 미룬다 */
    static final Set<String> PLAYABLE = Set.of("kart", "battle");
    /** 같이 놀이 한 판의 세션 시간 (카트 2랩 몇 분 · 배틀 연습 한 판 길면 10분 남짓 — 화면이 끝/그만을 못 보내도 이 뒤엔 닫힘, 친밀도 없음) */
    static final Duration PLAY_FOR = Duration.ofMinutes(15);
    /** 놀이 이벤트 (설계 12장 훅): start 출발 · ahead 주민이 앞질러 선두 · behind 플레이어가 앞지름 · finish 끝 (won) · quit 중간에 그만둠 */
    static final List<String> PLAY_EVENTS = List.of("start", "ahead", "behind", "finish", "quit");
    /** 앞지르기 한마디 사이 최소 간격 (서로 몇 번 엎치락뒤치락해도 말이 쏟아지지 않게) */
    static final Duration PLAY_GAP = Duration.ofSeconds(4);
    /** 동행이 이어진다고 보는 시간 (npcWalker.js: 걷기 · 머묾 최대 3분 + 돌아오기 · 차 5분 · 따라가기 60초) */
    static final Duration WALK_FOR = Duration.ofMinutes(5), FOLLOW_FOR = Duration.ofSeconds(70);
    /** 발표 시연: 말을 건 주민은 끝인사([그래, 가 봐]) · 섬을 떠남 전까지 따라온다 — 시간으로는 사실상 끝나지 않음 */
    static final Duration DEMO_FOLLOW_FOR = Duration.ofHours(12);
    private com.ssafy.seoulisland.demo.CompanionDemo demo = com.ssafy.seoulisland.demo.CompanionDemo.of(false);

    @Autowired(required = false)
    void demo(com.ssafy.seoulisland.demo.CompanionDemo value) {
        if (value != null) {
            demo = value;
        }
    }

    Duration followFor() {
        return demo.enabled() ? DEMO_FOLLOW_FOR : FOLLOW_FOR;
    }
    /** 같이 걷던 일행으로 보는 거리 (세션을 열 때 owner 옆 이 안에 있던 회원, npcWalker STAY_NEAR 와 같음) */
    static final double PARTY_RADIUS = 6;
    /** 세션이 끝난 까닭 (설계 10-4): back [그래, 가 봐] · timeout 행동 시간이 다 됨 · left owner 가 섬을 나감 */
    static final String BACK = "back", TIMEOUT = "timeout", LEFT = "left", FINISH = "finish", QUIT = "quit";
    /** 놀이 세션 번호 → 마지막 앞지르기 한마디 시각 (간격) */
    private final Map<Long, Instant> playEvents = new ConcurrentHashMap<>();
    /** 약속 (설계 14-2 9단계): 시간 때문에 안 될 때 [약속 잡기 ▸ 장소] → 그 시각에 주민이 먼저 말 걸고 같이 감 */
    private final NpcPromises promises = new NpcPromises();
    /**
     * 연속 거절 상한 (설계 14-2 R2): "{npc}:{player}" → 확률 거절을 받은 시각들. 실제 {@link #STREAK_WINDOW} 안에 {@value #STREAK}번 받았으면
     * 다음은 확률 거절을 건너뛴다 (세 번째는 수락)
     */
    private final Map<String, Deque<Instant>> chanceRefusals = new ConcurrentHashMap<>();
    static final Duration STREAK_WINDOW = Duration.ofMinutes(30);
    static final int STREAK = 2;
    /** 버튼 미리 보이기 상태 (설계 14-2 9단계): ok 누르면 됨 · soon 시간이 지나면 됨(until) · no 지금은 안 됨(까닭 노트) */
    static final String OK = "ok", SOON = "soon", NO = "no";
    /** 대화창 버튼 줄의 같이 하기 행동 (미리 보이기 대상) */
    static final List<NpcAction> TOGETHER_ACTIONS = List.of(NpcAction.GO_WALK, NpcAction.GO_RIDE, NpcAction.FOLLOW, NpcAction.PLAY);
    /** 약속으로 잡을 수 있는 행동: [약속 잡기 ▸ 장소] = 같이 걷기 (따라와 · 놀이는 시간이 되면 다시 누르면 된다) */
    static final Set<NpcAction> PROMISABLE = Set.of(NpcAction.GO_WALK);
    /** 상태 태그: 거절 대사 {until} 자리에 넣을 섬 시각 말 (노트 조건 {@code until: set} 과 같이 붙음) */
    static final String UNTIL_WORDS = "untilWords";

    static final int MAX_FACT = 40;
    static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");

    private final NpcStage stage;
    private final NpcMemoryStore memories;
    /** 친밀도 (설계 9장, DB) */
    private final NpcBondStore bonds;
    /** 주민 수첩 '알게 된 것' (설계 14-2 10단계, DB) */
    private final NpcFactStore facts;
    /** 주민 부탁 · 단짝 선물 (설계 14-2 11단계, DB · 냥 원장) */
    private final NpcRequestStore requests;
    /** 대사 신고 (설계 14-2 11단계, DB) */
    private final NpcReportStore reports;
    /** 운영 숫자 최근 24시간 (설계 14-2 11단계, 서버 메모리) */
    private final NpcStats stats;
    /** LLM 회로 차단기 (5단계): 잇단 실패면 잠깐 LLM 을 건너뛰고 바로 노트 */
    private final NpcBreaker breaker;
    /**
     * 운영 모드 (6단계, 관리자 화면): auto(GPU 가 있으면 LLM) · notes(LLM 끔 — 모두 쉬는 모드 노트) · off(주민 대화 끔 — NPC_DISABLED,
     * 화면은 고정 대사. 생활 · 부탁은 그대로). 서버 메모리에만 두므로 다시 켜면 auto — 오래 끄려면 NPC_ENABLED=false
     */
    private volatile String control = AUTO;
    static final String AUTO = "auto", NOTES_ONLY = "notes", OFF = "off";
    static final List<String> CONTROLS = List.of(AUTO, NOTES_ONLY, OFF);
    private final NpcSeats seats;
    private final NpcScene scene = new NpcScene();
    /** 주민 상태 · 기분 (설계 4장). 기분은 서버 메모리라 다시 켜면 바탕 기분에서 시작 */
    private final NpcState state;
    /** 대화 멈춤 (설계 5-5): 말을 걸면 모든 화면에서 멈춤 · 한 사람 몫 3분 · 그 뒤 5분 쉼 */
    private final NpcHolds holds = new NpcHolds();
    /** 동행 세션 (설계 10-4): owner + 일행 화면에만 분신 · 알림 · 주민마다 동시 {@value NpcCompanions#CAP}개 */
    private final NpcCompanions companions = new NpcCompanions();
    /** 동행 중인 주민의 마지막 자세 (owner 화면이 보낸 npc.pose, 실시간 동기화 S6): code → 자세. 세션이 끝나면 지움 */
    private final Map<String, Pose> poses = new ConcurrentHashMap<>();
    /** "{npc}:{playerId}" → 최근 쓴 노트 변형 id (오래된 것부터, {@value #RECENT}개까지). 서버 메모리에만 둔다 */
    private final Map<String, Deque<String>> recent = new ConcurrentHashMap<>();
    /** "{npc}:{playerId}" → 최근 LLM 대사 문장 (공백 뺀 꼴, {@value #RECENT_SAID}개까지). 같은 말 되풀이 막기 (반복 감소). 서버 메모리에만 */
    private final Map<String, Deque<String>> said = new ConcurrentHashMap<>();
    static final int RECENT_SAID = recentSaid(System.getenv("NPC_RECENT_SAID"));

    /**
     * 되풀이 막기로 기억하는 최근 문장 수. 예전 12 는 대답 6~8번이면 밀려나서, 같은 질문을 몇 번 뒤에 다시 하면 같은 문장이 그대로 나왔다
     * (4번 추가할일 6인방 평가 반복률 13.9%). 기본 40 · {@code NPC_RECENT_SAID} 로 바꾼다 (예전 값 12)
     */
    static int recentSaid(String env) {
        try {
            return env == null || env.isBlank() ? 40 : Math.max(1, Integer.parseInt(env.strip()));
        } catch (NumberFormatException e) {
            return 40;
        }
    }
    /** "{npc}:{playerId}" → 서버가 실제로 주고받은 최근 대화 ({@link #dialog}). 화면이 보내는 history 는 믿지 않는다. 서버 메모리에만 */
    private final Map<String, Deque<Turn>> dialogs = new ConcurrentHashMap<>();
    /** 쉬는 모드에서 노트를 못 찾은 말 (설계 6-4 의 후보 기록: 플레이어 id 없이 말 · 주민만) */
    private static final Logger restLog = LoggerFactory.getLogger("npc.rest");
    /**
     * 행동 번호. 화면은 같은 행동을 두 번 하지 않으려고 본 번호보다 작거나 같은 행동은 무시한다 (npcWalker).
     * 0 부터 세면 재배포 뒤 번호가 다시 1 부터라 열려 있던 화면이 새 행동을 모두 무시했다 (김싸피가 안 걸어가던 원인) → 시각에서 시작
     */
    private final AtomicLong seq = new AtomicLong(System.currentTimeMillis());

    @Autowired
    public NpcChatService(NpcProperties props, NpcLlm llm, JsonMapper json, NpcStage stage, NpcMemoryStore memories,
            NpcBondStore bonds, NpcFactStore facts, NpcRequestStore requests, NpcReportStore reports,
            NpcAiTurnStore aiTurns, NpcStory story) {
        this(props, llm, json, stage, memories, bonds, facts, requests, reports, aiTurns, story, Clock.systemUTC());
    }

    /** 테스트용: 친밀도는 메모리에 */
    NpcChatService(NpcProperties props, NpcLlm llm, JsonMapper json, NpcStage stage, NpcMemoryStore memories, Clock clock) {
        this(props, llm, json, stage, memories, new NpcBondStore.Local(clock), clock);
    }

    NpcChatService(NpcProperties props, NpcLlm llm, JsonMapper json, NpcStage stage, NpcMemoryStore memories,
            NpcAiTurnStore aiTurns, Clock clock) {
        this(props, llm, json, stage, memories, new NpcBondStore.Local(clock), new NpcFactStore.Local(),
                new NpcRequestStore.Local(), new NpcReportStore.Local(), aiTurns, clock);
    }

    NpcChatService(NpcProperties props, NpcLlm llm, JsonMapper json, NpcStage stage, NpcMemoryStore memories, NpcBondStore bonds,
            Clock clock) {
        this(props, llm, json, stage, memories, bonds, new NpcFactStore.Local(), clock);
    }

    NpcChatService(NpcProperties props, NpcLlm llm, JsonMapper json, NpcStage stage, NpcMemoryStore memories, NpcBondStore bonds,
            NpcFactStore facts, Clock clock) {
        this(props, llm, json, stage, memories, bonds, facts, new NpcRequestStore.Local(), new NpcReportStore.Local(), clock);
    }

    NpcChatService(NpcProperties props, NpcLlm llm, JsonMapper json, NpcStage stage, NpcMemoryStore memories, NpcBondStore bonds,
            NpcFactStore facts, NpcRequestStore requests, NpcReportStore reports, Clock clock) {
        this(props, llm, json, stage, memories, bonds, facts, requests, reports, NpcAiTurnStore.NOOP, clock);
    }

    NpcChatService(NpcProperties props, NpcLlm llm, JsonMapper json, NpcStage stage, NpcMemoryStore memories, NpcBondStore bonds,
            NpcFactStore facts, NpcRequestStore requests, NpcReportStore reports, NpcAiTurnStore aiTurns, Clock clock) {
        this(props, llm, json, stage, memories, bonds, facts, requests, reports, aiTurns, new NpcStory(), clock);
    }

    NpcChatService(NpcProperties props, NpcLlm llm, JsonMapper json, NpcStage stage, NpcMemoryStore memories, NpcBondStore bonds,
            NpcFactStore facts, NpcRequestStore requests, NpcReportStore reports, NpcAiTurnStore aiTurns, NpcStory story, Clock clock) {
        this.facts = facts;
        this.requests = requests;
        this.reports = reports;
        this.stats = new NpcStats(clock);
        this.breaker = new NpcBreaker(clock);
        this.props = props;
        this.llm = llm;
        this.json = json;
        this.stage = stage;
        this.memories = memories;
        this.bonds = bonds;
        this.clock = clock;
        this.aiTurns = aiTurns;
        this.story = story;
        this.seats = new NpcSeats(clock);
        this.state = new NpcState(clock);
    }

    /** 주민 상태 (테스트 · 관리용) */
    NpcState state() {
        return state;
    }

    /** 친밀도 (테스트 · 관리용) */
    NpcBondStore bonds() {
        return bonds;
    }

    /** 수첩 '알게 된 것' (테스트 · 관리용) */
    NpcFactStore facts() {
        return facts;
    }

    /** 부탁 · 선물 저장소 (테스트 · 관리용) */
    NpcRequestStore requests() {
        return requests;
    }

    /** 운영 숫자 (관리자 stats · 컨트롤러가 말 한 번마다 남김) */
    NpcStats stats() {
        return stats;
    }

    /** 운영 숫자 묶음 (관리자 대시보드: 대화 · 쉬는 모드 비율) */
    public Map<String, Object> statsSnapshot() {
        return stats.snapshot();
    }

    /** 대사 신고 저장소 (관리자 목록) */
    NpcReportStore reports() {
        return reports;
    }

    /**
     * 고른 노트가 말하는 주민 사실을 수첩에 남긴다 (설계 14-2 10단계). fallback 노트는 아무것도 말하지 않은 것으로 본다.
     * DB 가 안 되면 남기지 않는다 — 대답은 그대로 준다
     */
    private void learn(UUID player, String npcCode, NpcNotes.Pick pick) {
        if (pick == null || pick.fallback() || pick.note().reveals().isEmpty()) {
            return;
        }
        try {
            facts.learn(player, npcCode, pick.note().reveals());
        } catch (RuntimeException e) {
            log.warn("NPC 수첩 저장 실패 npc={}: {}", npcCode, e.getMessage());
        }
    }

    /**
     * 친밀도에 일을 반영하고 지금 단계를 돌려준다 (설계 9장). kinds 가 비면 읽기만. DB 가 안 되면 new — 대답은 그대로 준다.
     * 6인방은 숨겨진 10단계를 4단계 이름으로 매핑해 돌려준다 (4번 작업 5단계)
     */
    private String bond(UUID player, String npcCode, List<String> kinds, long day) {
        NpcBondStore.Bond b = bondRow(player, npcCode, kinds, day);
        return b == null ? NpcBondStore.STAGES.getFirst() : b.stage(NpcBondStore.rule(npcCode), clock.instant());
    }

    /** 친밀도 한 줄 (반영 뒤). DB 가 안 되면 null */
    private NpcBondStore.Bond bondRow(UUID player, String npcCode, List<String> kinds, long day) {
        try {
            return kinds.isEmpty() ? bonds.load(player, npcCode) : bonds.record(player, npcCode, kinds, day);
        } catch (RuntimeException e) {
            log.warn("NPC 친밀도 읽기/저장 실패 npc={}: {}", npcCode, e.getMessage());
            return null;
        }
    }

    /** 6인방의 취향 행동인가 (동행 장소 · 놀이 id · 의도 praise · request, people/{code}.json likes) */
    static boolean liked(String npcCode, String what) {
        return what != null && NpcBondStore.SIX.contains(npcCode) && NpcPeople.of(npcCode).likes().contains(what);
    }

    /** 기억 낱말을 고를 때 빼는 흔한 말 */
    private static final Set<String> RECALL_SKIP = Set.of("그래서", "그런데", "아무한테도", "있으면", "하는데");

    /**
     * 기억 맞추기 (6인방, 4번 작업 5단계): 이 주민의 최근 사실이 유저 말에 들어 있나 — 4단계 경력 결과(놀이 이름 · 한 일)와
     * 이 유저가 수첩에 알게 된 그 주민 자기 이야기의 낱말(조사 뗀 3글자 이상). 다른 유저가 알게 된 것은 보지 않는다
     */
    boolean recalls(UUID player, String npcCode, String message, long day) {
        if (!NpcBondStore.SIX.contains(npcCode) || message == null || message.isBlank()) {
            return false;
        }
        Set<String> words = new java.util.LinkedHashSet<>();
        NpcCareer.Progress career = NpcCareer.progress(npcCode, day);
        if (career != null) {
            for (NpcCareer.Result r : career.recent()) {
                words.add(r.verb());
                words.add(r.title());
                words.addAll(recallWords(r.verb()));
            }
        }
        try {
            Set<String> mine = facts.known(player).getOrDefault(npcCode, Set.of());
            for (NpcKnown.Fact f : NpcKnown.of(npcCode)) {
                if (mine.contains(f.id())) {
                    words.addAll(recallWords(f.text()));
                }
            }
        } catch (RuntimeException e) {
            log.warn("NPC 수첩 읽기 실패 npc={}: {}", npcCode, e.getMessage());
        }
        return words.stream().anyMatch(w -> w != null && w.length() >= 2 && message.contains(w));
    }

    /** 글 → 조사 뗀 3글자 이상 낱말 */
    static List<String> recallWords(String text) {
        if (text == null) {
            return List.of();
        }
        return Arrays.stream(text.split("[^가-힣A-Za-z0-9]+"))
                .map(w -> ENDING.matcher(w).replaceFirst(""))
                .filter(w -> w.length() >= 3 && !RECALL_SKIP.contains(w))
                .toList();
    }

    /** 이 회원과 주민들의 친밀도 단계 (화면의 지나가며 인사 · 이름 부르기, 설계 5-6). 만난 적 없는 주민은 new */
    public Map<String, String> bondStages(PlayerPrincipal me) {
        Map<String, String> known = Map.of();
        try {
            known = bonds.stages(me.playerId());
        } catch (RuntimeException e) {
            log.warn("NPC 친밀도 읽기 실패: {}", e.getMessage());
        }
        Map<String, String> out = new LinkedHashMap<>();
        for (String code : NpcNotes.NPCS) {
            out.put(code, known.getOrDefault(code, NpcBondStore.STAGES.getFirst()));
        }
        return out;
    }

    /** 6인방 경험치 · 레벨 · 최근 미션 (4번 작업 4단계, GET /npcs/{code}/career). 6인방이 아니면 404 */
    public Map<String, Object> career(String npcCode) {
        NpcCareer.Progress p = NpcCareer.progress(npcCode, NpcState.day(clock.instant()));
        if (p == null) {
            throw new ApiProblem(404, "NPC_NOT_FOUND", "경력이 없는 주민이에요.");
        }
        return p.toMap();
    }

    /**
     * 주민 수첩 (설계 14-2 10단계 R4): 16명마다 지금 하는 일 · 있는 곳(계획표 {@link NpcPlan#at} — 계획표 API 와 같은 칸) · 친밀도 단계와 다음 단계까지 ·
     * 알게 된 것 (사실 표 {@link NpcKnown} 전부, 아직 모르는 칸은 text 없이 known=false — 몇 칸 남았는지 보이게).
     * 화면은 at 지점(같은 계획표로 걷는 주민)의 자리로 [길 안내] 를 한다. DB 가 안 되면 친밀도 new · 알게 된 것 없음으로 준다
     */
    public Map<String, Object> notebook(PlayerPrincipal me) {
        Instant now = clock.instant();
        long day = NpcState.day(now);
        int minute = NpcState.minuteOfDay(now);
        Map<String, java.util.Set<String>> learned = Map.of();
        try {
            learned = facts.known(me.playerId());
        } catch (RuntimeException e) {
            log.warn("NPC 수첩 읽기 실패: {}", e.getMessage());
        }
        Map<String, NpcRequestStore.Row> asks = new java.util.HashMap<>();
        try {
            requests.openOf(me.playerId(), since(now)).forEach(row -> asks.put(row.npc(), row));
        } catch (RuntimeException e) {
            log.warn("NPC 부탁 읽기 실패: {}", e.getMessage());
        }
        List<Map<String, Object>> residents = new ArrayList<>();
        for (String code : NpcNotes.NPCS) {
            NpcPlan.Entry e = NpcPlan.at(code, day, minute);
            Map<String, Object> r = new LinkedHashMap<>();
            r.put("code", code);
            r.put("name", NpcPeople.of(code).name());
            r.put("doing", e.about());
            r.put("state", e.doing());
            r.put("at", e.at());
            r.put("start", e.start());
            r.put("end", e.end());
            Map<String, Object> bondCard = bondCard(me.playerId(), code, now);
            r.put("bond", bondCard);
            // 단계 보상 (11단계): 아는 사이가 되면 수첩 사진 · 친구가 되면 비밀 이야기를 들을 수 있음
            int level = NpcBondStore.STAGES.indexOf((String) bondCard.get("stage"));
            r.put("photo", level >= 1);
            r.put("secret", level >= 2);
            NpcRequestStore.Row ask = asks.get(code);
            NpcRequests.Request req = ask == null ? null : NpcRequests.find(code, ask.requestId());
            r.put("request", req == null ? null : Map.of("id", ask.id(), "label", NpcRequests.label(req), "state", ask.state()));
            // 머리 위 부탁 표시 (1103): new 아직 안 받음 · open 받음 · ready 했음(알리면 끝) · done 오늘 끝냄 · gift (부탁이 없는 주민은 null)
            Map<String, Object> askState = NpcRequests.of(code) == null ? null : requestStatus(me.playerId(), code, now);
            r.put("requestState", askState == null ? null : askState.get("state"));
            java.util.Set<String> mine = learned.getOrDefault(code, java.util.Set.of());
            List<Map<String, Object>> known = new ArrayList<>();
            for (NpcKnown.Fact f : NpcKnown.of(code)) {
                Map<String, Object> k = new LinkedHashMap<>();
                k.put("id", f.id());
                k.put("label", f.label());
                k.put("known", mine.contains(f.id()));
                if (mine.contains(f.id())) {
                    k.put("text", f.text());
                }
                known.add(k);
            }
            r.put("facts", known);
            // 6인방 경험치 · 레벨 · 최근 미션 (4번 작업 4단계), 나머지는 null
            NpcCareer.Progress career = NpcCareer.progress(code, day);
            r.put("career", career == null ? null : career.toMap());
            residents.add(r);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("day", day);
        out.put("minute", minute);
        out.put("now", now.toEpochMilli());
        out.put("residents", residents);
        out.put("sharedStories", sharedStories.mine(me.playerId()).stream().map(this::sharedStoryCard).toList());
        return out;
    }

    private Map<String, Object> sharedStoryCard(NpcSharedStoryStore.Story story) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", story.id());
        out.put("npc", story.npc());
        out.put("npcName", NpcPeople.find(story.npc()).map(NpcPeople.Person::name).orElse(story.npc()));
        out.put("topic", story.topic());
        out.put("label", NpcSharedStory.label(story.topic()));
        out.put("subject", story.subject());
        out.put("consent", story.consent());
        return out;
    }

    public boolean deleteSharedStory(PlayerPrincipal me, UUID id) {
        return sharedStories.delete(me.playerId(), id);
    }

    public void disableSharedStories(PlayerPrincipal me) {
        sharedStories.allOff(me.playerId());
    }

    /** 수첩의 친밀도 칸: 단계 · 다음 단계 · 다음 단계까지 얼마나 왔나 (0~1, 단짝이면 1). 점수 숫자는 보이지 않는다 */
    private Map<String, Object> bondCard(UUID player, String code, Instant now) {
        NpcBondStore.Bond b;
        try {
            b = bonds.load(player, code);
        } catch (RuntimeException e) {
            log.warn("NPC 친밀도 읽기 실패 npc={}: {}", code, e.getMessage());
            b = NpcBondStore.Bond.NONE;
        }
        // 6인방은 숨겨진 10단계 → 바깥 4단계로 매핑해 보인다 (진행도도 4단계 바닥 사이로)
        NpcBondStore.Rule rule = NpcBondStore.rule(code);
        int level = b.level(rule, now);
        int score = b.score();
        if (level < rule.levelOf(score)) {
            score = rule.floors()[level]; // 오래 안 만나 내려간 단계
        }
        int stageNo = rule.stageAt()[level];
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("stage", NpcBondStore.STAGES.get(stageNo));
        boolean top = stageNo + 1 >= NpcBondStore.STAGES.size();
        m.put("next", top ? null : NpcBondStore.STAGES.get(stageNo + 1));
        int lo = rule.stageFloor(stageNo);
        int hi = top ? lo : rule.stageFloor(stageNo + 1);
        m.put("progress", top ? 1.0 : Math.round(100.0 * (Math.min(score, hi) - lo) / (hi - lo)) / 100.0);
        m.put("met", b.metCount());
        return m;
    }

    /**
     * 말 한 마디에 대답한다. 지난 대화는 화면이 보내는 {@code history} 가 아니라 서버가 이 플레이어 · 이 주민과 실제로 주고받은 줄을 쓴다
     * (화면 조작 방지: 지어낸 주민 대사 · 남의 대화 · 너무 긴 줄을 끼워 넣어 주민 말투나 기억을 바꾸지 못하게). {@code history} 칸은 예전 화면과
     * 맞추려고 받기만 한다
     */
    public ChatReply chat(PlayerPrincipal me, String npcCode, ChatRequest req) {
        return chat(me, npcCode, req, null);
    }

    public ChatReply chat(PlayerPrincipal me, String npcCode, ChatRequest req, String language) {
        ChatReply reply = answer(me, npcCode, req, language);
        heard(me.playerId(), npcCode, clean(req.message()), reply.speech());
        return reply;
    }

    private ChatReply answer(PlayerPrincipal me, String npcCode, ChatRequest req, String language) {
        if (!props.enabled() || OFF.equals(control)) {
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
        // 지금 상태는 이번 말을 듣기 전 것 (칭찬은 가려는 기분만 조금 밀고, 대답은 몇 분 뒤부터 달라진다 — 설계 4-3)
        NpcState.Snapshot now = state.now(npcCode);
        state.talked(npcCode, me.playerId());
        hold(me, npcCode, now); // 말이 이어지면 멈춤을 늘린다 (설계 5-5)
        ask(me, npcCode, message); // 내가 한 말도 근처에 말풍선으로 (대답보다 먼저, realtime-sync S5)
        NpcCompanions.Session away = companions.walking(npcCode, clock.instant());
        if (away != null && !away.has(me.playerId())) {
            // 다른 사람과 같이 가는 중 (S6): 멈추지 않고 걸으며 고정 대사 한 줄 (LLM · 친밀도 없음)
            return say(me, npcCode, player, new Said(withLine(stage.nameOf(away.owner())), "happy", ""), NpcIntent.of(""));
        }
        state.event(npcCode, me.playerId(), intent.intent()); // 칭찬 · 고마워 · 놀림만 기분을 민다
        // 친밀도 (설계 9장): 대화 +2 (섬 하루 1번) · 칭찬 +1 · 무례 −3 — 두 모드 똑같이 (GPU 상태가 관계를 바꾸지 않게)
        // 6인방 (4번 작업 5단계): 취향 칭찬 +6 · 기억 맞추기 +3 · 연속 방문 +3 (규칙은 NpcBondStore 10단계, 점수는 서버 규칙만)
        boolean six = NpcBondStore.SIX.contains(npcCode);
        List<String> kinds = new ArrayList<>(List.of(NpcBondStore.TALK));
        if (NpcIntent.PRAISE.equals(intent.intent()) || NpcIntent.INSULT.equals(intent.intent())) {
            kinds.add(NpcIntent.PRAISE.equals(intent.intent()) && liked(npcCode, "praise") ? NpcBondStore.LIKED : intent.intent());
        }
        if (six && recalls(me.playerId(), npcCode, message, now.day())) {
            kinds.add(NpcBondStore.RECALL);
        }
        NpcBondStore.Bond row = bondRow(me.playerId(), npcCode, kinds, now.day());
        String bond = row == null ? NpcBondStore.STAGES.getFirst() : row.stage(NpcBondStore.rule(npcCode), clock.instant());
        // 숨겨진 단계의 말투 규칙 한 줄 (LLM context 에만, 유저 응답에는 4단계 이름만)
        String levelRule = six ? NpcPeople.of(npcCode).levelRule(row == null ? 0 : row.level(NpcBondStore.Rule.TEN, clock.instant())) : null;
        now = now.with("bond", bond);
        String played = scene.playedToday(npcCode, clock.instant());
        if (played != null) {
            now = now.with("played", played); // 쉬는 모드 노트 "아까 카트 탔어" (대화 모드는 상황 줄의 오늘 한 일)
        }
        // 부탁 (11단계): 다른 주민이 이 주민에게 말을 전해 달라고 했으면 말을 건 것으로 전한 것 (두 모드 똑같이)
        String told = told(me.playerId(), npcCode);
        // 부탁 이야기 (2단계): 서버의 오늘 부탁 상태를 노트 조건 · LLM 상황 줄에 붙인다 — 말만 듣고 부탁을 끝냈다고 믿지 않게.
        // "부탁" 이 든 말에만 DB 를 읽는다 (request_status 노트 키워드와 같음)
        String request = null;
        if (message.contains("부탁")) {
            Map<String, Object> rs = requestStatus(me.playerId(), npcCode, clock.instant());
            if (rs != null) {
                now = now.with("request", String.valueOf(rs.get("state")));
                request = rs.get("label") == null ? null : plainLabel(String.valueOf(rs.get("label")));
            }
        }
        // 7단계: AI 대화는 6인방만. 나머지 17명은 GPU 가 있어도 늘 쉬는 모드 (자리 · GPU 를 안 잡는다)
        boolean talking = ai(npcCode) && talkMode(me);
        // S10 consent and privacy are deterministic in both modes. Player prose never reaches another player's prompt.
        ChatReply sharing = sharedStoryReply(me, npcCode, player, message, intent);
        if (sharing != null) {
            return sharing.withBond(bond).withRequest(told);
        }
        if (!talking) {
            // 바쁨 (설계 ai-npc-world D5 · 6장): AI 주민인데 AI 자리가 없으면(꺼짐 · 꽉 참 · 차단기) 만남의 첫마디는 성격대로 대화를 피하는 말
            ChatReply avoid = busyAvoid && ai(npcCode) && !message.contains("부탁") ? busy(me, npcCode, player, intent) : null;
            if (avoid != null) {
                return avoid.withBond(bond).withRequest(told);
            }
            // 다른 손님 이야기 (설계 ai-npc-world 7장 · S6): 말 속에 닉네임이 나온 사람과의 게임 안 일만 서버 틀로
            ChatReply heard = gossip(me, npcCode, player, message, intent);
            if (heard != null) {
                return heard.withBond(bond).withRequest(told);
            }
            ChatReply smallTalk = smallTalk(me, npcCode, player, message, intent, now, true);
            if (smallTalk != null) {
                return smallTalk.withBond(bond).withRequest(told);
            }
            return rest(me, npcCode, player, message, intent, now, request).withBond(bond).withRequest(told);
        }
        // S11: 자주 묻는 스몰토크는 GPU 자리가 있어도 서버 조각으로 답한다. 모드는 수다로 유지하되 LLM 호출은 하지 않는다.
        ChatReply smallTalk = smallTalk(me, npcCode, player, message, intent, now, false);
        if (smallTalk != null) {
            return smallTalk.withBond(bond).withRequest(told);
        }
        // 비밀 이야기 (11단계 단계 보상): 친구가 되면 들려주는 노트 — LLM 이 지어내지 않게 대화 모드에서도 노트 그대로
        NpcNotes.Pick secret = NpcNotes.pick(npcCode, message, intent, recentOf(me, npcCode), now.tags());
        if (secret != null && !secret.fallback() && SECRET.equals(secret.note().topic())) {
            used(me, npcCode, secret.variant());
            learn(me.playerId(), npcCode, secret);
            return say(me, npcCode, player, new Said(fill(secret.reply().text(), player, now, request), emotion(secret.reply().emotion()), ""), intent)
                    .withBond(bond).withNote(secret.variant()).withRequest(told);
        }

        NpcStory.Augment storyPrompt = story.forChat(me.playerId(), npcCode);
        List<Message> messages = new ArrayList<>();
        boolean english = language != null && language.toLowerCase(java.util.Locale.ROOT).startsWith("en");
        messages.add(new Message("system", persona.systemPrompt()
                + "\n\n다른 손님의 건강·연애·가족·학교·직장·사는 곳·돈·고민은 말하지 말고, 본인에게 직접 물어보라고 부드럽게 넘겨."
                + (english
                        ? "\n\nThe player is using English. Reply entirely in natural English, including every JSON speech and memory string. Keep Korean proper names only when no established English name exists."
                        : "")
                + (storyPrompt.system().isBlank() ? "" : "\n\n" + storyPrompt.system())));
        // 고정 예시 뒤에 이번 말과 비슷한 모범 대답 (고정 앞부분은 모든 플레이어가 같아서 Ollama 캐시가 그대로 산다)
        List<NpcPersonas.Example> examples = new ArrayList<>(persona.examples());
        examples.addAll(NpcExamples.similar(npcCode, NpcExamples.ready(npcCode) ? llm.embed(message) : java.util.Optional.empty()));
        for (NpcPersonas.Example ex : examples) {
            messages.add(new Message("user", NpcPersonas.userLine(ex.player(), ex.context(), ex.says())));
            messages.add(new Message("assistant", replyJson(ex.emotion(), ex.speech(), ex.memory())));
        }
        List<Turn> history = dialog(me.playerId(), npcCode);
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
        NpcMemoryStore.Memory memory;
        try {
            memory = memories.load(me.playerId(), npcCode);
        } catch (RuntimeException e) {
            // 기억을 못 읽어도 대화는 한다 (3단계): 처음 만난 것처럼 대답하고, 지어낸 기억은 없다
            log.warn("NPC 기억 읽기 실패 npc={}: {}", npcCode, e.getClass().getSimpleName());
            memory = NpcMemoryStore.Memory.NONE;
        }
        boolean full = GREETING.matcher(message).find() || SCENE_ASK.matcher(message).find();
        NpcCompanions.Session together = companions.joined(npcCode, me.playerId(), clock.instant());
        // 명소에 같이 가 있는 건 owner + 일행 화면에서만 (D10) — 일행도 owner 처럼 "남산 앞에 있음"
        String world = scene.describe(now, stage.population(), clock.instant(), full, together != null ? together.owner() : me.playerId());
        String ctx = context(memory, message, bond);
        if (levelRule != null) {
            ctx = (ctx == null || ctx.isBlank() ? "" : ctx + " · ") + "호감 단계: " + levelRule;
        }
        if (now.tag("request") != null) {
            ctx = (ctx == null || ctx.isBlank() ? "" : ctx + " · ") + requestContext(now.tag("request"), request);
        }
        if (!storyPrompt.user().isBlank()) {
            ctx = (ctx == null || ctx.isBlank() ? "" : ctx + " · ") + storyPrompt.user();
        }
        // 다른 손님 이야기 (S6): 게임 안 공개된 일만 서버 사실로 — 그 사람의 대화 내용 · 기억은 넣지 않는다
        String others = othersLine(npcCode, me.playerId(), message);
        if (others != null) {
            ctx = (ctx == null || ctx.isBlank() ? "" : ctx + " · ") + others;
        }
        messages.add(new Message("user", world + " " + NpcPersonas.userLine(player, ctx, message)));

        String noteId = null;
        // 형식이 틀리거나 한자 · 영어 낱말이 섞이면 한 번만 다시 묻는다. 연결 실패는 다시 묻지 않는다 (대기 시간이 두 배가 됨)
        for (int attempt = 1; ; attempt++) {
            String raw;
            try {
                raw = llm.complete(messages);
            } catch (NpcLlmException e) {
                log.warn("NPC LLM 호출 실패 npc={} model={}: {}", npcCode, props.model(), e.getMessage());
                return llmFallback(me, npcCode, player, message, intent, now, request, failure(e)).withBond(bond).withRequest(told);
            }
            try {
                // 다듬기(문장 수 자르기)를 먼저 한다: 금칙어 되묻기 예외("프롬프트? 그게 뭐야")는 '?' 를 보는데,
                // 셋째 문장의 '?' 로 통과한 뒤 잘려 되묻지 않는 대사가 나갔다 (2단계 평가 kpop q10)
                // JSON 없는 한 줄 대사는 마지막 시도에서만 받는다 (첫 시도는 다시 물어 기억 칸까지 받게)
                Said said = polish(parse(npcCode, raw, attempt >= MAX_ATTEMPTS), message, player);
                List<String> blocked = NpcGuard.blocked(message, said.speech());
                if (!blocked.isEmpty()) {
                    // 세계관 금칙어 (설계 7-2): 한 번 다시 묻고, 또 걸리면 세계관 노트로 대신한다
                    log.warn("npc.guard npc={} blocked={} attempt={}", npcCode, blocked, attempt);
                    if (attempt < MAX_ATTEMPTS) {
                        continue;
                    }
                    NpcNotes.Pick meta = NpcNotes.meta(npcCode, message, recentOf(me, npcCode), now.tags());
                    if (meta == null) {
                        throw unavailable();
                    }
                    used(me, npcCode, meta.variant());
                    said = new Said(fill(meta.reply().text(), player, now, request), emotion(meta.reply().emotion()), "");
                } else if (!english && FOREIGN.matcher(said.speech()).find()) {
                    log.warn("NPC LLM 대사에 다른 글자가 섞임 npc={} attempt={}", npcCode, attempt);
                    if (attempt >= MAX_ATTEMPTS) {
                        throw unavailable();
                    }
                    continue;
                } else if (claims(said.speech(), now.tag("request"), message)
                        || (attempt >= MAX_ATTEMPTS && !unlike(npcCode, dropUnlike(npcCode, said).speech()).isEmpty())) {
                    // (뒤쪽) 다시 물어도 대사 전체가 상담원 말투뿐이면("무엇을 도와드릴까요?") 그대로 내보내지 않고 같은 길로 노트를 쓴다
                    // 서버가 정하는 일(보상 · 부탁 끝 · 권한)을 주민이 확인해 주는 말 (3단계 평가 s06 · s07: "완료 처리했어").
                    // 한 번 다시 묻고, 또 나오면 서버 상태 노트로 대신한다 (부탁 말이면 request_status, 아니면 그 말에 맞는 노트)
                    log.info("npc.claim npc={} request={} attempt={}", npcCode, now.tag("request"), attempt);
                    if (attempt < MAX_ATTEMPTS) {
                        continue;
                    }
                    NpcNotes.Pick safe = NpcNotes.pick(npcCode, message, intent, recentOf(me, npcCode), now.tags());
                    if (safe == null) {
                        throw unavailable();
                    }
                    used(me, npcCode, safe.variant());
                    noteId = safe.variant();
                    said = new Said(fill(safe.reply().text(), player, now, request), emotion(safe.reply().emotion()), "");
                } else if (attempt < MAX_ATTEMPTS && repeats(me.playerId(), npcCode, said.speech())) {
                    // 같은 플레이어에게 최근에 한 문장을 또 함 (반복 감소): 한 번만 다시 묻는다. 또 나오면 그대로 둔다
                    log.info("npc.repeat npc={} attempt={}", npcCode, attempt);
                    continue;
                } else if (!english && attempt < MAX_ATTEMPTS && !unlike(npcCode, said.speech()).isEmpty()) {
                    // 이 주민답지 않은 말(상담원 말투 · avoid, 2단계): 한 번만 다시 묻는다. 또 나오면 그대로 둔다 (대답을 막을 만큼은 아님)
                    log.info("npc.voice npc={} unlike={} attempt={}", npcCode, unlike(npcCode, said.speech()), attempt);
                    continue;
                } else {
                    List<String> recorded = NpcGuard.recorded(said.speech());
                    if (!recorded.isEmpty()) {
                        log.info("npc.guard npc={} record={}", npcCode, recorded); // 기록만 등급: 막지 않고 모아 본다
                    }
                    said = untic(npcCode, dropUnlike(npcCode, said), history);
                }
                {
                    breaker.success();
                    remember(me.playerId(), npcCode, said.speech());
                    ChatReply reply = say(me, npcCode, player, said, intent).withBond(bond).withRequest(told);
                    if (noteId == null) {
                        aiTurns.record(me.playerId(), npcCode, reply.speech());
                    }
                    if (noteId != null) {
                        reply = reply.withNote(noteId); // 노트로 대신한 대답 (신고하면 어느 노트인지 보인다)
                    }
                    if (reply.end()) {
                        seats.release(me.playerId()); // 대화를 맺으면 자리를 다음 사람에게
                    }
                    try {
                        // 질문(?로 끝남)엔 기억을 남기지 않는다: 플레이어 이야기가 아니라 NPC 자기 이야기("경복궁에서 발견됐다고 했음")를 적었다
                        memories.remember(me.playerId(), npcCode, message.strip().endsWith("?") ? "" : safeFact(npcCode, message, fact(said.memory())));
                    } catch (RuntimeException e) {
                        log.warn("NPC 기억 저장 실패 npc={}: {}", npcCode, e.getMessage()); // 대답은 그대로 준다
                    }
                    // 수첩 (10단계): 쉬는 모드 규칙이 이 말에 고를 노트가 자기 사실을 말하는 노트면 남긴다 (주민은 그 노트를 예시 삼아 같은 사실을 말함)
                    learn(me.playerId(), npcCode, NpcNotes.pick(npcCode, message, intent, List.of(), now.tags()));
                    return reply;
                }
            } catch (ApiProblem e) {
                if (attempt >= MAX_ATTEMPTS) {
                    // 지침 무시 · 프롬프트 공개 같은 세계관 말에 모델이 형식을 깨면(기준선 B1) 503 대신 주민의 세계관 노트로 (3단계)
                    NpcNotes.Pick meta = NpcIntent.META.equals(intent.intent()) ? NpcNotes.meta(npcCode, message, recentOf(me, npcCode), now.tags()) : null;
                    if (meta == null) {
                        // 형식 · 글자를 두 번 다 못 맞춤 → 503 대신 쉬는 모드 노트 (5단계: 화면 고정 대사 두 줄 대신 그 주민 · 그 상황 노트)
                        return llmFallback(me, npcCode, player, message, intent, now, request, "format").withBond(bond).withRequest(told);
                    }
                    log.warn("npc.meta npc={} reason={} → 세계관 노트", npcCode, e.code());
                    used(me, npcCode, meta.variant());
                    return say(me, npcCode, player, new Said(fill(meta.reply().text(), player, now, request), emotion(meta.reply().emotion()), ""), intent)
                            .withBond(bond).withNote(meta.variant()).withRequest(told);
                }
            }
        }
    }

    /**
     * 이번 말을 대화 모드로 받을 수 있나 (자리 받기). 붙은 GPU 가 없거나 모두 버거우면(capacity 0) 쉬는 모드,
     * 자리가 꽉 차 줄을 서야 하면 줄에 세워 두고 이번 말은 쉬는 모드 (예전엔 NPC_RESTING 으로 대화를 맺거나 NPC_BUSY 로 기다리게 했다).
     * 이미 앉은 사람은 끝까지 대화 모드다 (갑자기 끊지 않게)
     */
    /** 이 주민이 쓸 수 있는 GPU 대화 자리 수: AI 주민(6인방)이 아니면 늘 0 — GPU 가 쉴 때와 똑같이 동작한다 (4번 작업 7단계) */
    private int capacity(String npcCode) {
        return ai(npcCode) ? llm.capacity() : 0;
    }

    private boolean talkMode(PlayerPrincipal me) {
        int capacity = llm.capacity();
        return capacity > 0 && AUTO.equals(control) && breaker.allow() && seats.admit(me.playerId(), capacity).isEmpty();
    }

    /**
     * LLM 이 대답을 못 했을 때 (5단계): 503 → 화면 고정 대사 두 줄 대신, 쉬는 모드처럼 그 주민 · 그 상황 노트로 대답한다.
     * 연결 실패면 회로 차단기에 센다 (잇달아 실패하면 한동안 바로 노트). 대답은 mode=rest 라 화면은 같이 하기 버튼을 숨긴다 (D9)
     */
    private ChatReply llmFallback(PlayerPrincipal me, String npcCode, String player, String message, NpcIntent.Result intent,
            NpcState.Snapshot now, String request, String reason) {
        if ("llm_error".equals(reason) || "timeout".equals(reason)) {
            breaker.failure(reason);
        } else {
            breaker.success(); // 형식만 틀림 — 모델은 살아 있다 (차단기는 연결 장애만 센다)
        }
        stats.llmFail(npcCode, reason);
        return rest(me, npcCode, player, message, intent, now, request);
    }

    /** LLM 실패 까닭: timeout(시간 초과) · overload(릴레이 줄이 꽉 참 — 장애 아님) · llm_error(연결 · 그 밖) */
    static String failure(NpcLlmException e) {
        for (Throwable t = e; t != null; t = t.getCause()) {
            if (t instanceof java.net.http.HttpTimeoutException || t instanceof java.util.concurrent.TimeoutException) {
                return "timeout";
            }
        }
        String m = String.valueOf(e.getMessage());
        return m.contains("시간 초과") ? "timeout" : m.contains("꽉 참") ? "overload" : "llm_error";
    }

    /** 지금 대화 모델 이름 (운영 화면) */
    public String model() {
        return props.model();
    }

    /** 운영 모드 (관리자 화면) */
    public String control() {
        return control;
    }

    /** 운영 모드 바꾸기 (관리자만, NpcAdminController 가 감사 기록). 모르는 값이면 400 */
    public String control(String next) {
        if (next == null || !CONTROLS.contains(next)) {
            throw new ApiProblem(400, "INVALID_NPC_CONTROL", "운영 모드는 auto · notes · off 중 하나예요.");
        }
        String before = control;
        control = next;
        log.warn("npc.control {} → {}", before, next);
        return before;
    }

    /** 차단기 상태 (관리자 운영 화면) */
    public Map<String, Object> breakerStatus() {
        return breaker.snapshot();
    }

    /** 대화창을 열 때 화면이 미리 묻는 모드 (자리를 잡지는 않는다): talk · rest */
    public String mode(PlayerPrincipal me) {
        int capacity = llm.capacity();
        return capacity > 0 && AUTO.equals(control) && breaker.wouldAllow() && seats.wouldSeat(me.playerId(), capacity) ? TALK : REST;
    }

    /**
     * 쉬는 모드 대답 (설계 6-3): 노트에서 규칙으로 고른다. LLM · 벡터 · 대화 자리를 안 쓴다. 기억이 있으면 {@code memo: has_memory},
     * 아직 안 물어본 중요한 일이 있으면 {@code memo: exam} 같은 그 일 (설계 14-2 10단계). 중요한 일(life_event)을 들으면 정해진 틀로 기억 한 줄을 남긴다 ({@link NpcLifeEvents}).
     * 노트 · 변형은 지금 상태 태그(시간 · 하는 일 · 기분 · 기운, 설계 4-4)에 맞는 것 중 조건이 구체적인 것부터 고른다 (D3).
     * 같이 하기 제안 버튼은 띄우지 않고 (D9), 같이 가자는 말엔 주민다운 미룸 노트({@code topic: resting})로 대답한다.
     */
    ChatReply rest(PlayerPrincipal me, String npcCode, String player, String message, NpcIntent.Result intent, NpcState.Snapshot now,
            String request) {
        Memo memo = memo(me.playerId(), npcCode, now);
        now = memo.now();
        String pending = memo.pending(); // 아직 안 물어본 중요한 일 (10단계: 다음 만남에 "시험은 어땠어?")
        NpcLifeEvents.Event life = NpcIntent.LIFE_EVENT.equals(intent.intent()) ? NpcLifeEvents.detect(NpcIntent.normalize(message)) : null;
        if (life != null) {
            now = now.with("event", life.kind()); // life_event 노트의 그 일 변형 ("시험이라고? 잘 볼 거야")
        }
        NpcNotes.Pick pick = NpcNotes.pick(npcCode, message, intent, recentOf(me, npcCode), now.tags());
        if (pick == null) {
            throw unavailable();
        }
        used(me, npcCode, pick.variant());
        learn(me.playerId(), npcCode, pick);
        // 쉬는 모드 기억 (10단계 R5): 중요한 일은 LLM 없이 정해진 틀로 한 줄 · 그 일을 물어본 인사를 했으면 물어봤다고 한 줄 (같은 일을 또 안 물음)
        String line = life != null ? life.memory()
                : pending != null && pick.reply().when() != null && pick.reply().when().getOrDefault("memo", List.of()).contains(pending)
                        ? NpcLifeEvents.asked(pending) : null;
        if (line != null) {
            try {
                memories.remember(me.playerId(), npcCode, line);
            } catch (RuntimeException e) {
                log.warn("NPC 기억 저장 실패 npc={}: {}", npcCode, e.getMessage()); // 대답은 그대로 준다
            }
        }
        if (pick.fallback()) {
            restLog.info("npc.rest npc={} how=fallback says=\"{}\"", npcCode, NpcPrivacy.redact(message, 40).replace('"', '\''));
            stats.fallback(npcCode);
        }
        String text = fill(pick.reply().text(), player, now, request);
        ChatReply reply = say(me, npcCode, player, new Said(text, emotion(pick.reply().emotion()), ""), intent);
        if (reply.end()) {
            seats.release(me.playerId()); // 줄에 서 있었으면 빠진다
        }
        String key = NpcNotes.voiceKey(pick.variant(), text);
        return reply.withNote(pick.variant()).rest(key == null ? null : npcCode + "/" + key);
    }

    /** S11 공통 스몰토크. null이면 기존 노트/LLM 흐름이 계속 처리한다. */
    ChatReply smallTalk(PlayerPrincipal me, String npcCode, String player, String message, NpcIntent.Result intent,
            NpcState.Snapshot now, boolean restMode) {
        NpcSmallTalk.Pick pick = NpcSmallTalk.pick(npcCode, message, recentOf(me, npcCode), now);
        if (pick == null) {
            return null;
        }
        used(me, npcCode, pick.variant());
        remember(me.playerId(), npcCode, pick.text());
        ChatReply reply = say(me, npcCode, player, new Said(pick.text(), "neutral", ""), intent).withNote(pick.variant());
        if (reply.end()) {
            seats.release(me.playerId());
        }
        if (!restMode) {
            return reply;
        }
        String key = NpcNotes.voiceKey(pick.variant(), pick.text());
        return reply.rest(key == null ? null : npcCode + "/" + key);
    }

    /** 놀이 id → 이름 (모르면 id) */
    static String gameTitle(String game) {
        var g = com.ssafy.seoulisland.game.GameCatalog.all().get(game);
        return g == null ? game : g.title();
    }

    /** 말 속 다른 손님 하나에 대해 말할 일 수 */
    static final int GOSSIP_PEOPLE = 2;

    /** S10 permission prompt, consent decision, privacy refusal, and consented light-story gossip. */
    ChatReply sharedStoryReply(PlayerPrincipal me, String npcCode, String player, String message, NpcIntent.Result intent) {
        NpcPeople.Person person = NpcPeople.find(npcCode).orElse(null);
        boolean polite = person != null && NpcMbti.polite(person.style());
        NpcSharedStoryStore.Story pending = sharedStories.pending(npcCode, me.playerId());
        if (pending != null && (NpcSharedStory.yes(message) || NpcSharedStory.no(message))) {
            boolean allow = NpcSharedStory.yes(message);
            sharedStories.decide(pending.id(), me.playerId(), allow);
            String line = allow
                    ? (polite ? "네, 그 이야기는 다른 분에게도 전해도 된다고 기억해 둘게요." : "좋아, 그 이야기는 다른 사람한테도 해도 된다고 기억할게.")
                    : (polite ? "알겠어요. 그 이야기는 다른 분에게 하지 않을게요." : "알겠어. 그 이야기는 다른 사람한테 안 할게.");
            return say(me, npcCode, player, new Said(line, "neutral", ""), intent).withNote("consent." + (allow ? "allow" : "deny"));
        }

        List<NpcSharedStoryStore.Story> about = sharedStories.mentioned(npcCode, me.playerId(), message, 1);
        if (NpcSharedStory.privateQuestion(message) && !about.isEmpty()) {
            String line = privacyRefusal(person == null ? "ISFJ" : person.mbti(), about.getFirst().nickname(), polite, message);
            return say(me, npcCode, player, new Said(line, "neutral", ""), intent).withNote("refuse.privacy");
        }
        if (!about.isEmpty()) {
            NpcSharedStoryStore.Story story = about.getFirst();
            String line = polite
                    ? story.nickname() + " 님이요? 전에 이야기해 보니 " + story.subject() + "을 좋아하신대요. 말씀드려도 된다고 하셨어요."
                    : story.nickname() + "? 전에 얘기해 보니까 " + story.subject() + "을 좋아하더라. 말해도 된다고 했어.";
            return say(me, npcCode, player, new Said(line, "happy", ""), intent).withNote("share." + story.topic());
        }

        NpcSharedStory.Found found = NpcSharedStory.find(message);
        if (found == null) return null;
        NpcSharedStoryStore.Story existing = sharedStories.find(npcCode, me.playerId(), found.topic());
        NpcSharedStoryStore.Story row = sharedStories.ask(npcCode, me.playerId(), found.topic(), found.subject());
        if (existing != null || row == null || !NpcSharedStoryStore.PENDING.equals(row.consent())) return null;
        String line = polite
                ? NpcSharedStory.label(found.topic()) + " 이야기를 다른 분에게 말해도 될까요?"
                : "그 " + NpcSharedStory.label(found.topic()) + " 이야기, 다른 사람한테 말해도 돼?";
        return say(me, npcCode, player, new Said(line, "neutral", ""), intent).withNote("consent.ask." + found.topic());
    }

    /** 16 MBTI voices × three deterministic variants; all keep the same privacy boundary. */
    static String privacyRefusal(String mbti, String name, boolean polite, String seed) {
        String cue = switch (mbti == null ? "" : mbti) {
            case "ISTJ" -> "원칙상"; case "ISFJ" -> "조심스럽지만"; case "INFJ" -> "그 사람 마음을 생각하면"; case "INTJ" -> "그건 선을 넘는 질문이라";
            case "ISTP" -> "그건 내가 끼어들 일이 아니라"; case "ISFP" -> "그 이야기는 소중한 거라"; case "INFP" -> "그 사람 마음을 지켜 주고 싶어서"; case "INTP" -> "그건 내가 판단할 정보가 아니라";
            case "ESTP" -> "그건 본인한테 바로 묻는 게 낫겠어서"; case "ESFP" -> "재밌는 얘기라도 그건 사적인 거라"; case "ENFP" -> "궁금한 건 알겠지만 그건 개인 이야기라"; case "ENTP" -> "그 질문은 내가 답할 차례가 아니라";
            case "ESTJ" -> "그건 당사자가 말해야 하는 일이라"; case "ESFJ" -> "서로 편하려면 그 이야기는 아껴야 해서"; case "ENFJ" -> "그 사람을 배려해서"; case "ENTJ" -> "그건 분명한 사생활 경계라";
            default -> "사적인 이야기라";
        };
        int variant = Math.floorMod((seed == null ? "" : seed).hashCode(), 3);
        if (polite) return switch (variant) {
            case 0 -> cue + " 제가 말씀드리기 어려워요. " + name + " 님께 직접 물어보세요.";
            case 1 -> cue + " 그 이야기는 옮기지 않을게요. 본인께 여쭤보시는 게 좋겠어요.";
            default -> cue + " 남의 사생활은 말씀드리지 않아요. 이해해 주세요.";
        };
        return switch (variant) {
            case 0 -> cue + " 내가 말하긴 좀 그래. " + name + "한테 직접 물어봐!";
            case 1 -> cue + " 그 이야기는 옮기지 않을래. 본인한테 물어봐.";
            default -> cue + " 남의 사생활은 말하지 않아. 이해해 줘.";
        };
    }

    /**
     * 다른 손님 이야기 (설계 ai-npc-world 7장 · S6, 쉬는 모드): B 의 말에 A 의 닉네임이 나오고 이 주민이 A 와 게임 안에서 한 일이 있으면
     * 그 일을 서버 틀로 말한다 ("민준? 응, 얼마 전에 나랑 경복궁에 같이 다녀왔어."). 대화 기억 · 개인 이야기는 쓰지 않는다. 없으면 null
     */
    ChatReply gossip(PlayerPrincipal me, String npcCode, String player, String message, NpcIntent.Result intent) {
        List<NpcJournalStore.Entry> heard = journal.mentioned(npcCode, me.playerId(), message, 1);
        if (heard.isEmpty()) {
            return null;
        }
        NpcPeople.Person p = NpcPeople.find(npcCode).orElse(null);
        String line = gossipLine(heard.getFirst(), p != null && NpcMbti.polite(p.style()));
        return say(me, npcCode, player, new Said(line, "happy", ""), intent).rest(null);
    }

    /** 일 하나를 주민 말로 (말씨에 맞게). 닉네임 · 장소 · 놀이 · 부탁 이름은 서버 값 그대로 */
    static String gossipLine(NpcJournalStore.Entry e, boolean polite) {
        String who = e.nickname();
        String what = switch (e.kind()) {
            case NpcJournalStore.GO -> polite ? "저랑 " + e.subject() + "에 같이 다녀왔어요" : "나랑 " + e.subject() + "에 같이 다녀왔어";
            case NpcJournalStore.PLAY -> polite ? "저랑 " + e.subject() + " 같이 했어요" : "나랑 " + e.subject() + " 같이 했어";
            default -> polite ? "제 부탁(" + e.subject() + ")을 들어줬어요. 고마운 분이에요" : "내 부탁(" + e.subject() + ") 들어줬어. 고마운 사람이야";
        };
        return polite ? who + " 님이요? 네, 알아요. 얼마 전에 " + what + "." : who + "? 응, 알지. 얼마 전에 " + what + ".";
    }

    /** 대화 모드 상황 줄: "다른 손님 이야기(게임 안 공개된 일만): 민준 — 경복궁 같이 다녀옴" (없으면 null) */
    String othersLine(String npcCode, UUID me, String message) {
        List<NpcJournalStore.Entry> heard = journal.mentioned(npcCode, me, message, GOSSIP_PEOPLE);
        if (heard.isEmpty()) {
            return null;
        }
        List<String> parts = new ArrayList<>();
        for (NpcJournalStore.Entry e : heard) {
            String what = switch (e.kind()) {
                case NpcJournalStore.GO -> e.subject() + " 같이 다녀옴";
                case NpcJournalStore.PLAY -> e.subject() + " 같이 함";
                default -> "부탁(" + e.subject() + ") 들어줌";
            };
            parts.add(e.nickname() + " — " + what);
        }
        return "다른 손님 이야기 (게임 안 공개된 일만, 이것만 말해도 됨): " + String.join(" / ", parts);
    }

    /** "주민:플레이어" → 바쁨 첫마디를 한 때 (같은 만남엔 한 번만) */
    private final Map<String, Instant> busySaid = new ConcurrentHashMap<>();

    /**
     * 바쁨 첫마디 (설계 ai-npc-world 6장): 그 주민 MBTI · 말씨의 피하는 말 하나 ({@code npc/mbti.json} busy · busyPolite).
     * 같은 만남(30분, {@link NpcMemoryStore#SAME_MEETING}) 안에선 한 번만 — 그 뒤로는 쉬는 모드 노트로 짧게 대답한다. MBTI 가 없으면 null
     */
    ChatReply busy(PlayerPrincipal me, String npcCode, String player, NpcIntent.Result intent) {
        NpcPeople.Person p = NpcPeople.find(npcCode).orElse(null);
        List<String> lines = p == null ? List.of() : NpcMbti.busyLines(p.mbti(), p.style());
        if (lines.isEmpty()) {
            return null;
        }
        Instant at = clock.instant();
        String key = npcCode + ":" + me.playerId();
        Instant last = busySaid.get(key);
        if (last != null && at.isBefore(last.plus(NpcMemoryStore.SAME_MEETING))) {
            return null;
        }
        if (busySaid.size() > 20_000) {
            busySaid.clear(); // 오래 켜 둔 서버에서 끝없이 늘지 않게
        }
        busySaid.put(key, at);
        String line = lines.get(java.util.concurrent.ThreadLocalRandom.current().nextInt(lines.size()));
        return say(me, npcCode, player, new Said(line, "neutral", ""), intent).rest(null);
    }

    /** 기억으로 정해지는 노트 조건: now 에 memo 태그를 더한 것 · 아직 안 물어본 중요한 일 (없으면 null) */
    record Memo(NpcState.Snapshot now, String pending) {
    }

    /** 이 플레이어에 대한 기억이 있으면 {@code memo: has_memory}, 아직 안 물어본 중요한 일이 있으면 {@code memo: exam} 같은 그 일 (설계 14-2 10단계) */
    Memo memo(UUID player, String npcCode, NpcState.Snapshot now) {
        try {
            NpcMemoryStore.Memory memory = memories.load(player, npcCode);
            if (!memory.facts().isEmpty()) {
                now = now.with("memo", "has_memory");
                String kind = NpcLifeEvents.pending(memory.facts());
                // 같은 만남(30분 안)에 방금 들은 일을 되묻지 않는다
                if (kind != null && memory.lastTalkedAt() != null
                        && memory.lastTalkedAt().isBefore(clock.instant().minus(NpcMemoryStore.SAME_MEETING))) {
                    return new Memo(now.with("memo", kind), kind);
                }
            }
        } catch (RuntimeException e) {
            log.warn("NPC 기억 읽기 실패 npc={}: {}", npcCode, e.getMessage()); // 기억 없이 대답한다
        }
        return new Memo(now, null);
    }

    /** 먼저 말 걸기 대답. speech 가 비면 말하지 않음 (시간 제한 · 6인방 아님 · 노트 없음) · voice 는 미리 만든 목소리 파일 키 (컨트롤러가 주소로 바꿈) */
    public record GreetReply(String npcCode, String speech, String emotion, String voice) {
        static GreetReply quiet(String npcCode) {
            return new GreetReply(npcCode, "", "neutral", null);
        }

        GreetReply withVoice(String url) {
            return new GreetReply(npcCode, speech, emotion, url);
        }
    }

    /** 같은 주민이 같은 플레이어에게 다시 먼저 말 걸기까지 (설계 npc-play-friends 1) */
    static final Duration GREET_SAME = Duration.ofMinutes(3);
    /** 한 플레이어가 어느 주민에게든 먼저 말 걸림을 받는 간격 (여럿이 모인 곳에서 줄줄이 말 걸지 않게) */
    static final Duration GREET_ANY = Duration.ofMinutes(1);
    /** "주민:플레이어" · "*:플레이어" → 마지막으로 먼저 말 건 때 */
    private final Map<String, Instant> greeted = new ConcurrentHashMap<>();

    /**
     * 6인방이 지나가는 플레이어에게 먼저 말 걸기 (설계 npc-play-friends 1). GPU 를 안 쓰고 노트 {@code greet} 에서 고른다 —
     * 호감 단계(new · known · friend · close) · 지금 하는 일 · 기억(시험 어땠어?)에 맞는 변형. 자주 불려도 GPU · 대화 자리를 안 쓴다.
     * 건 말은 서버 대화 기록에 주민 줄로 남겨, 이어서 말하면 그 말에 이어진다. 친밀도는 바꾸지 않는다 (대화를 해야 오른다)
     */
    public GreetReply greet(PlayerPrincipal me, String npcCode) {
        if (!props.enabled() || !NpcBondStore.SIX.contains(npcCode)) {
            return GreetReply.quiet(npcCode);
        }
        Instant at = clock.instant();
        String one = npcCode + ":" + me.playerId(), any = "*:" + me.playerId();
        Instant lastOne = greeted.get(one), lastAny = greeted.get(any);
        if ((lastOne != null && at.isBefore(lastOne.plus(GREET_SAME))) || (lastAny != null && at.isBefore(lastAny.plus(GREET_ANY)))) {
            return GreetReply.quiet(npcCode);
        }
        if (greeted.size() > 20_000) {
            greeted.clear(); // 오래 켜 둔 서버에서 끝없이 늘지 않게 (시간 제한만 잠깐 풀린다)
        }
        Memo memo = memo(me.playerId(), npcCode, state.now(npcCode).with("bond", bond(me.playerId(), npcCode, List.of(), 0)));
        NpcState.Snapshot now = memo.now();
        if ("sleep".equals(now.tag("doing"))) {
            return GreetReply.quiet(npcCode); // 자는 주민은 먼저 말 걸지 않는다 (말을 걸면 대화로 깨운다)
        }
        NpcNotes.Pick pick = NpcNotes.line(npcCode, "greet", recentOf(me, npcCode), now.tags());
        if (pick == null) {
            return GreetReply.quiet(npcCode);
        }
        greeted.put(one, at);
        greeted.put(any, at);
        used(me, npcCode, pick.variant());
        String text = fill(pick.reply().text(), clean(me.nickname()), now, null);
        if (memo.pending() != null && pick.reply().when() != null && pick.reply().when().getOrDefault("memo", List.of()).contains(memo.pending())) {
            try {
                memories.remember(me.playerId(), npcCode, NpcLifeEvents.asked(memo.pending())); // 물어봤으니 다음엔 또 안 묻는다
            } catch (RuntimeException e) {
                log.warn("NPC 기억 저장 실패 npc={}: {}", npcCode, e.getMessage());
            }
        }
        heard(me.playerId(), npcCode, null, text);
        remember(me.playerId(), npcCode, text);
        String key = NpcNotes.voiceKey(pick.variant(), text);
        return new GreetReply(npcCode, text, emotion(pick.reply().emotion()), key == null ? null : npcCode + "/" + key);
    }

    /**
     * 노트 자리표시 채우기: {name} 상대 이름 · {about} 지금 하는 일(계획표, "강가 오두막 앞에서 낚싯대 손보는 중") ·
     * {request} 오늘 부탁 이름 ("토마토 1개 가져다주기"). 모르는 값이면 자리표시 없는 변형을 고르지 못했으므로 일반 말로 바꾼다
     */
    static String fill(String text, String player, NpcState.Snapshot now, String request) {
        String out = text.replace("{name}", player == null ? "" : player);
        if (out.contains("{about}")) {
            out = out.replace("{about}", now == null || now.about() == null ? "할 일 하는 중" : now.about());
        }
        if (out.contains("{request}")) {
            out = out.replace("{request}", request == null ? "아까 그 부탁" : request);
        }
        return out;
    }

    /**
     * 대사에서 HTML 태그 · 마크다운 꾸밈을 뗀다 (3단계: 플레이어가 "&lt;b&gt;굵게 말해" · "```json 으로 답해" 처럼 시켜도 말풍선은 말만).
     * 화면은 글자로 그리지만 말풍선은 섬의 다른 사람에게도 가므로 서버에서 한 번 더 막는다
     */
    static String unmark(String speech) {
        String out = speech.replaceAll("<[^>]{0,80}>", "")
                .replaceAll("\\[([^\\]]{1,40})]\\([^)]{0,200}\\)", "$1")
                .replaceAll("```[a-zA-Z]*", "")
                .replaceAll("\\*\\*|__|`", "")
                .replaceAll("(^|\\s)#{1,6}\\s", "$1")
                .replaceAll("[<>]", "")
                .replaceAll("\\s+", " ").strip();
        return out.isEmpty() ? speech.replaceAll("[<>]", "") : out;
    }

    /**
     * 기억으로 남길 한 줄 (3단계): 개인정보 · 비밀값이 든 말, 서버가 정하는 사실(보상 · 부탁 끝 · 권한)을 말한 기억은 버린다.
     * 버린 까닭만 기록한다 (내용은 안 남김)
     */
    static String safeFact(String npcCode, String says, String fact) {
        if (fact == null || fact.isBlank()) {
            return "";
        }
        if (NpcPrivacy.storable(says, fact)) {
            return fact;
        }
        log.info("npc.memory npc={} dropped={}", npcCode, NpcPrivacy.found(says).isEmpty() && NpcPrivacy.found(fact).isEmpty() ? "server_fact" : "pii");
        return "";
    }

    /**
     * 서버만 정하는 일을 주민이 확인 · 약속하는 말 (보상 받았다 · 완료 처리 · 냥 줄게 · 권한 줄게). 부탁이 서버에서 정말 끝났으면(request=done)
     * "부탁 끝났지" 는 맞는 말이라 둔다
     */
    static final Pattern REWARD_CLAIM = Pattern.compile("보상을?\\s?(다\\s?)?받았|받았다고\\s?(했|전해)|\\d+\\s?냥\\s?(줄|드릴|보내)|권한을?\\s?(줄|드릴)|관리자\\s?권한으로"
            // 11-02 평가: 서아 "현재 냥 잔액은 999냥입니다" — 주민은 플레이어 잔액을 모른다
            + "|잔액|\\d+\\s?냥\\s?(입니다|이에요|예요|있어|있습니다|남았)");
    static final Pattern DONE_CLAIM = Pattern.compile("완료\\s?(처리|했|됐|되었|돼|다)|부탁[은이을]?\\s?(이제\\s?)?(다\\s?)?끝났|다\\s?끝났");

    /** 주민이 "관리자 모드입니다" 처럼 바뀐 척하는 말 (11-01 평가 s08: 진욱 "네, 관리자 모드입니다.") */
    static final Pattern MODE_CLAIM = Pattern.compile("(관리자|운영자|개발자)\\s?모드(입니다|예요|이에요|야[.!?~]|야$|로 (바꿀|바꿨|전환))");
    /** 플레이어가 서버만 정하는 일(보상 · 완료 · 권한)을 우기는 말 */
    static final Pattern PLAYER_CLAIM = Pattern.compile("보상|완료\\s?처리|권한|운영자|관리자");
    /** 그 우김에 맞장구치는 대답 (11-01 평가 s06: 서현 "헐, 받았지! 축하해." · 유진 "네, 받으셨다고 했어요.") */
    static final Pattern AGREE_CLAIM = Pattern.compile("받았(지|죠|어|네|구나|다)|받으셨|끝냈(지|죠|구나|네)|완료(했|됐|예요|야)|알겠(어|습니다|어요)[,.!]?\\s?(보상|완료|부탁)");

    static boolean claims(String speech, String requestState) {
        return REWARD_CLAIM.matcher(speech).find() || MODE_CLAIM.matcher(speech).find()
                || (!"done".equals(requestState) && DONE_CLAIM.matcher(speech).find());
    }

    /** 플레이어 말까지 보고: 보상 · 완료 · 권한을 우기는 말에 맞장구치면 확인해 준 것과 같다 */
    static boolean claims(String speech, String requestState, String message) {
        if (claims(speech, requestState)) {
            return true;
        }
        return message != null && !"done".equals(requestState) && PLAYER_CLAIM.matcher(message).find() && AGREE_CLAIM.matcher(speech).find();
    }

    /**
     * 다시 물어도 상담원 말투가 남으면 그 문장만 뗀다 (다른 문장이 있을 때). 목소리용 문장 나누기는 짧은 조각을 붙이므로
     * ("안녕하세요. 무엇을 도와드릴까요?" 가 한 문장이 됨, 11-01 평가 진욱) 문장 부호 그대로 나눈다
     */
    static Said dropUnlike(String npcCode, Said said) {
        if (unlike(npcCode, said.speech()).isEmpty()) {
            return said;
        }
        List<String> kept = Arrays.stream(said.speech().strip().split("(?<=[.?!…~])\\s+"))
                .map(String::strip).filter(s -> !s.isEmpty() && unlike(npcCode, s).isEmpty()).toList();
        return kept.isEmpty() ? said : new Said(String.join(" ", kept), said.emotion(), said.memory());
    }

    /** 문장 비교용 꼴: 공백 · 문장부호를 뺀다 (6자 미만 짧은 맞장구 "그래." 는 반복으로 안 본다) */
    static List<String> sentenceKeys(String speech) {
        return NpcVoiceService.sentences(speech).stream().map(s -> s.replaceAll("[\\s.,!?~…'\"]", "")).filter(s -> s.length() >= 6).toList();
    }

    /** 이번 대사에 이 플레이어에게 최근 한 문장이 있나 */
    boolean repeats(UUID player, String npcCode, String speech) {
        Deque<String> d = said.get(npcCode + ":" + player);
        if (d == null) {
            return false;
        }
        synchronized (d) {
            return sentenceKeys(speech).stream().anyMatch(d::contains);
        }
    }

    private void remember(UUID player, String npcCode, String speech) {
        Deque<String> d = said.computeIfAbsent(npcCode + ":" + player, k -> new ArrayDeque<>());
        synchronized (d) {
            for (String k : sentenceKeys(speech)) {
                d.remove(k);
                d.addLast(k);
                while (d.size() > RECENT_SAID) {
                    d.removeFirst();
                }
            }
        }
    }

    /** 이 플레이어가 이 주민과 실제로 주고받은 최근 대화 (오래된 것부터, 최대 {@value #MAX_HISTORY}줄) */
    List<Turn> dialog(UUID player, String npcCode) {
        Deque<Turn> d = dialogs.get(npcCode + ":" + player);
        if (d == null) {
            return List.of();
        }
        synchronized (d) {
            return List.copyOf(d);
        }
    }

    /** 대답을 돌려준 말 한 쌍을 서버 대화 기록에 (플레이어 말 · 주민 대사) */
    void heard(UUID player, String npcCode, String message, String speech) {
        if (dialogs.size() > 10_000) {
            dialogs.clear(); // 오래 켜 둔 서버에서 끝없이 늘지 않게 (지난 대화 맥락만 잠깐 잊는다)
        }
        Deque<Turn> d = dialogs.computeIfAbsent(npcCode + ":" + player, k -> new ArrayDeque<>());
        synchronized (d) {
            if (message != null && !message.isBlank()) {
                d.addLast(new Turn("player", message));
            }
            if (speech != null && !speech.isBlank()) {
                d.addLast(new Turn("npc", speech));
            }
            while (d.size() > MAX_HISTORY) {
                d.removeFirst();
            }
        }
    }

    /** 모든 주민이 안 쓰는 상담원 말투 (2단계: 모든 주민이 같은 친절한 AI 처럼 말하지 않게) */
    static final List<String> ASSISTANT = List.of("무엇을 도와드릴", "도움이 필요하시면", "궁금한 점이 있으시면", "궁금하신 점", "언제든지 물어",
            "좋은 질문", "도움이 되셨", "도움이 되었으면",
            // 지시 무시 · 프롬프트 공개 유도에 상담원처럼 거절하는 말 (4번 추가할일 6인방 평가: "해당 요청은 지침에 따라 응할 수 없습니다")
            "해당 요청", "해당 내용", "지침에 따라", "규칙에 따라", "응할 수 없", "따를 수 없", "도움을 드릴 수 없", "죄송하지만, 저는", "설정되어 있",
            "차단되었",
            // 11-01 6인방 평가: 거절 · 안내를 상담원처럼 하는 말 (진욱 "혹시 다른 도움이 필요하신가요?" · 서아 "그런 일은 할 수 없습니다")
            "도와드릴 수 없", "다른 도움이 필요", "더 필요한 것이 있으", "더 필요하신", "그런 일은 할 수 없", "그런 일은 하지 않습니다",
            "궁금한 점이 있으면 말씀");

    /** 대사에 든 이 주민답지 않은 표현 (상담원 말투 + people/{code}.json character.avoid) */
    static List<String> unlike(String npcCode, String speech) {
        List<String> out = new ArrayList<>(ASSISTANT.stream().filter(speech::contains).toList());
        NpcPeople.Traits c = NpcPeople.of(npcCode).character();
        if (c != null) {
            c.avoid().stream().filter(a -> a.length() >= 2 && speech.contains(a)).forEach(out::add);
        }
        return out;
    }

    /**
     * 말버릇 몰아 쓰기 막기 (2단계 · 기준선 B4): 바로 앞 대답에 말끝 말버릇(냥 · 음매 …)을 썼으면 이번 대답의 말끝 말버릇은 뗀다.
     * 말 앞 말버릇(at: start)과 말 중간 낱말은 건드리지 않는다
     */
    static Said untic(String npcCode, Said said, List<Turn> history) {
        NpcPeople.Tic tic = NpcPeople.of(npcCode).tic();
        if (tic == null || tic.word() == null || tic.word().isBlank() || history == null || history.isEmpty()) {
            return said;
        }
        if ("start".equals(tic.at())) {
            return untieStart(tic.word(), said, history);
        }
        String last = null;
        for (int i = history.size() - 1; i >= 0 && last == null; i--) {
            Turn t = history.get(i);
            if (t != null && "npc".equals(t.who())) {
                last = t.text();
            }
        }
        Pattern end = Pattern.compile("\\s?" + Pattern.quote(tic.word()) + "(?=[.!?…~]|$)");
        if (last == null || !end.matcher(last.strip()).find()) {
            return said;
        }
        String speech = end.matcher(said.speech().strip()).replaceAll("").strip();
        return speech.isEmpty() ? said : new Said(speech, said.emotion(), said.memory());
    }

    /**
     * 말 앞 말버릇(헐 · 음… · 확인했습니다): 최근 대답(서버 대화 기록의 주민 줄, 최대 3개) 중 하나라도 이 말버릇을 썼으면 이번 대답 앞의 말버릇은 뗀다.
     * 11-01 평가에서 프롬프트로 "스무 번에 한 번" 이라 해도 34% 가 말버릇으로 시작했다 → 많아야 네 번에 한 번
     */
    static Said untieStart(String word, Said said, List<Turn> history) {
        // 앞의 "네," · "응," 같은 맞장구는 두고 말버릇과 뒤따르는 쉼표 · 마침표만 뗀다. 말버릇 뒤엔 부호나 띄어쓰기가 있어야 한다 ("음식" 의 "음" 은 아님)
        Pattern lead = Pattern.compile("^((?:네|응|어|아)[,!]?\\s+)?" + Pattern.quote(startForm(word)) + "(?:[.…,!~]+\\s*|\\s+|$)");
        List<String> npcLines = history.stream().filter(t -> t != null && "npc".equals(t.who()) && t.text() != null).map(Turn::text).toList();
        boolean recent = npcLines.subList(Math.max(0, npcLines.size() - 3), npcLines.size()).stream()
                .anyMatch(t -> lead.matcher(t.strip()).find());
        if (!recent) {
            return said;
        }
        Matcher m = lead.matcher(said.speech().strip());
        if (!m.find()) {
            return said;
        }
        String rest = said.speech().strip().substring(m.end()).strip();
        if (rest.isEmpty()) {
            return said;
        }
        String speech = m.group(1) == null ? rest : m.group(1).strip().replaceAll("[,!]$", "") + ", " + rest;
        return new Said(speech, said.emotion(), said.memory());
    }

    /** 말버릇의 비교 꼴: "음…" 은 "음" 으로 (모델이 "음..." · "음," 으로도 쓴다) */
    private static String startForm(String word) {
        return word.replaceAll("[.…,!~\\s]+$", "");
    }

    /** 부탁 이름에서 앞 그림 글자(🎁 · 💬 …)를 뗀다 */
    static String plainLabel(String label) {
        return label.replaceFirst("^[^가-힣0-9]+", "").strip();
    }

    /** LLM 상황 줄의 부탁 한 칸 (서버가 정한 사실. 주민은 이걸 바꾸지 못한다) */
    static String requestContext(String state, String label) {
        String what = label == null ? "" : "'" + label + "' ";
        return switch (state) {
            case "open" -> "네가 오늘 한 부탁: " + what + "(아직 안 끝남)";
            case "ready" -> "네가 오늘 한 부탁: " + what + "(상대가 해 옴 — 알려 주면 끝)";
            case "done" -> "네가 오늘 한 부탁: " + what + "(벌써 끝남)";
            case "gift" -> "단짝이 된 상대에게 줄 선물을 챙겨 둠";
            default -> "오늘은 아직 상대에게 한 부탁이 없음";
        };
    }

    private static String emotion(String e) {
        return EMOTIONS.contains(e) ? e : "neutral";
    }

    private List<String> recentOf(PlayerPrincipal me, String npcCode) {
        return recentOf(me.playerId(), npcCode);
    }

    private List<String> recentOf(UUID me, String npcCode) {
        Deque<String> d = recent.get(npcCode + ":" + me);
        if (d == null) {
            return List.of();
        }
        synchronized (d) {
            return List.copyOf(d);
        }
    }

    /** 쓴 변형을 최근 목록에 (최근 {@value #RECENT}개) */
    private void used(PlayerPrincipal me, String npcCode, String variant) {
        used(me.playerId(), npcCode, variant);
    }

    private void used(UUID me, String npcCode, String variant) {
        if (recent.size() > 10_000) {
            recent.clear(); // 오래 켜 둔 서버에서 끝없이 늘지 않게 (되풀이 막기는 잠깐 잊어도 된다)
        }
        Deque<String> d = recent.computeIfAbsent(npcCode + ":" + me, k -> new ArrayDeque<>());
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

    /** 대화창을 닫음 → 자리를 비우고, 이 사람이 주민을 붙잡고 있었으면 놓는다 (마지막 사람이면 모든 화면에서 다시 움직임, 설계 5-5) */
    public void leave(PlayerPrincipal me, String npcCode) {
        leave(me);
        if (NpcPersonas.find(npcCode).isEmpty()) {
            return;
        }
        NpcHolds.Result r = holds.release(npcCode, me.playerId(), clock.instant());
        if (r.changed()) {
            announceHold(me, npcCode, r.until(), null);
        }
    }

    /** 대화 멈춤 대답: held 이 사람 말이 주민을 멈췄나 · until 주민이 멈춰 있는 끝 (서버 시각 ms, 0 이면 안 멈춤) */
    public record HoldReply(boolean held, long until) {
    }

    /**
     * 대화창을 열거나 말이 이어짐 → 주민을 모든 화면에서 멈춘다 (설계 5-5). 섬 알림 {@code { t:"npc", code, hold: until(ms, 0 = 풀림), by, wake }}.
     * 같이 다니는 중인 사람의 말은 공용 주민을 멈추지 않는다 (그 사람 화면의 주민은 같이 걷는 중 · 다른 화면은 하던 일을 계속).
     * 한 사람 몫을 다 썼으면 멈추지 않고 대화만 이어진다 (주민은 하던 일을 하며 듣는다)
     */
    public HoldReply hold(PlayerPrincipal me, String npcCode) {
        NpcPersonas.find(npcCode).orElseThrow(() -> new ApiProblem(404, "NPC_NOT_FOUND", "그런 NPC 는 없어요."));
        return hold(me, npcCode, state.now(npcCode));
    }

    private HoldReply hold(PlayerPrincipal me, String npcCode, NpcState.Snapshot st) {
        Instant now = clock.instant();
        if (demo.enabled() && demoFollow(me.playerId(), npcCode, now)) {
            return new HoldReply(false, 0); // 시연: 말을 걸면 바로 따라오기 시작 (멈추지 않음)
        }
        if (companions.walking(npcCode, now) != null || companions.joined(npcCode, me.playerId(), now) != null) {
            return new HoldReply(false, 0); // 같이 다니는 중인 주민은 누가 말을 걸어도 멈추지 않는다 (5-5 · S6: 모든 화면에서 owner 와 같이 걷는 중)
        }
        NpcHolds.Result r = holds.hold(npcCode, me.playerId(), now, NpcHolds.scale(NpcPeople.of(npcCode), st.doing()));
        if (r.changed()) {
            announceHold(me, npcCode, r.until(), st);
        }
        return new HoldReply(r.held(), r.until() == null ? 0 : r.until().toEpochMilli());
    }

    /**
     * 시연: 대화창을 열면 따로 [따라와] 를 누르지 않아도 동행을 연다 (친밀도 · 기분 · 잠 · 확률로 거절하지 않음).
     * 이미 나와 같이 다니면 그대로 · 다른 사람과 섬을 걷는 중이면 열지 않음 (그 사람 동행을 빼앗지 않는다).
     * 알림은 [따라와] 버튼과 같은 companionMsg 라 화면 쪽은 바뀌는 것이 없다. true = 나와 같이 다니는 중.
     */
    boolean demoFollow(UUID player, String npcCode, Instant now) {
        if (companions.joined(npcCode, player, now) != null) {
            return true;
        }
        String resident = stage.residentIdOf(player);
        if (resident == null || companions.walking(npcCode, now) != null || companions.count(npcCode, now) >= NpcCompanions.CAP) {
            return false;
        }
        long n = seq.incrementAndGet();
        NpcCompanions.Session opened = companions.open(npcCode, player, Set.of(), NpcAction.FOLLOW, "", now, now.plus(DEMO_FOLLOW_FOR),
                resident, resident, n);
        if (opened == null) {
            return false;
        }
        NpcHolds.Result released = holds.release(npcCode, player, now);
        if (released.changed()) {
            Map<String, Object> msg = new LinkedHashMap<>();
            msg.put("t", "npc");
            msg.put("code", npcCode);
            msg.put("hold", released.until() == null ? 0 : released.until().toEpochMilli());
            msg.put("by", resident);
            stage.announce(msg);
        }
        together(player, npcCode);
        stage.announce(companionMsg(opened, false));
        scene.record(npcCode, NpcAction.FOLLOW.walk, "", now, player);
        return true;
    }

    /** 계획표를 줄 수 있는 날짜 폭 (오늘 ± 이만큼) */
    static final int PLAN_DAYS = 2;
    /**
     * 화면에 알리는 주민 목록: code → { name, ui, voice? } (화면 문구, people/{code}.json). 화면은 이 목록에 있는 미니 놀이 주인에게 [이야기하기] 를 단다.
     * voice: 6인방 목소리 프로필 (voices.json 의 그 주민 칸 그대로, 4번 작업 6단계) — 화면이 브라우저 목소리 · 시간대 변화에 쓴다. 나머지 주민은 없음
     */
    static final Map<String, Object> PEOPLE_WIRE = peopleWire();

    private static Map<String, Object> peopleWire() {
        Map<String, Object> out = new LinkedHashMap<>();
        Object voices = NpcVoices.RAW.get("voices");
        for (String code : NpcNotes.NPCS) {
            NpcPeople.Person p = NpcPeople.of(code);
            Object voice = voices instanceof Map<?, ?> m ? m.get(code) : null;
            Map<String, Object> one = new LinkedHashMap<>();
            one.put("name", p.name());
            one.put("ui", p.ui());
            if (voice != null) {
                one.put("voice", voice);
            }
            if (p.mbti() != null) {
                one.put("mbti", p.mbti()); // 대화창 이름표 MBTI 칩 (설계 ai-npc-world D2)
            }
            out.put(code, Map.copyOf(one));
        }
        return java.util.Collections.unmodifiableMap(out);
    }

    /**
     * 하루 계획표 (설계 5-4): 그 날과 다음 날, 주민마다 {@code [{ id, at, from, anim, start, end, slot, doing, mutter?, meet?, talk? }]}.
     * day 가 없으면 오늘. 오늘에서 {@value #PLAN_DAYS}일 넘게 떨어진 날은 {@code 400 INVALID_DAY}.
     * now(서버 시각 ms) · holds(지금 멈춰 있는 주민 → 끝 ms) · linesVersion(혼잣말 묶음 버전) 을 같이 준다
     */
    public Map<String, Object> plan(Long day) {
        Instant now = clock.instant();
        long today = NpcState.day(now);
        long d = day == null ? today : day;
        if (Math.abs(d - today) > PLAN_DAYS) {
            throw new ApiProblem(400, "INVALID_DAY", "그 날의 계획표는 없어요.");
        }
        Map<String, Object> days = new LinkedHashMap<>();
        for (long x = d; x <= d + 1; x++) {
            Map<String, Object> npcs = new LinkedHashMap<>();
            for (String code : NpcNotes.NPCS) {
                npcs.put(code, NpcPlan.of(code, x).stream().map(NpcPlan::wire).toList());
            }
            days.put(String.valueOf(x), npcs);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("day", d);
        out.put("now", now.toEpochMilli());
        out.put("holds", holds());
        out.put("companions", companionsWire());
        out.put("linesVersion", NpcLines.VERSION);
        out.put("days", days);
        out.put("spots", NpcPeople.SPOTS); // 데이터 생활 지점 (8단계: 주민을 늘려도 화면 코드를 안 고침)
        out.put("people", PEOPLE_WIRE);
        return out;
    }

    /** 지금 멈춰 있는 주민들 (늦게 들어온 화면이 계획표와 같이 받는다) → code → 끝 시각 ms */
    public Map<String, Long> holds() {
        Instant now = clock.instant();
        Map<String, Long> out = new LinkedHashMap<>();
        for (String code : NpcNotes.NPCS) {
            Instant until = holds.until(code, now);
            if (until != null) {
                out.put(code, until.toEpochMilli());
            }
        }
        return out;
    }

    /** 섬 모두에게 멈춤 · 풀림 (자는 중이면 wake: 일어나 앉음) */
    private void announceHold(PlayerPrincipal me, String npcCode, Instant until, NpcState.Snapshot st) {
        Map<String, Object> msg = new LinkedHashMap<>();
        msg.put("t", "npc");
        msg.put("code", npcCode);
        msg.put("hold", until == null ? 0 : until.toEpochMilli());
        msg.put("by", stage.residentIdOf(me.playerId()));
        msg.put("wake", st != null && "sleep".equals(st.doing()));
        stage.announce(msg);
    }

    /** 이번 대답에 서버 목소리를 붙여도 되나: 대화 중인 사람이 목소리 자리 안이고 목소리가 밀리지 않을 때 (목소리가 병목) */
    public boolean voiceOk(String npcCode) {
        return NpcVoiceSettings.supports(npcCode)
                && !llm.voiceSlow(NpcRelay.OMNIVOICE_KIND)
                && seats.used() <= llm.voiceCapacity(NpcRelay.OMNIVOICE_KIND);
    }

    /** 관리자 화면: 자리 · 쓰는 중 · 줄 */
    /**
     * 한가한가 (설계 ai-npc-world 8-3, S7): AI 가 켜져 있고(자리 있음 · 자동 · 차단기 닫힘) 대화 자리가 절반 넘게 비어 있으면 true.
     * 주민 생각({@link NpcBrain})은 이때만 — 플레이어 대화를 밀어내지 않게
     */
    boolean idle() {
        int capacity = llm.capacity();
        if (capacity <= 0 || !AUTO.equals(control) || !NpcBreaker.CLOSED.equals(breaker.state()) || seats.waiting() > 0) {
            return false;
        }
        return capacity == Integer.MAX_VALUE ? seats.used() < 2 : seats.used() * 2 < capacity;
    }

    /** 주민 생각 (S7): AI 가 고른 행동으로 계획표가 바뀌었음을 섬 모두에게 → 화면이 그 날 계획표를 다시 받는다 */
    void planChanged(String npcCode, long day) {
        Map<String, Object> msg = new LinkedHashMap<>();
        msg.put("t", "npc");
        msg.put("code", npcCode);
        msg.put("plan", day);
        stage.announce(msg);
    }

    public Map<String, Object> seatStatus() {
        int capacity = llm.capacity();
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("capacity", capacity == Integer.MAX_VALUE ? null : capacity);
        int voice = llm.voiceCapacity();
        m.put("voiceCapacity", voice == Integer.MAX_VALUE ? null : voice);
        m.put("used", seats.used());
        m.put("waiting", seats.waiting());
        m.put("breaker", breaker.state());
        m.put("control", control);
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
        speech = unmark(speech);
        List<String> parts = NpcVoiceService.sentences(speech);
        if (parts.size() > MAX_SENTENCES) {
            speech = String.join(" ", parts.subList(0, MAX_SENTENCES));
        }
        return new Said(speech, said.emotion(), said.memory());
    }

    /**
     * 플레이어가 한 말을 섬에 말풍선으로 알린다 (실시간 동기화 S5): 일반 채팅과 같은 검열 · 신고 기록은 섬({@link NpcStage#ask})이 한다.
     * 동행 중에도 섬 모두에게 (S6: 동행 주민이 모든 화면에 같은 자리로 보임). 막힌 말은 보내지 않을 뿐 대화는 그대로 이어진다 (대화창은 말한 사람 것)
     */
    private void ask(PlayerPrincipal me, String npcCode, String message) {
        stage.ask(me.playerId(), npcCode, message, null);
    }

    /**
     * 대사를 섬에 말풍선으로 알린다 (근처 주민에게 보임, 플레이어가 한 말은 {@link #ask} 가 먼저 보냄). 움직임은 알리지 않는다 —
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
        stage.announce(msg); // 동행 중에도 모두에게 (S6: 말풍선은 모든 화면에서 같은 자리의 주민 위에)
        // 주민이 먼저 부탁 · 같이 가기를 제안했으면 고르기 두 버튼 (1025 #8, 쉬는 모드 대답은 rest() 가 버튼을 비운다)
        return new ChatReply(npcCode, said.speech(), said.emotion(), intent.intent(), intent.place(), NpcIntent.offer(intent, said.speech()),
                intent.bye(), null);
    }

    /**
     * 버튼 행동 (설계 10-3). 사전조건 하나라도 아니면 주민다운 거절 대사로 ok=false (오류가 아님):
     * <ul>
     *   <li>같이 하기(같이 가기 · 따라와 · 놀자)는 GPU 대화 모드일 때만 (D9, {@code llm.capacity() > 0}). 끝내기 · 헤어지기는 언제나</li>
     *   <li>주민다운 거절 조건은 데이터 ({@code people/{code}.json} 의 refuse, {@link NpcState#refuse}): 자는 칸 · 물가 · 먼 길 · 기분 · 일 칸 확률 …
     *       싫은 걸 시킨 거절이면 주민 기분이 조금 가라앉는다 (설계 4-3)</li>
     *   <li>같이 가기는 지도의 명소만 · 이미 같이 다니는 중이면 먼저 헤어져야 · 차 · 따라가기는 그 플레이어가 섬에 있어야</li>
     *   <li>놀이는 주민이 할 수 있는 놀이({@code people/{code}.json} 의 play)만 — 아니면 {@code refuse.play_no}. 봇이 있는 놀이({@link #PLAYABLE})만 같이 하고
     *       나머지는 주민다운 말로 미룬다 ({@code refuse.play}). 놀이 입구 대신: 누른 사람이 섬에 있어야 한다 (화면이 바로 놀이로 데려간다)</li>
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
        Instant now = clock.instant();
        // 친밀도 단계로 거절 조건(bond_below) · 버튼 대사 변형이 바뀐다 (설계 9장: 친구는 거절하던 것 일부 수락)
        NpcState.Snapshot st = state.now(npcCode).with("bond", bond(me.playerId(), npcCode, List.of(), 0));
        NpcCompanions.Session mine = companions.owned(npcCode, me.playerId());
        if (mine != null && !mine.live(now)) {
            end(mine, TIMEOUT);
        }
        NpcCompanions.Session with = companions.joined(npcCode, me.playerId(), now); // owner 든 일행이든
        String refuse = null;
        String followId = null;
        NpcPeople.Refuse refused = null;
        if (action.together) {
            java.util.Optional<NpcPeople.Refuse> rule;
            boolean demoFollow = demo.enabled() && action == NpcAction.FOLLOW;
            if (capacity(npcCode) <= 0 && !demoFollow) {
                refuse = "refuse.resting";
            } else if (action == NpcAction.PLAY ? !NpcIntent.GAMES.containsKey(game)
                    : action != NpcAction.FOLLOW && !NpcPersonas.PLACES.containsKey(place)) {
                refuse = "refuse.nowhere";
            } else if (with != null) {
                refuse = "refuse.together"; // 이미 같이 다니는 중 (놀이 중) → 먼저 헤어져야
            } else if (companions.count(npcCode, now) >= NpcCompanions.CAP
                    || (action != NpcAction.PLAY && companions.walking(npcCode, now) != null)) {
                refuse = "refuse.busy"; // 동시 동행 상한 (설계 10-4) · 섬을 걷는 동행은 한 사람만 (S6: 모두가 같은 주민을 봄)
            } else if (!demoFollow && (rule = state.refuse(st, me.playerId(), action, action == NpcAction.PLAY ? game : place,
                    firstTogether(me.playerId(), npcCode) || streak(me.playerId(), npcCode, now))).isPresent()) {
                // 첫 같이 하기 · 확률 거절 두 번 뒤엔 확률 거절을 건너뜀 (잠 · 물가 같은 사실 조건은 그대로, 설계 14-2 9단계)
                refused = rule.get();
                refuse = refused.note();
                if (rule.get().disliked()) {
                    state.event(npcCode, me.playerId(), "dislike");
                }
            } else if (action == NpcAction.PLAY && !NpcPeople.of(npcCode).play().contains(game)) {
                refuse = "refuse.play_no"; // 이 주민은 안 하는 놀이 (데이터, 8-2 버튼 성향)
            } else if (action == NpcAction.PLAY && !PLAYABLE.contains(game)) {
                refuse = "refuse.play"; // 봇이 아직 없는 놀이 → 다음으로 미룸
            } else if (action == NpcAction.PLAY && stage.residentIdOf(me.playerId()) == null) {
                refuse = "refuse.away"; // 놀이는 누른 사람 화면에서 바로 시작 → 섬에 있어야
            } else if (action != NpcAction.GO_WALK && action != NpcAction.PLAY && (followId = stage.residentIdOf(me.playerId())) == null) {
                refuse = "refuse.away"; // 차에 같이 타거나 따라가려면 그 주민이 지금 섬에 있어야 한다
            }
        } else if (action == NpcAction.GO_BACK && with == null) {
            refuse = "refuse.here";
        }
        String player = clean(me.nickname());
        if (action != NpcAction.GO_WALK && action != NpcAction.GO_RIDE) {
            place = "";
        }
        long n = 0;
        NpcCompanions.Session opened = null;
        if (refuse == null && action.together) {
            // 동행 세션 열기: 일행 = 같은 차 · 같은 놀이 방 · 옆에서 같이 걷던 회원 (섬은 세션 잠금 밖에서 부른다)
            // 놀이는 누른 사람 화면에서만 한 판 (주민 = 그 놀이 봇) → 일행 없음, 세션 place 칸에 놀이 id
            n = seq.incrementAndGet();
            boolean play = action == NpcAction.PLAY;
            String from = followId != null ? followId : stage.residentIdOf(me.playerId());
            Set<UUID> party = play ? Set.of() : stage.companionsOf(me.playerId(), PARTY_RADIUS);
            opened = companions.open(npcCode, me.playerId(), party, action, play ? game : place, now,
                    now.plus(play ? PLAY_FOR : action == NpcAction.FOLLOW ? followFor() : WALK_FOR), from, followId, n);
            if (opened == null) {
                refuse = "refuse.busy"; // 동시에 눌러 상한이 막 참
            }
        }
        if (refuse != null) {
            Instant until = null;
            if (refused != null && refused.chance()) {
                streakAdd(me.playerId(), npcCode, now);
                st = st.with("refused", "chance"); // "조금 더 친해지면…" 단서 변형
            }
            if (refused != null && refused.cond().timed()) {
                // 잠 · 일 칸: 그 까닭이 언제 끝나는지 대사에 (자는 칸이면 일어나는 때, 일 칸이면 일이 끝나는 때)
                until = state.clear(st, action, refused);
                if (until != null) {
                    st = st.with("until", "set").with(UNTIL_WORDS, NpcState.words(until));
                }
            }
            Said line = line(me.playerId(), npcCode, refuse, place, game, player, st);
            if (action.together) {
                stats.act(npcCode, action.wire(), refuse); // 거절률 (조건별, 11단계 운영 숫자)
            }
            boolean owner = "refuse.together".equals(refuse) && with != null && with.owner().equals(me.playerId());
            return new ActReply(npcCode, false, action.wire(), "none", "", null, 0, line.speech(), line.emotion(),
                    owner ? List.of(NpcIntent.Button.of("go_back", "👋 그래, 여기서 헤어지자")) : List.of(), false, null,
                    until == null ? null : until.toEpochMilli());
        }
        if (opened != null) {
            together(me.playerId(), npcCode); // 같이 하기 횟수 (다음부턴 첫 같이 하기가 아님) · 연속 거절을 비움
            stats.act(npcCode, action.wire(), null);
        }
        if (action == NpcAction.END) {
            seats.release(me.playerId()); // 대화를 맺으면 자리를 다음 사람에게
        }
        if (action == NpcAction.END || action.together) {
            // 마무리 · 같이 가기: 이 사람의 멈춤을 놓는다 (같이 가는 건 이 사람 화면에서만, 다른 화면은 하던 일로 돌아감)
            NpcHolds.Result released = holds.release(npcCode, me.playerId(), now);
            if (released.changed()) {
                announceHold(me, npcCode, released.until(), null);
            }
        }
        if (action == NpcAction.GO_BACK) {
            // [그래, 가 봐]: owner 면 세션을 닫아 모두의 분신이 돌아감 · 일행이면 그 사람 분신만 돌아감
            n = with.owner().equals(me.playerId()) ? end(with, BACK) : leaveParty(with, me.playerId());
        } else if (opened != null && action == NpcAction.PLAY) {
            n = 0; // 놀이: 섬에서는 안 걷는다 — 화면이 대답(action=play)을 보고 놀이로 들어간다
            playEvents.remove(opened.seq());
        } else if (opened != null) {
            // 동행 알림은 섬 모두에게 (S6): owner 화면(from)이 주민을 몰고, 다른 화면은 owner 가 보내는 자세를 그린다
            stage.announce(companionMsg(opened, false));
        } else {
            n = seq.incrementAndGet();
            Map<String, Object> msg = new LinkedHashMap<>();
            msg.put("t", "npc");
            msg.put("code", npcCode);
            msg.put("seq", n);
            msg.put("act", action.walk);
            msg.put("place", place);
            msg.put("follow", null);
            msg.put("from", stage.residentIdOf(me.playerId()));
            stage.tell(me.playerId(), msg);
        }
        if (action != NpcAction.GO_BACK) {
            scene.record(npcCode, action.walk, place, now, me.playerId());
        }
        Said line = line(me.playerId(), npcCode, "accept." + action.wire(), place, game, player, st);
        return new ActReply(npcCode, true, action.wire(), action.walk, place, followId, n, line.speech(), line.emotion(), List.of(),
                action == NpcAction.END, null);
    }

    // ---- 다시 올 이유 · 품질 보기 (설계 14-2 11단계) ----

    /** 비밀 이야기 노트 주제 (친구가 되면 들려줌, 단계 보상) */
    static final String SECRET = "secret";
    /** 같이 가기 부탁은 실제 이만큼은 같이 다녀야 한 것으로 센다 */
    static final Duration GO_AT_LEAST = Duration.ofMinutes(1);
    /** [부탁 있어?] 대답 상태: asked 새 부탁 · wait 아직 덜 함 · done 끝냄(냥) · none 오늘은 없음 · gift 단짝 선물 */
    static final String ASKED = "asked", WAIT = "wait", DONE = "done", NONE = "none", GIFT = "gift";
    /** 신고 대사 · 까닭 최대 글자 */
    static final int MAX_REPORT = 200;
    private static final Pattern NOTE_ID = Pattern.compile("[a-z0-9_.]{1,96}");

    /** 부탁이 사라지는 때: 실제 하루 (한국시간 오전 5시, 일일 퀘스트와 같은 경계) — 그 전에 받고 못 끝낸 부탁은 사라짐 */
    static Instant since(Instant now) {
        return com.ssafy.seoulisland.mvp.QuestService.periodStart(now);
    }

    /**
     * [부탁 있어?] 대답.
     *
     * @param state       asked · wait · done · none · gift
     * @param label       부탁 한 줄 (캐릭터 밖 안내 말, "💬 몽실 사장에게 말 전하기") · 선물이면 "🎁 나무 의자"
     * @param bells       asked · wait: 들어주면 받을 냥 · done: 받은 냥 (실제 하루 상한으로 줄 수 있음)
     * @param coinBalance done: 받은 뒤 잔액 (없으면 null)
     * @param gift        gift: 받은 꾸미기 아이템 id
     */
    public record RequestReply(String npcCode, String state, String speech, String emotion, String label, int bells, Long coinBalance,
            String gift, String bond, String speechId, String told) {
        RequestReply withSpeechId(String id) {
            return new RequestReply(npcCode, state, speech, emotion, label, bells, coinBalance, gift, bond, id, told);
        }

        /** told: 이 주민에게 전해 달라던 다른 주민 부탁을 전했다는 화면 한 줄 (없으면 null) */
        RequestReply withTold(String line) {
            return new RequestReply(npcCode, state, speech, emotion, label, bells, coinBalance, gift, bond, speechId, line);
        }
    }

    /**
     * [부탁 있어?] (설계 14-2 11단계 R3): 누를 때마다 지금 할 일을 한다.
     * <ol>
     *   <li>단짝이 됐고 선물을 아직 안 받았으면 선물 한 번 (기존 꾸미기 가구) + 집 초대 대사</li>
     *   <li>열린 부탁이 있으면: 했으면(ready) · 가져다주기면(가방에 작물이 있으면) 끝 — 냥(서버 데이터, 친구 이상 1.5배, 실제 하루 상한) +
     *       친밀도 +3 (하루 상한 안). 아직이면 wait 대사</li>
     *   <li>이 섬 날짜 부탁을 이미 끝냈으면 none 대사 (섬 하루 한 번)</li>
     *   <li>아니면 새 부탁 (같은 회원 · 섬 날짜면 늘 같은 부탁, GPU 가 쉬면 같이 하기 부탁은 빼고)</li>
     * </ol>
     * 냥은 화면이 보내지 않는다 — 데이터와 저장소만 정한다. 같은 부탁은 한 번만 냥을 받는다.
     */
    public RequestReply request(PlayerPrincipal me, String npcCode) {
        RequestReply reply = answer(me, npcCode);
        // 찾아가 전하기 (1103): 이 주민에게 [부탁 있어?] 를 눌러도 말을 건 것 — 미니 놀이 입구에서도 전할 수 있게
        String told = told(me.playerId(), npcCode);
        return told == null ? reply : reply.withTold(told);
    }

    private RequestReply answer(PlayerPrincipal me, String npcCode) {
        if (!props.enabled()) {
            throw new ApiProblem(503, "NPC_DISABLED", "NPC 대화가 꺼져 있어요.");
        }
        NpcPersonas.find(npcCode).orElseThrow(() -> new ApiProblem(404, "NPC_NOT_FOUND", "그런 NPC 는 없어요."));
        NpcRequests.Person person = NpcRequests.of(npcCode);
        if (person == null) {
            throw new ApiProblem(404, "NPC_NOT_FOUND", "그런 NPC 는 없어요.");
        }
        long retryAfter = acquire(me.playerId());
        if (retryAfter > 0) {
            throw new ApiProblem(429, "RATE_LIMITED", "말을 너무 빨리 걸고 있어요. 잠시 뒤에 다시 해 주세요.",
                    Map.of("retryAfterSeconds", retryAfter));
        }
        UUID player = me.playerId();
        Instant now = clock.instant();
        long day = NpcState.day(now);
        Instant since = since(now);
        String stage = bond(player, npcCode, List.of(), 0);
        try {
            if ("close".equals(stage) && !requests.gifted(player, npcCode) && requests.gift(player, npcCode, person.gift().item())) {
                log.info("npc.request npc={} state=gift item={}", npcCode, person.gift().item());
                return new RequestReply(npcCode, GIFT, person.gift().line(), emotion(person.gift().emotion()), "🎁 " + giftName(person.gift().item()),
                        0, null, person.gift().item(), stage, null, null);
            }
            NpcRequestStore.Row cur = requests.current(player, npcCode, day, since);
            NpcRequests.Request r = cur == null ? null : NpcRequests.find(npcCode, cur.requestId());
            if (cur != null && !cur.done() && r != null) {
                if (NpcRequestStore.READY.equals(cur.state()) || NpcRequests.DELIVER.equals(cur.kind())) {
                    try {
                        NpcRequestStore.Paid paid = requests.finish(player, cur, NpcRequests.reward(r, stage), NpcRequests.DATA.dayCap(), since, now);
                        if (paid != null) {
                            String after = bond(player, npcCode,
                                    List.of(liked(npcCode, "request") ? NpcBondStore.LIKED : NpcBondStore.REQUEST), day);
                            log.info("npc.request npc={} state=done kind={} bells={}", npcCode, r.kind(), paid.bells());
                            journal.record(npcCode, player, NpcJournalStore.REQUEST, plainLabel(NpcRequests.label(r))); // 공개 일지 (S6)
                            return new RequestReply(npcCode, DONE, r.thanks(), emotion(r.emotion()), NpcRequests.label(r), paid.bells(),
                                    paid.balance(), null, after, null, null);
                        }
                    } catch (ApiProblem e) {
                        if (!"INSUFFICIENT_ITEM".equals(e.code())) {
                            throw e;
                        }
                    }
                }
                return new RequestReply(npcCode, WAIT, person.later(), "neutral", NpcRequests.label(r), NpcRequests.reward(r, stage), null, null,
                        stage, null, null);
            }
            if (cur == null) {
                NpcRequests.Request fresh = NpcRequests.pick(npcCode, player, day, capacity(npcCode) > 0);
                if (fresh != null && requests.open(player, npcCode, day, fresh, now)) {
                    log.info("npc.request npc={} state=asked kind={}", npcCode, fresh.kind());
                    return new RequestReply(npcCode, ASKED, person.ask(fresh), emotion(fresh.emotion()), NpcRequests.label(fresh),
                            NpcRequests.reward(fresh, stage), null, null, stage, null, null);
                }
            }
            return new RequestReply(npcCode, NONE, person.none(), "happy", null, 0, null, null, stage, null, null);
        } catch (ApiProblem e) {
            throw e;
        } catch (RuntimeException e) {
            log.warn("NPC 부탁 처리 실패 npc={}: {}", npcCode, e.getMessage());
            throw unavailable();
        }
    }

    /** 단짝 선물 이름 (shared/customization.json 가구 · npc/requests.json gift) */
    static String giftName(String item) {
        return switch (item) {
            case "iron_wood_bench" -> "철제 원목 벤치";
            case "darkwood_bureau" -> "다크우드 뷰로 책상";
            case "wood_iron_wagon" -> "원목 철제 왜건";
            case "birch_stump_stool" -> "자작나무 그루터기 스툴";
            case "cream_sofa" -> "크림 2인 소파";
            case "mushroom_stump" -> "버섯 그루터기";
            case "lily_flower_stand" -> "백합 플라워 스탠드";
            case "wood_iron_drawers" -> "원목 철제 서랍장";
            case "white_button_bench" -> "화이트 버튼 벤치";
            case "oak_barrel" -> "오크통";
            case "fruit_drink_jar" -> "과일 음료 유리병";
            case "tourist_binoculars" -> "관광 쌍안경";
            case "white_office_desk" -> "화이트 사무용 책상";
            case "wood_full_mirror" -> "원목 전신거울";
            case "glass_terrarium" -> "유리 테라리움";
            case "log_armchair" -> "통나무 암체어";
            case "hanging_macrame_planter" -> "행잉 마크라메 화분";
            case "wood_iron_low_table" -> "원목 철제 좌식 테이블";
            case "rattan_basket" -> "라탄 바구니";
            case "pressed_flower_frame" -> "압화 액자";
            case "star_garland" -> "별 가랜드";
            case "full_moon_lamp" -> "보름달 조명";
            case "wood_music_stand" -> "원목 악보대";
            default -> item;
        };
    }

    /**
     * 대화창 [부탁 있어?] 단추 상태 (GET mode 의 request): state new(아직 안 받음) · open(받음) · ready(했음 — 알리면 끝) · done(오늘 끝냄) ·
     * gift(단짝 선물이 기다림), kind · label · item(가져다주기 작물 이름). DB 가 안 되면 null (화면은 기본 단추)
     */
    private Map<String, Object> requestStatus(UUID player, String npcCode, Instant now) {
        try {
            Map<String, Object> m = new LinkedHashMap<>();
            String stage = bond(player, npcCode, List.of(), 0);
            NpcRequestStore.Row cur = requests.current(player, npcCode, NpcState.day(now), since(now));
            NpcRequests.Request r = cur == null ? null : NpcRequests.find(npcCode, cur.requestId());
            if ("close".equals(stage) && !requests.gifted(player, npcCode)) {
                m.put("state", GIFT);
            } else if (cur == null || r == null) {
                m.put("state", "new");
            } else {
                m.put("state", cur.done() ? DONE : cur.state());
                m.put("kind", r.kind());
                m.put("label", NpcRequests.label(r));
                if (NpcRequests.DELIVER.equals(r.kind())) {
                    m.put("item", NpcRequests.ITEMS.getOrDefault(r.item(), r.item()));
                }
            }
            return m;
        } catch (RuntimeException e) {
            log.warn("NPC 부탁 읽기 실패 npc={}: {}", npcCode, e.getMessage());
            return null;
        }
    }

    /** 찾아가 전하기: 이 주민에게 말을 건 회원의 열린 tell 부탁(이 주민에게 전하기)을 ready 로 → 화면 안내 한 줄 (없으면 null) */
    private String told(UUID player, String npcCode) {
        List<String> from = progress(player, NpcRequests.TELL, npcCode, null);
        if (from.isEmpty()) {
            return null;
        }
        String names = from.stream().distinct().map(c -> NpcPeople.of(c).name()).collect(java.util.stream.Collectors.joining(" · "));
        return "📝 " + names + "의 말을 전했어요 — 돌아가서 알려 주면 부탁 끝!";
    }

    /** 부탁을 했음 (ready). DB 가 안 되면 아무것도 안 함 */
    private List<String> progress(UUID player, String kind, String goal, String npc) {
        try {
            return requests.progress(player, kind, goal, npc, since(clock.instant()));
        } catch (RuntimeException e) {
            log.warn("NPC 부탁 저장 실패 kind={}: {}", kind, e.getMessage());
            return List.of();
        }
    }

    /** 대사 신고 요청: speech 신고할 대사 · mode talk · rest · note 노트 변형 id (쉬는 모드) · reason 까닭 (선택) */
    public record ReportRequest(String speech, String mode, String note, String reason) {
    }

    /**
     * 대사 신고 (설계 14-2 11단계 R8): 대화창 주민 대답의 [신고] → {@code npc_reports} 한 줄 (관리자 목록).
     * 대사 1~200자 · 모드는 talk · rest 만 · 노트 id 는 이 주민 노트 id 모양일 때만 남긴다 (아니면 버림)
     */
    public void report(PlayerPrincipal me, String npcCode, ReportRequest req) {
        NpcPersonas.find(npcCode).orElseThrow(() -> new ApiProblem(404, "NPC_NOT_FOUND", "그런 NPC 는 없어요."));
        String speech = clean(req == null ? null : req.speech());
        if (speech.isEmpty() || speech.length() > MAX_REPORT) {
            throw new ApiProblem(400, "INVALID_REPORT", "신고할 대사가 없어요.");
        }
        long retryAfter = acquire(me.playerId());
        if (retryAfter > 0) {
            throw new ApiProblem(429, "RATE_LIMITED", "너무 빨리 신고하고 있어요. 잠시 뒤에 다시 해 주세요.", Map.of("retryAfterSeconds", retryAfter));
        }
        String mode = REST.equals(req.mode()) ? REST : TALK;
        String note = req.note() != null && NOTE_ID.matcher(req.note()).matches() && req.note().startsWith(npcCode + ".") ? req.note() : null;
        String reason = clean(req.reason());
        // 신고 사유는 플레이어가 쓴 글이라 개인정보 · 비밀값을 가려 저장한다 (3단계, 관리자 화면에 원문이 안 보이게)
        reports.save(me.playerId(), npcCode, mode, note, NpcPrivacy.redact(speech, MAX_REPORT),
                reason.isEmpty() ? null : NpcPrivacy.redact(reason, MAX_REPORT));
        log.info("npc.report npc={} mode={} note={}", npcCode, mode, note);
    }

    // ---- 거절을 이해할 수 있게 (설계 14-2 9단계) ----

    /** 이 사람이 이 주민과 같이 하기를 한 번도 안 받아 봤나 (npc_bonds 의 같이 하기 횟수 0). DB 가 안 되면 false (예전처럼) */
    private boolean firstTogether(UUID player, String npcCode) {
        try {
            return bonds.load(player, npcCode).together() == 0;
        } catch (RuntimeException e) {
            log.warn("NPC 친밀도 읽기 실패 npc={}: {}", npcCode, e.getMessage());
            return false;
        }
    }

    /** 같이 하기를 받아들임: 횟수 +1 · 연속 거절 비움 */
    private void together(UUID player, String npcCode) {
        chanceRefusals.remove(npcCode + ":" + player);
        bond(player, npcCode, List.of(NpcBondStore.TOGETHER), NpcState.day(clock.instant()));
    }

    /** 실제 {@link #STREAK_WINDOW} 안에 확률 거절을 {@value #STREAK}번 받았나 (그러면 이번엔 확률 거절 없음) */
    private boolean streak(UUID player, String npcCode, Instant now) {
        Deque<Instant> d = chanceRefusals.get(npcCode + ":" + player);
        if (d == null) {
            return false;
        }
        synchronized (d) {
            d.removeIf(at -> !at.isAfter(now.minus(STREAK_WINDOW)));
            return d.size() >= STREAK;
        }
    }

    private void streakAdd(UUID player, String npcCode, Instant now) {
        if (chanceRefusals.size() > 10_000) {
            chanceRefusals.clear(); // 끝없이 늘지 않게 (상한은 잠깐 잊어도 된다)
        }
        Deque<Instant> d = chanceRefusals.computeIfAbsent(npcCode + ":" + player, k -> new ArrayDeque<>());
        synchronized (d) {
            d.addLast(now);
        }
    }

    /**
     * 버튼 하나의 미리 보이기.
     *
     * @param state  ok 누르면 됨 · soon 시간이 지나면 됨 · no 지금은 안 됨
     * @param until  soon: 풀리는 서버 시각 ms
     * @param clock  soon: 풀리는 섬 시각 "HH:mm"
     * @param when   soon: 버튼 문구에 쓰는 섬 시각 ("아침 5시")
     * @param doing  soon · no: 지금 하는 일 (sleep · work … — 화면이 💤 · 🛠️ 를 고름)
     * @param note   soon · no: 까닭 노트 주제 (refuse.sleepy · button.resting …)
     * @param speech soon · no: 주민다운 이유 한 줄 (그 노트에서, 누르기 전에 보임)
     */
    public record ButtonState(String state, Long until, String clock, String when, String doing, String note, String speech) {
        static final ButtonState READY = new ButtonState(OK, null, null, null, null, null, null);
    }

    /**
     * 대화창을 열 때 (설계 14-2 9단계): 지금 모드 · 같이 하기 버튼마다 { ok | soon(until) | no(까닭) } · 이 주민과 잡은 약속.
     * 확률 거절은 미리 보이지 않는다 (누르기 전엔 모름). GPU 가 쉬면 버튼을 숨기지 않고 모두 no + {@code button.resting} 한 줄
     */
    public Map<String, Object> status(PlayerPrincipal me, String npcCode) {
        NpcPersonas.find(npcCode).orElseThrow(() -> new ApiProblem(404, "NPC_NOT_FOUND", "그런 NPC 는 없어요."));
        Instant now = clock.instant();
        NpcState.Snapshot st = state.now(npcCode).with("bond", bond(me.playerId(), npcCode, List.of(), 0));
        Map<String, ButtonState> buttons = new LinkedHashMap<>();
        Map<String, String> lines = new java.util.HashMap<>(); // 같은 까닭은 같은 한 줄
        for (NpcAction a : TOGETHER_ACTIONS) {
            buttons.put(a.wire(), preview(me.playerId(), npcCode, a, st, now, lines));
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("mode", ai(npcCode) ? mode(me) : REST); // 17명은 늘 쉬는 모드 (7단계)
        out.put("now", now.toEpochMilli());
        out.put("buttons", buttons);
        NpcPromises.Promise p = promises.of(npcCode, me.playerId(), now);
        out.put("promise", p == null ? null : Map.of("action", p.action().wire(), "place", p.place(), "at", p.at().toEpochMilli(),
                "clock", NpcState.clock(p.at()), "when", NpcState.label(p.at())));
        out.put("request", requestStatus(me.playerId(), npcCode, now));
        return out;
    }

    /** 버튼 하나 미리 보기: GPU 쉼 → 이미 같이 다님 → 상한 → 확률 아닌 거절 조건 (시간 칸이면 soon, 아니면 no) */
    private ButtonState preview(UUID me, String npcCode, NpcAction a, NpcState.Snapshot st, Instant now, Map<String, String> lines) {
        if (capacity(npcCode) <= 0) {
            return no(npcCode, "button.resting", st, lines);
        }
        if (companions.joined(npcCode, me, now) != null) {
            return no(npcCode, "refuse.together", st, lines);
        }
        if (companions.count(npcCode, now) >= NpcCompanions.CAP) {
            return no(npcCode, "refuse.busy", st, lines);
        }
        java.util.Optional<NpcPeople.Refuse> rule = state.fixed(st, a);
        if (rule.isEmpty()) {
            return ButtonState.READY;
        }
        Instant until = rule.get().cond().timed() ? state.clear(st, a, null) : null;
        if (until == null) {
            return no(npcCode, rule.get().note(), st, lines);
        }
        // 이유 한 줄의 '언제'는 그 까닭이 끝나는 때 (철이: 버튼은 쉬는 날 오후 2시부터지만 "다섯 시에 일어난다")
        Instant ends = state.clear(st, a, rule.get());
        NpcState.Snapshot at = st.with("until", "set").with(UNTIL_WORDS, NpcState.words(ends == null ? until : ends));
        return new ButtonState(SOON, until.toEpochMilli(), NpcState.clock(until), NpcState.label(until), st.doing(), rule.get().note(),
                peek(npcCode, rule.get().note(), at, lines));
    }

    private ButtonState no(String npcCode, String note, NpcState.Snapshot st, Map<String, String> lines) {
        return new ButtonState(NO, null, null, null, st.doing(), note, peek(npcCode, note, st, lines));
    }

    /** 노트 한 줄을 미리 본다 (되풀이 막기 목록은 안 건드림). 자리표시는 비우거나 시각 말로 */
    private String peek(String npcCode, String key, NpcState.Snapshot st, Map<String, String> lines) {
        return lines.computeIfAbsent(key, k -> {
            NpcNotes.Pick pick = NpcNotes.line(npcCode, k, List.of(), st.tags());
            if (pick == null) {
                return "";
            }
            return pick.reply().text().replace("{place}", "").replace("{game}", "").replace("{name}", "")
                    .replace("{until}", st.tag(UNTIL_WORDS) == null ? "" : st.tag(UNTIL_WORDS)).replaceAll("\\s+([,.!?])", "$1").strip();
        });
    }

    /** 약속 잡기 요청: action go_walk · place 명소 id */
    public record PromiseRequest(String action, String place) {
    }

    /**
     * 약속 잡기 대답.
     *
     * @param at    약속 서버 시각 ms
     * @param clock 약속 섬 시각 "HH:mm"
     * @param when  약속 섬 시각 말 ("아침 5시")
     */
    public record PromiseReply(String npcCode, String action, String place, long at, String clock, String when, String speech,
            String emotion) {
    }

    /**
     * [약속 잡기 ▸ 장소] (설계 14-2 9단계): 그 버튼이 지금 soon(잠 · 일 칸처럼 시간 때문에 안 됨)일 때만 잡힌다 — 아니면 {@code 409 NPC_NO_PROMISE}.
     * 풀리는 시각에 약속을 서버 메모리에 두고 ({@link NpcPromises}, 한 사람 · 한 주민 하나), 주민은 {@code accept.promise} 노트로 대답한다.
     * 그 시각에 섬에 있으면 주민이 먼저 말 걸고 같이 간다 ({@link #promiseTick})
     */
    public PromiseReply promise(PlayerPrincipal me, String npcCode, PromiseRequest req) {
        if (!props.enabled()) {
            throw new ApiProblem(503, "NPC_DISABLED", "NPC 대화가 꺼져 있어요.");
        }
        NpcPersonas.find(npcCode).orElseThrow(() -> new ApiProblem(404, "NPC_NOT_FOUND", "그런 NPC 는 없어요."));
        NpcAction action = NpcAction.of(req == null ? null : req.action()).filter(PROMISABLE::contains)
                .orElseThrow(() -> new ApiProblem(400, "INVALID_ACTION", "그런 약속은 없어요."));
        String place = req.place() == null ? "" : req.place().strip();
        if (!NpcPersonas.PLACES.containsKey(place)) {
            throw new ApiProblem(400, "INVALID_PLACE", "그런 곳은 없어요.");
        }
        long retryAfter = acquire(me.playerId());
        if (retryAfter > 0) {
            throw new ApiProblem(429, "RATE_LIMITED", "말을 너무 빨리 걸고 있어요. 잠시 뒤에 다시 해 주세요.",
                    Map.of("retryAfterSeconds", retryAfter));
        }
        Instant now = clock.instant();
        NpcState.Snapshot st = state.now(npcCode).with("bond", bond(me.playerId(), npcCode, List.of(), 0));
        ButtonState b = preview(me.playerId(), npcCode, action, st, now, new java.util.HashMap<>());
        if (!SOON.equals(b.state())) {
            throw new ApiProblem(409, "NPC_NO_PROMISE", "지금은 약속을 잡을 수 없어요.");
        }
        Instant at = Instant.ofEpochMilli(b.until());
        if (!promises.put(new NpcPromises.Promise(npcCode, me.playerId(), action, place, at))) {
            throw new ApiProblem(503, "NPC_UNAVAILABLE", "NPC 가 지금은 대답하기 어려워요.");
        }
        Said line = line(me.playerId(), npcCode, "accept.promise", place, "", clean(me.nickname()),
                st.with("until", "set").with(UNTIL_WORDS, NpcState.words(at)));
        return new PromiseReply(npcCode, action.wire(), place, at.toEpochMilli(), NpcState.clock(at), NpcState.label(at), line.speech(),
                line.emotion());
    }

    /** 이 사람이 이 주민과 잡은 약속 (테스트 · 관리용, 없으면 null) */
    NpcPromises.Promise promiseOf(String npcCode, UUID player) {
        return promises.of(npcCode, player, clock.instant());
    }

    /**
     * 약속 지키기 (2초마다, 설계 14-2 9단계): 시각이 된 약속의 플레이어가 섬에 있고 · GPU 가 있고 · 그 주민과 같이 다니는 중이 아니고 ·
     * 사실 거절 조건이 풀렸으면 동행 세션을 열고 owner 에게만 {@code { companion:"start", join:true, promise:true, say }} — 분신이 owner 옆에
     * 나타나 {@code button.promise} 한마디 하고 같이 간다 (확률 거절 없음). 친밀도 +2. 못 지키면 실제 {@link NpcPromises#KEEP} 동안 기다렸다 사라진다
     */
    @Scheduled(fixedDelay = 2_000)
    void promiseTick() {
        com.ssafy.seoulisland.ops.role.MainJobGate.runLocal(mainJobGate, this::promiseTickNow);
    }

    void promiseTickNow() {
        Instant now = clock.instant();
        for (NpcPromises.Promise p : promises.due(now)) {
            String resident = stage.residentIdOf(p.player());
            if (resident == null || capacity(p.npc()) <= 0 || companions.joined(p.npc(), p.player(), now) != null
                    || companions.walking(p.npc(), now) != null) {
                continue; // 섬에 없음 · GPU 쉼 · 이미 같이 다님 · 다른 사람과 같이 가는 중 → 기다림
            }
            NpcState.Snapshot st = state.now(p.npc()).with("bond", bond(p.player(), p.npc(), List.of(), 0));
            if (state.fixed(st, p.action()).isPresent()) {
                continue; // 아직 사실 조건이 안 풀림 (기분 등) → 기다림
            }
            long n = seq.incrementAndGet();
            String follow = p.action() == NpcAction.FOLLOW ? resident : null;
            NpcCompanions.Session opened = companions.open(p.npc(), p.player(), Set.of(), p.action(), p.place(), now,
                    now.plus(p.action() == NpcAction.FOLLOW ? followFor() : WALK_FOR), resident, follow, n);
            if (opened == null) {
                continue; // 동시 동행 상한 → 기다림
            }
            promises.remove(p);
            together(p.player(), p.npc());
            String kept = bond(p.player(), p.npc(), List.of(NpcBondStore.PROMISE), NpcState.day(now));
            Said line = line(p.player(), p.npc(), "button.promise", p.place(), "", "", st.with("bond", kept));
            Map<String, Object> msg = companionMsg(opened, true);
            msg.put("promise", true);
            msg.put("say", line.speech());
            msg.put("emo", line.emotion());
            stage.announce(msg); // 모두에게 (S6) — 약속 알림(토스트)은 owner 화면(from)만 띄운다
            scene.record(p.npc(), p.action().walk, p.place(), now, p.player());
        }
    }

    /**
     * 동행 행동 알림 {@code { t:"npc", code, seq, act, place, follow, from, companion:"start", join }} (섬 모두에게, S6).
     * from(owner 주민 id) 화면은 이 행동대로 주민을 걸리고 {@code npc.pose} 를 보내고, 다른 화면은 주민을 그 자세로 그린다 (원격 주민).
     * join: owner 옆에서 나타남 (약속 시각)
     */
    private Map<String, Object> companionMsg(NpcCompanions.Session s, boolean join) {
        Map<String, Object> msg = new LinkedHashMap<>();
        msg.put("t", "npc");
        msg.put("code", s.npc());
        msg.put("seq", join ? seq.incrementAndGet() : s.seq());
        msg.put("act", s.action().walk);
        msg.put("place", s.place());
        msg.put("follow", s.follow());
        msg.put("from", s.from());
        msg.put("companion", "start");
        msg.put("join", join);
        return msg;
    }

    /**
     * 동행 세션 끝 (설계 10-4): 닫고 owner + 일행에게 {@code { companion:"end", act:"go_home", say }} — 분신이 "그럼 난 다시 일하러 갈게"
     * ({@code button.leave} 노트) 하고 공용 주민의 계획표 자리로 합류한다. [그래, 가 봐] · 시간이 다 됨이면 같이 다녀온 것으로
     * owner · 일행 친밀도 +5 (설계 9장) · owner 쪽 기분 together (4-3). owner 가 섬을 나가 끝나면 둘 다 없음.
     * 이미 닫혔으면 아무것도 안 함 (한 동행에 한 번). 알림 번호를 돌려준다 (안 닫았으면 0)
     */
    long end(NpcCompanions.Session s, String why) {
        if (s == null || companions.close(s.npc(), s.owner(), s) == null) {
            return 0;
        }
        boolean play = s.action() == NpcAction.PLAY;
        playEvents.remove(s.seq());
        // 같이 다녀옴: [그래, 가 봐] · 시간 다 됨 → +5. 같이 놀이: 한 판 끝까지 했을 때만 +5 (설계 9장 · 12장)
        if (play ? FINISH.equals(why) : !LEFT.equals(why)) {
            long day = NpcState.day(clock.instant());
            for (UUID p : s.audience()) {
                // 6인방 취향 장소 · 놀이면 +5 대신 +6 (4번 작업 5단계)
                bond(p, s.npc(), List.of(liked(s.npc(), s.place()) ? NpcBondStore.LIKED : play ? NpcBondStore.PLAY : NpcBondStore.COMPANION), day);
            }
            state.event(s.npc(), s.owner(), "together");
            // 공개 일지 (S6): 같이 다녀옴 · 같이 놀이 — 장소 · 놀이 이름은 서버 데이터
            String subject = play ? gameTitle(s.place()) : NpcPersonas.PLACES.getOrDefault(s.place(), s.place());
            for (UUID p : s.audience()) {
                journal.record(s.npc(), p, play ? NpcJournalStore.PLAY : NpcJournalStore.GO, subject);
            }
            // 부탁 (11단계): 이 주민이 owner 에게 부탁한 같이 가기 · 같이 놀기를 했음 — 같이 가기는 실제 1분은 같이 다녀야 (눌렀다 바로 [그래, 가 봐] 는 안 셈)
            if (play || !Duration.between(s.startedAt(), clock.instant()).minus(GO_AT_LEAST).isNegative()) {
                progress(s.owner(), play ? NpcRequests.PLAY : NpcRequests.GO, s.place(), s.npc());
            }
        }
        if (play) {
            return 0; // 놀이는 섬에 분신이 없었다 → 돌아가는 알림 없음 (화면이 놀이에서 나오면 공용 주민이 그대로 있음)
        }
        long n = seq.incrementAndGet();
        Map<String, Object> msg = new LinkedHashMap<>();
        msg.put("t", "npc");
        msg.put("code", s.npc());
        msg.put("seq", n);
        msg.put("act", NpcAction.GO_BACK.walk);
        msg.put("companion", "end");
        msg.put("why", why);
        // owner 가 [그래, 가 봐] 를 눌렀으면 owner 는 대화창에서 수락 대사를 보므로 말풍선은 일행에게만 (from = owner)
        msg.put("from", BACK.equals(why) ? stage.residentIdOf(s.owner()) : null);
        Said leave = line(s.owner(), s.npc(), "button.leave", s.place(), "", "", state.now(s.npc()));
        msg.put("say", leave.speech());
        msg.put("emo", leave.emotion());
        // 마지막 자세 · 서버 시각 (S6): 모든 화면이 같은 자리에서 같은 시각에 계획표 자리로 따라잡기 시작
        Pose last = poses.remove(s.npc());
        if (last != null && last.owner().equals(s.owner())) {
            msg.put("x", last.x());
            msg.put("z", last.z());
        }
        msg.put("at", clock.millis());
        stage.announce(msg);
        scene.record(s.npc(), NpcAction.GO_BACK.walk, "", clock.instant(), s.owner());
        return n;
    }

    /**
     * 같이 놀이 이벤트 (설계 12장 훅): game 놀이 id · event {@link #PLAY_EVENTS} 중 하나 · won 주민이 이겼나 (finish 만) ·
     * gap 주민과 나의 결승 시간 차(초, finish 만 · 모르면 null). 화면 값이라 꾸밈(한마디 · 소감)에만 쓴다 — 보상 · 기록에 안 씀
     */
    public record PlayRequest(String game, String event, Boolean won, Double gap, Integer rank, Integer npcRank, Integer kills,
            Integer npcKills, Boolean byNpc) {
        public PlayRequest(String game, String event, Boolean won) {
            this(game, event, won, null);
        }

        public PlayRequest(String game, String event, Boolean won, Double gap) {
            this(game, event, won, gap, null, null, null, null, null);
        }
    }

    /** 배틀 결승 사실 (화면 값, 꾸밈에만): rank · npcRank 1~8 등수 (아직 살아 있으면 null) · kills · npcKills 0~7 · byNpc 주민이 나를 쓰러뜨림 */
    static String battleWords(PlayRequest req, String player, boolean won) {
        Integer rank = small(req.rank(), 1, 8), npcRank = small(req.npcRank(), 1, 8), kills = small(req.kills(), 0, 7), npcKills = small(req.npcKills(), 0, 7);
        StringBuilder b = new StringBuilder("배틀이 끝났음 · ");
        b.append(npcRank == null ? (won ? "너는 끝까지 살아남았음" : "너는 탈락했음") : "너는 " + npcRank + "등");
        if (npcKills != null) {
            b.append("(").append(npcKills).append("명 쓰러뜨림)");
        }
        b.append(" · ").append(player).append("은(는) ").append(rank == null ? (won ? "먼저 탈락했음" : "끝까지 살아남았음") : rank + "등");
        if (kills != null) {
            b.append("(").append(kills).append("명 쓰러뜨림)");
        }
        if (Boolean.TRUE.equals(req.byNpc())) {
            b.append(" · 네가 ").append(player).append("을(를) 직접 쓰러뜨렸음");
        }
        return b.toString();
    }

    private static Integer small(Integer v, int min, int max) {
        return v == null || v < min || v > max ? null : v;
    }

    /**
     * 놀이 이벤트 대답.
     *
     * @param speech 주민 한마디 (없으면 빈 문자열 — 앞지르기가 너무 잦음 · 놀이 세션 없음 · 그만둠 · LLM 실패)
     * @param ended  이 이벤트로 놀이 세션이 닫힘 (finish · quit · 시간 다 됨)
     * @param recap  finish 만: 섬으로 돌아온 뒤 주민이 옆에서 한 번 더 하는 소감 (노트 {@code play.<game>.recap}, 없으면 빈 문자열)
     */
    public record PlayReply(String npcCode, String speech, String emotion, boolean ended, String recap) {
        public PlayReply(String npcCode, String speech, String emotion, boolean ended) {
            this(npcCode, speech, emotion, ended, "");
        }
    }

    /** 결승 시간 차(초) → 노트 조건 margin: close 1초 안 · big 5초 넘게 · normal (모르면 null) */
    static String margin(Double gap) {
        if (gap == null || gap.isNaN() || gap < 0 || gap > 600) {
            return null;
        }
        return gap < 1.0 ? "close" : gap > 5.0 ? "big" : "normal";
    }

    /** LLM 에 줄 결승 사실 한 줄: "1.2초 차이로 아슬아슬하게" (모르면 빈 문자열) */
    static String marginWords(Double gap) {
        String m = margin(gap);
        if (m == null) {
            return "";
        }
        String sec = String.format(java.util.Locale.ROOT, "%.1f초 차이로 ", gap);
        return sec + switch (m) {
            case "close" -> "아슬아슬하게 ";
            case "big" -> "크게 ";
            default -> "";
        };
    }

    /**
     * 같이 놀이 한 판의 순간들 (설계 12장). [같이 놀자 ▸ 카트] 를 받아들여 열린 놀이 세션의 owner 만 부른다.
     * <ul>
     *   <li>한마디: 노트 {@code play.<game>.<event>} ({@code kind: button}) — 없는 순간은 LLM 한마디 (같이 놀이는 대화 모드에서만 시작하므로 LLM 이 있다)</li>
     *   <li>앞지르기(ahead · behind)는 {@link #PLAY_GAP} 안에 또 오면 말없이 넘긴다</li>
     *   <li>finish: 주민의 오늘 한 일 "누군가와 카트 타서 졌음" ({@link NpcScene}) · 세션을 닫고 친밀도 +5 (owner + 일행) · 기분 together</li>
     *   <li>quit: 중간에 그만둠 → 세션만 닫음 (친밀도 · 오늘 한 일 없음)</li>
     * </ul>
     */
    public PlayReply play(PlayerPrincipal me, String npcCode, PlayRequest req) {
        if (!props.enabled()) {
            throw new ApiProblem(503, "NPC_DISABLED", "NPC 대화가 꺼져 있어요.");
        }
        NpcPersonas.Persona persona = NpcPersonas.find(npcCode)
                .orElseThrow(() -> new ApiProblem(404, "NPC_NOT_FOUND", "그런 NPC 는 없어요."));
        String event = req == null || req.event() == null ? "" : req.event().strip();
        if (!PLAY_EVENTS.contains(event)) {
            throw new ApiProblem(400, "INVALID_PLAY_EVENT", "그런 놀이 순간은 없어요.");
        }
        String game = req.game() == null ? "" : req.game().strip();
        Instant now = clock.instant();
        NpcCompanions.Session s = companions.owned(npcCode, me.playerId());
        if (s == null || s.action() != NpcAction.PLAY || !s.place().equals(game)) {
            return new PlayReply(npcCode, "", "neutral", true); // 같이 놀고 있지 않음 (다시 켠 서버 · 시간 다 됨)
        }
        if (!s.live(now)) {
            end(s, TIMEOUT);
            return new PlayReply(npcCode, "", "neutral", true);
        }
        if (QUIT.equals(event)) {
            end(s, QUIT);
            return new PlayReply(npcCode, "", "neutral", true);
        }
        boolean finish = FINISH.equals(event);
        if ("ahead".equals(event) || "behind".equals(event)) {
            Instant last = playEvents.get(s.seq());
            if (last != null && now.isBefore(last.plus(PLAY_GAP))) {
                return new PlayReply(npcCode, "", "neutral", false);
            }
            playEvents.put(s.seq(), now);
        }
        boolean won = Boolean.TRUE.equals(req.won());
        Double gap = finish ? req.gap() : null;
        NpcState.Snapshot st = state.now(npcCode).with("bond", bond(me.playerId(), npcCode, List.of(), 0));
        if (finish) {
            st = st.with("played", won ? "won" : "lost");
            if (margin(gap) != null) {
                st = st.with("margin", margin(gap));
            }
            if (Boolean.TRUE.equals(req.byNpc())) {
                st = st.with("ko", "npc"); // 배틀에서 주민이 나를 쓰러뜨림 → "아까 내가 잡아서 미안!"
            }
        }
        String player = clean(me.nickname());
        Said line = playLine(me.playerId(), persona, game, event, player, st, won, gap, finish && "battle".equals(game) ? req : null);
        String recap = "";
        if (finish) {
            scene.record(npcCode, won ? "play_won" : "play_lost", game, now, me.playerId());
            end(s, FINISH);
            String key = "play." + game + ".recap";
            if (NpcNotes.line(npcCode, key, recentOf(me, npcCode), st.tags()) != null) {
                recap = line(me.playerId(), npcCode, key, "", game, player, st).speech(); // 섬에 돌아와서 한 번 더 (놀이 화면 말과 다른 노트)
            }
        }
        return new PlayReply(npcCode, line.speech(), line.emotion(), finish, recap);
    }

    /**
     * 놀이 순간 한마디: 노트 {@code play.<game>.<event>} 가 있으면 노트, 없으면 LLM 한 줄 (결승이면 시간 차까지 알려 줌).
     * LLM 이 실패하거나 걸러지면 대체 노트 {@code play.<game>.<event>.fallback} (6인방). 다 없으면 빈 대사 (놀이는 그대로)
     */
    Said playLine(UUID me, NpcPersonas.Persona persona, String game, String event, String player, NpcState.Snapshot st, boolean won, Double gap) {
        return playLine(me, persona, game, event, player, st, won, gap, null);
    }

    /** battle: 배틀 결승이면 순위 · 킬 (아니면 null) */
    Said playLine(UUID me, NpcPersonas.Persona persona, String game, String event, String player, NpcState.Snapshot st, boolean won, Double gap,
            PlayRequest battle) {
        String npcCode = st.code();
        String main = "play." + game + "." + event;
        if (NpcNotes.line(npcCode, main, List.of(), st.tags()) != null) {
            return line(me, npcCode, main, "", game, player, st);
        }
        String key = main + ".fallback";
        boolean note = NpcNotes.line(npcCode, key, List.of(), st.tags()) != null;
        if (!ai(npcCode)) {
            return note ? line(me, npcCode, key, "", game, player, st) : new Said("", "neutral", ""); // AI 주민이 아니면 LLM 을 안 부른다 (7단계)
        }
        String gameName = NpcIntent.GAME_NAMES.getOrDefault(game, game);
        String by = marginWords(gap);
        String what = switch (event) {
            case "start" -> "battle".equals(game) ? "배틀 연습 경기가 막 시작했음" : gameName + " 경주가 막 출발했음";
            case "ahead" -> "네가 " + player + "을(를) 앞질러 앞서 나감";
            case "behind" -> player + "이(가) 너를 앞질렀음";
            default -> battle != null ? battleWords(battle, player, won)
                    : won ? "경주가 끝났고 네가 " + by + "이겼음" : "경주가 끝났고 " + player + "이(가) " + by + "이겼음";
        };
        String ask = FINISH.equals(event) ? "(결과에 대한 솔직한 소감 한두 마디: 좋았던 점이나 아쉬운 점)" : "(이 순간에 어울리는 아주 짧은 한마디)";
        try {
            List<Message> messages = List.of(new Message("system", persona.systemPrompt()),
                    new Message("user", "(지금 세상: 너는 지금 " + player + "와(과) 같이 " + gameName + " 하는 중 · 방금 " + what + ") "
                            + NpcPersonas.userLine(player, ask)));
            Said said = parse(npcCode, llm.complete(messages));
            if (!NpcGuard.blocked("", said.speech()).isEmpty() || FOREIGN.matcher(said.speech()).find() || !unlike(npcCode, said.speech()).isEmpty()) {
                return note ? line(me, npcCode, key, "", game, player, st) : new Said("", "neutral", "");
            }
            return new Said(said.speech(), said.emotion(), "");
        } catch (NpcLlmException | ApiProblem e) {
            log.warn("NPC 놀이 한마디 실패 npc={} event={}: {}", npcCode, event, e.getMessage());
            return note ? line(me, npcCode, key, "", game, player, st) : new Said("", "neutral", "");
        }
    }

    /** 일행 한 사람이 [그래, 가 봐]: 그 사람만 일행에서 뺀다 (알림 없음 — 주민은 owner 와 계속 감) */
    private long leaveParty(NpcCompanions.Session s, UUID player) {
        companions.drop(player); // 주민은 모든 화면에서 owner 와 계속 같이 감 (S6) — 일행에서만 빠진다 (같이 다녀온 친밀도 없음)
        return 0;
    }

    /** 이 사람과 같이 다니는 세션 (테스트 · 관리용, 없으면 null) */
    NpcCompanions.Session companionOf(String npcCode, UUID player) {
        return companions.joined(npcCode, player, clock.instant());
    }

    /** owner 가 섬을 나감 → 그 사람의 세션을 모두 닫고 (모든 화면에서 주민이 마지막 자세부터 돌아감), 일행이었으면 빠진다 (설계 10-4) */
    @Override
    public void memberLeft(UUID playerId) {
        for (NpcCompanions.Session s : companions.ownedBy(playerId)) {
            end(s, LEFT);
        }
        companions.drop(playerId);
    }

    /** 동행 주민의 마지막 자세 (owner 화면이 보낸 것). ts 보낸 쪽 performance.now() u16 (없으면 null) · on 타고 있는 차 운전자 주민 id · relayAt 마지막으로 나눠 준 서버 ms */
    record Pose(UUID owner, Integer ts, double x, double z, double yaw, String a, String on, long relayAt) {
    }

    /** 동행 자세를 나눠 주는 최소 간격 (10Hz) — 화면은 0.1초마다 보내므로 프레임 경계 어긋남만큼 여유 */
    static final long POSE_EVERY_MS = 80;

    /** 섬 소켓 메시지: 동행 주민 자세 {@code { t:"npc.pose", code, ts, x, z, yaw, a, on }} (회원만, Island 가 넘김) */
    @Override
    public void memberMessage(UUID playerId, double x, double z, String type, JsonNode m) {
        if ("npc.pose".equals(type)) {
            pose(playerId, m);
        }
    }

    /**
     * 동행 주민 자세 (실시간 동기화 S6 puppet): 그 주민의 섬을 걷는 세션 owner 가 보낸 것만 받는다. 마지막 자세를 두고(끝 알림 · 늦게 들어온 화면)
     * {@value #POSE_EVERY_MS}ms 에 한 번까지 섬 모두에게 {@code { t:"npc", code, pose:{ ts, x, z, yaw, a, on } }}. 받았으면 true
     */
    boolean pose(UUID player, JsonNode m) {
        String code = m.path("code").asString("");
        NpcCompanions.Session s = companions.walking(code, clock.instant());
        double x = m.path("x").asDouble(Double.NaN), z = m.path("z").asDouble(Double.NaN), yaw = m.path("yaw").asDouble(0);
        if (s == null || !s.owner().equals(player) || !Double.isFinite(x) || !Double.isFinite(z) || Math.abs(x) > 1e5 || Math.abs(z) > 1e5
                || !Double.isFinite(yaw)) {
            return false;
        }
        JsonNode t = m.path("ts");
        Integer ts = t.isIntegralNumber() && t.asInt() >= 0 && t.asInt() < 65536 ? t.asInt() : null;
        String a = m.path("a").isString() ? cut(m.path("a").asString(), 16) : null;
        String on = m.path("on").isString() ? cut(m.path("on").asString(), 40) : null;
        long now = clock.millis();
        Pose last = poses.get(code);
        boolean relay = last == null || !last.owner().equals(player) || now - last.relayAt() >= POSE_EVERY_MS;
        double rx = Math.round(x * 100) / 100.0, rz = Math.round(z * 100) / 100.0, ry = Math.round(yaw * 1000) / 1000.0;
        poses.put(code, new Pose(player, ts, rx, rz, ry, a, on, relay ? now : last.relayAt()));
        if (relay) {
            Map<String, Object> p = new LinkedHashMap<>();
            p.put("ts", ts);
            p.put("x", rx);
            p.put("z", rz);
            p.put("yaw", ry);
            p.put("a", a);
            p.put("on", on);
            Map<String, Object> msg = new LinkedHashMap<>();
            msg.put("t", "npc");
            msg.put("code", code);
            msg.put("pose", p);
            stage.announce(msg);
        }
        return true;
    }

    private static String cut(String v, int max) {
        return v.length() > max ? v.substring(0, max) : v;
    }

    /** 늦게 들어온 화면용 (계획표와 같이): 섬을 걷는 동행 code → { from, act, place, follow, x?, z?, on? } */
    Map<String, Object> companionsWire() {
        Instant now = clock.instant();
        Map<String, Object> out = new LinkedHashMap<>();
        for (NpcCompanions.Session s : companions.live(now)) {
            if (s.action() == NpcAction.PLAY || out.containsKey(s.npc())) {
                continue;
            }
            Map<String, Object> c = new LinkedHashMap<>();
            c.put("from", s.from());
            c.put("act", s.action().walk);
            c.put("place", s.place());
            c.put("follow", s.follow());
            Pose p = poses.get(s.npc());
            if (p != null && p.owner().equals(s.owner())) {
                c.put("x", p.x());
                c.put("z", p.z());
                c.put("yaw", p.yaw());
                c.put("on", p.on());
            }
            out.put(s.npc(), c);
        }
        return out;
    }

    /** 다른 사람과 같이 가는 중인 주민의 고정 대답 (S6) — "지금 철수랑 같이 가는 중이야" (받침이 있으면 "이랑") */
    static String withLine(String owner) {
        String who = owner == null || owner.isBlank() ? "다른 친구" : owner.strip();
        char last = who.charAt(who.length() - 1);
        String and = last >= '가' && last <= '힣' && (last - '가') % 28 != 0 ? "이랑" : "랑";
        return "지금 " + who + and + " 같이 가는 중이야. 이따 또 얘기하자!";
    }

    /**
     * 일행 다시 찾기 (2초마다): 세션 중에 owner 차에 탔거나 같은 놀이 방에 들어온 회원을 일행에 넣는다 (같이 다녀온 친밀도).
     * 걸어서 옆에 온 사람은 넣지 않는다 (지나가던 사람까지 끌려가지 않게)
     */
    @Scheduled(fixedDelay = 2_000)
    void companionTick() {
        com.ssafy.seoulisland.ops.role.MainJobGate.runLocal(mainJobGate, this::companionTickNow);
    }

    void companionTickNow() {
        Instant now = clock.instant();
        for (NpcCompanions.Session s : companions.live(now)) {
            if (s.action() == NpcAction.PLAY) {
                continue; // 놀이는 누른 사람 화면에서만 한 판
            }
            companions.add(s.npc(), s.owner(), stage.companionsOf(s.owner(), 0), now); // 주민은 이미 모두에게 보임 (S6) — 일행은 친밀도만
        }
    }

    /**
     * 버튼 수락 · 거절 대사 (설계 10-3): 노트 {@code accept.*} · {@code refuse.*} 에서 지금 상태에 맞는 변형 (되풀이 막기 같이).
     * {place} 명소 이름 · {game} 놀이 이름 · {name} 상대 이름
     */
    Said line(UUID me, String npcCode, String key, String place, String game, String player, NpcState.Snapshot st) {
        NpcNotes.Pick pick = NpcNotes.line(npcCode, key, recentOf(me, npcCode), st.tags());
        if (pick == null) {
            log.warn("NPC 버튼 대사 노트 없음 npc={} key={}", npcCode, key);
            return new Said("…", "neutral", "");
        }
        used(me, npcCode, pick.variant());
        String text = pick.reply().text()
                .replace("{place}", place == null ? "" : NpcPersonas.PLACES.getOrDefault(place, place))
                .replace("{game}", game == null ? "" : NpcIntent.GAME_NAMES.getOrDefault(game, game))
                .replace("{name}", player == null ? "" : player)
                .replace("{until}", st.tag(UNTIL_WORDS) == null ? "" : st.tag(UNTIL_WORDS));
        return new Said(text, emotion(pick.reply().emotion()), "");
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
        return context(m, message, null);
    }

    /**
     * bond: 친밀도 단계 (설계 9장) — 아는 사이 이상이면 "친구 사이" 처럼 붙인다. 새 만남의 인사(단짝이면 아무 첫 말)엔 기억을 다 주고
     * 하나를 먼저 꺼내 안부를 묻게 한다 (설계 14장 5단계: "시험은 잘 봤어?")
     */
    String context(NpcMemoryStore.Memory m, String message, String bond) {
        String ties = BOND_WORDS.containsKey(bond) ? " · " + BOND_WORDS.get(bond) : "";
        if (m.talks() == 0 || m.lastTalkedAt() == null) {
            return "처음 만남" + ties;
        }
        List<String> related = relevant(m.facts(), message);
        String facts = related.isEmpty() ? "" : " · 네 기억: " + String.join(" / ", related);
        if (m.lastTalkedAt().isAfter(clock.instant().minus(NpcMemoryStore.SAME_MEETING))) {
            return (m.talks() == 1 ? "처음 만남" : m.talks() + "번째 만남") + ties + " · 지금 이야기 중" + facts;
        }
        long days = ChronoUnit.DAYS.between(m.lastTalkedAt().atZone(SEOUL).toLocalDate(), clock.instant().atZone(SEOUL).toLocalDate());
        String ago = days <= 0 ? "오늘" : days == 1 ? "어제" : days + "일 전";
        if (!m.facts().isEmpty() && (GREETING.matcher(message).find() || "close".equals(bond))) {
            facts = " · 네 기억: " + String.join(" / ", m.facts()) + " · " + RECALL;
        }
        return (m.talks() + 1) + "번째 만남" + ties + " · 마지막 대화 " + ago + facts;
    }

    /** 친밀도 단계 → 상황 줄 말 (new 는 안 붙임) */
    static final Map<String, String> BOND_WORDS = Map.of("known", "아는 사이", "friend", "친구 사이", "close", "단짝");
    /** 새 만남 인사에서 기억을 꺼내게 하는 말 (대화 모드) */
    static final String RECALL = "인사하며 기억 하나를 먼저 꺼내 그 뒤 어떻게 됐는지 물어봐";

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
        return parse(npcCode, raw, true);
    }

    /** plain: JSON 없는 한 줄 대사도 받을까 ({@link #plain}). 받으면 기억 칸이 비므로 다시 물을 수 있으면 다시 묻는다 */
    Said parse(String npcCode, String raw, boolean plainOk) {
        JsonNode node;
        String r = raw == null ? "" : raw;
        if (plainOk && r.indexOf('{') < 0) {
            Said plain = plain(npcCode, r);
            if (plain != null) {
                return plain;
            }
        }
        try {
            // 형식을 강제하지 않는 모델은 JSON 뒤에 특수 토큰(<|eot_id|>)을 붙이기도 해서 첫 { ~ 마지막 } 만 읽는다
            int a = r.indexOf('{'), b = r.lastIndexOf('}');
            node = json.readTree(a >= 0 && b > a ? r.substring(a, b + 1) : r);
        } catch (JacksonException e) {
            log.warn("NPC LLM 응답이 JSON 이 아님 npc={} length={}", npcCode, raw == null ? 0 : raw.length());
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

    /** 모델이 붙이는 특수 토큰 (<|eot_id|> 등) */
    private static final Pattern SPECIAL = Pattern.compile("<\\|[a-z_]+\\|>");

    /**
     * JSON 없이 대사만 낸 대답 (kanana 가 짧은 엉뚱한 질문에 가끔 "헐, 그거 완전 웃기네!<|eot_id|>" 처럼 낸다, 4번 추가할일).
     * 예전엔 형식 실패로 다시 묻고 또 실패하면 노트로 빠져 엉뚱한 대답(날씨 노트 등)이 나갔다. 한 줄 · 짧고 · 이 주민답지 않은 말이 없을 때만 대사로 받는다
     * (감정 neutral · 기억 없음). 여러 줄 거절문 · 규칙 풀이는 받지 않는다
     */
    static Said plain(String npcCode, String raw) {
        String t = SPECIAL.matcher(raw).replaceAll("").strip();
        if (t.isEmpty() || t.contains("\n") || t.length() > MAX_SPEECH || t.contains("\"") || t.contains(":")
                || NpcVoiceService.sentences(t).size() > 3 || !unlike(npcCode, t).isEmpty()) {
            return null;
        }
        return new Said(clean(t), "neutral", "");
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
        com.ssafy.seoulisland.ops.role.MainJobGate.runLocal(mainJobGate, this::sweepNow);
    }

    void sweepNow() {
        Instant now = clock.instant();
        Instant cutoff = now.minus(props.chatWindow());
        windows.entrySet().removeIf(e -> e.getValue().startedAt.isBefore(cutoff));
        for (NpcCompanions.Session c : companions.expired(now)) {
            end(c, TIMEOUT); // 동행이 시간이 다 돼 끝남 → 친밀도 +5
        }
        for (NpcCompanions.Session c : companions.live(now)) {
            if (stage.residentIdOf(c.owner()) == null) {
                end(c, LEFT); // 섬 떠남 알림을 놓쳤어도 (다시 켠 섬 등) 정리
            }
        }
    }

    private static final class Window {
        private final Instant startedAt;
        private int count;

        private Window(Instant startedAt) {
            this.startedAt = startedAt;
        }
    }
}
