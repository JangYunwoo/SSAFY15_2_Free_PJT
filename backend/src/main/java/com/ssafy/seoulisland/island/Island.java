package com.ssafy.seoulisland.island;

import java.security.Principal;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;
import java.util.regex.Pattern;

import jakarta.annotation.PreDestroy;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.event.ContextClosedEvent;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.BinaryMessage;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketMessage;
import org.springframework.web.socket.WebSocketSession;

import com.ssafy.seoulisland.drawnvehicle.DrawnVehicleService;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.ops.RealtimeMeters;
import com.ssafy.seoulisland.storage.ObjectStorage;
import com.ssafy.seoulisland.storage.StorageProperties;
import com.ssafy.seoulisland.vehicle.VehicleAppearance;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 모두가 같이 있는 동글서울 하나.
 * 주민들이 보낸 위치를 모아 두었다가 0.1초마다 바뀐 것만 모두에게 보내고,
 * 채팅 · 감정 표현 · 모습 바뀜 · 들어옴/나감 · 내 AI 차를 알려 줌.
 * 메시지 모양은 README 의 "멀티플레이" 참고.
 */
@Component
public class Island implements IslandPositions, com.ssafy.seoulisland.identity.PlayerDisconnector {

    private static final Logger log = LoggerFactory.getLogger(Island.class);

    static final Set<String> ANIMS = Set.copyOf(IslandWire.ANIMS);
    /** 감정 표현 id (frontend emotes.js EMOTE_LIST 와 같게) */
    static final Set<String> EMOTES = Set.of("wave", "heart", "laugh", "wow", "clap", "bow", "dance", "hooray", "sad", "think", "sobad");
    // 가게 안 장소 · 층이 있는 건물은 층까지 (shop:farmtower:3 · shop:residence:SONGPA-APT1-2) — 같은 문자열끼리만 서로 보임 (IslandAoi)
    private static final Pattern PLACE = Pattern.compile("^(world|boat|train|tour|shop:[a-z]{1,16}(:[A-Za-z0-9_-]{1,32})?|mini:[a-zA-Z0-9_-]{1,24})$");
    private static final int CHAT_MAX = 80;
    private static final int CHAT_KEEP = 100;
    private static final String CHAT_SEND_FAILURE = "채팅을 보내지 못했어요. 잠시 뒤에 다시 보내 주세요.";
    private static final long CHAT_GAP_MS = 500;
    /** 도배 막기 (같은 말 반복 · 빠른 연속). 단위 테스트로 직접 만든 섬도 기본값을 쓴다 */
    private ChatSpamGuard spamGuard = ChatSpamGuard.islandDefaults();
    private static final long EMOTE_GAP_MS = 800;
    private static final long VEHICLE_GAP_MS = 500;
    /** 손님 hello 위치를 믿을 섬 지도 범위 (설계 B-2 좌표 조사: x −198 ~ 306, z −165 ~ 189). 밖이면 무시 */
    private static final double MAP_MIN_X = -200, MAP_MAX_X = 310, MAP_MIN_Z = -170, MAP_MAX_Z = 195;

    // ---------- 접속 안정 (S1, 설계 A장) — 값은 app.island.* ----------
    /** 메시지도 pong 도 없이 이만큼 지나면 소켓을 닫는다 (닫아도 바로 퇴장이 아니라 유예) */
    private long timeoutMs = 45_000;
    /** 서버가 WS ping 을 보내는 간격. pong 은 브라우저 네트워크 층이 답해 탭이 뒤에 있어도 온다 */
    private long pingMs = 15_000;
    /** 소켓이 끊겨도 이만큼은 자리에 남긴다. 그 안에 다시 붙으면 같은 번호 · 알림 없음 */
    private long graceMs = 20_000;
    /** 탭을 숨긴 채(자리 비움) 이만큼 지나면 조용히 정리 */
    private long awayCleanupMs = 0; // 0 = 자리 비움이어도 내보내지 않음 (섬이 꽉 차면 그때 가장 오래 비운 주민부터)
    /** 이 프로세스(섬)만의 무작위 번호 → welcome.boot. 화면이 다시 붙었을 때 서버가 바뀌었는지 안다 (14번 T3: 동승 중단 안내 문구) */
    private final String boot = Long.toString(java.util.concurrent.ThreadLocalRandom.current().nextLong() & Long.MAX_VALUE, 36);

    // ---------- 거리로 거르기 (S5, 설계 B-1) — 값은 app.island.aoi-* ----------
    /** 중간 거리 주민은 이만큼의 tick 에 한 번 (0.1초 tick × 5 = 2Hz) */
    static final int MID_EVERY = 5;
    private boolean aoiEnabled = true;
    private IslandAoi aoi = new IslandAoi(80, 200);
    /** roster 간격 (tick 수) */
    private long rosterTicks = 50;
    private long tickNo;
    private final java.util.Random phases = new java.util.Random();

    /** 테스트: 중간 거리 차례(aoiPhase)를 같은 순서로 (일꾼 1 · 여럿 비교) */
    void seedPhases(long seed) {
        phases.setSeed(seed);
    }

    // ---------- 바이너리 v2 (S6, 설계 B-2 · B-3) — 값은 app.island.proto-v2 ----------
    /** 끄면 hello 의 v:2 를 무시하고 모두 JSON (v1) */
    private boolean protoV2 = true;
    /**
     * 움직임 줄 (S17, 1025 다음 작업 C): 일반 장소의 move 는 섬 잠금을 기다리지 않고 접속마다 마지막 것만 여기에 넣고,
     * tick 이 잠금 안에서 한꺼번에 반영한다. 100명이 초당 10번씩 보내는 move 가 섬 잠금을 두고 tick 과 다투던 것
     * (JFR: 잠금 대기 최대 0.4초 · tick 스레드도 76ms 기다림)을 없앤다. move 는 자세 전체라 마지막 것만 남겨도 된다.
     * 값: JSON move 는 CheckedMove, 바이너리 v2 는 {@link IslandWire.Move}. 끄면({@code app.island.single-writer=false}) 예전처럼 바로.
     * 단 바이너리에는 장소 칸이 없다: 장소가 바뀐 JSON move 뒤에 같은 tick 안 바이너리가 오면 둘을 {@link PlaceThenMove} 로 묶어
     * 장소를 잃지 않는다 (덮어쓰면 수상택시에서 내린 사람이 남들 화면에 배를 탄 채 걸어 다님).
     */
    private final Map<String, Object> pendingMoves = new ConcurrentHashMap<>();
    /** 아직 반영 안 된 JSON move(장소를 실음) + 그 뒤에 온 마지막 바이너리 move: 차례대로 반영 */
    private record PlaceThenMove(CheckedMove place, IslandWire.Move move) {}
    // Socket admission supplies immutable evidence so draining a move never queries the database.
    private record CheckedMove(JsonNode message, SpaceAuthorization authorization) {}
    record SpaceAuthorization(Resident resident, String place, boolean allowed, long checkedAt) {
        boolean fresh(long now) { return now >= checkedAt && now - checkedAt < 1000; }
    }
    private boolean singleWriter;
    private java.time.Clock spaceClock = java.time.Clock.systemUTC();
    /**
     * 동승자가 있는 운전자 (실시간 동기화 S2 빠른 길): 지금 접속 id → 운전자. 섬 잠금 안에서 동승자가 바뀔 때 고치고,
     * 소켓 스레드는 잠금 없이 읽어 운전자 move 를 받은 그 자리에서 동승자에게 차 자세(rc)를 보낸다.
     */
    private final Map<String, Resident> rideDrivers = new ConcurrentHashMap<>();
    /** 섬 안 짧은 번호: 다음에 줄 번호 · 지금 쓰는 번호 */
    private int nextSid = 1;
    private final Set<Integer> sids = new java.util.HashSet<>();
    /** tick 안에서 돌려 쓰는 바이너리 칸 */
    private final IslandWire.Buf wireBuf = new IslandWire.Buf();

    /**
     * 섬 tick 일꾼 수 (1 = 예전 그대로 한 줄). 2 이상이면 받는 사람마다 묶음 만들기를 나눠서 동시에 한다
     * (docs/perf/EC2-이벤트부하-실험설계.md). 같이 쓰는 값은 나누기 전에 만들어 두고 읽기만 — 자물쇠 없음.
     */
    private volatile int tickWorkers = 1;
    static final int MAX_TICK_WORKERS = 4;
    private final ExecutorService tickPool = Executors.newFixedThreadPool(MAX_TICK_WORKERS - 1, new java.util.concurrent.ThreadFactory() {
        private final java.util.concurrent.atomic.AtomicInteger n = new java.util.concurrent.atomic.AtomicInteger();
        @Override public Thread newThread(Runnable r) {
            Thread t = new Thread(r, "island-tick-" + n.incrementAndGet());
            t.setDaemon(true);
            return t;
        }
    });
    private final ThreadLocal<IslandWire.Buf> tickBufs = ThreadLocal.withInitial(IslandWire.Buf::new);
    /** 최근 tick 처리 시간 (ns) — 일꾼 수 · 정원을 바꾸면 비움. 실험에서 설정마다 깨끗하게 재려고 */
    private final long[] tickNanos = new long[600];
    private int tickCount;

    private final Map<String, Resident> residents = new LinkedHashMap<>(); // WebSocket 세션 id → 주민
    private final Deque<Map<String, Object>> recentChat = new ArrayDeque<>();
    /** 차 모습 순서 번호 (12단계): 보낼 때마다 커지고, 서버를 다시 켜도 시계 기준이라 줄지 않는다. 보는 쪽은 더 작은 번호를 버린다 */
    private final AtomicLong lookSeq = new AtomicLong();
    private final JsonMapper mapper;
    private volatile int maxPlayers;
    private final IslandVehicles vehicles;
    private final ObjectStorage storage;
    private final Duration glbUrlTtl;
    /** 협동 퀘스트 등 (생성자 순환을 피하려고 처음 쓸 때 꺼냄) */
    private final ObjectProvider<IslandListener> listeners;

    private final com.ssafy.seoulisland.property.PropertyVisits propertyVisits;
    private final DrawnVehicleService drawnVehicles;
    private final ObjectProvider<IslandActivity> activity;
    private final ObjectProvider<IslandEntryGate> entryGate;
    private final ObjectProvider<IslandChatGate> chatGates;
    private com.ssafy.seoulisland.mvp.CustomizationService customizations;
    /** 친구 차 같이 타기 (동승) */
    private final IslandRides rides;
    private final FriendCheck friendCheck;
    /** 2호선 트램: 서버가 열차를 움직이고 타고 내릴 사람을 태움 (모든 화면이 같은 열차) */
    private final IslandTram tram;
    /** 지표 (S0): tick 지연 · 서버가 닫은 이유 · 보낸 양. 테스트에서 직접 만들면 기록 안 함 */
    private RealtimeMeters.Tick tickMeter = RealtimeMeters.Tick.NOOP;
    private RealtimeMeters.Channel net = RealtimeMeters.Channel.NOOP;
    /** 공개 번호 · 손님 resumeToken (비밀은 timing() 에서 설정값으로 바꿈) */
    private IslandIds ids = new IslandIds(UUID.randomUUID().toString());
    /**
     * 접속마다의 보내기 작업 (S1). 소켓 쓰기가 막힐 수 있어 가상 스레드 대신 일반 스레드 —
     * Java 21 가상 스레드는 블로킹 쓰기 중 캐리어를 붙잡을 수 있다 (EC2 4코어면 느린 접속 4개로 전부 멈춤).
     * 동시에 보내는 접속 수만큼까지만 늘고, 쉬면 60초 뒤 줄어든다.
     */
    private ExecutorService sender = Executors.newCachedThreadPool(r -> {
        Thread t = new Thread(r, "island-send");
        t.setDaemon(true);
        return t;
    });

    public Island(JsonMapper mapper, @Value("${app.island.max-players:100}") int maxPlayers,
            IslandVehicles vehicles, ObjectStorage storage, StorageProperties storageProperties,
            ObjectProvider<IslandListener> listeners, com.ssafy.seoulisland.property.PropertyVisits propertyVisits,
            DrawnVehicleService drawnVehicles,
            ObjectProvider<IslandActivity> activity, ObjectProvider<IslandEntryGate> entryGate,
            ObjectProvider<IslandChatGate> chatGates, FriendCheck friendCheck) {
        this.friendCheck = friendCheck;
        this.rides = new IslandRides(friendCheck, new IslandRides.Out() {
            @Override public void send(Resident to, Map<String, Object> msg) { Island.this.send(to, msg); }
            @Override public void broadcast(Map<String, Object> msg) { Island.this.broadcast(msg, null); }
            @Override public Resident byId(String id) { return residents.values().stream().filter(o -> o.id.equals(id)).findFirst().orElse(null); }
            @Override public List<Resident> all() { return List.copyOf(residents.values()); }
            @Override public void moved(Resident r) { memberMoved(r); }
            @Override public void riders(Resident driver) { ridersChanged(driver); }
            @Override public void drain(Resident r) { drainOne(r.session.getId()); }
            @Override public Map<String, Object> view(IslandVehicles.Card card) { return Island.this.view(card); }
            @Override public Object drawnView(DrawnVehicleService.Shared d) { return Island.drawnView(d); }
            @Override public void ended(String reason, int riders) { net.rideEnded(reason, riders); }
            @Override public void denied(String reason) { net.rideDenied(reason); }
        });
        this.tram = new IslandTram(IslandTram.Line.load(mapper), new IslandTram.Out() {
            @Override public void send(Resident to, Map<String, Object> msg) { Island.this.send(to, msg); }
            @Override public void broadcast(Map<String, Object> msg) { // 열차가 보이는 사람(바깥 · 열차 안)에게만
                TextMessage text = new TextMessage(mapper.writeValueAsString(msg));
                for (Resident r : List.copyOf(residents.values())) {
                    // hello.skip 에 tram (시민 실행기): 기다리거나 타고 있을 때만 (그때만 열차 자리를 씀)
                    if (r.joined && IslandAoi.seesOutdoor(r.place) && (!r.skipTram || Island.this.tram.involved(r))) {
                        Island.this.send(r, text);
                    }
                }
            }
        });
        this.moveRules = IslandMoveGuard.Rules.load(mapper);
        this.activity = activity;
        this.chatGates = chatGates;
        this.entryGate = entryGate;
        this.drawnVehicles = drawnVehicles;
        this.listeners = listeners;
        this.mapper = mapper;
        this.maxPlayers = maxPlayers;
        this.vehicles = vehicles;
        this.storage = storage;
        this.glbUrlTtl = storageProperties.previewUrlTtl();
        this.propertyVisits = propertyVisits;
    }

    /** 신고 증거용 채팅 메모리 (S4). 테스트에서 직접 만들면 혼자 쓰는 것 */
    private IslandChatLog chatLog = new IslandChatLog();
    private IslandChatHistory chatHistory;
    private final ExecutorService chatWrites = new ThreadPoolExecutor(1, 1, 0, TimeUnit.MILLISECONDS,
            new ArrayBlockingQueue<>(100), task -> {
                Thread thread = new Thread(task, "island-chat-history");
                thread.setDaemon(true);
                return thread;
            });

    @Autowired(required = false)
    void chatHistory(IslandChatHistory history) {
        List<IslandChatHistory.Message> saved = history.latestPublic(CHAT_KEEP);
        synchronized (this) {
            this.chatHistory = history;
            recentChat.clear();
            saved.forEach(message -> recentChat.addLast(chatMessage(message)));
        }
    }

    private com.ssafy.seoulisland.admin.report.AutomaticChatReportService automaticReports;
    private com.ssafy.seoulisland.admin.AdminGuard teleportAdmins;

    @Autowired(required = false)
    void teleportAdmins(com.ssafy.seoulisland.admin.AdminGuard admins) {
        this.teleportAdmins = admins;
    }
    private final Set<Resident> pendingProfanityReports = new java.util.HashSet<>();
    private final ExecutorService profanityReports = new ThreadPoolExecutor(2, 2, 0, TimeUnit.MILLISECONDS,
            new ArrayBlockingQueue<>(100), task -> {
                Thread thread = new Thread(task, "chat-profanity-report");
                thread.setDaemon(true);
                return thread;
            });

    @Autowired
    void moderation(com.ssafy.seoulisland.admin.report.AutomaticChatReportService automaticReports) {
        this.automaticReports = automaticReports;
    }

    @Autowired(required = false)
    void chatLog(IslandChatLog chatLog) {
        this.chatLog = chatLog;
    }

    @Autowired(required = false)
    void customizations(com.ssafy.seoulisland.mvp.CustomizationService customizations) {
        this.customizations = customizations;
    }

    /** 지금 DB 의 회원 닉네임 (없으면 null). 섬 메시지 {@code t:name} 이 부름 */
    private java.util.function.Function<UUID, String> nicknames;

    @Autowired(required = false)
    void nicknames(com.ssafy.seoulisland.identity.GamePlayerRepository players) {
        nicknames(id -> players.findById(id).map(com.ssafy.seoulisland.identity.GamePlayer::getNickname).orElse(null));
    }

    void nicknames(java.util.function.Function<UUID, String> lookup) {
        this.nicknames = lookup;
    }

    @Autowired(required = false)
    void realtimeMeters(RealtimeMeters meters) {
        this.tickMeter = meters.tick("island", 100, true);
        this.net = meters.channel("island");
    }

    // ---------- 섬 소유권 (14번 T5) ----------
    /** 없으면(직접 만든 테스트 섬) 늘 owner */
    private IslandOwnership ownership;

    @Autowired(required = false)
    void ownership(IslandOwnership ownership) {
        this.ownership = ownership;
        ownership.onLost(this::ownerLost);
    }

    @Autowired(required = false)
    void roomDrain(com.ssafy.seoulisland.game.room.RoomDrain drain) {
        drain.onBegin(() -> {
            if (ownership != null && ownership.enabled()) {
                Thread t = new Thread(this::handover, "island-handover");
                t.setDaemon(true);
                t.start();
            }
        });
    }

    /** 이 프로세스가 hello 를 받는가 (메모리 값만, DB 없음) */
    boolean owner() {
        return ownership == null || ownership.owner();
    }

    /**
     * drain 시작 (14번 T5 · 결정 4): hello 를 그만 받고 → 모두에게 reconnect(0~3초 흩음) → 줄 비우기(최대 1초) → 잠금 해제.
     * 해제는 reconnect 를 줄에 넣은 뒤라 새 색이 잡은 순간 옛 섬엔 새로 들어오는 사람이 없다. 잠금을 끄면(기본) 아무것도 안 함.
     */
    void handover() {
        if (ownership == null || !ownership.enabled()) {
            return;
        }
        ownership.stepDown();
        int told = awaitFlush(tellReconnect(0, 3000), 1_000);
        ownership.release();
        log.info("섬 넘기기: {}명에게 다시 붙기를 알리고 잠금을 놓았어요", told);
    }

    /** 잠금을 잃음 (DB 커넥션 끊김): 모두 다시 붙게 — 새 hello 는 잠금을 다시 잡은 프로세스(이 프로세스 또는 다른 색)만 받는다 */
    void ownerLost() {
        int told = tellReconnect(1000, 3000).size();
        log.warn("섬 소유권을 잃었어요: {}명에게 다시 붙기를 알렸어요", told);
    }

    /** 들어와 있는 모두에게 {t:reconnect, in: from~to ms} (흩음). 보낸 줄 목록 */
    private List<IslandOutbox> tellReconnect(int fromMs, int toMs) {
        List<IslandOutbox> outs = new ArrayList<>();
        synchronized (this) {
            java.util.Random random = new java.util.Random();
            for (Resident r : residents.values()) {
                if (r.joined && r.outbox != null) {
                    send(r, Map.of("t", "reconnect", "in", fromMs + random.nextInt(toMs - fromMs + 1)));
                    outs.add(r.outbox);
                }
            }
        }
        return outs;
    }

    /** 줄이 빌 때까지 조금만 기다린다 (막힌 접속은 기다리지 않음). 기다린 줄 수 */
    private static int awaitFlush(List<IslandOutbox> outs, long maxMs) {
        long until = System.currentTimeMillis() + maxMs;
        while (System.currentTimeMillis() < until && outs.stream().anyMatch(o -> o.open() && o.queued() > 0)) {
            try {
                Thread.sleep(20);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                break;
            }
        }
        return outs.size();
    }

