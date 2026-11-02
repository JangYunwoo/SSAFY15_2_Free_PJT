package com.ssafy.seoulisland.ops;

import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.WebSocketHandlerDecorator;

import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.DistributionSummary;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;

/**
 * 실시간(게임 tick · WebSocket) 지표 (서버 다듬기 S0, 설계 E-1).
 *
 * <p>actuator {@code /actuator/metrics/<이름>} 으로 본다 (로그인 필요). 값은 이 프로세스가 뜬 뒤의 누적이고,
 * 백분위(p50 · p99)는 Micrometer 기본 창(최근 약 2분)의 값이다.
 *
 * <ul>
 *   <li>{@code tick.lag{game}} — tick 이 시작돼야 했던 시각보다 늦게 시작한 시간 (잠금 대기 포함)</li>
 *   <li>{@code tick.time{game}} — tick 한 번 처리 시간</li>
 *   <li>{@code ws.connections{endpoint}} — 지금 열린 WebSocket 수</li>
 *   <li>{@code ws.closed{endpoint, code}} — 닫힌 WebSocket 수 (누가 닫았든, 닫힘 코드별)</li>
 *   <li>{@code ws.server.closed{game, reason}} — 서버가 닫은 수 (timeout · full · duplicate · maintenance · banned …)</li>
 *   <li>{@code ws.send.limit{game}} — 보내기 한도(2초 · 버퍼)를 넘은 세션 수. 이 세션은 닫히지 않고 그 뒤로 아무것도 못 받는다</li>
 *   <li>{@code ws.send.failed{game}} — 보내기 예외 수 (한도 초과 제외)</li>
 *   <li>{@code ws.sent.bytes{game}} · {@code ws.sent.messages{game}} — 소켓에 넘긴 바이트 · 메시지 수. 초당 값은 두 번 읽어 뺀다</li>
 *   <li>{@code island.resume{game}} · {@code island.away{game}} — 유예 안에 다시 붙은 수 · 자리 비움 수 (S1)</li>
 *   <li>{@code room.count{game}} · {@code room.players{game}} · {@code room.tick.errors{game}} — 게임방 수 · 방에 속한 사람 · 방 tick 예외 (S7).
 *       방 tick 지연은 {@code tick.lag{game}} 그대로</li>
 *   <li>{@code battle.input.dropped} — 배틀로얄 소켓 입력 수 제한(초당 60 · 묶음 120)을 넘어 버린 메시지 수</li>
 *   <li>섬 동기화 (14번 T8): {@code island.ride.fast.lag} (move 받음 → 동승자 rc 줄에 넣음, 서버 안 지연) ·
 *       {@code island.ride.client.lag} (동승자 화면이 1분마다 알린 p95, 검사 · 1분 1회 · 동승 중만) ·
 *       {@code island.resume.expired} (유예가 지나 같은 섬에 새로 들어옴) · {@code island.ride.ended{reason}} ·
 *       {@code island.ride.denied{reason}} · {@code island.lost} (기동 직후 넘겨받기 안내 없이 다른 프로세스에서 넘어온 사람이 몰림 = 직전 프로세스 강제 종료 추정) ·
 *       {@code island.handoff} (기동 직후 정상 넘기기(reconnect 안내)로 넘어온 사람이 있음)</li>
 * </ul>
 *
 * <p>비용: tick 한 번에 nanoTime 두 번 + Timer 기록 두 번. 보내기 한 번에 카운터 두 번.
 */
@Component
public class RealtimeMeters {

