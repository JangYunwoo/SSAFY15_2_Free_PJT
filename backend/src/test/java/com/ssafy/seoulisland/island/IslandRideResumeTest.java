package com.ssafy.seoulisland.island;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.lang.reflect.Field;
import java.nio.ByteBuffer;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.stream.Stream;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.web.socket.BinaryMessage;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;

import com.ssafy.seoulisland.drawnvehicle.DrawnVehicleService;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.property.PropertyVisits;
import com.ssafy.seoulisland.storage.ObjectStorage;
import com.ssafy.seoulisland.storage.StorageProperties;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 짧은 끊김 뒤 같은 차 · 같은 좌석 복구 (14번 T3). 소켓 없이 Island 를 직접 만든다 ({@link IslandForgeryTest} 와 같은 방식).
 *
 * <ul>
 *   <li>유예(20초) 안에 다시 붙으면 welcome.ride 에 서버가 가진 동승 상태 그대로 — 운전자 화면엔 ride 알림 없음</li>
 *   <li>운전자가 끊기면 넘기지 않고 동승자에게 ride.hold → 돌아오면 풀림 · 차 이어서 · 유예가 지나면 모두 내림</li>
 *   <li>유예가 지난 뒤 · 다른 프로세스로 들어오면 동승 없음 (hello 의 ride 힌트는 안 씀)</li>
 * </ul>
 */
class IslandRideResumeTest {

    final JsonMapper mapper = JsonMapper.builder().build();
    DrawnVehicleService drawn;
    Island island;
    int seq;

    final class Member {
        final String sessionId = "r" + (seq++);
        final PlayerPrincipal me;
        final List<JsonNode> got = new CopyOnWriteArrayList<>();
        final List<byte[]> frames = new CopyOnWriteArrayList<>();
        String id;

        Member(double x, double z) {
            this(island, x, z, new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "m" + seq), Map.of());
        }

        /** 같은 회원으로 다시 붙음 (탭이 다시 연결): hello 에 resume:true */
        Member(Member before, double x, double z, Map<String, Object> extra) {
            this(island, x, z, before.me, withResume(extra));
        }

        Member(Island to, double x, double z, PlayerPrincipal me, Map<String, Object> extra) {
            this.me = me;
            WebSocketSession s = mock(WebSocketSession.class);
            when(s.getId()).thenReturn(sessionId);
            when(s.isOpen()).thenReturn(true);
            when(s.getPrincipal()).thenReturn(UsernamePasswordAuthenticationToken.authenticated(me, null, List.of()));
            try {
                doAnswer(i -> {
                    Object m = i.getArgument(0);
                    if (m instanceof TextMessage t) {
                        got.add(mapper.readTree(t.getPayload()));
                    } else if (m instanceof BinaryMessage b) {
                        ByteBuffer buf = b.getPayload();
                        byte[] bytes = new byte[buf.remaining()];
                        buf.get(bytes);
                        frames.add(bytes);
                    }
                    return null;
                }).when(s).sendMessage(any());
            } catch (Exception e) {
                throw new IllegalStateException(e);
            }
            to.connect(s);
            Map<String, Object> hello = new LinkedHashMap<>(Map.of("t", "hello", "look", Map.of(), "x", x, "z", z, "pl", "world"));
            hello.putAll(extra);
            to.receive(sessionId, mapper.valueToTree(hello));
            id = last("welcome").path("you").stringValue();
        }

        void send(Map<String, Object> m) {
            island.receive(sessionId, mapper.valueToTree(m));
        }

        void drive(double cx, double cz, int ts) {
            send(Map.of("t", "move", "x", cx, "y", 0, "z", cz, "yaw", 0, "a", "sit", "pl", "world", "ts", ts,
                    "car", Map.of("x", cx, "z", cz, "h", 0, "d", true)));
        }

        JsonNode last(String type) {
            return got.stream().filter(m -> type.equals(m.path("t").stringValue())).reduce((a, b) -> b).orElse(null);
        }

        long count(String type) {
            return got.stream().filter(m -> type.equals(m.path("t").stringValue())).count();
        }