    /** owner 가 아닌 프로세스에 온 hello: 1~2초 뒤 다시 (그 사이 새 색이 잠금을 잡음) + 4002 로 닫기 */
    private void notOwner(Resident r) {
        net.serverClosed("not-owner");
        send(r, Map.of("t", "reconnect", "in", 1000 + java.util.concurrent.ThreadLocalRandom.current().nextInt(1001)));
        leave(r, false, new CloseStatus(4002, "not-owner"));
    }

    /** 접속 안정 값 (S1). 비밀이 비어 있으면 이 프로세스만의 무작위 값 — 배포 전환 뒤엔 회원 번호가 바뀐다 (경고) */
    @Autowired
    void timing(@Value("${app.island.timeout:45s}") Duration timeout, @Value("${app.island.ping-interval:15s}") Duration ping,
            @Value("${app.island.leave-grace:20s}") Duration grace, @Value("${app.island.away-cleanup:0s}") Duration awayCleanup,
            @Value("${app.island.resume-secret:}") String secret) {
        this.timeoutMs = timeout.toMillis();
        this.pingMs = ping.toMillis();
        this.graceMs = grace.toMillis();
        this.awayCleanupMs = awayCleanup.toMillis();
        if (secret == null || secret.isBlank()) {
            log.warn("ISLAND_RESUME_SECRET 이 없어요: 섬 공개 번호가 이 프로세스에서만 유지됩니다 (배포 전환 뒤엔 다시 들어온 것으로 보임)");
        } else {
            this.ids = new IslandIds(secret);
        }
    }

    /** 도배 막기 기준 (12번 작업). 메모리 전용이라 tick 안에서도 DB 를 쓰지 않는다 */
    @Autowired
    void chatSpam(@Value("${app.chat.spam.island.repeat:3}") int repeat, @Value("${app.chat.spam.island.burst:6}") int burst,
            @Value("${app.chat.spam.island.window:10s}") Duration window, @Value("${app.chat.spam.island.block:10s}") Duration block,
            @Value("${app.chat.spam.island.repeat-reset:30s}") Duration repeatReset) {
        this.spamGuard = new ChatSpamGuard(repeat, burst, window, block, repeatReset);
    }

    /** 거리로 거르기 (S5): 끄면 예전처럼 움직인 주민을 모두에게 보낸다 */
    @Autowired
    void interest(@Value("${app.island.aoi-enabled:true}") boolean enabled, @Value("${app.island.aoi-near:80}") double near,
            @Value("${app.island.aoi-far:200}") double far, @Value("${app.island.aoi-roster:5s}") Duration roster) {
        this.aoiEnabled = enabled;
        this.aoi = new IslandAoi(near, far);
        this.rosterTicks = Math.max(1, roster.toMillis() / 100);
    }

    /** 바이너리 v2 (S6): 끄면 v:2 를 보낸 클라이언트도 JSON 으로 (위험 대응, 설계 5장) */
    @Autowired
    void protocol(@Value("${app.island.proto-v2:true}") boolean v2) {
        this.protoV2 = v2;
    }

    // ---------- 순번 · 이동 판정 (14번 T4) ----------
    /** app.island.move-guard: off | observe(기본, 받아들이고 지표) | enforce(버리고 pose.fix). enforce 는 observe 2주 뒤 사람이 승인해서 켬 */
    private IslandMoveGuard.Mode moveGuard = IslandMoveGuard.Mode.OBSERVE;
    private IslandMoveGuard.Rules moveRules;
    private java.time.Clock moveClock = java.time.Clock.systemUTC();
    /** 이동 판정 로그는 1분에 한 번 (지표는 매번) */
    private long moveLogAt;

    @Autowired
    void moveGuard(@Value("${app.island.move-guard:observe}") String mode) {
        this.moveGuard = IslandMoveGuard.Mode.of(mode);
        log.info("섬 이동 판정 모드: {}", moveGuard);
    }

    /** 테스트: 이동 판정 시계 */
    void moveClock(java.time.Clock clock) {
        this.moveClock = clock;
    }

    /** 움직임 줄 (S17): 서버는 기본 켬. 직접 만든 섬(단위 테스트)은 꺼져 있어 receive 가 바로 반영된다 */
    @Autowired
    void singleWriter(@Value("${app.island.single-writer:true}") boolean on) {
        this.singleWriter = on;
    }

    /** 테스트: 보내기를 부른 스레드에서 바로 (tick 뒤 받은 것을 기다리지 않고 확인) */
    void sendWith(ExecutorService executor) {
        sender.shutdownNow();
        sender = executor;
    }

    @PreDestroy
    void stopSender() {
        chatWrites.shutdownNow();
        profanityReports.shutdownNow();
        sender.shutdownNow();
    }

    // ---------- 접속 ----------

    synchronized void connect(WebSocketSession raw) {
        // 보내기는 접속마다의 줄(IslandOutbox)로: 느린 접속이 tick · 다른 접속을 막지 않음 (S1)
        Resident r = new Resident(raw, new IslandOutbox(raw, sender, net), member(raw.getPrincipal()));
        r.aoiPhase = phases.nextInt(MID_EVERY);
        residents.put(raw.getId(), r);
    }

    /** WebSocket 을 열 때 붙어 온 로그인 세션의 회원. 손님이면 null */
    private static PlayerPrincipal member(Principal principal) {
        return principal instanceof Authentication auth && auth.getPrincipal() instanceof PlayerPrincipal me ? me : null;
    }

    /**
     * 소켓이 닫힘 (브라우저가 닫았든 · 망이 끊겼든 · 서버가 닫았든). 섬에 들어와 있던 주민이면 <b>바로 내보내지 않고</b>
     * 유예(leave-grace)를 준다 — 그 사이 다른 사람 화면엔 그 자리에 그대로 서 있고, 다시 붙으면 같은 번호로 이어진다 (A-2).
     */
    synchronized void disconnect(String sessionId) {
        Resident r = residents.get(sessionId);
        if (r == null || !r.session.getId().equals(sessionId)) {
            return; // 이미 나갔거나 · 다른 접속으로 이어 붙음
        }
        if (!r.joined) {
            residents.remove(sessionId);
            return;
        }
        detach(r);
    }

    /** 소켓만 놓고 자리는 남긴다 (유예 시작) */
    private void detach(Resident r) {
        if (r.detached()) {
            return;
        }
        IslandOutbox out = r.outbox;
        r.outbox = null;
        r.detachedAt = System.currentTimeMillis();
        out.closeNow(CloseStatus.SESSION_NOT_RELIABLE);
        if (r.joined) {
            rides.detached(r, r.detachedAt + graceMs); // 운전자면 동승자에게 ride.hold (넘기지 않음, 14번 T3)
        }
    }

    /**
     * 진짜 퇴장: 목록에서 빼고 모두에게 leave. quiet 면 화면이 알림 없이 목록에서만 뺀다 (자리 비움 정리).
     * 소켓이 아직 열려 있으면 줄(예: bye)을 비운 뒤 닫는다.
     */
    private void leave(Resident r, boolean quiet) {
        leave(r, quiet, CloseStatus.NORMAL);
    }

    private void leave(Resident r, boolean quiet, CloseStatus status) {
        if (residents.remove(r.session.getId()) == null) {
            return;
        }
        boolean grace = r.detached(); // 끊긴 채 유예가 지나 나감 (지표 이유, 14번 T8)
        if (r.outbox != null) {
            r.outbox.closeAfterFlush(status);
            r.outbox = null;
        }
        if (!r.joined) {
            return;
        }
        sids.remove(r.sid);
        for (Resident o : residents.values()) {
            o.wireKnown.remove(r);
        }
        rides.gone(r, grace); // 같이 타던 중이면 내림 · 기다리던 요청 정리
        tram.gone(r);
        activity.ifAvailable(a -> a.ended(r.activityKey, r.endReason));
        Map<String, Object> msg = new LinkedHashMap<>();
        msg.put("t", "leave");
        msg.put("id", r.id);
        if (quiet) {
            msg.put("q", true);
        }
        broadcast(msg, null);
        if (r.member != null && !memberOnline(r.member.playerId())) {
            UUID id = r.member.playerId();
            listeners.forEach(l -> l.memberLeft(id));
        }
    }

    private boolean memberOnline(UUID playerId) {
        return residents.values().stream().anyMatch(o -> o.joined && o.member != null && o.member.playerId().equals(playerId));
    }

    void receive(String sessionId, JsonNode m) {
        if ("admin.teleport".equals(text(m, "t"))) {
            receiveAdminTeleport(sessionId, m);
            return;
        }
        if ("move".equals(text(m, "t"))) {
            rideCarJson(sessionId, m, seqOf(m), System.nanoTime());
        }
        if ("move".equals(text(m, "t"))) {
            SpaceAuthorization authorization = null;
            if (text(m, "pl").matches("space:[0-9a-fA-F-]{36}")) {
                Resident resident;
                synchronized (this) {
                    resident = residents.get(sessionId);
                    if (resident == null || !resident.joined) return;
                }
                authorization = authorizeSpace(resident, m);
            }
            if (singleWriter) {
                CheckedMove neu = new CheckedMove(m, authorization);
                int q = seqOf(m);
                pendingMoves.merge(sessionId, neu, (old, n) -> staleAfter(old, q) ? old : n);
                return;
            }
            receiveNow(sessionId, m, authorization);
            return;
        }
        String type = text(m, "t");
        if ("ride.ask".equals(type) || "ride.answer".equals(type)) {
            receiveRide(sessionId, m, type, rideFriends(sessionId, m, type));
            return;
        }
        receiveNow(sessionId, m, null);
    }

    /** 관리자 DB 권한 확인은 섬 잠금 밖에서 수행하며, 확인한 접속이 그대로일 때만 위치를 변경한다. */
    private static final AdminTeleportTerrain ADMIN_TELEPORT_TERRAIN = new AdminTeleportTerrain();

    private void receiveAdminTeleport(String sessionId, JsonNode m) {
        Resident expected;
        synchronized (this) {
            expected = residents.get(sessionId);
            if (expected == null || !expected.joined) return;
        }
        boolean allowed = false;
        try {
            allowed = expected.member != null && teleportAdmins != null
                    && teleportAdmins.isActiveAdminPlayer(expected.member.playerId());
        } catch (RuntimeException e) {
            log.warn("관리자 지도 이동 권한 확인 실패");
        }
        synchronized (this) {
            Resident r = residents.get(sessionId);
            if (r != expected || !r.joined) return;
            String requestId = text(m, "requestId");
            if (requestId.isBlank() || requestId.length() > 80) return;
            String reason = !allowed ? "forbidden" : !"world".equals(r.place) || r.seatOf != null || r.carDriving || tram.riding(r) ? "busy" : null;
            double x = m.path("x").asDouble(Double.NaN), y = m.path("y").asDouble(Double.NaN), z = m.path("z").asDouble(Double.NaN);
            boolean sea = m.path("sea").asBoolean(false);
            if (reason == null && (!m.path("x").isNumber() || !m.path("y").isNumber() || !m.path("z").isNumber()
                    || !Double.isFinite(x) || !Double.isFinite(y) || !Double.isFinite(z) || Math.abs(x) > 1000 || Math.abs(z) > 1000 || y < -8 || y > 128)) reason = "invalid";
            if (reason == null && (m.has("sea") && !m.path("sea").isBoolean())) reason = "invalid";
            if (reason == null && !ADMIN_TELEPORT_TERRAIN.allows(x,z,sea)) reason = "terrain";
            if (reason != null) {
                send(r, Map.of("t", "admin.teleport", "requestId", requestId, "ok", false, "reason", reason));
                return;
            }
            pendingMoves.remove(sessionId);
            if (sea) y = -0.42;
            r.x = x; r.y = y; r.z = z; r.anim = "idle";
            r.place = sea ? "boat" : "world";
            r.speed = 0; r.speedX = 0; r.speedZ = 0; r.fastAt = 0;
            r.guardAt = 0; r.freeUntil = 0; r.dirty = true;
            log.info("관리자 지도 이동: player={} x={} y={} z={}", r.member.playerId(), x, y, z);
            send(r, Map.of("t", "admin.teleport", "requestId", requestId, "ok", true, "x", x, "y", y, "z", z, "sea", sea));
        }
    }

    /**
     * 같이 타기 요청 · 수락의 친구 확인을 섬 잠금 밖에서 먼저 (14번 T1). 친구 캐시가 비어 DB 를 가도 tick · 다른 접속은 기다리지 않는다.
     * 상대를 못 찾거나 회원이 아니면 null (잠금 안 판정이 gone · guest 등으로 거절).
     */
    private IslandRides.Friends rideFriends(String sessionId, JsonNode m, String type) {
        UUID a, b;
        synchronized (this) {
            Resident r = residents.get(sessionId);
            if (r == null || !r.joined || r.member == null) {
                return null;
            }
            Resident other;
            if ("ride.ask".equals(type)) {
                String to = m.path("to").isString() ? m.path("to").stringValue() : "";
                other = residents.values().stream().filter(o -> o.joined && o.id.equals(to)).findFirst().orElse(null);
            } else {
                other = rides.requester(r, m.path("req").isString() ? m.path("req").stringValue() : "");
            }
            if (other == null || other.member == null || other == r) {
                return null;
            }
            a = r.member.playerId();
            b = other.member.playerId();
        }
        try {
            return new IslandRides.Friends(a, b, friendCheck.friends(a, b));
        } catch (RuntimeException e) {
            log.warn("같이 타기 친구 확인 실패: {}", e.toString());
            return null; // 잠금 안에서는 캐시만 → 없으면 busy (다시 요청)
        }
    }

    private synchronized void receiveRide(String sessionId, JsonNode m, String type, IslandRides.Friends known) {
        Resident r = residents.get(sessionId);
        if (r == null) {
            return;
        }
        r.lastSeen = System.currentTimeMillis();
        if (!r.joined) {
            return;
        }
        if ("ride.ask".equals(type)) {
            rides.ask(r, m, known);
        } else {
            rides.answer(r, m, known);
        }
    }

    private synchronized void receiveNow(String sessionId, JsonNode m, SpaceAuthorization authorization) {
        Resident r = residents.get(sessionId);
        if (r == null) {
            return;
        }
        r.lastSeen = System.currentTimeMillis();
        String type = text(m, "t");
        if ("hello".equals(type)) {
            hello(r, m);
            return;
        }
        if (!r.joined) {
            return;
        }
        switch (type) {
            case "bye" -> { // 직접 나감 (로그아웃 · 시작 화면): 유예 없이 바로
                r.endReason = "CLOSE";
                leave(r, false);
            }
            case "away" -> away(r, m.path("on").asBoolean(false));
            case "status" -> status(r, m.path("s").asString("")); // 머리 위 상태 표시 (작업지시 4번 운전면허 진행)
            case "rider.visibility" -> riderVisibility(r, m);
            case "move" -> move(r, m, authorization);
            case "warp" -> warp(r, m); // 정상 순간이동 알림 (택시 · 지하철 · 다시 태어남 · 실내, 14번 T4)
            case "chat" -> chat(r, m);
            case "emote" -> emote(r, m);
            case "fishing" -> fishing(r, m);
            case "clk" -> clk(r, m);
            case "look" -> look(r, m);
            case "name" -> refreshName(r);
            case "vehicle" -> vehicle(r, m.path("id"), true);
            case "rental" -> rental(r, m.path("on").asBoolean(false));
            case "ride.cancel" -> rides.cancel(r); // ride.ask · ride.answer 는 receive → receiveRide (친구 확인을 잠금 밖에서)
            case "ride.leave" -> rides.leave(r);
            case "stat" -> stat(r, m); // 동승자 화면 지연 p95 (14번 T8): 검사한 값만 지표로
            case "swap.ask" -> rides.swapAsk(r); // 운전 바꿔 달라고 하기 (주인 차의 동승자 → 주인 수락, 14번 T2)
            case "swap.back" -> rides.swapBack(r); // 넘겨준 주인이 수락 없이 돌려받기 (E5)
            case "tram.wait" -> tram.wait(r, m);
            case "tram.cancel" -> tram.cancel(r);
            case "tram.ride" -> tram.ride(r, m);
            default -> {
                // 협동 퀘스트 행동 { t:coop.pick | coop.deliver | coop.assemble | coop.assembleCancel } · 동행 NPC 자세 { t:npc.pose } 는 회원만
                if ((type.startsWith("coop.") || "npc.pose".equals(type)) && r.member != null) {
                    UUID id = r.member.playerId();
                    listeners.forEach(l -> l.memberMessage(id, r.x, r.z, type, m));
                }
                // 그 밖(ping 등)은 lastSeen 만
            }
        }
    }

    /** WS pong (브라우저가 자동으로 답함): 탭이 뒤에 있어도 살아 있다는 뜻 (A-1) */
    synchronized void pong(String sessionId) {
        Resident r = residents.get(sessionId);
        if (r != null && r.session.getId().equals(sessionId)) {
            r.lastSeen = System.currentTimeMillis();
        }
    }

    /** 탭 숨김 · 보임: { t:away, on } → 다른 사람 머리 위 💤 (A-3). 퇴장 알림은 없다 */
    private void away(Resident r, boolean on) {
        if (r.away == on) {
            return;
        }
        r.away = on;
        r.awaySince = System.currentTimeMillis();
        r.dirty = true; // v2 상태 칸의 자리 비움 비트도 맞게
        if (on) {
            net.away();
        }
        broadcast(Map.of("t", "away", "id", r.id, "on", on), r);
    }

    /** 운전자 몸 숨김은 차량 외형·이름표와 독립적으로 중계한다. */
    private void riderVisibility(Resident r, JsonNode m) {
        if (!m.path("hidden").isBoolean()) {
            return;
        }
        riderVisibility(r, m.path("hidden").asBoolean());
    }

    private void riderVisibility(Resident r, boolean hidden) {
        if (r.riderHidden == hidden) {
            return;
        }
        r.riderHidden = hidden;
        broadcast(Map.of("t", "rider.visibility", "id", r.id, "hidden", hidden), r);
    }

    // ---------- 메시지 ----------