    public static final String TICK_LAG = "tick.lag";
    public static final String TICK_TIME = "tick.time";
    public static final String WS_CONNECTIONS = "ws.connections";
    public static final String WS_CLOSED = "ws.closed";
    public static final String WS_SERVER_CLOSED = "ws.server.closed";
    public static final String WS_SEND_LIMIT = "ws.send.limit";
    public static final String WS_SEND_FAILED = "ws.send.failed";
    public static final String WS_SENT_BYTES = "ws.sent.bytes";
    public static final String WS_SENT_MESSAGES = "ws.sent.messages";
    /** 퇴장 유예 안에 같은 공개 번호로 이어 붙은 수 (S1, 설계 A-8) */
    public static final String RESUMED = "island.resume";
    /** 다른 프로세스(배포 · 재시작 뒤)로 넘어와 다시 붙음 (14번 T6 welcome.restarted) */
    public static final String RESUMED_CROSS = "island.resume.cross_process";
    /** 자리 비움(탭 숨김)으로 바뀐 수 (S1) */
    public static final String AWAY = "island.away";
    /** 이동 판정 (14번 T4): observe 로 걸린 move · enforce 로 버린 move(순번 seq 포함) · 클라이언트가 알린 순간이동 */
    public static final String MOVE_FLAG = "island.move.flag";
    public static final String MOVE_DROPPED = "island.move.dropped";
    public static final String MOVE_WARP = "island.move.warp";
    /** 섬 동기화 운영 지표 (14번 T8) */
    public static final String RIDE_FAST_LAG = "island.ride.fast.lag";
    public static final String RIDE_CLIENT_LAG = "island.ride.client.lag";
    public static final String RESUME_EXPIRED = "island.resume.expired";
    public static final String RIDE_ENDED = "island.ride.ended";
    public static final String RIDE_DENIED = "island.ride.denied";
    public static final String ISLAND_LOST = "island.lost";
    public static final String ISLAND_HANDOFF = "island.handoff";
    /** 게임방 (S7): 열린 방 수 · 방에 속한 사람 수 · 방 tick 예외 수 */
    public static final String ROOM_COUNT = "room.count";
    public static final String ROOM_PLAYERS = "room.players";
    public static final String ROOM_TICK_ERRORS = "room.tick.errors";
    /** 배틀로얄 소켓 입력 수 제한(초당 60 · 묶음 120)을 넘어 버린 메시지 수 (5번 추가할 일 H1) */
    public static final String BATTLE_INPUT_DROPPED = "battle.input.dropped";

    private final MeterRegistry meters;
    private final Map<String, AtomicInteger> open = new ConcurrentHashMap<>();

    public RealtimeMeters(MeterRegistry meters) {
        this.meters = meters;
    }

    /** 게임 하나의 tick 계측. periodMs 는 {@code @Scheduled} 의 주기, fixedRate 면 시작 간격 · 아니면 끝난 뒤 간격 */
    public Tick tick(String game, long periodMs, boolean fixedRate) {
        Timer lag = Timer.builder(TICK_LAG).tag("game", game).description("tick 시작 지연")
                .publishPercentiles(0.5, 0.99).register(meters);
        Timer time = Timer.builder(TICK_TIME).tag("game", game).description("tick 처리 시간")
                .publishPercentiles(0.5, 0.99).register(meters);
        return new Tick(lag, time, TimeUnit.MILLISECONDS.toNanos(periodMs), fixedRate);
    }

    /**
     * 게임방 허브 하나의 지표 (S7, 설계 D-1): {@code room.count{game}} 열린 방 수 · {@code room.players{game}} 방에 속한 사람 수.
     * 방 tick 지연은 따로 만들지 않고 S0 의 {@code tick.lag{game}} 을 그대로 쓴다 (허브가 tick 을 잰다).
     */
    public void rooms(String game, java.util.function.Supplier<Number> rooms, java.util.function.Supplier<Number> players) {
        io.micrometer.core.instrument.Gauge.builder(ROOM_COUNT, rooms).tag("game", game).description("열린 게임방 수")
                .strongReference(true).register(meters);
        io.micrometer.core.instrument.Gauge.builder(ROOM_PLAYERS, players).tag("game", game).description("게임방에 속한 사람 수")
                .strongReference(true).register(meters);
    }

    /** 방 하나의 tick 이 예외로 끝난 수 (그 방만 건너뛰고 다른 방은 계속, S7) */
    public Counter roomErrors(String game) {
        return meters.counter(ROOM_TICK_ERRORS, "game", game);
    }

