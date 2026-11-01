package com.ssafy.seoulisland.game.room;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executor;
import java.util.function.LongSupplier;
import java.util.function.Supplier;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;

import com.ssafy.seoulisland.admin.ops.FeatureSwitch;
import com.ssafy.seoulisland.admin.ops.FeatureSwitches;
import com.ssafy.seoulisland.ops.RealtimeMeters;

import io.micrometer.core.instrument.Counter;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 공통 방 뼈대 (서버 다듬기 S7, 설계 D-1). 축구 · 오리배 · 서바이벌 · 카트 · 레이싱 방이 함께 쓴다.
 *
 * <ul>
 *   <li>방 · 소속: {@link #rooms} (방 번호 → 방), {@link #membership} (사람 → 방, 한 사람 한 방), 방 수 상한 {@link Spec#maxRooms}</li>
 *   <li>접속: {@link #connections} (소켓 번호 → 사람 · 방 · 보내기 줄). 같은 사람이 다른 창으로 붙으면 이전 소켓을 4009 "다른 창에서 접속했어요"</li>
 *   <li>다시 붙기: 소켓이 떨어져도 소속은 그대로 {@link Spec#reconnect} 동안 — 지나면 {@link RoomGame#expired}
 *       (기본 나가기. 봇이 이어 받거나 완주 못 함으로 처리하는 게임은 방 tick 이 한다)</li>
 *   <li>보내기: 접속마다 {@link RoomOutbox} — 상태는 최신 하나로 덮어쓰기, 사건은 200개까지, 전송은 보내기 실행기 (느린 접속이 tick 을 막지 않음)</li>
 *   <li>tick: 게임 서비스의 {@code @Scheduled(scheduler = gameTickScheduler)} 가 {@link #tick()} 을 부른다 (S5 실행기).
 *       방마다 예외를 따로 잡아 한 방 오류가 다른 방을 멈추지 않는다</li>
 *   <li>지표: {@code tick.lag · tick.time{game}} (S0 그대로) · {@code room.count · room.players · room.tick.errors{game}}</li>
 * </ul>
 *
 * <p>게임 서비스는 REST 규칙 검사(이름 · 정원 · 차 · 그림 …)와 {@link RoomGame} 규칙만 갖는다. 소켓 메시지 모양은 게임마다 예전 그대로.
 */
public final class RoomHub<R> implements RoomDrain.Part {

    private static final Logger log = LoggerFactory.getLogger(RoomHub.class);

    /**
     * 게임 하나의 허브 설정.
     *
     * @param game         지표 태그 (soccer · duckboat · survival · kart · racing)
     * @param periodMs     tick 주기 (지표 tick.lag 계산용, {@code @Scheduled fixedDelay} 와 같은 값)
     * @param maxRooms     방 수 상한
     * @param reconnect    소켓이 떨어진 뒤 다시 붙을 수 있는 시간 (기본 20초)
     * @param leftReason   tick 때 나간 사람의 남은 소켓을 이 이유(1000)로 닫는다. null 이면 닫지 않음
     * @param pruneMembers tick 때 나간 사람의 소속을 지운다
     * @param path         소켓 주소의 게임 칸 ({@code /ws/<path>/{방}}, 카트는 kart-race). 없으면 game
     */
    public record Spec(String game, long periodMs, int maxRooms, Duration reconnect, String leftReason, boolean pruneMembers, String path) {
        public static final Duration RECONNECT = Duration.ofSeconds(20);

        public Spec(String game, long periodMs, int maxRooms, Duration reconnect, String leftReason, boolean pruneMembers) {
            this(game, periodMs, maxRooms, reconnect, leftReason, pruneMembers, game);
        }
    }

    /** 소켓 하나 = 어느 방의 누구 + 보내기 줄 */
    public static final class Conn<R> {
        public final UUID player;
        public final R room;
        final String id;
        final RoomOutbox out;
        /** 마지막 입력 시각 (게임이 입력 빈도를 제한할 때) */
        public long inputAt;

        Conn(UUID player, R room, String id, RoomOutbox out) {
            this.player = player;
            this.room = room;
            this.id = id;
            this.out = out;
        }

        public String id() {
            return id;
        }
    }

    /** 다시 붙기를 기다리는 자리 (소속은 있는데 소켓이 없음) */
    private record Seat(UUID room, long since) {
    }

    public final Map<UUID, R> rooms = new ConcurrentHashMap<>();
    public final Map<UUID, UUID> membership = new ConcurrentHashMap<>();
    public final Map<String, Conn<R>> connections = new ConcurrentHashMap<>();
    private final Map<UUID, Seat> seats = new ConcurrentHashMap<>();

    private final Spec spec;
    private final RoomGame<R> game;
    private final JsonMapper mapper;
    private final long reconnectMs;
    /** 기본: 부른 스레드에서 바로 보냄 (서비스를 직접 만드는 테스트). 스프링에서는 {@link RoomRuntime} 의 보내기 풀 */
    private Executor sender = Runnable::run;
    /** 결과 저장 실행기. 기본(직접 만든 테스트)은 tick 안에서 바로. 스프링에서는 {@link RoomRuntime} 의 결과 풀 */
    private Executor results;
    /** 결과 저장이 실행기에 걸려 있는 방 (같은 판을 두 번 걸지 않게) */
    private final java.util.Set<R> settling = ConcurrentHashMap.newKeySet();
    private RealtimeMeters.Tick tickMeter = RealtimeMeters.Tick.NOOP;
    private RealtimeMeters.Channel net = RealtimeMeters.Channel.NOOP;
    private Counter errors;
    private LongSupplier clock = System::currentTimeMillis;
    private long lastErrorLog;
    /** 배포 drain · 인스턴스 색 (S8). 없으면(직접 만든 테스트) 늘 받고 주소에 색 없음 */
    private RoomDrain drain;
    /** 서버(arena · racing) 합계 한도. 없으면(직접 만든 테스트) 게임별 방 수 한도만 */
    private ServerCapacity capacity;
    /** 운영 기능 스위치 (9번 2-d). 없으면(직접 만든 테스트) 늘 켜짐 */
    private FeatureSwitches switches;
    private FeatureSwitch featureSwitch;

    public RoomHub(Spec spec, RoomGame<R> game, JsonMapper mapper) {
        this.spec = spec;
        this.game = game;
        this.mapper = mapper;
        this.reconnectMs = (spec.reconnect() == null ? Spec.RECONNECT : spec.reconnect()).toMillis();
    }

    /** 스프링: 보내기 실행기 + 지표 */
    public void bind(RoomRuntime runtime) {
        this.sender = runtime.sender();
        this.results = runtime.results();
        RealtimeMeters meters = runtime.meters();
        if (meters != null) {
            this.tickMeter = meters.tick(spec.game(), spec.periodMs(), false);
            this.net = meters.channel(spec.game());
            this.errors = meters.roomErrors(spec.game());
            meters.rooms(spec.game(), rooms::size, membership::size);
        }
        RoomDrain d = runtime.drain();
        if (d != null) {
            drain(d);
        }
        ServerCapacity c = runtime.capacity();
        if (c != null) {
            capacity(c);
        }
        FeatureSwitches f = runtime.switches();
        if (f != null) {
            switches(f);
        }
    }

    /** 기능 스위치에 참여: 이 게임 스위치(ROOM_*)가 꺼지면 새 방 · 새 참가를 503 FEATURE_DISABLED 로 막는다 */
    public void switches(FeatureSwitches switches) {
        this.switches = switches;
        this.featureSwitch = FeatureSwitch.forGame(spec.game()).orElse(null);
    }

    /**
     * 새 참가 입구 (방 만들기는 {@link #requireSlot} 가 같이 본다). 기능 스위치가 꺼졌으면 503 FEATURE_DISABLED.
     * 메모리 값만 본다 (DB 안 읽음). 이미 들어가 있는 판 · 다시 붙기는 막지 않는다.
     */
    public void requireOpen() {
        if (switches != null && featureSwitch != null) {
            switches.require(featureSwitch);
        }
    }

    /** 서버 합계 한도에 참여: 이 게임 사용량 = 방 수 × 방 1개 무게 (1번 추가할 일 1) */
    public void capacity(ServerCapacity capacity) {
        this.capacity = capacity;
        capacity.register(spec.game(), () -> rooms.size() * capacity.roomCost(spec.game()));
    }

    /** drain 에 참여 (S8): 새 방 거절 · 시간이 다 되면 남은 방 닫기 · 소켓 주소에 인스턴스 색 */
    public void drain(RoomDrain drain) {
        this.drain = drain;
        drain.register(this);
    }

    /** 테스트: 보내기 실행기 바꾸기 */
    void sendWith(Executor executor) {
        this.sender = executor;
    }

    /** 테스트: 결과 저장 실행기 바꾸기 */
    void resultsWith(Executor executor) {
        this.results = executor;
    }

    /** 테스트: 시계 바꾸기 (다시 붙기 시간) */
    void clock(LongSupplier clock) {
        this.clock = clock;
    }

    public Spec spec() {
        return spec;
    }

    // ---------- 방 · 소속 (REST) ----------

    public R room(UUID id) {
        return id == null ? null : rooms.get(id);
    }

    /**
     * 방 수 상한. 넘으면 게임이 준 예외 (503 BUSY …). drain 중이면 503 ROOMS_DRAINING (S8).
     * 기능 스위치(ROOM_*)가 꺼졌으면 503 FEATURE_DISABLED (9번 2-d).
     * 서버 합계 한도를 넘으면 503 SERVER_ROOMS_FULL "지금 방이 꽉 찼어요" ({@link ServerCapacity}). 돌던 방은 그대로
     */
    public void requireSlot(Supplier<? extends RuntimeException> busy) {
        requireOpen();
        if (drain != null) {
            drain.refuseIfDraining();
        }
        if (rooms.size() >= spec.maxRooms()) {
            throw busy.get();
        }
        if (capacity != null) {
            capacity.requireRoom(spec.game());
        }
    }

    /** 이 방 소켓 주소 (S8): 색이 있으면 {@code /ws/<색>/<게임>/{방}}, 없으면 {@code /ws/<게임>/{방}} */
    public String socketPath(UUID room) {
        return drain == null ? "/ws/" + spec.path() + "/" + room : drain.socketPath(spec.path(), room);
    }

    /** 방 입장 응답(REST)에 소켓 주소 {@code ws} 를 붙인다. 화면은 이 주소를 그대로 쓴다 */
    public Map<String, Object> addressed(UUID room, Map<String, Object> view) {
        if (view == null) {
            return null;
        }
        Map<String, Object> out = new java.util.LinkedHashMap<>(view);
        out.put("ws", socketPath(room));
        return out;
    }

    /** 새 방을 열고 만든 사람을 소속시킨다 */
    public void opened(R room, UUID host) {
        UUID id = game.id(room);
        rooms.put(id, room);
        joined(host, id);
    }

    /** 이 사람을 방에 소속시킨다 (게임이 참가를 받아 준 뒤). 소켓이 붙을 때까지 다시 붙기 시간이 흐른다 */
    public void joined(UUID player, UUID room) {
        membership.put(player, room);
        seats.put(player, new Seat(room, clock.getAsLong()));
    }

    /**
     * 나가기: 소속이 이 방일 때만 (늦게 도착한 옛 방 나가기가 새 소속을 지우지 않게). 그 사람의 이 방 소켓은 이유와 함께 닫는다.
     *
     * @return 실제로 나갔으면 true
     */
    public boolean leave(UUID player, UUID room, String reason) {
        if (room == null || !membership.remove(player, room)) {
            return false;
        }
        seats.remove(player);
        R r = rooms.get(room);
        if (r != null) {
            game.leave(r, player, clock.getAsLong());
        }
        for (Conn<R> c : connections.values()) {
            if (c.player.equals(player) && c.room == r) {
                connections.remove(c.id);
                c.out.closeAfterFlush(new CloseStatus(1000, reason));
            }
        }
        return true;
    }

    // ---------- 소켓 ----------

    /** 소켓이 붙음 (소속 확인은 부르는 쪽이). 이전 창은 4009, 첫 메시지는 welcome */
    public void attach(R room, UUID player, WebSocketSession raw) {
        long now = clock.getAsLong();
        Seat seat = seats.get(player);
        if (seat != null && seat.room.equals(game.id(room)) && now - seat.since > reconnectMs) {
            seats.remove(player, seat);
            game.expired(room, player, now);
        }
        Conn<R> c = new Conn<>(player, room, raw.getId(), new RoomOutbox(raw, sender, net));
        synchronized (room) {
            String old = game.attach(room, player, raw.getId(), now);
            if (old != null) {
                Conn<R> previous = connections.remove(old);
                if (previous != null) {
                    net.serverClosed("duplicate");
                    previous.out.closeNow(new CloseStatus(4009, "다른 창에서 접속했어요"));
                }
            }
            seats.remove(player);
            // welcome 을 줄에 먼저 넣고 연결을 등록한다 → 다음 tick 의 state 보다 앞에 간다
            c.out.event(text(game.welcome(room, player, now)));
            connections.put(raw.getId(), c);
        }
    }

    /** 소켓이 떨어짐: 소속은 그대로, 다시 붙기 시간이 흐른다 */
    public void detach(String session) {
        Conn<R> c = connections.remove(session);
        if (c == null) {
            return;
        }
        long now = clock.getAsLong();
        game.detach(c.room, c.player, session, now);
        UUID room = game.id(c.room);
        if (room.equals(membership.get(c.player)) && !hasConnection(c.player, c.room)) {
            seats.put(c.player, new Seat(room, now));
        }
    }

    /** 소켓 메시지: 규칙 위반은 그 소켓에만 {@code {t:denied, message}} */
    public void receive(String session, JsonNode message) {
        Conn<R> c = connections.get(session);
        if (c == null) {
            return;
        }
        try {
            game.onInput(c, message, clock.getAsLong());
        } catch (IllegalArgumentException e) {
            event(c, Map.of("t", "denied", "message", e.getMessage()));
        }
    }

    /** 이용 정지: 이 회원의 소켓을 모두 4403 으로 끊는다 */
    public int disconnect(UUID player) {
        int n = 0;
        for (Conn<R> c : List.copyOf(connections.values())) {
            if (c.player.equals(player)) {
                connections.remove(c.id);
                net.serverClosed("banned");
                c.out.closeNow(new CloseStatus(4403, "banned")); // 닫는 이유는 123바이트 제한이라 짧게
                n++;
            }
        }
        return n;
    }

    // ---------- 보내기 ----------

    /** 이 방에 붙은 소켓들 */
    public List<Conn<R>> conns(R room) {
        List<Conn<R>> out = new ArrayList<>();
        for (Conn<R> c : connections.values()) {
            if (c.room == room) {
                out.add(c);
            }
        }
        return out;
    }

    /** 사건 (순서대로) */
    public void event(Conn<R> c, Object message) {
        c.out.event(text(message));
    }

    /** 상태 칸 (최신 하나로 덮어씀) */
    public void state(Conn<R> c, int slot, Object message) {
        c.out.state(slot, message instanceof TextMessage t ? t : text(message));
    }

    /** 여러 사람에게 같은 것을 보낼 때 한 번만 JSON 으로 */
    public TextMessage text(Object message) {
        return message instanceof TextMessage t ? t : new TextMessage(mapper.writeValueAsString(message));
    }

    // ---------- tick ----------

    /** 게임 서비스의 {@code @Scheduled} 가 부른다. 방마다 예외 격리 */
    public void tick() {
        long started = tickMeter.begin();
        try {
            long now = clock.getAsLong();
            for (R r : rooms.values()) {
                try {
                    tickRoom(r, now);
                } catch (RuntimeException e) {
                    failed(r, e, now);
                }
            }
            expireSeats(now);
        } finally {
            tickMeter.end(started);
        }
    }

    /** 끝난 판 결과: 결과 실행기가 있으면 tick 밖에서, 없으면 예전처럼 여기서 */
    private void settle(R r) {
        if (results == null) {
            game.result(r);
            return;
        }
        if (!game.resultPending(r) || !settling.add(r)) {
            return;
        }
        try {
            results.execute(() -> {
                try {
                    game.result(r);
                } catch (RuntimeException e) {
                    failed(r, e, clock.getAsLong());
                } finally {
                    settling.remove(r);
                }
            });
        } catch (java.util.concurrent.RejectedExecutionException e) {
            settling.remove(r); // 종료 중: 다음 tick 에 다시 (실행기가 닫혔으면 아래에서 바로)
            game.result(r);
        }
    }

    private void tickRoom(R r, long now) {
        game.tick(r, now);
        settle(r);
        if (spec.leftReason() != null) {
            for (Conn<R> c : conns(r)) {
                boolean member;
                synchronized (r) {
                    member = game.member(r, c.player);
                }
                if (!member) {
                    connections.remove(c.id);
                    c.out.closeAfterFlush(new CloseStatus(1000, spec.leftReason()));
                }
            }
        }
        game.publish(this, r, now);
        synchronized (r) {
            UUID id = game.id(r);
            if (spec.pruneMembers()) {
                membership.entrySet().removeIf(e -> e.getValue().equals(id) && !game.member(r, e.getKey()));
            }
            String reason = game.closeReason(r, now);
            if (reason != null) {
                close(r, reason);
            }
        }
    }

    /** 방 닫기: 소속 · 자리 지우고 소켓은 이유(1000)와 함께 */
    private void close(R r, String reason) {
        UUID id = game.id(r);
        rooms.remove(id, r);
        for (UUID p : List.copyOf(game.players(r))) {
            membership.remove(p, id);
            Seat seat = seats.get(p);
            if (seat != null && seat.room.equals(id)) {
                seats.remove(p, seat);
            }
        }
        for (Conn<R> c : conns(r)) {
            connections.remove(c.id);
            c.out.closeAfterFlush(new CloseStatus(1000, reason));
        }
        game.closed(r);
    }

    /** 다시 붙기 시간이 지난 자리 → 게임에 알림 */
    private void expireSeats(long now) {
        for (Map.Entry<UUID, Seat> e : seats.entrySet()) {
            Seat seat = e.getValue();
            if (now - seat.since <= reconnectMs) {
                continue;
            }
            seats.remove(e.getKey(), seat);
            R r = rooms.get(seat.room);
            if (r == null || !seat.room.equals(membership.get(e.getKey())) || hasConnection(e.getKey(), r)) {
                continue;
            }
            try {
                game.expired(r, e.getKey(), now);
            } catch (RuntimeException ex) {
                failed(r, ex, now);
            }
        }
    }

    private boolean hasConnection(UUID player, R room) {
        for (Conn<R> c : connections.values()) {
            if (c.room == room && c.player.equals(player)) {
                return true;
            }
        }
        return false;
    }

    private void failed(R r, RuntimeException e, long now) {
        if (errors != null) {
            errors.increment();
        }
        // 같은 오류가 tick 마다 쌓이지 않게 10초에 한 번만 로그
        if (now - lastErrorLog >= 10_000) {
            lastErrorLog = now;
            log.warn("{} 방 tick 실패 room={} (이 방만 건너뜀)", spec.game(), game.id(r), e);
        }
    }

    // ---------- drain (S8) ----------

    @Override
    public String game() {
        return spec.game();
    }

    @Override
    public int activeRooms() {
        return rooms.size();
    }

    @Override
    public List<UUID> roomIds() {
        return List.copyOf(rooms.keySet());
    }

    /** 남은 방을 모두 이유와 함께 닫고, 아직 참가 중인 사람마다 보상 (멱등은 rewarder 가) */
    @Override
    public void endAll(String reason, RoomDrain.Rewarder rewarder) {
        for (R r : List.copyOf(rooms.values())) {
            UUID id = game.id(r);
            List<UUID> members = new ArrayList<>();
            synchronized (r) {
                for (UUID p : game.players(r)) {
                    if (game.member(r, p)) {
                        members.add(p);
                    }
                }
            }
            for (UUID p : members) {
                try {
                    rewarder.pay(spec.game(), id, p);
                } catch (RuntimeException e) {
                    log.warn("{} 점검 종료 보상 실패 room={} player={}", spec.game(), id, p, e);
                }
            }
            synchronized (r) {
                if (rooms.get(id) == r) {
                    close(r, reason);
                }
            }
        }
    }

    /** 소켓을 바로 닫는다 (아직 허브에 붙기 전: 로그인 없음 4401 · 소속 아님 4403) */
    public static void close(WebSocketSession socket, int code, String reason) {
        try {
            socket.close(new CloseStatus(code, reason));
        } catch (Exception ignored) {
            // 이미 닫힘
        }
    }
}