    /**
     * 섬에 들어오기: { t:hello, name, look, x?, z?, place?, vehicle?, car?, gk?, rt?, resume? }
     *
     * <p>누구인지는 WebSocket 을 열 때의 로그인 세션({@link Resident#member})으로만 정한다.
     * 예전 클라이언트가 보내던 {@code playerId}(레거시 주민 번호)는 읽지 않는다. 그 값을 믿으면 남의 번호를 보내서
     * 그 사람 이름·모습으로 들어오거나, 그 사람의 창을 "다른 창에서 들어옴" 으로 내보낼 수 있었다.
     *
     * <p>다시 붙기 (S1, 설계 A-2 · A-5): 공개 번호는 회원이면 HMAC(playerId), 손님이면 {@code rt}(resumeToken)로 정해진다.
     * 같은 번호의 주민이 퇴장 유예 중이면(또는 아직 열려 있어도 {@code resume:true} 면) 그 자리에 <b>그대로 이어 붙고</b>
     * 다른 사람에게 join 을 보내지 않는다. 이 프로세스에 그 주민이 없는데 {@code resume:true} 면(배포 전환 뒤 새 프로세스)
     * join 에 {@code q:true} 를 붙여 화면이 알림 없이 목록에만 넣게 한다. 새 필드가 없는 옛 클라이언트도 그대로 들어온다.
     */
    private void hello(Resident r, JsonNode m) {
        if (r.joined) {
            return;
        }
        if (!owner()) {
            notOwner(r); // 섬 주인이 아님 (drain 중 · 다른 색이 잠금): 메시지로는 바꿀 수 없다
            return;
        }
        long now = System.currentTimeMillis();
        if (firstHelloAt == 0) {
            firstHelloAt = moveClock.millis(); // 기동 뒤 첫 hello (섬 유실 · 넘기기 창의 시작, 14번 T8)
        }
        boolean resume = m.path("resume").asBoolean(false);
        r.skipFishing = skips(m.path("skip"), "fishing");
        r.skipRoster = skips(m.path("skip"), "roster");
        r.skipTram = skips(m.path("skip"), "tram");
        r.stateEvery = stateEveryOf(m.path("stateMs"));
        if (r.member != null) {
            r.tabId = tabKey(m);
        }
        if (r.member != null) {
            // 로그인한 회원: 이름은 세션 기준 (보낸 이름은 안 믿음)
            r.name = clean(r.member.nickname() == null ? "" : r.member.nickname(), 8);
            r.look = authoritativeLook(r,m.path("look"));
        }
        if (r.member == null) {
            r.guestKey = guestKey(text(m, "gk"));
        }
        if (r.name.isEmpty()) {
            r.name = clean(text(m, "name"), 8);
            if (r.name.isEmpty()) {
                r.name = "손님";
            }
            r.look = guestLook(m.path("look"));
        }
        // 점검 중(관리자는 통과) · 이용 정지
        for (IslandEntryGate gate : entryGate.orderedStream().toList()) {
            String refusal = gate.refusal(r.member == null ? null : r.member.playerId());
            if (refusal != null) {
                kick(r, gate.reason(), refusal);
                return;
            }
        }
        String id = r.member != null ? ids.member(r.member.playerId()) : ids.verifyGuest(text(m, "rt"), r.guestKey, now);
        Resident same = id == null ? null : joinedById(id, r);
        // 이미 새 탭이 자리를 차지했다면 옛 탭의 늦은 resume 이 새 탭을 밀어내지 못한다.
        if (same != null && resume && r.member != null && !same.tabId.isEmpty() && !same.tabId.equals(r.tabId)) {
            kick(r, "duplicate", "다른 창에서 같은 주민으로 들어와서 여기는 연결을 끊었어요");
            return;
        }
        if (same != null && (same.detached() || resume)
                && (r.member == null || same.tabId.isEmpty() || resume && same.tabId.equals(r.tabId))) {
            resumeInto(same, r, m);
            return;
        }
        // 다른 프로세스(배포 · 재시작 뒤)에서 넘어옴: 이 프로세스엔 그 주민이 없고 resume. hello 의 boot(화면이 마지막에 본 섬 번호)가
        // 지금 섬과 같으면 같은 프로세스에서 유예가 지난 것. boot 없는 옛 화면은 넘어온 것으로 본다 (안내 문구 · 지표에만 씀, 14번 T6)
        boolean restarted = resume && same == null && !boot.equals(text(m, "boot"));
        boolean expired = resume && same == null && !restarted; // 같은 섬인데 유예가 지나 새로 들어옴 (14번 T8 island.resume.expired)
        if (r.member == null && (id == null || same != null)) {
            id = ids.newGuest(); // 표가 없음 · 만료 · 복제한 탭이 같은 표를 들고 옴 → 새 손님 번호
            same = null;
        }
        if (joinedCount() >= maxPlayers) {
            evictLongestAway(same); // 꽉 찼으면 자리 비움 중인 주민부터 내보내 자리를 만든다
        }
        if (joinedCount() >= maxPlayers) {
            kick(r, "full", "동글서울이 꽉 찼어요 (최대 " + maxPlayers + "명). 잠시 후 다시 들어와 주세요");
            return;
        }
        // 같은 주민이 다른 창에서 또 들어오면 예전 창을 내보냄
        // (같은 계정의 차가 두 대 보이는 일도 이걸로 막음)
        if (same != null) {
            kick(same, "duplicate", "다른 창에서 같은 주민으로 들어와서 여기는 연결을 끊었어요");
        }
        r.id = id;
        r.v2 = wantsV2(m);
        r.v3 = wantsV3(m);
        r.v4 = wantsV4(m);
        r.swaps = m.path("swap").asBoolean(false); // 운전 바꾸기(ride.car · ride.own)를 아는 화면 (14번 T2)
        r.sid = newSid();
        r.riderHidden = m.path("riderHidden").asBoolean(false);
        helloPose(r, m);
        if (m.has("vehicle")) {
            vehicle(r, m.path("vehicle"), false); // 다시 접속: 타던 차 그대로 (들어오기 전이라 따로 알리지 않음)
        }
        r.rental = m.path("rental").asBoolean(false); // 다시 접속: 면허시험 노란 연습차 그대로
        r.drawn = sharedDrawn(r); // 소환 중인 그린 탈것은 보낸 값이 아니라 DB 의 소환 선택 기준
        r.joined = true;
        r.joinedAt = now;
        r.dirty = false;

        if (restarted) {
            net.resumedCrossProcess();
            arrivedFromOther(r, m);
        } else if (expired) {
            net.resumeExpired();
        }
        welcome(r, restarted);
        Map<String, Object> join = new LinkedHashMap<>();
        join.put("t", "join");
        join.put("p", profile(r));
        if (resume) {
            join.put("q", true); // 배포 전환 · 서버 재시작 뒤 다시 붙음: 화면은 알림 없이 목록에만
        }
        broadcast(join, r);
        for (Resident o : residents.values()) {
            if (o != r && o.joined && aoi.level(o, r) != null) {
                o.aoiSent.put(r, tickNo); // 내 범위 안이면 join 의 profile 자세로 받은 것으로 (다음 tick 에 또 보내지 않음)
            }
        }
        if (r.member != null) {
            UUID pid = r.member.playerId();
            listeners.forEach(l -> l.memberJoined(pid));
        }
        activity.ifAvailable(a -> a.started(r.activityKey, r.member == null ? null : r.member.playerId(), r.guestKey, r.place));
        log.info("섬에 들어옴: {} ({}명)", r.name, joinedCount());
    }

    /** hello 의 v:2 (또는 그 위 v:3) + 기능 플래그 → 바이너리 v2 */
    private boolean wantsV2(JsonNode m) {
        return protoV2 && m.path("v").asInt(1) >= IslandWire.VERSION;
    }

    /** hello 의 v:3 → v2 에 더해 state 에 보낸 시각 ts (실시간 동기화 S1) */
    private boolean wantsV3(JsonNode m) {
        return protoV2 && m.path("v").asInt(1) >= IslandWire.VERSION_TS;
    }

    /** hello 의 v:4 → v3 에 더해 move 순번 q (14번 T4) */
    private boolean wantsV4(JsonNode m) {
        return protoV2 && m.path("v").asInt(1) >= IslandWire.VERSION_SEQ;
    }

    /** 섬 안 짧은 번호 (1~65535). 방금 나간 번호를 바로 다시 주지 않도록 차례로 돈다 */
    private int newSid() {
        for (int i = 0; i < 65535; i++) {
            int s = nextSid;
            nextSid = nextSid % 65535 + 1;
            if (sids.add(s)) {
                return s;
            }
        }
        throw new IllegalStateException("섬 짧은 번호가 모자라요");
    }

    /** 이 공개 번호로 섬에 들어와 있는 주민 (유예 중 포함, except 빼고) */
    private Resident joinedById(String id, Resident except) {
        for (Resident o : residents.values()) {
            if (o != except && o.joined && id.equals(o.id)) {
                return o;
            }
        }
        return null;
    }

    /**
     * 같은 번호의 주민 자리에 새 접속을 이어 붙인다 (A-2). 다른 사람에게는 join · leave 없이 그 자리에서 다시 움직이기 시작한다.
     * 옛 접속이 아직 열려 있으면(서버가 끊김을 아직 모름) 조용히 닫는다.
     */
    private void resumeInto(Resident old, Resident fresh, JsonNode m) {
        boolean wasDetached = old.detached();
        rides.reattached(old); // 넘겨받아 운전 중이었는데 새 화면으로 붙음: 새 화면은 빌린 차를 모르므로 주인에게 돌려줌 (14번 T2)
        boolean driving = rideDrivers.remove(old.session.getId(), old);
        residents.remove(fresh.session.getId());
        residents.remove(old.session.getId());
        if (old.outbox != null) {
            old.outbox.closeNow(new CloseStatus(4001, "resumed"));
        }
        old.session = fresh.session;
        old.tabId = fresh.tabId;
        old.outbox = fresh.outbox;
        old.lastSeen = fresh.lastSeen;
        old.lastPing = 0;
        old.detachedAt = 0;
        old.endReason = "CLOSE";
        residents.put(fresh.session.getId(), old);
        if (driving) {
            rideDrivers.put(fresh.session.getId(), old); // 동승자 빠른 길은 새 접속으로 받은 move 부터
        }
        if (old.member == null) {
            if (fresh.guestKey != null) {
                old.guestKey = fresh.guestKey;
            }
            if (!fresh.name.equals(old.name)) {
                old.name = fresh.name;
            }
        }
        old.v2 = wantsV2(m);
        old.v3 = wantsV3(m);
        old.v4 = wantsV4(m);
        old.skipFishing = fresh.skipFishing; // 받지 않을 사건도 접속(hello)마다 다시 정한다
        old.skipRoster = fresh.skipRoster;
        old.skipTram = fresh.skipTram;
        old.stateEvery = fresh.stateEvery; // 위치 묶음 주기도 새 접속의 hello 대로 (화면으로 다시 열면 0.1초)
        old.swaps = m.path("swap").asBoolean(false);
        riderVisibility(old, m.path("riderHidden").asBoolean(false));
        helloPose(old, m);
        old.dirty = true;
        if (!fresh.look.equals(old.look)) {
            old.look = fresh.look;
            broadcast(Map.of("t", "look", "id", old.id, "look", old.look), old);
        }
        if (old.away) {
            away(old, false);
        }
        if (m.has("vehicle")) {
            vehicle(old, m.path("vehicle"), true);
        }
        rental(old, m.path("rental").asBoolean(false));
        net.resumed();
        welcome(old); // welcome.ride = 유예 동안 그대로 남은 동승 상태 (14번 T3)
        rides.moved(old); // hello 의 장소 · 차로 이미 내렸거나 섬을 떠났으면 같이 타기 끝 (welcome 다음 ride 알림)
        Resident driver = old.seatOf;
        rides.resumed(old, wasDetached, driver != null && driver.detached() ? driver.detachedAt + graceMs : 0);
        log.debug("섬에 다시 붙음: {}", old.name);
    }

    /** hello 의 마지막 자세: 바깥 장소면 섬 지도 안일 때만 믿는다 (배포 전환 뒤 새 프로세스엔 이전 위치가 없음, A-5) */
    private void helloPose(Resident r, JsonNode m) {
        r.lastSeq = -1; // 새 접속: 순번 · 이동 판정을 처음부터 (첫 move 는 재지 않음)
        r.lastFastSeq = -1;
        r.guardAt = 0;
        r.fastAt = 0;
        double px = r.x, py = r.y, pz = r.z;
        CarSnap car = CarSnap.of(r);
        readPose(r, m, authorizeSpace(r, m));
        handoff(r, car);
        boolean outdoor = "world".equals(r.place) || "boat".equals(r.place) || "tour".equals(r.place);
        if (outdoor && (r.x < MAP_MIN_X || r.x > MAP_MAX_X || r.z < MAP_MIN_Z || r.z > MAP_MAX_Z)) {
            r.x = px;
            r.y = py;
            r.z = pz;
        }
        seated(r); // 유예 중 다시 붙은 동승자 (hello 의 자리 · 차도 안 믿음)
    }

    private void welcome(Resident r) {
        welcome(r, false);
    }

    /** restarted: 다른 프로세스에서 넘어옴 → 동승 · 운전 교체 · 트램은 끝 (화면이 정리하고 안내, 14번 T6) */
    private void welcome(Resident r, boolean restarted) {
        List<Map<String, Object>> others = new ArrayList<>();
        r.aoiSent = new java.util.IdentityHashMap<>();
        for (Resident o : residents.values()) {
            if (o != r && o.joined) {
                others.add(profile(o));
                if (aoi.level(r, o) != null) {
                    r.aoiSent.put(o, tickNo); // welcome 의 자세로 받은 것으로. 범위 밖 주민은 넣지 않는다 (나간 것으로 보고 마지막 자세를 보내지 않게)
                }
            }
        }
        r.aoiResync = false;
        r.wireKnown = new java.util.IdentityHashMap<>(); // 새 접속의 화면은 아무것도 모름 → v2 는 모든 칸부터
        r.nextRosterTick = tickNo + 10; // 1초 뒤 첫 roster (먼 주민을 "멂" 으로)
        Map<String, Object> welcome = new LinkedHashMap<>();
        welcome.put("t", "welcome");
        welcome.put("you", r.id);
        welcome.put("name", r.name);
        welcome.put("now", System.currentTimeMillis());
        welcome.put("max", maxPlayers);
        welcome.put("players", others);
        welcome.put("chat", List.copyOf(recentChat));
        welcome.put("vehicle", view(r.vehicle));
        welcome.put("ride", rides.view(r)); // 내 동승 상태 (없으면 null). 예전 화면은 모르는 칸이라 무시
        welcome.put("boot", boot);
        if (restarted) {
            welcome.put("restarted", true);
        }
        if (r.v2) {
            // 이 접속은 바이너리 v2 (state 바이너리 · move 바이너리 가능), v3 면 move · state 에 보낸 시각 ts 까지. 없으면 v1
            welcome.put("v", r.v4 ? IslandWire.VERSION_SEQ : r.v3 ? IslandWire.VERSION_TS : IslandWire.VERSION);
        }
        if (r.member == null) {
            welcome.put("rt", ids.guestToken(r.id, r.guestKey, System.currentTimeMillis())); // 손님: 다시 붙을 때 같은 번호
        }
        send(r, welcome);
    }

    /**
     * 위치: { t:move, x, y, z, yaw, a, pl, car? } — car 는 내 차 자리 {x, z, h, d(타는 중)} 또는 null(차 없음)
     *
     * <p>다른 사람에게 보이는 값({@link Resident#state()})이 실제로 바뀐 경우에만 다음 틱에 보낸다.
     * 브라우저는 서 있어도 2초마다 같은 위치를 보내는데(연결 유지용), 이것까지 모두에게 다시 뿌리면
     * 가만히 있는 사람 수만큼 전송량이 는다. 연결 유지는 {@code lastSeen} 갱신으로 이미 됐다.
     */
    private void move(Resident r, JsonNode m, SpaceAuthorization authorization) {
        if (!acceptSeq(r, seqOf(m))) {
            return;
        }
        pose(r, () -> readPose(r, m, authorization));
    }

    /** 순번 검사 (섬 잠금 안): q 가 없으면(v3 이하) 통과, 있으면 직전에 받은 것보다 뒤일 때만 (u16 감김 고려) */
    private boolean acceptSeq(Resident r, int q) {
        if (q < 0) {
            return true;
        }
        if (!IslandMoveGuard.newer(q, r.lastSeq)) {
            net.moveDropped(IslandMoveGuard.SEQ);
            return false;
        }
        r.lastSeq = q;
        return true;
    }

    /**
     * 바이너리 v2 move (S6, {@link IslandWire#readMove}): hello 에서 v:2 로 정한 접속만. 장소는 싣지 않으므로 그대로 둔다.
     * 모양이 틀린 프레임(길이 · 종류 · 비트)은 무시한다. 값은 int16 · 256단계라 NaN · 무한대가 없고 섬 범위(±655m) 안이다.
     */
    void receiveBinary(String sessionId, java.nio.ByteBuffer payload) {
        long at = System.nanoTime();
        IslandWire.Move mv = IslandWire.readMove(payload); // 바이트만 읽음 (섬 상태를 안 만짐)
        if (mv == null) {
            return;
        }
        if (mv.carOn() && mv.driving()) {
            rideCar(sessionId, mv.ts(), mv.q(), mv.carX(), mv.carZ(), mv.carHeading(), at);
        }
        if (singleWriter) {
            pendingMoves.merge(sessionId, mv, (old, neu) -> staleAfter(old, mv.q()) ? old
                    : old instanceof CheckedMove m ? new PlaceThenMove(m, mv)
                    : old instanceof PlaceThenMove pm ? new PlaceThenMove(pm.place(), mv) : neu);
            return;
        }
        receiveBinaryNow(sessionId, mv);
    }

    // ---------- 같은 차 빠른 길 (실시간 동기화 S2, docs/designs/realtime-sync.md A2) ----------

    /** 섬 잠금 안 (IslandRides.announce): 운전자의 동승자 복사본 · 빠른 길 목록을 새로 */
    private void ridersChanged(Resident driver) {
        Resident[] snap = driver.riders.toArray(Resident.NO_RIDERS);
        driver.ridersSnapshot = snap;
        String key = driver.session.getId();
        if (snap.length == 0) {
            rideDrivers.remove(key, driver);
        } else {
            rideDrivers.put(key, driver);
        }
    }

    /** move 의 순번 q (u16, 14번 T4). 없거나 틀리면 {@link IslandWire#NO_SEQ} (옛 클라이언트 → 예전처럼 순서 검사 없음) */
    static int seqOf(JsonNode m) {
        JsonNode q = m.path("q");
        return q.isIntegralNumber() && q.asInt() >= 0 && q.asInt() <= 0xFFFF ? q.asInt() : IslandWire.NO_SEQ;
    }

    /** 움직임 줄에 이미 있는 move 의 순번 (없으면 NO_SEQ) */
    private static int pendingSeq(Object pending) {
        if (pending instanceof IslandWire.Move mv) {
            return mv.q();
        }
        if (pending instanceof CheckedMove cm) {
            return seqOf(cm.message());
        }
        if (pending instanceof PlaceThenMove pm) {
            return pm.move().q();
        }
        return IslandWire.NO_SEQ;
    }

    /** 새 move(순번 q)가 움직임 줄에 있는 것보다 낡았음 → 줄에 있는 것을 남긴다 (늦게 온 옛 move 가 새 것을 덮지 않게) */
    private boolean staleAfter(Object pending, int q) {
        int had = pendingSeq(pending);
        if (q < 0 || had < 0 || IslandMoveGuard.newer(q, had)) {
            return false;
        }
        net.moveDropped(IslandMoveGuard.SEQ);
        return true;
    }

    /** JSON move 의 차 {x, z, h, d:true} 와 ts 가 있으면 빠른 길로 */
    private void rideCarJson(String sessionId, JsonNode m, int q, long at) {
        if (rideDrivers.isEmpty()) {
            return;
        }
        JsonNode c = m.path("car"), ts = m.path("ts");
        if (!c.isObject() || !c.path("d").asBoolean(false) || !ts.isIntegralNumber() || ts.asInt() < 0 || ts.asInt() > 0xFFFF) {
            return;
        }
        double x = c.path("x").asDouble(Double.NaN), z = c.path("z").asDouble(Double.NaN), h = c.path("h").asDouble(Double.NaN);
        if (Double.isFinite(x + z + h) && Math.abs(x) < 1000 && Math.abs(z) < 1000 && Math.abs(h) < 100) {
            rideCar(sessionId, ts.asInt(), q, x, z, h, at);
        }
    }

    /**
     * 소켓 스레드 · 잠금 없이: 이 접속이 동승자가 있는 운전자면 동승자마다 운전자 차 자세(rc)를 바로 보낸다.
     * 보내기 줄(IslandOutbox.rideCar)은 넣기만 하고 돌아오므로 move 받기를 막지 않는다. 서버 상태(자리 · 동승 판정)는
     * 바꾸지 않는다 — move 는 그대로 움직임 줄 → tick 으로 가서 다른 주민 · 서버 권한은 예전과 같다.
     * 보낸 시각을 모르는 move(옛 클라이언트)는 건너뜀 (동승자는 tick 의 state 로 그대로 봄).
     */
    private void rideCar(String sessionId, int ts, int q, double x, double z, double h, long at) {
        if (ts < 0) {
            return;
        }
        Resident d = rideDrivers.get(sessionId);
        if (d == null) {
            return;
        }
        if (q >= 0) { // 순번 (14번 T4): 재전송 · 늦게 온 옛 move 는 동승자에게 안 보냄. 한 접속의 메시지는 한 스레드가 차례로 → volatile 로 충분
            if (!IslandMoveGuard.newer(q, d.lastFastSeq)) {
                net.moveDropped(IslandMoveGuard.SEQ);
                return;
            }
            d.lastFastSeq = q;
        }
        if (moveGuard == IslandMoveGuard.Mode.ENFORCE && !fastCarOk(d, x, z)) {
            net.moveDropped("rc");
            return; // 판정 전에 동승자 화면을 먼저 움직이지 않게: 직전 서버 차 자리에서 속도 상한 밖이면 tick 판정에 맡김
        }
        Resident[] riders = d.ridersSnapshot;
        byte[] bin = null;
        TextMessage json = null;
        for (Resident r : riders) {
            IslandOutbox out = r.outbox;
            if (out == null) {
                continue; // 끊겨 유예 중
            }
            if (r.v3) {
                if (bin == null) {
                    bin = IslandWire.rideCar(d.sid, ts, x, z, h);
                }
                out.rideCar(new BinaryMessage(bin)); // 받는 접속마다 따로 (보내면서 ByteBuffer 를 읽어 버림)
            } else {
                if (json == null) {
                    json = new TextMessage("{\"t\":\"rc\",\"id\":\"" + d.id + "\",\"ts\":" + ts + ",\"x\":" + round2(x)
                            + ",\"z\":" + round2(z) + ",\"h\":" + round2(h) + "}");
                }
                out.rideCar(json);
            }
        }
        if (bin != null || json != null) {
            net.rideFastLag(System.nanoTime() - at); // 받은 순간 → 동승자 줄에 넣음 (14번 T8 island.ride.fast.lag)
        }
    }