        JsonNode stateOf(Member who) {
            JsonNode found = null;
            for (JsonNode m : got) {
                if ("state".equals(m.path("t").stringValue())) {
                    for (JsonNode p : m.path("ps")) {
                        if (who.id.equals(p.path("id").stringValue())) {
                            found = p;
                        }
                    }
                }
            }
            return found;
        }
    }

    static Map<String, Object> withResume(Map<String, Object> extra) {
        Map<String, Object> m = new LinkedHashMap<>(extra);
        m.put("resume", true);
        return m;
    }

    @BeforeEach
    void setUp() {
        drawn = mock(DrawnVehicleService.class);
        island = newIsland(drawn);
    }

    @SuppressWarnings("unchecked")
    Island newIsland(DrawnVehicleService drawnVehicles) {
        StorageProperties storage = mock(StorageProperties.class);
        ObjectProvider<IslandEntryGate> gates = mock(ObjectProvider.class);
        when(gates.orderedStream()).thenAnswer(i -> Stream.empty());
        ObjectProvider<IslandChatGate> chatGates = mock(ObjectProvider.class);
        when(chatGates.orderedStream()).thenAnswer(i -> Stream.empty());
        FriendCheck friends = mock(FriendCheck.class);
        when(friends.friends(any(), any())).thenReturn(true);
        Island is = new Island(mapper, 50, mock(IslandVehicles.class), mock(ObjectStorage.class), storage,
                mock(ObjectProvider.class), mock(PropertyVisits.class), drawnVehicles,
                mock(ObjectProvider.class), gates, chatGates, friends);
        is.sendWith(new IslandInterestTest.Direct());
        is.interest(true, 80, 200, Duration.ofSeconds(5));
        is.singleWriter(true);
        return is;
    }

    /** 유예를 짧게 (테스트용) */
    void grace(long ms) {
        island.timing(Duration.ofSeconds(45), Duration.ofSeconds(15), Duration.ofMillis(ms), Duration.ofMinutes(10), "t3-secret");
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

    @SuppressWarnings("unchecked")
    Map<String, Resident> rideDrivers() throws Exception {
        Field f = Island.class.getDeclaredField("rideDrivers");
        f.setAccessible(true);
        return (Map<String, Resident>) f.get(island);
    }

    @Test
    @DisplayName("위치 묶음(hello.stateMs)은 다시 붙은 접속의 hello 를 따른다 — 실행기로 다시 붙으면 2 tick 마다, 화면으로 다시 열면 매 tick")
    void 다시_붙으면_위치_묶음도_새_hello() {
        Member mover = new Member(10, 10);
        Member runner = new Member(this.island, 11, 10, new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "agent" + seq),
                Map.of("stateMs", 200));
        island.disconnect(runner.sessionId);
        Member runnerAgain = new Member(runner, 11, 10, Map.of("stateMs", 200));
        assertThat(runnerAgain.id).isEqualTo(runner.id);
        ticks(1);
        long before = runnerAgain.count("state");
        for (int i = 1; i <= 6; i++) {
            mover.send(Map.of("t", "move", "x", 10 + i, "y", 0, "z", 10, "yaw", 0, "a", "walk", "pl", "world"));
            ticks(1);
        }
        assertThat(runnerAgain.count("state") - before).as("실행기로 다시 붙음: 2 tick 마다").isEqualTo(3);

        island.disconnect(runnerAgain.sessionId);
        Member browser = new Member(runner, 11, 10, Map.of());
        assertThat(browser.id).isEqualTo(runner.id);
        ticks(1);
        before = browser.count("state");
        for (int i = 1; i <= 6; i++) {
            mover.send(Map.of("t", "move", "x", 20 + i, "y", 0, "z", 10, "yaw", 0, "a", "walk", "pl", "world"));
            ticks(1);
        }
        assertThat(browser.count("state") - before).as("화면으로 다시 열면 예전처럼 매 tick (설정 누수 없음)").isEqualTo(6);
    }

    @Test
    @DisplayName("낚시 중계 건너뛰기(hello.skip)는 다시 붙은 접속의 hello 를 따른다 — 실행기로 다시 붙으면 계속 빼고, 화면으로 다시 붙으면 다시 받는다")
    void 다시_붙으면_낚시_건너뛰기도_새_hello() {
        Member angler = new Member(10, 10);
        Member runner = new Member(this.island, 11, 10, new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "agent" + seq),
                Map.of("skip", List.of("fishing")));
        java.util.function.Predicate<JsonNode> fishing = m -> "fishing".equals(m.path("t").stringValue()) && angler.id.equals(m.path("id").stringValue());

        island.disconnect(runner.sessionId);
        Member runnerAgain = new Member(runner, 11, 10, Map.of("skip", List.of("fishing")));
        assertThat(runnerAgain.id).isEqualTo(runner.id);
        angler.send(Map.of("t", "fishing", "phase", "wait"));
        assertThat(runnerAgain.got).noneMatch(fishing);

        island.disconnect(runnerAgain.sessionId);
        Member browser = new Member(runner, 11, 10, Map.of()); // 같은 계정을 화면으로 다시 열면 skip 이 없다
        assertThat(browser.id).isEqualTo(runner.id);
        angler.send(Map.of("t", "fishing", "phase", "bite"));
        assertThat(browser.got).anyMatch(fishing.and(m -> "bite".equals(m.path("phase").stringValue())));
    }

    @Test
    @DisplayName("동승자가 끊겼다가 유예 안에 다시 붙으면 welcome.ride 에 같은 운전자 · 같은 좌석, 운전자에게는 ride 알림 0번")
    void 동승자_끊김_같은_좌석() {
        Member driver = new Member(10, 10);
        Member first = new Member(12, 10);
        Member second = new Member(11, 10);
        driver.drive(10, 10, 100);
        ticks(1);
        board(first, driver);
        board(second, driver);
        assertThat(driver.last("ride").path("seats").path(second.id).asInt()).isEqualTo(2);

        island.disconnect(second.sessionId);
        driver.drive(15, 10, 200); // 끊긴 동안에도 차는 달림 (좌석은 그대로 따라감)
        ticks(1);
        driver.got.clear();
        first.got.clear();
        Member again = new Member(second, 300, 300, Map.of()); // 화면이 보낸 자리는 안 믿음

        JsonNode ride = again.last("welcome").path("ride");
        assertThat(again.id).as("같은 공개 번호").isEqualTo(second.id);
        assertThat(ride.path("driver").stringValue()).isEqualTo(driver.id);
        assertThat(ride.path("seat").asInt()).isEqualTo(2);
        assertThat(ride.path("seats").path(second.id).asInt()).isEqualTo(2);
        assertThat(ride.path("riders").toString()).contains(first.id, second.id);
        assertThat(again.last("welcome").path("boot").stringValue()).isNotBlank();
        assertThat(driver.count("ride")).as("운전자 화면엔 아무 변화 없음").isZero();
        assertThat(first.count("ride")).isZero();
        assertThat(again.count("ride.hold")).as("운전자는 접속 중이라 멈춤 없음").isZero();

        ticks(1);
        assertThat(first.stateOf(again).path("x").asDouble()).as("다시 붙은 동승자 자리 = 차 자리").isEqualTo(15);
    }

    @Test
    @DisplayName("운전자가 끊기면 넘기지 않고 동승자에게 ride.hold → 유예 안에 돌아오면 풀림 · 차 자리 이어짐 · 빠른 길도 새 접속으로")
    void 운전자_끊김_hold_후_복구() throws Exception {
        Member driver = new Member(10, 10);
        Member rider = new Member(12, 10);
        Member watcher = new Member(11, 11);
        driver.drive(10, 10, 100);
        ticks(1);
        board(rider, driver);
        rider.got.clear();

        island.disconnect(driver.sessionId);
        JsonNode hold = rider.last("ride.hold");
        assertThat(hold).as("동승자에게 멈춤 알림").isNotNull();
        assertThat(hold.path("driver").stringValue()).isEqualTo(driver.id);
        assertThat(hold.path("in").asLong()).isBetween(1L, 20_000L);
        assertThat(hold.path("until").asLong()).isGreaterThan(System.currentTimeMillis());
        assertThat(rider.count("ride")).as("내리지 않음 (자동으로 넘기지도 않음)").isZero();

        // 멈춘 동안 동승자가 다른 자리를 보내도 차 자리 그대로
        rider.send(Map.of("t", "move", "x", 80, "y", 0, "z", 80, "yaw", 0, "a", "walk", "pl", "world"));
        ticks(1);
        assertThat(watcher.stateOf(rider).path("x").asDouble()).isEqualTo(10);

        rider.got.clear();
        Member back = new Member(driver, 10, 10, Map.of("car", Map.of("x", 10, "z", 10, "h", 0, "d", true)));
        assertThat(back.id).isEqualTo(driver.id);
        JsonNode ride = back.last("welcome").path("ride");
        assertThat(ride.path("driver").stringValue()).isEqualTo(driver.id);
        assertThat(ride.path("seat").asInt()).as("운전자는 좌석 0").isZero();
        assertThat(ride.path("riders").toString()).contains(rider.id);
        JsonNode released = rider.last("ride.hold");
        assertThat(released).isNotNull();
        assertThat(released.path("in").asLong()).isZero();
        assertThat(released.path("until").asLong()).isZero();
        assertThat(rider.count("ride")).isZero();
        assertThat(rideDrivers()).as("빠른 길은 새 접속 id 로").containsKey(back.sessionId).doesNotContainKey(driver.sessionId);

        back.drive(30, 10, 300);
        ticks(1);
        assertThat(watcher.stateOf(rider).path("x").asDouble()).as("차가 다시 움직이면 동승자도 따라감").isEqualTo(30);
    }

    @Test
    @DisplayName("운전자가 멈춘 동안 동승자는 E 로 내릴 수 있음")
    void 멈춤_중_내리기() {
        Member driver = new Member(10, 10);
        Member rider = new Member(12, 10);
        driver.drive(10, 10, 100);
        ticks(1);
        board(rider, driver);
        island.disconnect(driver.sessionId);
        rider.got.clear();
        rider.send(Map.of("t", "ride.leave"));
        assertThat(rider.last("ride").path("riders").isEmpty()).isTrue();
    }

    @Test
    @DisplayName("동승자가 다시 붙었는데 운전자가 아직 끊겨 있으면 다시 붙은 동승자에게도 ride.hold")
    void 운전자_끊긴_채_동승자_복구() {
        Member driver = new Member(10, 10);
        Member rider = new Member(12, 10);
        driver.drive(10, 10, 100);
        ticks(1);
        board(rider, driver);
        island.disconnect(rider.sessionId);
        island.disconnect(driver.sessionId);

        Member again = new Member(rider, 12, 10, Map.of());
        assertThat(again.last("welcome").path("ride").path("driver").stringValue()).isEqualTo(driver.id);
        JsonNode hold = again.last("ride.hold");
        assertThat(hold).isNotNull();
        assertThat(hold.path("in").asLong()).isPositive();
    }

    @Test
    @DisplayName("유예가 지나면 정리: 동승자 끊김 → 운전자에게 ride(빈 목록) · 운전자 끊김 → 동승자 내림 · 빠른 길 비움, 다시 들어와도 ride=null")
    void 유예_지남() throws Exception {
        grace(150);
        Member driver = new Member(10, 10);
        Member rider = new Member(12, 10);
        driver.drive(10, 10, 100);
        ticks(1);
        board(rider, driver);

        island.disconnect(rider.sessionId);
        Thread.sleep(250);
        driver.got.clear();
        island.sweep();
        assertThat(driver.last("ride").path("riders").isEmpty()).isTrue();
        Member late = new Member(rider, 12, 10, Map.of());
        assertThat(late.id).as("회원 번호는 같지만 새 주민").isEqualTo(rider.id);
        assertThat(late.last("welcome").path("ride").isNull()).isTrue();

        board(late, driver);
        assertThat(rideDrivers()).containsKey(driver.sessionId);
        island.disconnect(driver.sessionId);
        assertThat(late.last("ride.hold")).isNotNull();
        Thread.sleep(250);
        late.got.clear();
        island.sweep();
        assertThat(late.last("ride").path("riders").isEmpty()).as("운전자 유예가 끝나면 모두 내림").isTrue();
        assertThat(rideDrivers()).isEmpty();
        Member driverLate = new Member(driver, 10, 10, Map.of());
        assertThat(driverLate.last("welcome").path("ride").isNull()).isTrue();
    }

    @Test
    @DisplayName("다른 프로세스(새 섬)로 resume:true + hello ride 힌트 → 동승 없음 (힌트 안 씀), boot 가 달라 화면이 '서버가 바뀜' 안내")
    void 다른_프로세스() {
        Member driver = new Member(10, 10);
        Member rider = new Member(12, 10);
        driver.drive(10, 10, 100);
        ticks(1);
        board(rider, driver);
        String oldBoot = rider.last("welcome").path("boot").stringValue();

        Island fresh = newIsland(mock(DrawnVehicleService.class));
        Member d2 = new Member(fresh, 10, 10, driver.me, Map.of("resume", true, "car", Map.of("x", 10, "z", 10, "h", 0, "d", true)));
        Member r2 = new Member(fresh, 12, 10, rider.me, Map.of("resume", true, "ride", Map.of("driver", driver.id, "seat", 1)));
        assertThat(r2.last("welcome").path("ride").isNull()).isTrue();
        assertThat(d2.last("welcome").path("ride").isNull()).isTrue();
        assertThat(r2.last("welcome").path("boot").stringValue()).isNotEqualTo(oldBoot);
        assertThat(r2.count("ride")).isZero();
    }

    @Test
    @DisplayName("동승자 2~3명을 태운 채 그린 탈것을 소환하면 1자리만 남기고 큰 좌석부터 내림 (T1 남은 일)")
    void 그린_탈것_소환_좌석_줄임() {
        Member driver = new Member(10, 10);
        Member a = new Member(12, 10);
        Member b = new Member(11, 10);
        Member c = new Member(9, 10);
        driver.drive(10, 10, 100);
        ticks(1);
        board(a, driver);
        board(b, driver);
        board(c, driver);
        driver.got.clear();

        when(drawn.shared(driver.me.playerId())).thenReturn(Optional.of(new DrawnVehicleService.Shared(UUID.randomUUID(), 1)));
        island.drawnChanged(driver.me.playerId());
        JsonNode ride = driver.last("ride");
        assertThat(ride.path("riders").size()).isEqualTo(1);
        assertThat(ride.path("riders").get(0).stringValue()).isEqualTo(a.id);
        assertThat(ride.path("seats").path(a.id).asInt()).isEqualTo(1);

        // 같은 소환을 다시 알려도(바뀐 것 없음) 아무 일 없음
        driver.got.clear();
        island.drawnChanged(driver.me.playerId());
        assertThat(driver.count("ride")).isZero();
    }
}
