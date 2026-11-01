package com.ssafy.seoulisland.island;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.stream.Stream;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;

import com.ssafy.seoulisland.drawnvehicle.DrawnVehicleService;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.ops.RealtimeMeters;
import com.ssafy.seoulisland.property.PropertyVisits;
import com.ssafy.seoulisland.storage.ObjectStorage;
import com.ssafy.seoulisland.storage.StorageProperties;

import io.micrometer.core.instrument.DistributionSummary;
import io.micrometer.core.instrument.Timer;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 섬 동기화 운영 지표 (14번 T8). 소켓 없이 Island 를 직접 만든다 ({@link IslandForgeryTest} 와 같은 방식).
 * 화면이 보내는 {t:stat} 은 위조 · 범위 밖 · 연타 · 동승 아님을 모두 버리는지 함께 본다.
 */
class IslandSyncMetricsTest {

    final JsonMapper mapper = JsonMapper.builder().build();
    final SimpleMeterRegistry meters = new SimpleMeterRegistry();
    final Tock clock = new Tock();
    Island island;
    int seq;

    static final class Tock extends java.time.Clock {
        long ms = 1_000_000;

        @Override public java.time.ZoneId getZone() { return java.time.ZoneOffset.UTC; }
        @Override public java.time.Clock withZone(java.time.ZoneId zone) { return this; }
        @Override public java.time.Instant instant() { return java.time.Instant.ofEpochMilli(ms); }
        @Override public long millis() { return ms; }
    }

    final class Member {
        final String sessionId = "s" + (seq++);
        final PlayerPrincipal me;
        final List<JsonNode> got = new CopyOnWriteArrayList<>();
        String id;

        Member(double x, double z) {
            this(x, z, new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "m" + seq), Map.of());
        }

        Member(double x, double z, PlayerPrincipal me, Map<String, Object> extra) {
            this.me = me;
            WebSocketSession s = mock(WebSocketSession.class);
            when(s.getId()).thenReturn(sessionId);
            when(s.isOpen()).thenReturn(true);
            when(s.getPrincipal()).thenReturn(UsernamePasswordAuthenticationToken.authenticated(me, null, List.of()));
            try {
                doAnswer(i -> {
                    if (i.getArgument(0) instanceof TextMessage t) {
                        got.add(mapper.readTree(t.getPayload()));
                    }
                    return null;
                }).when(s).sendMessage(any());
            } catch (Exception e) {
                throw new IllegalStateException(e);
            }
            island.connect(s);
            Map<String, Object> hello = new LinkedHashMap<>(Map.of("t", "hello", "look", Map.of(), "x", x, "z", z, "pl", "world"));
            hello.putAll(extra);
            island.receive(sessionId, mapper.valueToTree(hello));
            JsonNode w = last("welcome");
            id = w == null ? null : w.path("you").stringValue();
        }

        void send(Map<String, Object> m) {
            island.receive(sessionId, mapper.valueToTree(m));
        }

        void sendRaw(String json) {
            island.receive(sessionId, mapper.readTree(json));
        }

        void drive(double cx, double cz, int ts) {
            send(Map.of("t", "move", "x", cx, "y", 0, "z", cz, "yaw", 0, "a", "sit", "pl", "world", "ts", ts,
                    "car", Map.of("x", cx, "z", cz, "h", 0, "d", true)));
        }