    private static double round2(double v) {
        return Math.round(v * 100) / 100.0;
    }

    private synchronized void receiveBinaryNow(String sessionId, IslandWire.Move mv) {
        Resident r = residents.get(sessionId);
        if (r == null || !r.joined || !r.v2 || !protoV2 || !r.session.getId().equals(sessionId)) {
            return;
        }
        r.lastSeen = System.currentTimeMillis();
        if (!acceptSeq(r, mv.q())) {
            return;
        }
        pose(r, () -> {
            r.ts = mv.ts();
            r.x = mv.x();
            r.y = Math.max(-200, Math.min(200, mv.y()));
            r.z = mv.z();
            r.yaw = mv.yaw();
            r.anim = mv.anim();
            r.carOn = mv.carOn();
            r.carDriving = mv.carOn() && mv.driving();
            if (mv.carOn()) {
                r.carX = mv.carX();
                r.carZ = mv.carZ();
                r.carHeading = mv.carHeading();
            }
        });
    }

    @org.springframework.beans.factory.annotation.Autowired
    private org.springframework.beans.factory.ObjectProvider<IslandDrivingObserver> drivingObservers;

    private void pose(Resident r, Runnable read) {
        Map<String, Object> before = r.state();
        String beforePlace = r.place;
        double beforeX = r.x;
        double beforeZ = r.z;
        double beforeY = r.y;
        int beforeTs = r.ts;
        CarSnap car = CarSnap.of(r);
        IslandMoveGuard.Pose was = IslandMoveGuard.Pose.of(r);
        read.run();
        handoff(r, car);
        seated(r);
        if (!guard(r, was, beforePlace)) { // enforce: 버림 → 자리 · 차 되돌리고 그 사람에게만 pose.fix
            r.x = beforeX;
            r.y = beforeY;
            r.z = beforeZ;
            r.ts = beforeTs;
            car.restore(r);
            poseFix(r);
            return;
        }
        if (r.carDriving || r.seatOf != null || Math.hypot(r.x - beforeX, r.z - beforeZ) > 8) {
            r.walkingRevision++;
        }
        if (!beforePlace.equals(r.place)) {
            activity.ifAvailable(a -> a.moved(r.activityKey, r.place));
        }
        if (!before.equals(r.state())) {
            r.dirty = true;
            memberMoved(r);
        }
        if (r.member != null && "world".equals(r.place) && drivingObservers != null) {
            long at = System.currentTimeMillis();
            drivingObservers.orderedStream().forEach(o -> o.moved(r.member.playerId(), r.carDriving ? r.carX : r.x,
                    r.carDriving ? r.carZ : r.z, r.carDriving ? r.carHeading : r.yaw, r.carDriving, at));
        }
        rides.moved(r); // 운전자면 동승자도 따라옴 · 내렸거나 섬을 떠났으면 같이 타기 끝
    }

    /** move 를 읽기 전 차 상태 (운전대가 막 넘어왔을 때 늦게 온 move 의 차 값을 되돌리는 데 씀) */
    private record CarSnap(boolean on, boolean driving, double x, double z, double h) {
        static CarSnap of(Resident r) {
            return new CarSnap(r.carOn, r.carDriving, r.carX, r.carZ, r.carHeading);
        }

        void restore(Resident r) {
            r.carOn = on;
            r.carDriving = driving;
            r.carX = x;
            r.carZ = z;
            r.carHeading = h;
        }
    }

    /**
     * 운전대가 막 넘어옴 (14번 T2 swap · returnCar): 화면이 ride.car · ride.own 을 받기 전에 보낸 move 는 예전 역할의 차 값
     * (동승 중이라 차 없음 · 빌린 차를 운전 중)을 싣고 있다. 넘어온 상태와 맞는 move 가 올 때까지(최대 HANDOFF_MS) 그 차 값은
     * 버린다 — 늦게 온 move 하나로 방금 넘긴 차가 사라지거나(0대) 두 대로 보이지 않게. 위치 · 자세는 그대로 받는다.
     */
    private static void handoff(Resident r, CarSnap before) {
        if (r.handoff == 0) {
            return;
        }
        boolean ok = switch (r.handoff) {
            case IslandRides.HANDOFF_DRIVE -> r.carOn && r.carDriving;
            case IslandRides.HANDOFF_PARK -> r.carOn; // 세운 차를 받은 화면 (바로 다시 타도 됨)
            default -> !(r.carOn && r.carDriving);
        };
        if (ok || System.currentTimeMillis() - r.handoffAt > IslandRides.HANDOFF_MS) {
            r.handoff = 0;
            return;
        }
        before.restore(r);
    }

    /** 동승 중: 자리 · 높이는 운전자 차 자리, 내 차는 없음 (보낸 x, y, z, car 는 안 믿음 — yaw · anim · 장소 · ts 만 받음) */
    private static void seated(Resident r) {
        if (r.seatOf == null) {
            return;
        }
        r.x = r.seatOf.carX;
        r.y = r.seatOf.y;
        r.z = r.seatOf.carZ;
        r.carOn = false;
        r.carDriving = false;
    }

    // ---------- 이동 판정 (14번 T4) ----------

    /**
     * 방금 읽은 자세를 이전 자세(was)와 비교. 받아들이면 true. observe 는 늘 true(지표 · 로그만), enforce 는 걸리면 false.
     * 재지 않는 경우: 끔 · 동승 중(자리는 서버가 정함) · 장소가 바뀐 move · 바깥(world)이 아닌 곳 · hello/resume 뒤 첫 move ·
     * 운전대가 막 넘어옴(T2) · 트램 타는 중 · warp/트램 내림 뒤 한 번.
     */
    private boolean guard(Resident r, IslandMoveGuard.Pose was, String beforePlace) {
        if (moveGuard == IslandMoveGuard.Mode.OFF) {
            return true;
        }
        long now = moveClock.millis();
        String reason = judge(r, was, beforePlace, now);
        if (reason == null) {
            r.guardAt = now;
            if (r.carOn && r.carDriving) {
                r.fastX = r.carX;
                r.fastZ = r.carZ;
                r.fastAt = now;
            } else {
                r.fastAt = 0;
            }
            return true;
        }
        if (moveGuard == IslandMoveGuard.Mode.ENFORCE) {
            net.moveDropped(reason);
            moveLog(r, reason, now, "버림");
            return false;
        }
        net.moveFlag(reason);
        moveLog(r, reason, now, "관찰");
        r.guardAt = now; // observe: 받아들였으니 다음은 여기서부터 잰다
        if (r.carOn && r.carDriving) {
            r.fastX = r.carX;
            r.fastZ = r.carZ;
            r.fastAt = now;
        }
        return true;
    }

    private String judge(Resident r, IslandMoveGuard.Pose was, String beforePlace, long now) {
        if (r.seatOf != null || !beforePlace.equals(r.place) || !"world".equals(r.place) || r.guardAt == 0) {
            return null;
        }
        if (r.handoff != 0 || (r.handoffAt > 0 && System.currentTimeMillis() - r.handoffAt < IslandRides.HANDOFF_MS)) {
            return null;
        }
        if (tram.riding(r)) {
            return null;
        }
        limits(r);
        String reason = IslandMoveGuard.check(moveRules, was, IslandMoveGuard.Pose.of(r), now - r.guardAt, r.walkLimit, r.carLimit);
        if (reason != null && (r.tramFree || now <= r.freeUntil)) { // 알린 순간이동 한 번
            r.tramFree = false;
            r.freeUntil = 0;
            return null;
        }
        return reason;
    }

    /** 이 주민의 걷기 · 차 상한 (차 카드 등급 · F1). 빠른 길이 잠금 없이 읽도록 Resident 에 둔다 */
    private void limits(Resident r) {
        r.walkLimit = moveRules.walkLimit(r.member == null ? null : r.member.playerId());
        r.carLimit = moveRules.carLimit(r.vehicle == null ? null : r.vehicle.template());
    }

    /** rc 빠른 길 (enforce, 소켓 스레드 · 잠금 없이): 직전에 받아들인 서버 차 자리에서 속도 상한 안인지 */
    private boolean fastCarOk(Resident d, double x, double z) {
        long at = d.fastAt;
        double limit = d.carLimit;
        if (at == 0 || Double.isNaN(limit)) {
            return true; // 아직 모름 (막 탐 · 첫 move): tick 판정에 맡기고 보냄
        }
        double dt = Math.max(0.1, (moveClock.millis() - at) / 1000.0) + moveRules.jitter();
        return Math.hypot(x - d.fastX, z - d.fastZ) <= limit * dt;
    }

    // ---------- 운영 지표 (14번 T8) ----------

    /** 화면 지표 {t:stat} 간격: 화면은 1분마다 보냄 (타이머 흔들림 여유 5초) */
    static final long STAT_EVERY_MS = 55_000;
    /** 이보다 큰 지연 보고는 버림 (화면이 멈췄거나 꾸민 값) */
    static final double RIDE_LAG_MAX_MS = 10_000;
    /** 기동 뒤 이 시간 안에 다른 프로세스에서 넘어온 사람으로 섬 유실 · 넘기기를 가림 */
    static final long LOST_WINDOW_MS = 60_000;

    private long firstHelloAt;
    private int crossPlain, crossHandoff;
    private boolean lostCounted, handoffCounted;
    /** 다른 프로세스에서 넘어온 공개 번호 (한 번씩만 셈). 크기 상한 */
    private final java.util.Set<String> crossSeen = new java.util.HashSet<>();
    private int lostMin = 5;

    /** app.island.lost-min: 기동 1분 안에 넘기기 안내 없이 넘어온 사람이 이만큼(이상)이고 안내 받고 온 사람보다 많으면 island.lost */
    @Autowired
    void lostMin(@Value("${app.island.lost-min:5}") int lostMin) {
        this.lostMin = Math.max(1, lostMin);
    }

    /**
     * {t:stat, rideLagP95}: 동승자 화면이 1분마다 알리는 rc 지연 p95 (ms). 화면 값이라 믿지 않는다 —
     * 지금 동승 중(서버 판정)일 때만, 1분에 한 번만, 0 이상 · 유한 · 10초 이하 숫자만 지표에 넣고 나머지는 조용히 버린다.
     * 서버 상태는 아무것도 바꾸지 않는다.
     */
    private void stat(Resident r, JsonNode m) {
        if (r.seatOf == null) {
            return;
        }
        JsonNode v = m.path("rideLagP95");
        if (!v.isNumber()) {
            return;
        }
        double ms = v.asDouble();
        if (!Double.isFinite(ms) || ms < 0 || ms > RIDE_LAG_MAX_MS) {
            return;
        }
        long now = moveClock.millis();
        if (r.statAt != 0 && now - r.statAt < STAT_EVERY_MS) {
            return;
        }
        r.statAt = now;
        net.rideClientLag(ms);
    }

    /**
     * 다른 프로세스에서 넘어옴 (welcome.restarted): 타던 동승은 끝 ({@code ride.ended{restart}}, hello 의 ride 힌트),
     * 기동 1분 안이면 넘기기 안내(hello handoff)를 받고 왔는지로 정상 넘기기({@code island.handoff}) · 섬 유실({@code island.lost}) 을 가린다.
     * 같은 공개 번호는 한 번만 센다 (힌트는 화면 값이라 지표에만 쓴다).
     */
    private void arrivedFromOther(Resident r, JsonNode m) {
        long now = moveClock.millis();
        if (crossSeen.size() >= 10_000 || !crossSeen.add(r.id)) {
            return;
        }
        JsonNode rode = m.path("ride"); // 화면: true · 예전 테스트 모양 {driver, seat}
        if ((rode.isBoolean() && rode.asBoolean()) || rode.isObject()) {
            net.rideEnded(IslandRides.END_RESTART, 1);
        }
        if (now - firstHelloAt > LOST_WINDOW_MS) {
            return;
        }
        if (m.path("handoff").asBoolean(false)) {
            crossHandoff++;
            if (!handoffCounted) {
                handoffCounted = true;
                net.islandHandoff();
            }
        } else {
            crossPlain++;
        }
        if (!lostCounted && crossPlain >= lostMin && crossPlain > crossHandoff) {
            lostCounted = true;
            net.islandLost();
            log.warn("섬 유실 추정: 기동 1분 안에 넘기기 안내 없이 {}명이 다른 섬에서 넘어왔어요 (직전 프로세스 강제 종료?)", crossPlain);
        }
    }

    /** { t:warp, why }: 정상 순간이동을 알림 → 다음 한 번은 재지 않음. 3초 안에 또 오면 warp_spam (enforce 면 허용 안 함) */
    private void warp(Resident r, JsonNode m) {
        String why = text(m, "why");
        if (!IslandMoveGuard.WARPS.contains(why)) {
            return;
        }
        long now = moveClock.millis();
        boolean spam = r.warpAt > 0 && now - r.warpAt < moveRules.warpGapMs();
        r.warpAt = now;
        net.moveWarp(why);
        if (spam) {
            if (moveGuard == IslandMoveGuard.Mode.ENFORCE) {
                net.moveDropped(IslandMoveGuard.WARP_SPAM);
                return;
            }
            net.moveFlag(IslandMoveGuard.WARP_SPAM);
        }
        r.freeUntil = now + moveRules.warpWindowMs();
    }

    /** enforce 로 버린 move: 그 사람 화면을 서버 자리로 (1초 안에 또 버리면 다시 보내지 않음 — 화면이 고치는 중) */
    private void poseFix(Resident r) {
        long now = moveClock.millis();
        if (now - r.fixAt < 300) {
            return;
        }
        r.fixAt = now;
        Map<String, Object> fix = new LinkedHashMap<>();
        fix.put("t", "pose.fix");
        fix.put("x", round2(r.x));
        fix.put("y", round2(r.y));
        fix.put("z", round2(r.z));
        fix.put("car", r.carOn ? Map.of("x", round2(r.carX), "z", round2(r.carZ), "h", round2(r.carHeading), "d", r.carDriving) : null);
        send(r, fix);
    }

    /** 1분에 한 번 (회원 id 는 해시 앞 8자만) */
    private void moveLog(Resident r, String reason, long now, String what) {
        if (now - moveLogAt < 60_000) {
            return;
        }
        moveLogAt = now;
        String who = r.member == null ? "guest" : Integer.toHexString(r.member.playerId().hashCode());
        log.info("섬 이동 판정 {}: {} (회원 {}, 모드 {})", what, reason, who, moveGuard);
    }

    private void memberMoved(Resident r) {
        if (r.member != null) {
            UUID id = r.member.playerId();
            listeners.forEach(l -> l.memberMoved(id, r.x, r.z));
        }
    }

    private SpaceAuthorization authorizeSpace(Resident r, JsonNode m) {
        String place = text(m, "pl");
        if (!place.matches("space:[0-9a-fA-F-]{36}")) return null;
        long now = spaceClock.millis();
        UUID player;
        synchronized (this) {
            SpaceAuthorization cached = r.spaceAuthorization;
            if (cached != null && cached.place().equals(place) && cached.fresh(now)) return cached;
            player = r.member == null ? null : r.member.playerId();
        }
        UUID space;
        try { space = UUID.fromString(place.substring(6)); }
        catch (IllegalArgumentException invalid) { return new SpaceAuthorization(r, place, false, now); }
        boolean allowed = player != null && propertyVisits.present(player, space);
        SpaceAuthorization checked = new SpaceAuthorization(r, place, allowed, now);
        synchronized (this) { r.spaceAuthorization = checked; }
        return checked;
    }

    /** 배낚시 정박 판정용 속도 (월드 단위/초): 위치 두 개 사이 거리 / 시간. 0.2초보다 촘촘한 위치는 다음에 합쳐 잰다. */
    static void trackSpeed(Resident r, double px, double pz, long now) {
        if (r.poseAt == 0) {
            r.poseAt = now;
            r.speedX = r.x;
            r.speedZ = r.z;
            return;
        }
        long dt = now - r.poseAt;
        if (dt < 200) return;
        r.speed = Math.hypot(r.x - r.speedX, r.z - r.speedZ) / (dt / 1000.0);
        r.speedX = r.x;
        r.speedZ = r.z;
        r.poseAt = now;
    }

    private void readPose(Resident r, JsonNode m, SpaceAuthorization authorization) {
        // 보낸 시각 (S1): 0~65535 정수만, 없거나 틀리면 모름 (받는 쪽은 도착 시각으로)
        JsonNode ts = m.path("ts");
        r.ts = ts.isIntegralNumber() && ts.asInt() >= 0 && ts.asInt() <= 0xFFFF ? ts.asInt() : IslandWire.NO_TS;
        double px = r.x, pz = r.z;
        r.x = num(m, "x", r.x, 1000);
        r.y = num(m, "y", r.y, 200);
        r.z = num(m, "z", r.z, 1000);
        trackSpeed(r, px, pz, System.currentTimeMillis());
        r.yaw = num(m, "yaw", r.yaw, 100);
        String a = text(m, "a");
        if (ANIMS.contains(a)) {
            r.anim = a;
        }
        String pl = text(m, "pl");
        if (pl.matches("space:[0-9a-fA-F-]{36}")) {
            boolean allowed = authorization != null && authorization.resident() == r
                    && authorization.place().equals(pl) && authorization.allowed()
                    && authorization.fresh(spaceClock.millis());
            r.place = allowed ? pl : "shop:home";
        } else if (PLACE.matcher(pl).matches()) {
            r.place = pl;
            r.spaceAuthorization = null;
        }
        if (m.has("car")) {
            JsonNode c = m.path("car");
            r.carOn = c.isObject();
            r.carDriving = r.carOn && c.path("d").asBoolean(false);
            if (r.carOn) {
                r.carX = num(c, "x", r.carX, 1000);
                r.carZ = num(c, "z", r.carZ, 1000);
                r.carHeading = num(c, "h", r.carHeading, 100);
            }
        }
    }

    /**
     * 내 AI 차 바꿈: { t:vehicle, id: 차 자산 id | null(기본 차) }
     *
     * <p>차 id 는 서버가 다시 확인한다 — 로그인한 그 회원 것이고, 동글서울에서 지금 고른 차이고, 탈 수 있는 상태여야 함.
     * 아니면 보낸 사람에게만 { t:denied, what:vehicle } 를 보내고 예전 차를 그대로 둔다 (남의 차를 내 것처럼 못 띄움).
     * 이미 같은 차면 아무것도 안 함 (같은 메시지가 여러 번 와도 한 번만 알림).
     */
    private void vehicle(Resident r, JsonNode id, boolean announce) {
        UUID wanted = uuid(id);
        if (wanted == null && !id.isNull()) {
            deny(r, "invalid");
            return;
        }
        UUID current = r.vehicle == null ? null : r.vehicle.assetId();
        if (Objects.equals(wanted, current)) {
            return;
        }
        if (!r.riders.isEmpty() || r.seatOf != null || r.lentBy != null) {
            deny(r, "busy"); // 같이 타는 동안 · 넘겨받은 차를 운전하는 동안은 차를 못 바꿈 (E10, 동승자가 탄 차 모양이 갑자기 바뀌지 않게)
            return;
        }
        IslandVehicles.Card card = null;
        if (wanted != null) {
            long now = System.currentTimeMillis();
            if (r.member == null) {
                deny(r, "login");
                return;
            }
            if (now - r.lastVehicle < VEHICLE_GAP_MS) {
                deny(r, "busy");
                return;
            }
            r.lastVehicle = now;
            card = vehicles.verify(r.member.playerId(), wanted).orElse(null);
            if (card == null) {
                deny(r, "not-owner");
                return;
            }
        }
        r.vehicle = card;
        if (announce) {
            Map<String, Object> msg = new LinkedHashMap<>();
            msg.put("t", "vehicle");
            msg.put("id", r.id);
            msg.put("v", view(card));
            broadcast(msg, null);
        }
    }

    /** 머리 위 상태 표시로 쓸 수 있는 값 (그 밖은 무시). 빈 값 = 지움 */
    static final java.util.Set<String> STATUSES = java.util.Set.of("license_training", "license_testing", "license_failed", "license_retry", "license_done", "casino_playing");

    /** { t:status, s } → 모두에게 { t:status, id, s|null }. 회원만 · 아는 값만 · 같으면 보내지 않음 */
    private void status(Resident r, String s) {
        if (r.member == null) return;
        String next = s == null || s.isBlank() ? null : STATUSES.contains(s) ? s : r.status;
        if (Objects.equals(next, r.status)) return;
        r.status = next;
        Map<String, Object> msg = new LinkedHashMap<>();
        msg.put("t", "status");
        msg.put("id", r.id);
        msg.put("s", next);
        broadcast(msg, r);
    }