    /** 배틀로얄 입력 수 제한으로 버린 메시지 수 */
    public Counter battleInputDropped() {
        return meters.counter(BATTLE_INPUT_DROPPED);
    }

    /** 게임 하나의 WebSocket 보내기 · 닫기 계측 */
    public Channel channel(String game) {
        return new Channel(meters, game);
    }

    /** 지표 빈이 있으면 감싸고, 없으면(작은 테스트 컨텍스트) 그대로 */
    public static WebSocketHandler metered(org.springframework.beans.factory.ObjectProvider<RealtimeMeters> meters,
            String endpoint, WebSocketHandler handler) {
        RealtimeMeters m = meters.getIfAvailable();
        return m == null ? handler : m.metered(endpoint, handler);
    }

    /** 이 주소의 WebSocket 핸들러를 감싸 열린 수 · 닫힌 수(코드별)를 센다. 동작은 그대로 넘긴다 */
    public WebSocketHandler metered(String endpoint, WebSocketHandler handler) {
        AtomicInteger count = open.computeIfAbsent(endpoint, e -> {
            AtomicInteger n = new AtomicInteger();
            meters.gauge(WS_CONNECTIONS, io.micrometer.core.instrument.Tags.of("endpoint", e), n);
            return n;
        });
        return new WebSocketHandlerDecorator(handler) {
            @Override
            public void afterConnectionEstablished(WebSocketSession session) throws Exception {
                count.incrementAndGet();
                super.afterConnectionEstablished(session);
            }

            @Override
            public void afterConnectionClosed(WebSocketSession session, CloseStatus status) throws Exception {
                count.decrementAndGet();
                meters.counter(WS_CLOSED, "endpoint", endpoint, "code", String.valueOf(status.getCode())).increment();
                super.afterConnectionClosed(session, status);
            }
        };
    }

    /** tick 계측. 한 tick 메서드는 동시에 두 번 돌지 않는다 (스케줄러가 보장) */
    public static final class Tick {

        /** 계측 없이 쓰는 값 (테스트에서 서비스를 직접 만들 때) */
        public static final Tick NOOP = new Tick(null, null, 0, false);

        private final Timer lag;
        private final Timer time;
        private final long periodNanos;
        private final boolean fixedRate;
        /** 다음 tick 이 시작돼야 하는 시각 (nanoTime). 0 이면 첫 tick 전 */
        private volatile long expected;

        Tick(Timer lag, Timer time, long periodNanos, boolean fixedRate) {
            this.lag = lag;
            this.time = time;
            this.periodNanos = periodNanos;
            this.fixedRate = fixedRate;
        }

        /** tick 시작. 돌려준 값을 {@link #end(long)} 에 넘긴다 */
        public long begin() {
            long now = System.nanoTime();
            if (lag == null) {
                return now;
            }
            long due = expected;
            if (due != 0) {
                lag.record(Math.max(0, now - due), TimeUnit.NANOSECONDS);
            }
            if (fixedRate) {
                // 실행기와 같은 규칙: 다음 시각 = 예정 시각 + 주기 (늦게 시작해도 예정 기준)
                expected = (due == 0 ? now : due) + periodNanos;
            }
            return now;
        }

        public void end(long started) {
            if (time == null) {
                return;
            }
            long now = System.nanoTime();
            time.record(now - started, TimeUnit.NANOSECONDS);
            if (!fixedRate) {
                expected = now + periodNanos;
            }
        }
    }

    /** 게임 하나의 보내기 · 서버 닫기 계측 */
    public static final class Channel {

        public static final Channel NOOP = new Channel(null, "none");

        private final MeterRegistry meters;
        private final String game;
        private final Counter bytes;
        private final Counter messages;
        private final Counter failed;
        private final Counter limit;
        /** 빠른 길(소켓 스레드)에서 바로 쓰므로 미리 등록 */
        private final Timer fastLag;
        private final DistributionSummary clientLag;