        JsonNode last(String type) {
            return got.stream().filter(m -> type.equals(m.path("t").stringValue())).reduce((a, b) -> b).orElse(null);
        }
    }

    @SuppressWarnings("unchecked")
    @BeforeEach
    void setUp() {
        StorageProperties storage = mock(StorageProperties.class);
        ObjectProvider<IslandEntryGate> gates = mock(ObjectProvider.class);
        when(gates.orderedStream()).thenAnswer(i -> Stream.empty());
        ObjectProvider<IslandChatGate> chatGates = mock(ObjectProvider.class);
        when(chatGates.orderedStream()).thenAnswer(i -> Stream.empty());
        FriendCheck friends = mock(FriendCheck.class);
        when(friends.friends(any(), any())).thenReturn(true);
        island = new Island(mapper, 50, mock(IslandVehicles.class), mock(ObjectStorage.class), storage,
                mock(ObjectProvider.class), mock(PropertyVisits.class), mock(DrawnVehicleService.class),
                mock(ObjectProvider.class), gates, chatGates, friends);
        island.sendWith(new IslandInterestTest.Direct());
        island.interest(true, 80, 200, Duration.ofSeconds(5));
        island.singleWriter(true);
        island.realtimeMeters(new RealtimeMeters(meters));
        island.moveClock(clock);
    }

    void ticks(int n) {
        for (int i = 0; i < n; i++) {
            island.tick();
        }
    }

    void board(Member rider, Member driver) {
        driver.got.clear();
        rider.send(Map.of("t", "ride.ask", "to", driver.id));
        JsonNode req = driver.last("ride.req");
        assertThat(req).as("운전자에게 요청").isNotNull();
        driver.send(Map.of("t", "ride.answer", "req", req.path("req").stringValue(), "ok", true));
        assertThat(driver.last("ride").path("riders").toString()).contains(rider.id);
    }

    /** 운전자 + 동승자 n 명 */
    Member car(Member... riders) {
        Member driver = new Member(10, 10);
        driver.drive(10, 10, 100);
        ticks(1);
        for (Member r : riders) {
            board(r, driver);
        }
        return driver;
    }

    double counted(String name, String... tags) {
        var c = meters.find(name).tags(tags).counter();
        return c == null ? 0 : c.count();
    }

    DistributionSummary clientLag() {
        return meters.find(RealtimeMeters.RIDE_CLIENT_LAG).summary();
    }

    @Test
    @DisplayName("island.ride.fast.lag: 동승자가 있는 운전자 move 마다 한 번 (받음 → rc 줄), 동승자 없으면 안 잼")
    void 빠른_길_서버_지연() {
        Member alone = new Member(30, 30);
        alone.drive(30, 30, 50);
        Timer fast = meters.find(RealtimeMeters.RIDE_FAST_LAG).timer();
        assertThat(fast).as("지표는 미리 등록").isNotNull();
        assertThat(fast.count()).isZero();

        Member rider = new Member(12, 10);
        Member driver = car(rider);
        driver.drive(11, 10, 200);
        driver.drive(12, 10, 300);
        assertThat(fast.count()).isEqualTo(2);
        assertThat(fast.totalTime(java.util.concurrent.TimeUnit.SECONDS)).as("서버 안 지연이라 아주 짧음").isLessThan(1.0);
    }

    @Test
    @DisplayName("{t:stat} 정상: 동승 중 rideLagP95 → island.ride.client.lag 에 그 값, 55초 안 두 번째는 버림 · 지나면 다시 받음")
    void 화면_지연_보고() {
        Member rider = new Member(12, 10);
        car(rider);
        rider.send(Map.of("t", "stat", "rideLagP95", 140));
        rider.send(Map.of("t", "stat", "rideLagP95", 9000)); // 연타
        assertThat(clientLag().count()).isEqualTo(1);
        assertThat(clientLag().totalAmount()).isEqualTo(140);

        clock.ms += Island.STAT_EVERY_MS;
        rider.send(Map.of("t", "stat", "rideLagP95", 180.5));
        assertThat(clientLag().count()).isEqualTo(2);
        assertThat(clientLag().max()).isEqualTo(180.5);
    }

    @Test
    @DisplayName("위조 {t:stat}: 동승 아님 · 운전자 · 문자열 · 음수 · 10초 넘음 · 1e9 · 빈 값 · 배열 → 모두 버림, 서버 상태(좌석 · 동승) 그대로")
    void 위조_stat() {
        Member walker = new Member(40, 40);
        walker.send(Map.of("t", "stat", "rideLagP95", 100)); // 동승 아님
        Member rider = new Member(12, 10);
        Member driver = car(rider);
        driver.send(Map.of("t", "stat", "rideLagP95", 100)); // 운전자는 동승자가 아님
        rider.send(Map.of("t", "stat", "rideLagP95", "120"));
        rider.send(Map.of("t", "stat", "rideLagP95", "NaN"));
        rider.send(Map.of("t", "stat", "rideLagP95", -5));
        rider.send(Map.of("t", "stat", "rideLagP95", 10_001));
        rider.sendRaw("{\"t\":\"stat\",\"rideLagP95\":1e9}");
        rider.sendRaw("{\"t\":\"stat\",\"rideLagP95\":1e400}"); // double 넘침 → 무한대
        rider.sendRaw("{\"t\":\"stat\",\"rideLagP95\":null}");
        rider.sendRaw("{\"t\":\"stat\",\"rideLagP95\":[150]}");
        rider.sendRaw("{\"t\":\"stat\",\"seat\":3,\"driver\":\"x\",\"riders\":[]}");
        assertThat(clientLag().count()).as("하나도 안 들어감").isZero();

        // 버린 값은 1분 창을 쓰지 않음 → 바로 정상 값은 받음
        rider.send(Map.of("t", "stat", "rideLagP95", 0));
        assertThat(clientLag().count()).isEqualTo(1);
        driver.got.clear();
        ticks(1);
        assertThat(driver.last("ride")).as("stat 은 동승 상태를 안 바꿈 (ride 알림 없음)").isNull();
        rider.send(Map.of("t", "ride.leave"));
        clock.ms += Island.STAT_EVERY_MS;
        rider.send(Map.of("t", "stat", "rideLagP95", 100)); // 내린 뒤
        assertThat(clientLag().count()).isEqualTo(1);
    }

    @Test
    @DisplayName("island.ride.ended{reason}: 동승자 내림 leave · 운전자 내려 줌 driver_off(사람 수) · 친구 끊기 friend")
    void 동승_끝_이유() {
        Member a = new Member(12, 10);
        Member b = new Member(11, 10);
        Member c = new Member(11, 11);
        Member driver = car(a, b, c);
        a.send(Map.of("t", "ride.leave"));
        assertThat(counted(RealtimeMeters.RIDE_ENDED, "reason", "leave")).isEqualTo(1);

        island.friendRemoved(b.me.playerId(), driver.me.playerId());
        assertThat(counted(RealtimeMeters.RIDE_ENDED, "reason", "friend")).isEqualTo(1);

        driver.send(Map.of("t", "ride.leave"));
        assertThat(counted(RealtimeMeters.RIDE_ENDED, "reason", "driver_off")).as("남은 c 한 명").isEqualTo(1);
        assertThat(counted(RealtimeMeters.RIDE_ENDED, "reason", "leave")).isEqualTo(1);
    }

    @Test
    @DisplayName("island.ride.ended{grace}: 동승자 · 운전자가 끊긴 채 유예가 지남. 유예 안에 돌아오면 끝이 아님 (island.resume +1)")
    void 유예_지나_끝() throws Exception {
        island.timing(Duration.ofSeconds(45), Duration.ofSeconds(15), Duration.ofMillis(150), Duration.ofMinutes(10), "t8-secret");
        Member a = new Member(12, 10);
        Member b = new Member(11, 10);
        Member driver = car(a, b);
        String boot = a.last("welcome").path("boot").stringValue();

        island.disconnect(a.sessionId);
        new Member(12, 10, a.me, Map.of("resume", true, "boot", boot)); // 유예 안 → 이어 붙음
        assertThat(counted(RealtimeMeters.RESUMED, "game", "island")).isEqualTo(1);
        assertThat(counted(RealtimeMeters.RIDE_ENDED, "reason", "grace")).isZero();

        island.disconnect(driver.sessionId);
        Thread.sleep(250);
        island.sweep();
        assertThat(counted(RealtimeMeters.RIDE_ENDED, "reason", "grace")).as("운전자 유예 끝 → 동승자 2명").isEqualTo(2);
        assertThat(counted(RealtimeMeters.RIDE_ENDED, "reason", "driver_off")).isZero();
    }

    @Test
    @DisplayName("island.resume.expired: 같은 섬(boot 같음)에 유예가 지나 resume:true 로 옴. 다른 섬(boot 다름)은 cross_process 로만")
    void 재접속_실패() throws Exception {
        island.timing(Duration.ofSeconds(45), Duration.ofSeconds(15), Duration.ofMillis(100), Duration.ofMinutes(10), "t8-secret");
        Member a = new Member(12, 10);
        String boot = a.last("welcome").path("boot").stringValue();
        island.disconnect(a.sessionId);
        Thread.sleep(200);
        island.sweep();
        new Member(12, 10, a.me, Map.of("resume", true, "boot", boot));
        assertThat(counted(RealtimeMeters.RESUME_EXPIRED, "game", "island")).isEqualTo(1);
        assertThat(counted(RealtimeMeters.RESUMED_CROSS, "game", "island")).isZero();

        new Member(13, 10, new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "x"), Map.of("resume", true, "boot", "other"));
        assertThat(counted(RealtimeMeters.RESUME_EXPIRED, "game", "island")).isEqualTo(1);
        assertThat(counted(RealtimeMeters.RESUMED_CROSS, "game", "island")).isEqualTo(1);
        new Member(14, 10); // 처음 들어옴 (resume 없음) → 아무것도 아님
        assertThat(counted(RealtimeMeters.RESUME_EXPIRED, "game", "island")).isEqualTo(1);
    }

    @Test
    @DisplayName("island.ride.denied{reason}: busy(동승 중 다른 차) · full(좌석 3 다 참) · declined")
    void 동승_거절() {
        Member a = new Member(12, 10);
        Member b = new Member(11, 10);
        Member c = new Member(11, 11);
        Member driver = car(a, b, c);
        Member late = new Member(10.5, 10.5);
        late.send(Map.of("t", "ride.ask", "to", driver.id));
        assertThat(counted(RealtimeMeters.RIDE_DENIED, "reason", "full")).isEqualTo(1);

        Member other = new Member(12, 12);
        other.drive(12, 12, 100);
        ticks(1);
        a.send(Map.of("t", "ride.ask", "to", other.id));
        assertThat(counted(RealtimeMeters.RIDE_DENIED, "reason", "busy")).isEqualTo(1);

        Member walker = new Member(12.5, 12);
        other.got.clear();
        walker.send(Map.of("t", "ride.ask", "to", other.id));
        other.send(Map.of("t", "ride.answer", "req", other.last("ride.req").path("req").stringValue(), "ok", false));
        assertThat(counted(RealtimeMeters.RIDE_DENIED, "reason", "declined")).isEqualTo(1);
    }

    @Test
    @DisplayName("다른 섬에서 넘어옴: hello ride 힌트 → ride.ended{restart} (같은 번호는 한 번만) · 기동 1분 안 안내 없이 5명 → island.lost 한 번")
    void 섬_유실() {
        List<PlayerPrincipal> people = new java.util.ArrayList<>();
        for (int i = 0; i < 6; i++) {
            people.add(new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "p" + i));
        }
        for (int i = 0; i < 4; i++) {
            new Member(10 + i, 10, people.get(i), Map.of("resume", true, "boot", "dead", "ride", true));
        }
        assertThat(counted(RealtimeMeters.ISLAND_LOST)).as("4명은 아직 아님").isZero();
        assertThat(counted(RealtimeMeters.RIDE_ENDED, "reason", "restart")).isEqualTo(4);
        new Member(15, 10, people.get(4), Map.of("resume", true, "boot", "dead"));
        assertThat(counted(RealtimeMeters.ISLAND_LOST)).isEqualTo(1);
        new Member(16, 10, people.get(5), Map.of("resume", true, "boot", "dead"));
        assertThat(counted(RealtimeMeters.ISLAND_LOST)).as("기동마다 한 번").isEqualTo(1);
        assertThat(counted(RealtimeMeters.ISLAND_HANDOFF)).isZero();
        assertThat(counted(RealtimeMeters.RIDE_ENDED, "reason", "restart")).isEqualTo(4);
    }

    @Test
    @DisplayName("정상 넘기기: 안내(handoff) 받고 온 사람이 더 많으면 island.handoff 한 번 · lost 0. 1분 지난 뒤 넘어온 사람은 안 셈")
    void 정상_넘기기() {
        for (int i = 0; i < 8; i++) {
            new Member(10 + i, 10, new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "h" + i),
                    Map.of("resume", true, "boot", "old", "handoff", true));
        }
        for (int i = 0; i < 6; i++) { // 탭이 자고 있어 안내를 못 받은 사람
            new Member(10 + i, 12, new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "n" + i), Map.of("resume", true, "boot", "old"));
        }
        assertThat(counted(RealtimeMeters.ISLAND_HANDOFF)).isEqualTo(1);
        assertThat(counted(RealtimeMeters.ISLAND_LOST)).isZero();

        clock.ms += Island.LOST_WINDOW_MS + 1;
        for (int i = 0; i < 10; i++) {
            new Member(10 + i, 14, new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "late" + i), Map.of("resume", true, "boot", "old"));
        }
        assertThat(counted(RealtimeMeters.ISLAND_LOST)).isZero();
        assertThat(counted(RealtimeMeters.RESUMED_CROSS, "game", "island")).isEqualTo(24);
    }
}