    /** 면허시험 노란 연습차 타기 · 반납: { t:rental, on } → 모두에게 { t:rental, id, on } (보는 쪽은 노란 경차로 그림) */
    private void rental(Resident r, boolean on) {
        if (r.rental == on) {
            return;
        }
        r.rental = on;
        broadcast(Map.of("t", "rental", "id", r.id, "on", on), r);
    }

    private void deny(Resident r, String reason) {
        send(r, Map.of("t", "denied", "what", "vehicle", "reason", reason));
    }

    /** 다른 사람에게 보여 줄 모습 + 차 + 그린 탈것 */
    private Map<String, Object> profile(Resident r) {
        Map<String, Object> p = r.profile();
        p.put("s", r.sid); // 섬 안 짧은 번호 (바이너리 v2 state 가 이 번호로 가리킴, S6). 옛 클라이언트는 무시
        p.put("v", view(r.vehicle));
        p.put("dv", drawnView(r.drawn));
        if (r.rental) {
            p.put("rt", true); // 면허시험 노란 연습차
        }
        if (r.status != null) {
            p.put("st", r.status); // 머리 위 상태 (면허 교육 · 시험 …)
        }
        return p;
    }

    /** 그린 탈것 { id, r: 꾸미기 revision } (없으면 null). 몸통은 보는 쪽이 GET /drawn-vehicles/{id}/shared 로 받는다 (섬 메시지는 작게) */
    private static Map<String, Object> drawnView(DrawnVehicleService.Shared d) {
        return d == null ? null : Map.of("id", d.id().toString(), "r", d.revision());
    }

    private DrawnVehicleService.Shared sharedDrawn(Resident r) {
        if (r.member == null) {
            return null;
        }
        try {
            return drawnVehicles.shared(r.member.playerId()).orElse(null);
        } catch (RuntimeException e) {
            log.debug("그린 탈것 확인 실패 ({}): {}", r.name, e.getMessage());
            return null; // 못 읽으면 다른 주민에겐 AI 차 · 기본 차로 보임
        }
    }

    /**
     * 그린 탈것 소환 · 해제 · 꾸미기 · 지우기가 저장됨 (커밋 뒤에 {@link IslandAppearanceRelay} 가 부름).
     *
     * <p>그 회원의 소환 선택을 DB 로 다시 확인해, 바뀌었으면 { t:drawn, id, dv } 를 모두에게 보낸다 (같으면 아무것도 안 함).
     */
    public synchronized void drawnChanged(UUID playerId) {
        for (Resident r : List.copyOf(residents.values())) {
            if (!r.joined || r.member == null || !r.member.playerId().equals(playerId)) {
                continue;
            }
            DrawnVehicleService.Shared fresh = sharedDrawn(r);
            if (r.lentBy != null) {
                r.ownDrawn = fresh; // 넘겨받은 차를 운전 중: 돌려줄 때 이것으로 (지금은 주인 차로 보여야 함, 14번 T2)
                continue;
            }
            if (Objects.equals(fresh, r.drawn)) {
                continue;
            }
            r.drawn = fresh;
            Map<String, Object> msg = new LinkedHashMap<>();
            msg.put("t", "drawn");
            msg.put("id", r.id);
            msg.put("dv", drawnView(fresh));
            broadcast(msg, null);
            rides.fit(r); // 그린 탈것(1자리)을 소환해 좌석이 줄면 넘치는 동승자는 내림
        }
    }

    /**
     * 회원 닉네임이 바뀜 (커밋 뒤에 {@link IslandNicknameRelay} 가 부름).
     *
     * <p>섬 이름(8자) · 회원 닉네임을 바꾸고 { t:name, id, name, m } 를 본인 포함 모두에게 보낸다
     * → 이름표 · 채팅 이름이 바로 바뀜. 이후 채팅 · 새로 들어온 주민이 받는 목록도 새 이름.
     */
    public synchronized void renamed(UUID playerId, String nickname) {
        String name = clean(nickname, 8);
        if (name.isEmpty()) {
            return;
        }
        for (Resident r : List.copyOf(residents.values())) {
            if (r.member == null || !r.member.playerId().equals(playerId)) {
                continue;
            }
            r.member = new PlayerPrincipal(r.member.accountId(), r.member.playerId(), nickname);
            if (name.equals(r.name)) {
                continue;
            }
            r.name = name;
            if (!r.joined) {
                continue;
            }
            Map<String, Object> msg = new LinkedHashMap<>();
            msg.put("t", "name");
            msg.put("id", r.id);
            msg.put("name", name);
            msg.put("m", nickname);
            broadcast(msg, null);
        }
    }

    /**
     * 보는 쪽이 그릴 차 { id, vehicleAssetId, glb, tpl, app } (기본 차면 null).
     * GLB 주소는 보낼 때마다 새로 서명한다 — 늦게 들어온 사람도 만료되지 않은 주소를 받음.
     * 모델이 미검증이거나 서명을 못 하면 glb=null (보는 쪽이 기본 차로 그림).
     * {@code id} 는 예전 클라이언트용으로 남긴 같은 값이다.
     */
    private Map<String, Object> view(IslandVehicles.Card card) {
        if (card == null) {
            return null;
        }
        Map<String, Object> v = new LinkedHashMap<>();
        v.put("id", card.assetId().toString());
        v.put("vehicleAssetId", card.assetId().toString());
        String url = null;
        if (card.glbKey() != null) {
            try {
                url = storage.presignDownload(card.glbKey(), glbUrlTtl).toString();
            } catch (RuntimeException e) {
                log.debug("차 모델 주소 서명 실패 ({}): {}", card.assetId(), e.getMessage());
            }
        }
        v.put("glb", url);
        v.put("tpl", withArtifacts(card));
        v.put("app", app(card));
        v.put("seq", lookSeq.updateAndGet(last -> Math.max(last + 1, System.currentTimeMillis())));
        return v;
    }

    /**
     * tpl.look.art = { l: { u, h }, r: { u, h } } — 장착 꾸미기를 지금 차종으로 합성한 검증된 cache PNG 의 짧은 서명 주소 · raw RGBA 해시.
     * 원본 업로드 주소 · 저장 키는 보내지 않는다. 카드의 tpl 은 그대로 두고 보낼 때마다 새로 서명한 사본에 넣는다.
     */
    @SuppressWarnings("unchecked")
    private Map<String, Object> withArtifacts(IslandVehicles.Card card) {
        Map<String, Object> tpl = card.template();
        if (card.artifacts() == null || card.artifacts().isEmpty() || !(tpl.get("look") instanceof Map)) {
            return tpl;
        }
        Map<String, Object> art = new LinkedHashMap<>();
        try {
            for (var e : card.artifacts().entrySet()) {
                art.put("left".equals(e.getKey()) ? "l" : "r", Map.of(
                        "u", storage.presignDownload(e.getValue().storageKey(), glbUrlTtl).toString(),
                        "h", e.getValue().rawRgbaSha256()));
            }
        } catch (RuntimeException e) {
            log.debug("꾸미기 cache 주소 서명 실패 ({}): {}", card.assetId(), e.getMessage());
            return tpl; // 색만
        }
        Map<String, Object> look = new LinkedHashMap<>((Map<String, Object>) tpl.get("look"));
        look.put("art", art);
        Map<String, Object> copy = new LinkedHashMap<>(tpl);
        copy.put("look", look);
        return copy;
    }

    /** 외형 { v: 스키마, r: 리비전, p: "#RRGGBB" | null(원본 색), w: 바퀴 방식(auto 면 없음) } */
    private static Map<String, Object> app(IslandVehicles.Card card) {
        Map<String, Object> app = new LinkedHashMap<>();
        app.put("v", 1);
        app.put("r", card.appearanceRevision());
        app.put("p", card.primary());
        if (card.seat() != null) app.put("s", card.seat());
        if (card.visual() != null) app.put("e", card.visual());
        if (card.wheels() != null && !VehicleAppearance.WHEELS_AUTO.equals(card.wheels())) {
            app.put("w", card.wheels());
        }
        return app;
    }

    /**
     * 차 외형이 저장됨 (커밋 뒤에 {@link IslandAppearanceRelay} 가 부름).
     *
     * <p>지금 그 차를 띄워 둔 주민마다 { t:vehicle-appearance, residentId, vehicleAssetId, app } 를 모두에게 보낸다.
     * 이미 같거나 더 새 리비전이면 아무것도 안 한다 (늦게 온 알림 · 중복 알림 무시). 모델 주소는 보내지 않는다 —
     * 보는 쪽은 가진 모델 그대로 색만 바꾼다.
     */
    public synchronized void appearanceChanged(UUID vehicleAssetId, long revision, String primary, String wheels) {
        appearanceChanged(vehicleAssetId, revision, primary, wheels, null);
    }

    public synchronized void appearanceChanged(UUID vehicleAssetId, long revision, String primary, String wheels,
            com.ssafy.seoulisland.vehicle.VehicleSeat.Config seat) {
        appearanceChanged(vehicleAssetId,revision,primary,wheels,seat,null);
    }

    public synchronized void appearanceChanged(UUID vehicleAssetId,long revision,String primary,String wheels,
            com.ssafy.seoulisland.vehicle.VehicleSeat.Config seat,com.ssafy.seoulisland.vehicle.VehicleVisual.Config visual) {
        for (Resident r : List.copyOf(residents.values())) {
            IslandVehicles.Card card = r.vehicle;
            if (!r.joined || card == null || !card.assetId().equals(vehicleAssetId)
                    || revision <= card.appearanceRevision()) {
                continue;
            }
            r.vehicle = card.withFullAppearance(revision, primary, wheels, seat, visual);
            Map<String, Object> msg = new LinkedHashMap<>();
            msg.put("t", "vehicle-appearance");
            msg.put("residentId", r.id);
            msg.put("vehicleAssetId", vehicleAssetId.toString());
            msg.put("app", app(r.vehicle));
            broadcast(msg, null);
        }
    }

    /**
     * 차에 성능 모델(차종 · 등급)이 적용됨 (커밋 뒤에 {@link IslandAppearanceRelay} 가 부름).
     *
     * <p>그 차를 띄워 둔 주민의 카드를 DB 로 다시 확인해 { t:vehicle, id, v } 를 모두에게 보낸다.
     * 보는 쪽은 차종 · 등급이 바뀐 것만 다시 그린다 (같은 GLB 는 모델 캐시 그대로). 지금 그 차가 아니면 아무것도 안 한다.
     * 운전을 넘겨받아 그 차를 모는 주민은 주인 기준으로 확인한다 (E8b). 확인(DB)은 섬 잠금 밖에서.
     */
    public void vehicleModelChanged(UUID vehicleAssetId) {
        recheckVehicle(vehicleAssetId, false);
    }

    /**
     * 차 소유가 바뀜 · 무효가 됨 (거래소 판매 커밋 뒤, {@link IslandAppearanceRelay}, car-ride-along.md E8).
     * 그 차를 띄워 둔 주민을 주인 기준으로 다시 확인해, 더는 주인 차가 아니면 카드를 비우고(기본 차) 모두에게 알린다.
     * 운전을 넘겨받아 그 차를 몰던 중이면 바꾼 상태를 끝내고 넘겨받은 사람은 자기 차로 돌아간다 (주인 차는 남기지 않음).
     */
    public void vehicleOwnershipChanged(UUID vehicleAssetId) {
        recheckVehicle(vehicleAssetId, true);
    }

    /** 그 차를 띄운 주민 · 확인할 주인 회원 */
    private record VehicleHolder(Resident r, UUID owner) {}

    /** 잠금 안에서 대상만 모으고 → 잠금 밖에서 verify(DB) → 잠금 안에서 그사이 안 바뀐 주민에게만 반영 */
    private void recheckVehicle(UUID vehicleAssetId, boolean revoke) {
        List<VehicleHolder> holders = new ArrayList<>();
        synchronized (this) {
            for (Resident r : residents.values()) {
                IslandVehicles.Card card = r.vehicle;
                Resident owner = r.lentBy != null ? r.lentBy : r;
                if (r.joined && owner.member != null && card != null && card.assetId().equals(vehicleAssetId)) {
                    holders.add(new VehicleHolder(r, owner.member.playerId()));
                }
            }
        }
        if (holders.isEmpty()) {
            return;
        }
        Map<UUID, java.util.Optional<IslandVehicles.Card>> fresh = new java.util.HashMap<>();
        for (VehicleHolder h : holders) {
            if (!fresh.containsKey(h.owner())) {
                try {
                    fresh.put(h.owner(), vehicles.verify(h.owner(), vehicleAssetId));
                } catch (RuntimeException e) {
                    log.warn("섬 차 다시 확인 실패 ({}): {}", vehicleAssetId, e.toString());
                    fresh.put(h.owner(), null); // 모름 → 그대로 둠
                }
            }
        }
        synchronized (this) {
            for (VehicleHolder h : holders) {
                Resident r = h.r();
                java.util.Optional<IslandVehicles.Card> got = fresh.get(h.owner());
                IslandVehicles.Card card = r.vehicle;
                Resident owner = r.lentBy != null ? r.lentBy : r;
                if (got == null || !r.joined || card == null || !card.assetId().equals(vehicleAssetId)
                        || owner.member == null || !owner.member.playerId().equals(h.owner())) {
                    continue; // 그사이 차 · 주인이 바뀜
                }
                if (got.isPresent()) {
                    r.vehicle = got.get();
                } else if (!revoke) {
                    continue;
                } else if (r.lentBy != null) {
                    rides.revoked(r); // 넘겨받아 몰던 차가 팔림: 끝내고 자기 차로 (주인 카드도 비움)
                    continue;
                } else {
                    r.vehicle = null;
                }
                Map<String, Object> msg = new LinkedHashMap<>();
                msg.put("t", "vehicle");
                msg.put("id", r.id);
                msg.put("v", view(r.vehicle));
                broadcast(msg, null);
            }
        }
    }

    /** 채팅: { t:chat, text } → 모두에게 (보낸 사람 포함) */
    /**
     * 시연(2026-11-20): 회원이 섬 채팅에 쓴 말(검열본)을 듣는 곳 하나. 따라오는 시연 주민이 정해진 질문에 답하는 데 쓴다.
     * 섬 잠금 안에서 불리므로 듣는 쪽은 바로 다른 스레드로 넘겨야 한다 (섬을 다시 부르지 않음).
     */
    private volatile java.util.function.BiConsumer<UUID, String> chatHeard;
    public void onChatHeard(java.util.function.BiConsumer<UUID, String> listener) { chatHeard = listener; }

    private void chat(Resident r, JsonNode m) {
        long now = System.currentTimeMillis();
        // 전화번호 · 계좌번호는 기록 · 전달 전에 가린다 (docs/chat-history.md)
        String text = ChatSensitive.mask(clean(text(m, "text"), CHAT_MAX));
        if (text.isEmpty() || now - r.lastChat < CHAT_GAP_MS) {
            return;
        }
        r.lastChat = now;
        // 손님은 신고할 수 없으니 채팅도 못 한다 (docs/designs/admin-console.md §4) · 채팅 금지 제재
        String refusal = chatHistory == null || r.member == null ? chatRefusal(r) : null;
        if (refusal != null) {
            send(r, Map.of("t", "muted", "message", refusal));
            return;
        }
        String spam = spamGuard.check(r.chatSpam, text, now);
        if (spam != null) {
            send(r, Map.of("t", "muted", "message", spam));
            return;
        }
        String place = r.place;
        if (chatHistory == null && place.startsWith("space:")
                && !propertyVisits.present(r.member.playerId(), UUID.fromString(place.substring(6)))) return;
        if (pendingProfanityReports.contains(r)) {
            send(r, Map.of("t", "muted", "message", "앞선 채팅을 신고 처리 중이에요. 잠시 뒤에 다시 보내 주세요."));
            return;
        }
        ChatProfanity.Result result = ChatProfanity.censor(text);
        IslandChatHistory.Message draft = new IslandChatHistory.Message(UUID.randomUUID(), r.member.playerId(),
                r.id, r.name, place, result.censored(), Instant.ofEpochMilli(now));
        if (result.abusive()) {
            IslandChatLog.Line original = new IslandChatLog.Line(
                    r.member.playerId(), r.id, r.name, place, text, now);
            pendingProfanityReports.add(r);
            try {
                profanityReports.execute(() -> reportAndPublish(r, original, draft));
            } catch (RejectedExecutionException busy) {
                pendingProfanityReports.remove(r);
                send(r, Map.of("t", "muted", "message", "채팅 신고 처리가 밀리고 있어요. 잠시 뒤에 다시 보내 주세요."));
            }
            return;
        }
        persistChat(r, draft);
        var heard = chatHeard;
        if (heard != null) {
            try { heard.accept(r.member.playerId(), result.censored()); }
            catch (RuntimeException e) { log.warn("섬 채팅 듣기 실패: {}", e.toString()); }
        }
    }

    /** DB I/O는 섬 monitor 밖에서 처리하고, 성공한 검열본만 전달한다. */
    private void reportAndPublish(Resident r, IslandChatLog.Line original, IslandChatHistory.Message draft) {
        try {
            if (chatHistory != null) {
                String refusal = chatRefusal(r);
                if (refusal != null) {
                    synchronized (this) {
                        pendingProfanityReports.remove(r);
                        sendMuted(r, refusal);
                    }
                    return;
                }
            }
            automaticReports.report(UUID.randomUUID(), original, draft.text());
        } catch (RuntimeException failure) {
            log.warn("Chat profanity report failed: {}", failure.getClass().getSimpleName());
            synchronized (this) {
                pendingProfanityReports.remove(r);
                if (residents.containsValue(r) && r.joined) {
                    send(r, Map.of("t", "muted", "message", "채팅을 확인하지 못했어요. 잠시 뒤에 다시 보내 주세요."));
                }
            }
            return;
        }
        synchronized (this) {
            try {
                if (chatHistory != null) {
                    persistChat(r, draft);
                } else if (residents.containsValue(r) && r.joined && original.place().equals(r.place)
                        && chatRefusal(r) == null && (!r.place.startsWith("space:")
                        || propertyVisits.present(r.member.playerId(), UUID.fromString(r.place.substring(6))))) {
                    publishChat(r, draft.text(), original.at());
                }
            } finally {
                pendingProfanityReports.remove(r);
            }
        }
    }

    private void persistChat(Resident sender, IslandChatHistory.Message draft) {
        if (chatHistory == null) {
            publishChat(sender, draft.text(), draft.at().toEpochMilli());
            return;
        }
        try {
            chatWrites.execute(() -> saveAndPublish(sender, draft));
        } catch (RejectedExecutionException busy) {
            sendMuted(sender, CHAT_SEND_FAILURE);
        }
    }

    private void saveAndPublish(Resident sender, IslandChatHistory.Message draft) {
        try {
            String refusal = chatRefusal(sender);
            if (refusal != null) {
                synchronized (this) { sendMuted(sender, refusal); }
                return;
            }
            UUID space = draft.place().startsWith("space:") ? UUID.fromString(draft.place().substring(6)) : null;
            if (space != null && !propertyVisits.present(draft.playerId(), space)) {
                synchronized (this) { sendMuted(sender, CHAT_SEND_FAILURE); }
                return;
            }
            chatHistory.append(draft);
            List<Resident> authorized = List.of();
            if (space != null) {
                List<Resident> occupants;
                synchronized (this) {
                    occupants = residents.values().stream()
                            .filter(to -> to.joined && draft.place().equals(to.place) && to.member != null).toList();
                }
                authorized = occupants.stream()
                        .filter(to -> propertyVisits.present(to.member.playerId(), space)).toList();
            }
            Map<String, Object> message = chatMessage(draft); // AI 주민 확인(DB)은 섬 잠금 밖에서
            synchronized (this) {
                chatLog.record(new IslandChatLog.Line(draft.playerId(), draft.publicId(), draft.name(),
                        draft.place(), draft.text(), draft.at().toEpochMilli()));
                if (space != null) {
                    TextMessage wire = new TextMessage(mapper.writeValueAsString(message));
                    for (Resident to : authorized) {
                        if (residents.containsValue(to) && to.joined && draft.place().equals(to.place)) send(to, wire);
                    }
                } else {
                    recentChat.addLast(message);
                    while (recentChat.size() > CHAT_KEEP) recentChat.removeFirst();
                    broadcast(message, null);
                }
            }
        } catch (RuntimeException failure) {
            log.warn("Chat history write failed: {}", failure.getClass().getSimpleName());
            synchronized (this) { sendMuted(sender, CHAT_SEND_FAILURE); }
        }
    }