        Channel(MeterRegistry meters, String game) {
            this.meters = meters;
            this.game = game;
            this.bytes = meters == null ? null : meters.counter(WS_SENT_BYTES, "game", game);
            this.messages = meters == null ? null : meters.counter(WS_SENT_MESSAGES, "game", game);
            this.failed = meters == null ? null : meters.counter(WS_SEND_FAILED, "game", game);
            this.limit = meters == null ? null : meters.counter(WS_SEND_LIMIT, "game", game);
            this.fastLag = meters == null ? null : Timer.builder(RIDE_FAST_LAG).description("move 받음 → 동승자 rc 줄에 넣음 (서버 안)")
                    .publishPercentiles(0.5, 0.95, 0.99).register(meters);
            this.clientLag = meters == null ? null : DistributionSummary.builder(RIDE_CLIENT_LAG).baseUnit("milliseconds")
                    .description("동승자 화면이 알린 1분 p95 지연 (검사한 값만)").publishPercentiles(0.5, 0.95).register(meters);
        }

        /** 빠른 길 서버 안 지연 (nanoTime 차) */
        public void rideFastLag(long nanos) {
            if (fastLag != null) {
                fastLag.record(Math.max(0, nanos), TimeUnit.NANOSECONDS);
            }
        }

        /** 검사를 통과한 동승자 화면 지연 p95 (ms) */
        public void rideClientLag(double ms) {
            if (clientLag != null) {
                clientLag.record(ms);
            }
        }

        public void resumeExpired() {
            if (meters != null) {
                meters.counter(RESUME_EXPIRED, "game", game).increment();
            }
        }

        /** 동승이 끝난 사람 수 (이유별: leave · driver_off · grace · restart · swap_return · friend · seats) */
        public void rideEnded(String reason, int riders) {
            if (meters != null && riders > 0) {
                meters.counter(RIDE_ENDED, "reason", tagValue(reason)).increment(riders);
            }
        }

        public void rideDenied(String reason) {
            if (meters != null) {
                meters.counter(RIDE_DENIED, "reason", tagValue(reason)).increment();
            }
        }

        public void islandLost() {
            if (meters != null) {
                meters.counter(ISLAND_LOST).increment();
            }
        }

        public void islandHandoff() {
            if (meters != null) {
                meters.counter(ISLAND_HANDOFF).increment();
            }
        }

        public void sent(int payloadBytes) {
            if (bytes != null) {
                bytes.increment(payloadBytes);
                messages.increment();
            }
        }

        public void sendFailed() {
            if (failed != null) {
                failed.increment();
            }
        }

        public void resumed() {
            if (meters != null) {
                meters.counter(RESUMED, "game", game).increment();
            }
        }

        public void resumedCrossProcess() {
            if (meters != null) {
                meters.counter(RESUMED_CROSS, "game", game).increment();
            }
        }

        public void away() {
            if (meters != null) {
                meters.counter(AWAY, "game", game).increment();
            }
        }

        public void moveFlag(String reason) {
            if (meters != null) {
                meters.counter(MOVE_FLAG, "reason", tagValue(reason)).increment();
            }
        }

        public void moveDropped(String reason) {
            if (meters != null) {
                meters.counter(MOVE_DROPPED, "reason", tagValue(reason)).increment();
            }
        }

        public void moveWarp(String why) {
            if (meters != null) {
                meters.counter(MOVE_WARP, "why", tagValue(why)).increment();
            }
        }

        public void sendLimitExceeded() {
            if (limit != null) {
                limit.increment();
            }
        }

        /** 서버가 이 이유로 연결을 닫음. 이유는 짧은 영문 낱말만 (그 밖은 other) */
        public void serverClosed(String reason) {
            if (meters != null) {
                meters.counter(WS_SERVER_CLOSED, "game", game, "reason", tagValue(reason)).increment();
            }
        }

        static String tagValue(String reason) {
            if (reason == null || reason.isEmpty() || reason.length() > 24 || !reason.matches("[A-Za-z_-]+")) {
                return "other";
            }
            return reason.toLowerCase(Locale.ROOT);
        }
    }
}