    private void sendMuted(Resident sender, String message) {
        if (residents.containsValue(sender) && sender.joined) {
            send(sender, Map.of("t", "muted", "message", message));
        }
    }

    /**
     * 2026-11-20: 말풍선 없이 채팅 기록에만 남길 말을 한 사람 (시연 3인을 뺀 AI 주민). 화면은 nb:true 인 말은 머리 위 말풍선을 띄우지 않는다.
     * agent 패키지가 시작할 때 정한다 (섬은 누가 AI 인지 모른다). 기본은 아무도 아님.
     */
    private volatile java.util.function.Predicate<UUID> quietBubble = id -> false;
    public void quietBubbles(java.util.function.Predicate<UUID> who) { quietBubble = who == null ? id -> false : who; }
    private boolean quiet(UUID playerId) {
        try { return playerId != null && quietBubble.test(playerId); }
        catch (RuntimeException e) { return false; }
    }

    private Map<String, Object> chatMessage(IslandChatHistory.Message message) {
        Map<String, Object> out = new LinkedHashMap<>(Map.of("t", "chat", "id", message.publicId(), "messageId", message.id().toString(),
                "name", message.name(), "text", message.text(), "at", message.at().toEpochMilli()));
        if (quiet(message.playerId())) out.put("nb", true);
        return out;
    }

    private void publishChat(Resident r, String text, long now) {
        publishChat(r, text, now, true);
    }

    private void publishChat(Resident r, String text, long now, boolean record) {
        Map<String, Object> msg = new LinkedHashMap<>();
        msg.put("t", "chat");
        msg.put("id", r.id);
        msg.put("name", r.name);
        msg.put("text", text);
        msg.put("at", now);
        // 신고 증거: 회원별 최근 50줄 메모리만 (DB 에 안 남김). 집 안 대화도 신고할 수 있게 담는다
        boolean delivered = !r.place.startsWith("space:")
                || propertyVisits.present(r.member.playerId(), UUID.fromString(r.place.substring(6)));
        if (delivered && record) {
            chatLog.record(new IslandChatLog.Line(r.member.playerId(), r.id, r.name, r.place, text, now));
        }
        if (r.place.startsWith("space:")) {
            UUID space=UUID.fromString(r.place.substring(6));
            if (r.member==null || !propertyVisits.present(r.member.playerId(),space)) return;
            TextMessage message=new TextMessage(mapper.writeValueAsString(msg));
            for (Resident to : List.copyOf(residents.values())) {
                if (to.joined && r.place.equals(to.place) && to.member!=null && propertyVisits.present(to.member.playerId(),space)) send(to,message);
            }
            return; // 집 안 대화는 섬 전체 최근 채팅 기록에 남기지 않는다.
        }
        recentChat.addLast(msg);
        while (recentChat.size() > CHAT_KEEP) {
            recentChat.removeFirst();
        }
        broadcast(msg, null);
    }

    /** 이 주민이 말하면 안 되는 이유 (손님 · 채팅 금지 제재), 말해도 되면 null — 일반 채팅과 NPC 에게 한 말이 같이 쓴다 */
    private String chatRefusal(Resident r) {
        if (r.member == null) {
            return "로그인하면 채팅할 수 있어요";
        }
        for (IslandChatGate gate : chatGates.orderedStream().toList()) {
            String refusal = gate.chatRefusal(r.member.playerId());
            if (refusal != null) {
                return refusal;
            }
        }
        return null;
    }

    /**
     * 플레이어가 LLM 주민에게 한 말 (실시간 동기화 S5, docs/designs/realtime-sync.md B2): 일반 채팅과 같은 검열
     * ({@link IslandChatGate}) · 신고 기록({@link IslandChatLog})을 거쳐 { t:npc, code, from, ask } 로 말한 주민 머리 위 말풍선.
     * audience 가 있으면(동행 중) 그 회원들에게만, 없으면 섬 모두에게. 막혔거나 섬에 없으면 보내지 않고 false
     */
    public synchronized boolean npcAsk(UUID playerId, String npcCode, String text, Collection<UUID> audience) {
        Resident r = null;
        for (Resident o : residents.values()) {
            if (o.joined && o.member != null && o.member.playerId().equals(playerId)) {
                r = o;
                break;
            }
        }
        String line = clean(text, CHAT_MAX);
        if (r == null || line.isEmpty() || chatRefusal(r) != null) {
            return false;
        }
        long now = System.currentTimeMillis();
        if (!r.place.startsWith("space:")) {
            chatLog.record(new IslandChatLog.Line(playerId, r.id, r.name, r.place, line, now));
        }
        Map<String, Object> msg = new LinkedHashMap<>();
        msg.put("t", "npc");
        msg.put("code", npcCode);
        msg.put("from", r.id);
        msg.put("ask", line);
        if (audience == null) {
            broadcast(msg, null);
            return true;
        }
        TextMessage message = new TextMessage(mapper.writeValueAsString(msg));
        for (Resident to : List.copyOf(residents.values())) {
            if (to.joined && to.member != null && audience.contains(to.member.playerId())) {
                send(to, message);
            }
        }
        return true;
    }

    /** 시계 맞추기 (실시간 동기화 S4): { t:clk, c } → { t:clk, c, now } (c 는 화면이 보낸 시각 그대로, now 는 서버 ms) */
    private void clk(Resident r, JsonNode m) {
        JsonNode c = m.path("c");
        if (!c.isNumber()) {
            return;
        }
        Map<String, Object> msg = new LinkedHashMap<>();
        msg.put("t", "clk");
        msg.put("c", c.asLong());
        msg.put("now", System.currentTimeMillis());
        send(r, msg);
    }

    static final Set<String> EMOTE_CAUSES = Set.of("spontaneous", "activity", "reaction");

    /** 감정 표현: { t:emote, e: EMOTES 중 하나, cause?: spontaneous|activity|reaction } — cause 를 함께 알려 반응의 반응(연쇄)을 막는다 */
    private void emote(Resident r, JsonNode m) {
        emit(r, text(m, "e"), text(m, "cause"));
    }

    /** 감정표현 버튼과 같은 검사 · 같은 방송 (모르는 id · 너무 잦은 표현은 버림). 실제로 보냈으면 true */
    private boolean emit(Resident r, String e, String cause) {
        long now = System.currentTimeMillis();
        if (e == null || !EMOTES.contains(e) || now - r.lastEmote < EMOTE_GAP_MS) {
            return false;
        }
        r.lastEmote = now;
        broadcast(Map.of("t", "emote", "id", r.id, "e", e, "cause", cause != null && EMOTE_CAUSES.contains(cause) ? cause : "spontaneous"), null);
        return true;
    }

    public static boolean isEmote(String e) {
        return e != null && EMOTES.contains(e);
    }

    /**
     * 서버가 확인한 AI 주민의 감정표현 (시연: 오퍼레이터가 "감정 표현해 주세요" 하면 나현이 버튼을 누른 것과 같은 표현).
     * 섬에 접속해 있지 않거나 방금 표현했으면 false (한 것처럼 꾸미지 않는다). cause=reaction: 다른 주민의 연쇄 반응을 막는다.
     */
    public synchronized boolean agentEmote(UUID playerId, String e) {
        for (Resident r : residents.values()) {
            if (r.joined && !r.detached() && r.member != null && playerId.equals(r.member.playerId())) return emit(r, e, "reaction");
        }
        return false;
    }

    /** 바다 낚시 단계 변화: 자세(move)의 fish 상태와 함께 다른 화면의 던지기·릴 모션을 맞춘다. */
    private void fishing(Resident r, JsonNode m) {
        if (!"world".equals(r.place)) return;
        String phase = text(m, "phase");
        if (!Set.of("off", "ready", "charge", "fly", "wait", "bite", "reel", "claim", "retrieve", "caught").contains(phase)) return;
        r.fishingPhase = phase; r.fishingAt = moveClock.millis();
        Map<String, Object> msg = new LinkedHashMap<>();
        msg.put("t", "fishing");
        msg.put("id", r.id);
        msg.put("phase", phase);
        Map<String, Object> fish = "caught".equals(phase) ? caughtFishLook(m.path("fish")) : null;
        if (fish != null) msg.put("fish", fish);
        // broadcast 와 같고, hello 에서 낚시 중계를 받지 않겠다고 한 접속(시민 실행기)만 뺀다
        TextMessage text = new TextMessage(mapper.writeValueAsString(msg));
        for (Resident o : List.copyOf(residents.values())) {
            if (o != r && o.joined && !o.skipFishing) {
                send(o, text);
            }
        }
    }

    /** hello.stateMs → 위치 state 묶음 주기(tick). 200 만 2 (시민 실행기), 그 밖 · 없음 · 잘못된 값은 1 (예전 그대로) */
    static int stateEveryOf(JsonNode stateMs) {
        return stateMs != null && stateMs.isIntegralNumber() && stateMs.asInt() == 200 ? 2 : 1;
    }

    /** 이 tick 이 그 접속의 위치 state 차례인가. 짧은 번호로 나눠 접속들이 같은 tick 에 몰리지 않게 */
    static boolean stateTurn(long now, int sid, int every) {
        return every <= 1 || Math.floorMod(now + sid, every) == 0;
    }

    /** 지난 차례 뒤(이번 tick 포함 every 개 tick) 중간 거리 차례가 있었나 — 묶어 보내도 중간 거리 2Hz 를 지킨다 */
    static boolean midDue(long now, int aoiPhase, int every) {
        for (int k = 0; k < Math.max(1, every); k++) {
            if ((now - k + aoiPhase) % MID_EVERY == 0) {
                return true;
            }
        }
        return false;
    }

    /** hello.skip 배열에 그 사건 이름이 있나 (배열이 아니거나 없으면 false) */
    private static boolean skips(JsonNode skip, String type) {
        if (skip == null || !skip.isArray()) {
            return false;
        }
        for (JsonNode v : skip) {
            if (v.isString() && type.equals(v.stringValue())) {
                return true;
            }
        }
        return false;
    }

    private static final java.util.regex.Pattern FISH_CODE = java.util.regex.Pattern.compile("[A-Za-z0-9_-]{1,40}");
    private static final java.util.regex.Pattern FISH_SHAPE = java.util.regex.Pattern.compile("[a-z]{1,16}");
    private static final java.util.regex.Pattern FISH_COLOR = java.util.regex.Pattern.compile("#[0-9a-fA-F]{6}");
    private static final Set<String> FISH_GRADES = Set.of("S+", "S", "A", "B", "C");

    /** 낚아 든 물고기 겉모습만 (다른 화면에서 줄 끝에 매달아 보여 줄 값). 모양이 틀린 칸은 버리고, 남은 게 없으면 null */
    static Map<String, Object> caughtFishLook(JsonNode f) {
        if (f == null || !f.isObject()) return null;
        Map<String, Object> out = new LinkedHashMap<>();
        String code = text(f, "speciesCode");
        if (FISH_CODE.matcher(code).matches()) out.put("speciesCode", code);
        String shape = text(f, "shape");
        if (FISH_SHAPE.matcher(shape).matches()) out.put("shape", shape);
        String color = text(f, "color");
        if (FISH_COLOR.matcher(color).matches()) out.put("color", color);
        String grade = text(f, "grade");
        if (FISH_GRADES.contains(grade)) out.put("grade", grade);
        JsonNode len = f.path("lengthCm");
        if (len.isIntegralNumber() && len.asInt() >= 1 && len.asInt() <= 1000) out.put("lengthCm", len.asInt());
        return out.isEmpty() ? null : out;
    }

    /** 모습이 바뀜 (상점에서 옷·얼굴·머리) */
    /**
     * 내 닉네임을 바꿨어요 { t:name } (회원만): DB 의 지금 이름으로 {@link #renamed} — 이름은 보낸 값이 아니라 DB 기준.
     *
     * <p>커밋 뒤 알림({@link IslandNicknameRelay})은 그 요청을 받은 프로세스의 섬에만 간다. 배포 전환(blue/green) 중이면
     * 섬 접속은 옛 색에 남아 있어 다른 주민에게 안 갈 수 있어서, 바꾼 사람이 자기 섬 접속으로 한 번 더 알린다. 같은 이름이면 아무것도 안 보냄.
     */
    private void refreshName(Resident r) {
        if (r.member == null || nicknames == null) {
            return;
        }
        long now = System.currentTimeMillis();
        if (now - r.nameCheckedAt < 2_000) {
            return; // 연타 · 장난 메시지로 DB 를 두드리지 않게
        }
        r.nameCheckedAt = now;
        String nickname;
        try {
            nickname = nicknames.apply(r.member.playerId());
        } catch (RuntimeException e) {
            log.debug("닉네임 다시 읽기 실패 ({}): {}", r.name, e.getMessage());
            return;
        }
        if (nickname != null) {
            renamed(r.member.playerId(), nickname);
        }
    }

    private void look(Resident r, JsonNode m) {
        r.look = authoritativeLook(r,m.path("look"));
        broadcast(Map.of("t", "look", "id", r.id, "look", r.look), r);
    }

    private Map<String,Object> authoritativeLook(Resident resident,JsonNode claimed) {
        if(resident.member!=null && customizations!=null) {
            try {
                JsonNode node=customizations.islandLook(resident.member.playerId());
                if(node!=null) return guestLook(node);
            } catch(RuntimeException error) {
                log.warn("member look reload failed for {}",resident.member.playerId(),error);
            }
        }
        Map<String,Object> fallback=guestLook(claimed);
        if(resident.member!=null) { fallback.remove("print"); fallback.remove("hairPrint"); }
        return fallback;
    }

    // ---------- 틱 ----------

    /** 움직임 줄을 비우며 반영 (tick 안 · 섬 잠금 안). 그사이 나간 접속 · 아직 안 들어온 접속은 receive*Now 가 거른다 */
    private void drainMoves() {
        if (pendingMoves.isEmpty()) {
            return;
        }
        for (String sessionId : pendingMoves.keySet()) {
            drainOne(sessionId); // 반영하는 사이 새로 온 것은 다음 tick 에
        }
    }

    /** 한 접속의 움직임 줄을 지금 반영 (섬 잠금 안: drainMoves · 같이 타기 수락 직전) */
    private void drainOne(String sessionId) {
        Object mv = pendingMoves.remove(sessionId);
        if (mv instanceof CheckedMove m) {
            receiveNow(sessionId, m.message(), m.authorization());
        } else if (mv instanceof IslandWire.Move b) {
            receiveBinaryNow(sessionId, b);
        } else if (mv instanceof PlaceThenMove pm) {
            receiveNow(sessionId, pm.place().message(), pm.place().authorization());
            receiveBinaryNow(sessionId, pm.move());
        }
    }

    /**
     * 0.1초마다: 움직인 주민 위치만 모아서 보낸다.
     *
     * <p>자기 위치는 자기에게 보내지 않는다(브라우저는 자기 id 를 버린다). 주민 하나의 위치 JSON 은
     * 한 번만 만들고, 받는 사람마다 이어 붙인다. 보낼 것이 없으면 아무것도 안 보낸다.
     *
     * <p>거리로 거르기 (S5, 설계 B-1 · {@link IslandAoi}): 받는 사람마다 가까움(≤ aoi-near)은 바뀔 때마다,
     * 중간(≤ aoi-far)은 5 tick 에 한 번(끝에 {@code "hz":2} — 화면이 보간을 늦춤), 멂은 안 보냄.
     * 내 범위에 처음 들어온 주민은 바뀌지 않았어도 그 tick 에 바로 전체 자세, 막 나간 주민은 못 보낸 마지막 자세 한 번.
     * 5초마다 멂인 주민의 대강 자리를 {@code roster} 로.
     */
    @Scheduled(fixedRate = 100, scheduler = com.ssafy.seoulisland.ops.TickSchedulers.GAME_TICKS)
    public synchronized void tick() {
        long started = tickMeter.begin();
        long t0 = System.nanoTime();
        try {
            tickNow();
        } finally {
            tickMeter.end(started);
            tickNanos[tickCount++ % tickNanos.length] = System.nanoTime() - t0;
        }
    }

    @Autowired(required = false)
    void tickWorkers(@Value("${app.island.tick-workers:1}") int workers) {
        this.tickWorkers = Math.max(1, Math.min(MAX_TICK_WORKERS, workers));
    }

    /** 운영 중에 일꾼 수 · 정원 바꾸기 (재시작 없이). 바꾸면 tick 기록을 비운다. null 은 그대로 */
    public synchronized Map<String, Object> tune(Integer workers, Integer max) {
        if (workers != null) {
            tickWorkers = Math.max(1, Math.min(MAX_TICK_WORKERS, workers));
        }
        if (max != null && max > 0) {
            maxPlayers = max;
        }
        tickCount = 0;
        return tickStats();
    }

    /** 일꾼 수 · 정원 · 최근 tick 처리 시간 (마지막으로 바꾼 뒤, 최대 600 tick = 1분) */
    public synchronized Map<String, Object> tickStats() {
        int n = Math.min(tickCount, tickNanos.length);
        long[] ms = java.util.Arrays.copyOf(tickNanos, n);
        java.util.Arrays.sort(ms);
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("workers", tickWorkers);
        m.put("maxPlayers", maxPlayers);
        m.put("joined", joinedCount());
        m.put("ticks", n);
        m.put("p50Ms", n == 0 ? null : ms[(int) (n * 0.50)] / 1e6);
        m.put("p95Ms", n == 0 ? null : ms[Math.min(n - 1, (int) (n * 0.95))] / 1e6);
        m.put("p99Ms", n == 0 ? null : ms[Math.min(n - 1, (int) (n * 0.99))] / 1e6);
        m.put("maxMs", n == 0 ? null : ms[n - 1] / 1e6);
        m.put("over100", n == 0 ? 0 : java.util.Arrays.stream(ms).filter(v -> v > 100_000_000L).count());
        return m;
    }

    private void tickNow() {
        drainMoves();
        rides.tick(System.currentTimeMillis());
        tram.tick(0.1);
        long now = ++tickNo;
        if (!aoiEnabled) {
            tickAll(now);
            return;
        }
        List<Resident> joined = new ArrayList<>(residents.size());
        for (Resident r : residents.values()) {
            if (r.joined) {
                joined.add(r);
                serialize(r, now);
            }
        }
        if (joined.size() < 2) {
            return;
        }
        aoi.rebuild(joined);
        int workers = Math.min(tickWorkers, joined.size());
        if (workers > 1) {
            tickSplit(joined, now, workers);
            return;
        }
        Map<Resident, IslandAoi.Level> set = new java.util.IdentityHashMap<>();
        Map<Resident, String> coarse = new java.util.IdentityHashMap<>();
        for (Resident to : joined) {
            tickOne(to, joined, now, set, wireBuf, coarse);
        }
    }

    /**
     * 일꾼 여럿으로 나눠 묶음 만들기. 받는 사람(to)마다 자기 칸만 고치고 남의 것은 읽기만 한다.
     * 같이 쓰는 값: 접속자 대략 위치({@code coarse})는 나누기 전에 다 만들어 두고 읽기만, 근처 목록 · 바이너리 버퍼는 일꾼마다 따로.
     */
    private void tickSplit(List<Resident> joined, long now, int workers) {
        Map<Resident, String> coarse = new java.util.IdentityHashMap<>();
        for (Resident to : joined) {
            if (to.outbox != null && now >= to.nextRosterTick) {
                for (Resident o : joined) {
                    coarse.put(o, coarseJson(o));
                }
                break;
            }
        }
        int size = joined.size();
        int chunk = (size + workers - 1) / workers;
        List<java.util.concurrent.Future<?>> parts = new ArrayList<>(workers - 1);
        for (int from = chunk; from < size; from += chunk) {
            List<Resident> slice = joined.subList(from, Math.min(size, from + chunk));
            parts.add(tickPool.submit(() -> tickSlice(slice, joined, now, coarse)));
        }
        tickSlice(joined.subList(0, Math.min(size, chunk)), joined, now, coarse);
        for (java.util.concurrent.Future<?> part : parts) {
            try {
                part.get();
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            } catch (java.util.concurrent.ExecutionException e) {
                log.warn("Island tick slice failed", e.getCause());
            }
        }
    }

    private void tickSlice(List<Resident> slice, List<Resident> joined, long now, Map<Resident, String> coarse) {
        Map<Resident, IslandAoi.Level> set = new java.util.IdentityHashMap<>();
        IslandWire.Buf buf = tickBufs.get();
        for (Resident to : slice) {
            tickOne(to, joined, now, set, buf, coarse);
        }
    }

    /** 받는 사람 한 명에게 보낼 state 묶음 (+ 차례면 roster). to 의 칸만 고친다 */
    private void tickOne(Resident to, List<Resident> joined, long now, Map<Resident, IslandAoi.Level> set,
            IslandWire.Buf buf, Map<Resident, String> coarse) {
        IslandOutbox out = to.outbox;
        if (out == null) {
            return;
        }
        if (!stateTurn(now, to.sid, to.stateEvery)) {
            return; // 묶음 차례가 아님 (시민 실행기 0.2초): 만들지 않는다 — 보낸 값 · 보낸 tick 이 그대로라 다음 차례에 그동안 바뀐 칸이 다 간다
        }
        aoi.around(to, set);
        boolean midTurn = midDue(now, to.aoiPhase, to.stateEvery);
        boolean resync = to.aoiResync;
        to.aoiResync = false;
        Map<Resident, Long> sent = to.aoiSent;
        // 접속자 수 × 10Hz로 새 map/table을 만들지 않도록 지난 tick의 빈 scratch map을 교대로 쓴다.
        Map<Resident, Long> next = to.aoiNext;
        next.clear();
        if (resync) {
            to.wireKnown.clear(); // 덮어써 못 간 묶음이 있음 → v2 는 모든 칸으로 다시
        }
        StateFrame ps = new StateFrame(to, buf);
        for (Map.Entry<Resident, IslandAoi.Level> e : set.entrySet()) {
            Resident o = e.getKey();
            IslandAoi.Level level = e.getValue();
            Long last = sent.get(o);
            boolean send = last == null // 처음 내 범위에 들어옴: 바로 전체 자세 (튀어나오는 지연 없음)
                    || (resync && level != IslandAoi.Level.GLANCE)
                    || (level == IslandAoi.Level.NEAR && o.changedTick > last)
                    || (level == IslandAoi.Level.MID && midTurn && o.changedTick > last);
            if (send) {
                ps.add(o, level == IslandAoi.Level.MID);
                next.put(o, now);
            } else {
                next.put(o, last);
            }
        }
        // 내 범위를 막 벗어난 주민: 못 보낸 마지막 자세 한 번 (장소가 바뀌어 나갔으면 그 장소가 가야 화면이 숨긴다)
        for (Map.Entry<Resident, Long> e : sent.entrySet()) {
            Resident o = e.getKey();
            if (!set.containsKey(o) && o.changedTick > e.getValue() && residents.get(o.session.getId()) == o) {
                ps.add(o, false);
            }
        }
        to.aoiSent = next;
        to.aoiNext = sent;
        if (to.v2) {
            to.wireKnown.keySet().retainAll(next.keySet()); // 범위를 나간 주민은 잊음 → 다시 들어오면 모든 칸
        }
        WebSocketMessage<?> frame = ps.message();
        if (frame != null && out.state(frame)) {
            to.aoiResync = true; // 느린 접속: 덮어쓴 묶음의 내용을 다음 tick 에 다시
        }
        if (now >= to.nextRosterTick) {
            to.nextRosterTick = now + rosterTicks;
            roster(to, joined, set, coarse);
        }
    }

    /**
     * 가벼운 접속자 자리 { t:roster, ps:[{ id, x, z, pl, c?:[x,z,h] }] } — 5초마다, 받는 사람에게 <b>멂</b>(가까움 · 중간 밖)인 주민만.
     * 이름 · 모습은 join · welcome 이 이미 모두에게 주므로 싣지 않는다. 화면은 여기 있는 주민을 "멂" 으로 보고 사람을 숨긴 채
     * 미니맵 · 주민 목록 자리만 고친다 (퇴장 알림 없음). 위치는 1m 단위.
     */
    private void roster(Resident to, List<Resident> joined, Map<Resident, IslandAoi.Level> set, Map<Resident, String> coarse) {
        if (to.skipRoster) {
            return; // hello.skip 에 roster (읽지 않는 시민 실행기): 만들지도 보내지도 않는다
        }
        StringBuilder ps = new StringBuilder();
        for (Resident o : joined) {
            IslandAoi.Level level = set.get(o);
            if (o == to || level == IslandAoi.Level.NEAR || level == IslandAoi.Level.MID) {
                continue;
            }
            ps.append(ps.isEmpty() ? "" : ",").append(coarse.computeIfAbsent(o, this::coarseJson));
        }
        if (!ps.isEmpty()) {
            send(to, new TextMessage("{\"t\":\"roster\",\"ps\":[" + ps + "]}"));
        }
    }

    private String coarseJson(Resident o) {
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("id", o.id);
        p.put("x", Math.round(o.x));
        p.put("z", Math.round(o.z));
        p.put("pl", o.place);
        if (o.carOn) {
            p.put("c", List.of(Math.round(o.carX), Math.round(o.carZ), Math.round(o.carHeading * 10) / 10.0));
        }
        return mapper.writeValueAsString(p);
    }

    /** 바뀐 주민의 위치 JSON 을 한 번만 만든다 (받는 사람마다 이어 붙이기만) */
    private void serialize(Resident r, long now) {
        if (r.dirty || r.stateJson == null) {
            if (r.dirty) {
                r.changedTick = now;
            }
            r.dirty = false;
            // ts 는 state() 에 넣지 않음 (state() 비교로 "실제로 움직였나" 를 보는데 ts 는 move 마다 바뀜) — 보낼 JSON 에만
            Map<String, Object> st = r.state();
            r.wireTs = r.ts;
            if (r.wireTs >= 0) {
                st.put("ts", r.wireTs);
            }
            String json = mapper.writeValueAsString(st);
            r.stateJson = json;
            r.wire = IslandWire.Pose.of(r);
            r.stateJsonMid = json.substring(0, json.length() - 1) + ",\"hz\":2}";
        }
    }

    /** 거리 거르기를 끈 때 (app.island.aoi-enabled=false): 예전처럼 움직인 주민을 모두에게 */
    private void tickAll(long now) {
        List<Resident> moved = new ArrayList<>();
        for (Resident r : residents.values()) {
            if (r.joined && r.dirty) {
                serialize(r, now);
                moved.add(r);
            }
        }
        if (moved.isEmpty()) {
            return;
        }
        for (Resident to : residents.values()) {
            IslandOutbox out = to.outbox;
            if (!to.joined || out == null) {
                continue;
            }
            if (to.aoiResync) {
                to.aoiResync = false;
                to.wireKnown.clear();
            }
            StateFrame ps = new StateFrame(to, wireBuf);
            for (Resident o : moved) {
                if (o != to) {
                    ps.add(o, false);
                }
            }
            WebSocketMessage<?> frame = ps.message();
            // 줄에 넣기만 (소켓을 기다리지 않음). 아직 못 보낸 이전 state 는 이것으로 덮어씀 — 위치는 최신만 의미 있음
            if (frame != null && out.state(frame)) {
                to.aoiResync = true; // v2: 덮어써 못 간 칸이 있음 → 다음엔 모든 칸
            }
        }
    }

    /**
     * 받는 사람 하나의 이번 tick state 묶음 (S6): v1 이면 JSON {@code {t:state, ps:[…]}}, v2 면 바이너리 ({@link IslandWire}).
     * v2 는 받는 사람이 그 주민에 대해 마지막으로 받은 값과 같은 칸을 빼고, 장소 · 동승이 바뀐 주민은 {@code {t:pl}} 사건을 먼저 보낸다.
     */
    private final class StateFrame {
        private final Resident to;
        private final StringBuilder json;
        private List<Map<String, Object>> places;
        private boolean any;
        private final IslandWire.Buf buf;

        StateFrame(Resident to, IslandWire.Buf buf) {
            this.to = to;
            this.buf = buf;
            this.json = to.v2 ? null : new StringBuilder();
            if (to.v2) {
                IslandWire.begin(buf);
            }
        }

        void add(Resident o, boolean mid) {
            if (json != null) {
                json.append(json.isEmpty() ? "" : ",").append(mid ? o.stateJsonMid : o.stateJson);
                return;
            }
            IslandWire.Known k = to.wireKnown.get(o);
            String on = o.seatOf == null ? null : o.seatOf.id;
            boolean placeChanged = k == null || !k.place.equals(o.place) || !Objects.equals(k.on, on);
            if (placeChanged) {
                Map<String, Object> p = new LinkedHashMap<>();
                p.put("id", o.id);
                p.put("pl", o.place);
                p.put("on", on);
                if (places == null) {
                    places = new ArrayList<>();
                }
                places.add(p);
            }
            any |= IslandWire.record(buf, o.sid, o.wire, k == null ? null : k.pose, mid, placeChanged, to.v3 ? o.wireTs : IslandWire.NO_TS);
            if (k == null) {
                k = new IslandWire.Known();
                to.wireKnown.put(o, k);
            }
            k.pose = o.wire;
            k.place = o.place;
            k.on = on;
        }

        /** 보낼 것이 없으면 null. v2 의 장소 사건은 여기서 사건 줄에 넣는다 (state 보다 먼저 감) */
        WebSocketMessage<?> message() {
            if (json != null) {
                return json.isEmpty() ? null : new TextMessage("{\"t\":\"state\",\"ps\":[" + json + "]}");
            }
            if (places != null) {
                Map<String, Object> pl = new LinkedHashMap<>();
                pl.put("t", "pl");
                pl.put("ps", places);
                send(to, pl);
            }
            return any ? new BinaryMessage(buf.copy()) : null;
        }
    }

    /**
     * 1초마다 (S1, 설계 A-1 · A-2 · A-3):
     * <ul>
     *   <li>퇴장 유예가 지난 주민 → 그때 leave</li>
     *   <li>메시지도 pong 도 timeout 넘게 없음 → 소켓을 닫고 유예 시작 (바로 퇴장 아님)</li>
     *   <li>자리 비움(탭 숨김)이 away-cleanup 을 넘음 → 조용히 정리 (화면 알림 없음)</li>
     *   <li>ping-interval 마다 WS ping (pong 이 lastSeen 을 갱신)</li>
     * </ul>
     */
    @Scheduled(fixedRate = 1_000)
    public synchronized void sweep() {
        long now = System.currentTimeMillis();
        for (Resident r : List.copyOf(residents.values())) {
            if (r.detached()) {
                if (now - r.detachedAt > graceMs) {
                    leave(r, false);
                }
                continue;
            }
            if (now - r.lastSeen > timeoutMs) {
                r.endReason = "TIMEOUT";
                net.serverClosed("timeout");
                if (r.joined) {
                    detach(r);
                } else {
                    leave(r, false, CloseStatus.SESSION_NOT_RELIABLE);
                }
                continue;
            }
            if (awayCleanupMs > 0 && r.joined && r.away && now - r.awaySince > awayCleanupMs) {
                sendAway(r);
                continue;
            }
            if (now - r.lastPing >= pingMs) {
                r.lastPing = now;
                r.outbox.ping();
            }
        }
    }

    /** 자리 비움 정리: 조용히 내보냄 (화면은 탭이 다시 보일 때 다시 붙는다 · net.js sleeping) */
    private void sendAway(Resident r) {
        r.endReason = "TIMEOUT";
        net.serverClosed("away");
        send(r, Map.of("t", "bye", "reason", "away", "message", "자리를 오래 비워서 섬에서 잠깐 나왔어요"));
        leave(r, true, new CloseStatus(4000, "away"));
    }

    /** 섬이 꽉 찼을 때: 자리 비움(💤) 중인 주민 가운데 가장 오래 비운 한 명을 내보낸다. keep = 들어오는 사람의 다른 창 (따로 처리) */
    private void evictLongestAway(Resident keep) {
        Resident oldest = null;
        for (Resident o : residents.values()) {
            if (o != keep && o.joined && o.away && !o.detached() && (oldest == null || o.awaySince < oldest.awaySince)) {
                oldest = o;
            }
        }
        if (oldest != null) {
            sendAway(oldest);
        }
    }

    /**
     * 종료 신호 (배포 전환 · 재시작, 설계 A-5): 모두에게 { t:reconnect, in: 0~3000ms } — 그 시간 뒤 조용히 다시 붙는다
     * (전원이 한꺼번에 몰리지 않게 흩음). 새 프로세스에선 같은 공개 번호 · {@code resume} 이라 알림이 없다.
     */
    @EventListener
    public void onShutdown(ContextClosedEvent event) {
        if (event.getApplicationContext().getParent() != null) {
            return;
        }
        List<IslandOutbox> outs = tellReconnect(0, 3000);
        awaitFlush(outs, 1_000);
        if (!outs.isEmpty()) {
            log.info("섬 종료: {}명에게 다시 붙기를 알렸어요", outs.size());
        }
    }

    /** 이용 정지: 이 회원의 섬 접속을 모두 안내 후 끊는다 */
    @Override
    public synchronized int disconnect(UUID playerId, String reason, String message) {
        int n = 0;
        for (Resident r : List.copyOf(residents.values())) {
            if (r.member != null && r.member.playerId().equals(playerId)) {
                kick(r, reason, message);
                n++;
            }
        }
        return n;
    }

    /**
     * 관리자: 지금 섬에서 내보내기 (설계 server-scale F-3). 다시 들어오는 건 막지 않는다 (막으려면 이용 정지).
     * 이 회원의 모든 접속에 bye{reason:admin_kick, message} 를 보내고 끊는다. 내보낸 수 (섬에 없으면 0)
     */
    public synchronized int kick(UUID playerId, String message) {
        return disconnect(playerId, "admin_kick", message);
    }

    /** 관리자 유저 화면 "지금" 칸: 섬에 없으면 null. 섬 상태를 바꾸지 않는 읽기 (복사본만 돌려줌) */
    public synchronized Map<String, Object> liveOf(UUID playerId) {
        for (Resident r : residents.values()) {
            if (r.joined && r.member != null && r.member.playerId().equals(playerId)) {
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("publicId", r.id);
                m.put("place", r.place);
                m.put("joinedAt", java.time.Instant.ofEpochMilli(r.joinedAt).toString());
                m.put("away", r.away);
                m.put("reconnecting", r.detached());
                return m;
            }
        }
        return null;
    }

    /** 관리자 [접속 중] 탭: 지금 섬에 들어온 모두 (손님 포함), 먼저 들어온 순. 섬 상태를 바꾸지 않는 읽기 (복사본만 돌려줌) */
    public synchronized List<Map<String, Object>> liveList() {
        return residents.values().stream().filter(r -> r.joined)
                .sorted(java.util.Comparator.comparingLong(r -> r.joinedAt))
                .map(r -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("publicId", r.id);
                    m.put("playerId", r.member == null ? null : r.member.playerId());
                    m.put("name", r.name);
                    m.put("member", r.member != null);
                    m.put("place", r.place);
                    m.put("joinedAt", java.time.Instant.ofEpochMilli(r.joinedAt).toString());
                    m.put("away", r.away);
                    m.put("reconnecting", r.detached());
                    return m;
                }).toList();
    }

    /** 관리자 섬 지도 표본: 섬 바깥(world)에서 연결된 채 있는 사람들의 {x, z} 복사본. 누구인지는 담지 않는다 */
    public synchronized List<double[]> outdoorSamples() {
        return residents.values().stream()
                .filter(r -> r.joined && !r.detached() && "world".equals(r.place))
                .map(r -> new double[] {r.x, r.z})
                .toList();
    }

    /**
     * 장소별 인원 · 자리 판단용 (에이전트 장소 분산): 연결된 회원의 {playerId, place, x, z} 복사본.
     * 실내(shop:* · mini:* · space:*) 좌표는 그 방 좌표다. 섬 상태를 바꾸지 않는다.
     */
    public synchronized List<PlaceSample> placeSamples() {
        return residents.values().stream()
                .filter(r -> r.joined && r.member != null && !r.detached())
                .map(r -> new PlaceSample(r.member.playerId(), r.place, r.x, r.z))
                .toList();
    }

    public record PlaceSample(UUID playerId, String place, double x, double z) {
    }

    public record ConversationResident(UUID playerId, String publicId, String name, String place, double x, double z, String connection) {}

    /** Joined transport facts include disconnect-grace seats; DB checks stay outside the island monitor. */
    public record ConversationVehicle(UUID playerId,String publicId,String connection,String place,double x,double z,double heading,
            UUID vehicleId,UUID drawnId,boolean rental,boolean on,boolean driving,UUID driver,UUID owner,List<UUID> riders) {}

    public synchronized ConversationVehicle conversationVehicle(UUID player) {
        for(Resident r:residents.values())if(r.joined && r.member!=null && player.equals(r.member.playerId())){
            Resident owner=r.lentBy==null?r:r.lentBy;
            return new ConversationVehicle(player,r.id,r.session.getId(),r.place,r.x,r.z,r.carHeading,
                    r.vehicle==null?null:r.vehicle.assetId(),r.drawn==null?null:r.drawn.id(),r.rental,r.carOn,r.carDriving,
                    r.seatOf==null?null:r.seatOf.member.playerId(),owner.member.playerId(),
                    r.riders.stream().filter(p->p.member!=null).map(p->p.member.playerId()).toList());
        }
        return null;
    }

    /** Both seats belong to the same monitor snapshot, including during board/alight. */
    public synchronized Map<UUID,ConversationVehicle> conversationVehicles(UUID a,UUID b){
        Map<UUID,ConversationVehicle> out=new LinkedHashMap<>();
        for(UUID id:List.of(a,b)){var v=conversationVehicle(id);if(v!=null)out.put(id,v);}
        return Map.copyOf(out);
    }

    /** Immutable connected identities; callers filter agent membership outside the island monitor. */
    public synchronized List<ConversationResident> conversationResidents() {
        return residents.values().stream().filter(r -> r.joined && r.member != null && !r.detached())
                .map(r -> new ConversationResident(r.member.playerId(),r.id,r.name,r.place,r.x,r.z,r.session.getId())).toList();
    }

    /** Fishing keeps re-announcing its phase every 2 s; a phase older than this is treated as stopped. */
    static final long FISHING_FRESH_MS = 6_000;
    /** Is this player fishing right now (a fresh, non-"off" phase)? An AI companion beside them then fishes too. */
    public synchronized boolean fishing(UUID player) {
        long now = moveClock.millis();
        for (Resident r : residents.values())
            if (r.joined && !r.detached() && r.member != null && player.equals(r.member.playerId()))
                return fishingNow(r.fishingPhase, r.fishingAt, now);
        return false;
    }
    static boolean fishingNow(String phase, long at, long now) {
        return phase != null && !"off".equals(phase) && now - at <= FISHING_FRESH_MS;
    }

    /** When this player went away (tab hidden, 💤), or 0 when present. Conversation safety net only. */
    public synchronized long awaySince(UUID player) {
        for (Resident r : residents.values())
            if (r.joined && !r.detached() && r.member != null && player.equals(r.member.playerId())) return r.away ? Math.max(1, r.awaySince) : 0;
        return 0;
    }

    public synchronized boolean conversationAllowed(UUID player) {
        return residents.values().stream().anyMatch(r -> r.joined && !r.detached() && r.member != null
                && player.equals(r.member.playerId()) && chatRefusal(r) == null);
    }

    public static String cleanConversationText(String text) {
        String line = ChatSensitive.mask(clean(text, 300));
        var filtered = ChatProfanity.censor(line);
        if (filtered.abusive()) throw new com.ssafy.seoulisland.mvp.ApiProblem(400,"CHAT_NOT_ALLOWED","표현을 바꿔서 말해 주세요.");
        return filtered.censored();
    }

    /** Validate both current connections and publish the exchange under one island lock. */
    public boolean conversationExchange(ConversationResident user,ConversationResident agent,UUID requestId,String text,String reply) {
        return conversationPublish(user,agent,requestId,new String[]{text,reply},null);
    }

    /**
     * One public line of a targeted conversation: the user's words (agentSpeaks=false) or the agent's reply.
     * The reply carries replyTo so the sender's client can clear its typing indicator at the moment everyone sees it.
     */
    public boolean conversationSay(ConversationResident user,ConversationResident agent,UUID requestId,boolean agentSpeaks,String line,UUID replyTo) {
        return conversationPublish(user,agent,requestId,agentSpeaks?new String[]{null,line}:new String[]{line,null},replyTo);
    }

    private boolean conversationPublish(ConversationResident user,ConversationResident agent,UUID requestId,String[] lines,UUID replyTo) {
        boolean agentQuiet=quiet(agent.playerId()); // AI 주민 확인(DB)은 섬 잠금 밖에서
        var viewers=conversationResidents().stream().filter(r -> user.place().equals(r.place()))
                .filter(r -> !user.place().startsWith("space:") || propertyVisits.present(r.playerId(),UUID.fromString(user.place().substring(6)))).toList();
        synchronized(this) {
            var current=conversationResidents();
            var u=current.stream().filter(r -> r.playerId().equals(user.playerId()) && r.connection().equals(user.connection())).findFirst();
            var a=current.stream().filter(r -> r.playerId().equals(agent.playerId()) && r.connection().equals(agent.connection())).findFirst();
            if(u.isEmpty() || a.isEmpty() || !user.place().equals(u.get().place()) || !user.place().equals(a.get().place())) return false;
            UUID exchangeId=UUID.randomUUID(); // A fresh session may legitimately reuse a caller request ID.
            for(int n=0;n<2;n++) {
                String line=lines[n];if(line==null)continue;
                var actor=n==0?u.get():a.get();
                UUID id=UUID.nameUUIDFromBytes((exchangeId+":"+user.playerId()+":"+requestId+":"+n).getBytes(java.nio.charset.StandardCharsets.UTF_8));
                Map<String,Object> msg=new LinkedHashMap<>(Map.of("t","agent-chat","id",actor.publicId(),"name",actor.name(),"text",line,"messageId",id.toString(),"targetAgentId",agent.playerId().toString(),"at",System.currentTimeMillis()));
                if(n==1 && replyTo!=null)msg.put("replyTo",replyTo.toString());
                if(n==1 && agentQuiet)msg.put("nb",true); // 시연 3인 말고 AI 주민의 말: 말풍선 없이 기록만
                var wire=new TextMessage(mapper.writeValueAsString(msg));
                for(var viewer:residents.values())if(viewer.joined && !viewer.detached() && viewer.member!=null && actor.place().equals(viewer.place)
                        && (viewer.member.playerId().equals(user.playerId()) || viewer.member.playerId().equals(agent.playerId())
                            || Math.hypot(viewer.x-actor.x(),viewer.z-actor.z())<=70)
                        && viewers.stream().anyMatch(r -> r.playerId().equals(viewer.member.playerId()) && r.connection().equals(viewer.session.getId())))send(viewer,wire);
                chatLog.record(new IslandChatLog.Line(actor.playerId(),actor.publicId(),actor.name(),actor.place(),line,System.currentTimeMillis()));
            }
            return true;
        }
    }

    /** 공개 번호(m…) → 회원 playerId. 지금 섬에 있는 회원만 (번호에서 거꾸로는 못 구함). 없으면 null */
    public synchronized UUID playerIdByPublicId(String publicId) {
        for (Resident r : residents.values()) {
            if (r.joined && r.member != null && r.id.equals(publicId)) {
                return r.member.playerId();
            }
        }
        return null;
    }

    /** 이 회원의 섬 공개 번호 (섬에 없어도 같은 값) */
    public String publicIdOf(UUID playerId) {
        return ids.member(playerId);
    }

    /** 점검 시작: keep(관리자) 이 아닌 모두를 안내 후 내보낸다. 내보낸 수 */
    public synchronized int kickUnless(java.util.Set<UUID> keep, String reason, String message) {
        int n = 0;
        for (Resident r : List.copyOf(residents.values())) {
            if (r.joined && (r.member == null || !keep.contains(r.member.playerId()))) {
                kick(r, reason, message);
                n++;
            }
        }
        return n;
    }

    /** 정원 계산: 유예 중 · 자리 비움도 자리를 차지한다 */
    public synchronized int joinedCount() {
        return (int) residents.values().stream().filter(r -> r.joined).count();
    }

    public int maxPlayers() {
        return maxPlayers;
    }

    // ---------- 보내기 ----------

    /** 안내(bye) 후 바로 퇴장 (유예 없음): 다른 창 · 정원 · 점검 · 정지 */
    private void kick(Resident r, String reason, String message) {
        r.endReason = "KICK";
        net.serverClosed(reason);
        send(r, Map.of("t", "bye", "reason", reason, "message", message));
        leave(r, false, new CloseStatus(4000, reason));
    }

    /** 이 회원의 지금 섬 위치 {x, z}. 섬에 없으면 null (협동 퀘스트 참가 때 현장 근처인지 확인) */
    public synchronized double[] positionOf(UUID playerId) {
        for (Resident r : residents.values()) {
            if (r.joined && r.member != null && r.member.playerId().equals(playerId)) {
                return new double[] {r.x, r.z};
            }
        }
        return null;
    }

    /** 섬 지도 좌표를 쓰는 바깥(world · boat · train · tour) 위치. 가게 · 내 공간 · 미니게임 안은 다른 좌표계라 null */
    @Override
    public synchronized double[] outdoorPositionOf(UUID playerId) {
        for (Resident r : residents.values()) {
            if (r.joined && r.member != null && r.member.playerId().equals(playerId)) {
                boolean inside = r.place.startsWith("shop:") || r.place.startsWith("space:") || r.place.startsWith("mini:");
                return inside ? null : new double[] {r.x, r.z};
            }
        }
        return null;
    }

    @Override
    public synchronized boolean drivingOf(UUID playerId) {
        for (Resident r : residents.values()) {
            if (r.joined && r.member != null && r.member.playerId().equals(playerId)) {
                return r.carDriving || r.seatOf != null;
            }
        }
        return false;
    }

    @Override
    public synchronized long walkingRevisionOf(UUID playerId) {
        for (Resident r : residents.values()) {
            if (r.joined && r.member != null && r.member.playerId().equals(playerId)) return r.walkingRevision;
        }
        return 0;
    }

    /** 이 회원의 섬 주민 id (브라우저가 다른 주민을 구분하는 id). 섬에 없으면 null — LLM NPC 가 따라갈 대상 */
    public synchronized String residentIdOf(UUID playerId) {
        for (Resident r : residents.values()) {
            if (r.joined && r.member != null && r.member.playerId().equals(playerId)) {
                return r.id;
            }
        }
        return null;
    }

    /** 이 회원의 섬 이름. 섬에 없으면 null — 동행 중인 LLM NPC 가 다른 사람에게 "지금 ○○랑 같이 가는 중이야" */
    public synchronized String nameOf(UUID playerId) {
        for (Resident r : residents.values()) {
            if (r.joined && r.member != null && r.member.playerId().equals(playerId)) {
                return r.name;
            }
        }
        return null;
    }

    /**
     * 이 회원과 지금 같이 있는 회원들 (LLM NPC 동행 일행, 설계 10-4): 같은 차(운전자 · 동승자) ·
     * 바깥(world)에서 radius 안. 자기와 손님은 빼고, 섬에 없으면 빈 집합. radius ≤ 0 이면 차만 본다
     */
    public synchronized Set<UUID> companionsOf(UUID playerId, double radius) {
        Set<UUID> out = new java.util.LinkedHashSet<>();
        for (Resident me : residents.values()) {
            if (!me.joined || me.member == null || !me.member.playerId().equals(playerId)) {
                continue;
            }
            for (Resident o : residents.values()) {
                if (o == me || !o.joined || o.member == null || o.member.playerId().equals(playerId)) {
                    continue;
                }
                boolean car = o.seatOf == me || me.seatOf == o || (me.seatOf != null && o.seatOf == me.seatOf);
                boolean near = radius > 0 && "world".equals(me.place) && "world".equals(o.place)
                        && Math.hypot(o.x - me.x, o.z - me.z) <= radius;
                if (car || near) {
                    out.add(o.member.playerId());
                }
            }
        }
        return out;
    }

    /** 친구가 끊김 (커밋 뒤): 둘이 같이 타고 있으면 내림. 친구가 아니어도 같이 탈 수 있는 사이(AI 와 대화로 정한 동승 · 아는 AI끼리)면 그대로 */
    public void friendRemoved(UUID a, UUID b) {
        friendCheck.forget(a, b);
        boolean still;
        try {
            still = friendCheck.ridesWithoutFriendship(a, b);
        } catch (RuntimeException e) {
            still = false;
        }
        if (still) {
            return;
        }
        synchronized (this) {
            rides.friendRemoved(a, b);
        }
    }

    /** 지금 섬에 들어와 있는 로그인 회원 (players.id) — 폰 친구 목록의 접속 표시 */
    public synchronized Set<UUID> onlineMembers() {
        Set<UUID> ids = new java.util.HashSet<>();
        for (Resident r : residents.values()) {
            if (r.joined && r.member != null) {
                ids.add(r.member.playerId());
            }
        }
        return ids;
    }

    /**
     * 한 회원에게만 보내는 소식 (친구 신청 · 1:1 메시지 { t:friend | dm, ... }).
     * 그 회원이 지금 섬에 없으면 버린다 — 저장은 DB 에 되어 있어서 다음에 폰을 열면 다시 받는다.
     */
    public synchronized void tell(UUID playerId, Map<String, Object> msg) {
        TextMessage text = null;
        for (Resident r : residents.values()) {
            if (r.joined && r.member != null && r.member.playerId().equals(playerId)) {
                if (text == null) {
                    text = new TextMessage(mapper.writeValueAsString(msg));
                }
                send(r, text);
            }
        }
    }

    /** 서버가 직접 알리는 소식 (예: 로또 추첨 결과 { t:lotto, ... }). 섬에 들어와 있는 모두에게. */
    public synchronized void announce(Map<String, Object> msg) {
        broadcast(msg, null);
    }

    /** 그 플레이어의 접속에만 보낸다 (예: 낚시 입질 신호 { t:fish-bite }). 섬에 접속해 있지 않으면 false. */
    public synchronized boolean sendToPlayer(UUID playerId, Map<String, Object> msg) {
        TextMessage text = null;
        boolean sent = false;
        for (Resident r : List.copyOf(residents.values())) {
            if (!r.joined || r.member == null || !playerId.equals(r.member.playerId())) continue;
            if (text == null) text = new TextMessage(mapper.writeValueAsString(msg));
            send(r, text);
            sent = true;
        }
        return sent;
    }

    /**
     * DB에서 확인한 보유 물고기만 주변 주민에게 잠깐 보여 준다. 클라이언트 외형 값은 받지 않는다.
     * 섬 · 배: 70m 안의 섬 · 배 주민. 집 안: 회원 집(space:)은 같은 집 안 주민만 · 혼자 쓰는 집(shop:home)은 아무에게도 안 보냄.
     */
    public synchronized void showFish(UUID playerId, Map<String, Object> fish) {
        Resident owner = residents.values().stream().filter(r -> r.joined && r.member != null
                && playerId.equals(r.member.playerId()) && fishShowPlace(r.place)).findFirst()
                .orElseThrow(() -> new com.ssafy.seoulisland.mvp.ApiProblem(409, "FISH_SHOW_LOCATION", "섬이나 집 안에서 물고기를 자랑해 주세요."));
        long now = System.currentTimeMillis();
        if (now - owner.lastFishShow < 1500) throw new com.ssafy.seoulisland.mvp.ApiProblem(429, "FISH_SHOW_BUSY", "잠시 뒤 다시 자랑해 주세요.");
        owner.lastFishShow = now;
        TextMessage message = new TextMessage(mapper.writeValueAsString(Map.of(
                "t", "fish-showcase", "id", owner.id, "fish", fish, "durationMs", 8000)));
        boolean outdoor = Set.of("world", "boat").contains(owner.place);
        for (Resident viewer : List.copyOf(residents.values())) {
            if (viewer == owner || !viewer.joined) continue;
            boolean sees = outdoor
                    ? Set.of("world", "boat").contains(viewer.place)
                            && Math.pow(viewer.x - owner.x, 2) + Math.pow(viewer.z - owner.z, 2) <= 70 * 70
                    : owner.place.startsWith("space:") && owner.place.equals(viewer.place);
            if (sees) send(viewer, message);
        }
    }

    /** 물고기를 자랑할 수 있는 자리: 섬 · 배 · 회원 집 안(space:, 들어갈 때 방문 권한을 확인한 자리) · 혼자 쓰는 집(shop:home). */
    static boolean fishShowPlace(String place) {
        return "world".equals(place) || "boat".equals(place) || "shop:home".equals(place) || place.startsWith("space:");
    }

    /**
     * 이름표 칭호가 바뀌었다 → <b>커밋된 뒤</b> 모두에게 { t:titles, list } 를 보내 그 칭호 목록을 다시 받게 한다.
     * 내 화면만 바로 바뀌고 남의 화면은 옛 칭호(5분 캐시)가 남던 문제. list: racing(관리자 · 대표 · 레이싱) | development(학습)
     */
    public void titlesChanged(String list) {
        Map<String, Object> msg = Map.of("t", "titles", "list", list);
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    announce(msg);
                }
            });
        } else {
            announce(msg);
        }
    }

    /** 777은 로그인한 주민이 실제 카지노 입구 근처에 있을 때만 허용한다. */
    public synchronized boolean atGangwonCasino(UUID account) {
        return residents.values().stream().anyMatch(r -> r.joined && r.member != null
                && account.equals(r.member.accountId()) && "world".equals(r.place)
                && Math.hypot(r.x - 108, r.z - (-40)) <= 8);
    }

    /** Poker uses the separate casino interior and play chips, not the bell wallet. */
    public synchronized boolean atPokerCasino(UUID account) {
        return residents.values().stream().anyMatch(r -> r.joined && r.member != null
                && account.equals(r.member.accountId()) && "shop:casino".equals(r.place));
    }

    /** 바다낚시 어획은 섬에 접속해 월드(땅 · 수상택시 위 — 배낚시)에 있는 회원만 기록한다. 미니게임(레이싱 등) · 가게 안은 안 됨. */
    public synchronized boolean atFishingWorld(UUID account) {
        return residents.values().stream().anyMatch(r -> r.joined && r.member != null
                && account.equals(r.member.accountId()) && ("world".equals(r.place) || "boat".equals(r.place)));
    }

    /**
     * 낚시 서버 검증용 위치 (7번 작업): 섬 지도 좌표를 쓰는 바깥(world · boat)에 있는 회원만.
     *
     * @param speed        서버가 받은 위치로 잰 속도 (월드 단위/초). 동승자는 운전자 속도. 1.5초 넘게 위치가 안 오면 0
     * @param driverPlayer 같이 타기 동승 중이면 운전자의 플레이어 id (아니면 null)
     */
    public record FishingPose(String place, double x, double z, double speed, UUID driverPlayer) {
        public FishingPose(String place, double x, double z) {
            this(place, x, z, 0, null);
        }
    }

    public synchronized java.util.Optional<FishingPose> fishingPose(UUID account) {
        long now = System.currentTimeMillis();
        return residents.values().stream().filter(r -> r.joined && r.member != null && account.equals(r.member.accountId())
                && ("world".equals(r.place) || "boat".equals(r.place))).findFirst().map(r -> {
                    Resident moving = r.seatOf != null ? r.seatOf : r;
                    double speed = now - moving.poseAt > 1500 ? 0 : moving.speed;
                    UUID driver = r.seatOf != null && r.seatOf.member != null ? r.seatOf.member.playerId() : null;
                    String place = r.seatOf != null ? r.seatOf.place : r.place;
                    return new FishingPose(place, r.x, r.z, speed, driver);
                });
    }

    /** 수산시장 판매는 매입상과 같은 실내에 있을 때만 허용한다. */
    public synchronized boolean atNoryangjinMarket(UUID account) {
        return residents.values().stream().anyMatch(r -> r.joined && r.member != null
                && account.equals(r.member.accountId()) && "shop:noryangjin".equals(r.place));
    }

    /** 바깥 월드(걷기)에서 (x, z) 둘레 r 안에 서 있는지 — 강원 아일랜드 생선 판매 카트 (shared/fishCart.json) */
    public synchronized boolean standingNear(UUID account, double x, double z, double r) {
        return residents.values().stream().anyMatch(res -> res.joined && res.member != null
                && account.equals(res.member.accountId()) && "world".equals(res.place)
                && Math.hypot(res.x - x, res.z - z) <= r);
    }

    /** 농부의마켓 부스 사기 · 팔기는 광장 안(가운데 59,-30 · 16×16 부지 + 여유 1.5)에 서 있을 때만 (frontend landmarkSites gyeongdong) */
    public synchronized boolean atGyeongdongMarket(UUID account) {
        return residents.values().stream().anyMatch(r -> r.joined && r.member != null
                && account.equals(r.member.accountId()) && "world".equals(r.place)
                && Math.abs(r.x - 59) <= 9.5 && Math.abs(r.z + 30) <= 9.5); // 16×16 광장 (가운데 (59, -30)) + 둘레 1.5 (2026-10-30 2차 지도)
    }

    /** 잭팟 알림은 강원 섬에 머무는 주민에게만 보낸다. */
    public synchronized void announceGangwonJackpot(UUID account, long payout) {
        String winner = residents.values().stream().filter(r -> r.joined && r.member != null
                && account.equals(r.member.accountId())).map(r -> r.name).findFirst().orElse("한 주민");
        TextMessage text = new TextMessage(mapper.writeValueAsString(Map.of(
                "t", "casino-jackpot", "name", winner, "payout", payout)));
        for (Resident r : List.copyOf(residents.values())) {
            if (r.joined && ("world".equals(r.place) || "boat".equals(r.place))
                    && Math.pow((r.x - 108) / 19.0, 2) + Math.pow((r.z + 45) / 17.0, 2) <= 1.4) send(r, text);
        }
    }

    private void broadcast(Map<String, Object> msg, Resident except) {
        TextMessage text = new TextMessage(mapper.writeValueAsString(msg));
        for (Resident r : List.copyOf(residents.values())) {
            if (r != except && r.joined) {
                send(r, text);
            }
        }
    }

    private void send(Resident r, Map<String, Object> msg) {
        send(r, new TextMessage(mapper.writeValueAsString(msg)));
    }

    /** 사건 메시지를 그 접속의 줄에 넣는다 (기다리지 않음). 줄이 넘치면 그 접속만 닫히고 유예로 */
    private void send(Resident r, TextMessage text) {
        IslandOutbox out = r.outbox;
        if (out != null && !out.event(text) && r.outbox == out) {
            r.outbox = null;
            r.detachedAt = System.currentTimeMillis();
        }
    }

    // ---------- 값 다듬기 ----------

    private static UUID uuid(JsonNode v) {
        if (!v.isString()) {
            return null;
        }
        try {
            return UUID.fromString(v.stringValue());
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    private static String text(JsonNode m, String key) {
        JsonNode v = m.path(key);
        return v.isString() ? v.stringValue() : "";
    }

    private static String tabKey(JsonNode m) {
        String raw = text(m, "tab");
        if (raw.length() != 36) return "";
        try {
            String canonical = UUID.fromString(raw).toString();
            return canonical.equalsIgnoreCase(raw) ? canonical : "";
        } catch (IllegalArgumentException ignored) {
            return "";
        }
    }

    private static double num(JsonNode m, String key, double fallback, double limit) {
        JsonNode v = m.path(key);
        if (!v.isNumber()) {
            return fallback;
        }
        double d = v.asDouble();
        return Double.isFinite(d) ? Math.max(-limit, Math.min(limit, d)) : fallback;
    }

    /** 제어 문자 빼고, 공백 하나로, 앞뒤 공백 없이, 최대 글자 수까지 */
    static String clean(String s, int max) {
        String t = s.replaceAll("\\p{Cntrl}", " ").replaceAll("\\s+", " ").strip();
        return t.codePointCount(0, t.length()) > max ? t.substring(0, t.offsetByCodePoints(0, max)) : t;
    }

    /** 오프라인 손님의 모습: 짧은 글자 · 숫자 · 참거짓 값만 받음 */
    /** 손님 통계 키: UUID 모양만 받는다 (아니면 null) */
    private static UUID guestKey(String raw) {
        if (raw == null || raw.length() != 36) {
            return null;
        }
        try {
            return UUID.fromString(raw);
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    private static Map<String, Object> guestLook(JsonNode node) {
        Map<String, Object> look = new LinkedHashMap<>();
        if (!node.isObject()) {
            return look;
        }
        for (Map.Entry<String, JsonNode> e : node.properties()) {
            if (look.size() >= 30 || e.getKey().length() > 20) {
                break;
            }
            JsonNode v = e.getValue();
            if (v.isString() && v.stringValue().length() <= 30) {
                look.put(e.getKey(), v.stringValue());
            } else if (v.isNumber()) {
                look.put(e.getKey(), v.numberValue());
            } else if (v.isBoolean()) {
                look.put(e.getKey(), v.asBoolean());
            }
        }
        return look;
    }
}
