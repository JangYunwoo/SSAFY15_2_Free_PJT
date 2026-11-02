package com.ssafy.seoulisland.island;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.lang.reflect.Field;
import java.time.Duration;
import java.util.HashMap;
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
 * 운전 바꾸기 (car-ride-along.md 2단계 · 14번 T2). 소켓 없이 Island 를 직접 만든다 ({@link IslandRideResumeTest} 와 같은 방식).
 *
 * <p>모든 경우에 "한 차를 운전 중인 주민 = 정확히 한 명 · 주인 차가 섬에 한 대" 를 같이 본다 (차 두 대 · 0대 없음).
 */
class IslandRideSwapTest {

    final JsonMapper mapper = JsonMapper.builder().build();
    IslandVehicles vehicles;
    DrawnVehicleService drawn;
    Island island;
    int seq;
    final UUID asset = UUID.randomUUID();
    IslandVehicles.Card card;

    final class Member {
        final String sessionId = "w" + (seq++);
        final PlayerPrincipal me;
        final List<JsonNode> got = new CopyOnWriteArrayList<>();
        String id;

        Member(double x, double z) {
            this(x, z, new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "m" + seq), Map.of("swap", true));
        }

        /** 같은 회원으로 다시 붙음: hello 에 resume:true */
        Member(Member before, double x, double z, Map<String, Object> extra) {
            this(x, z, before.me, with(extra, "resume", true));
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
            id = last("welcome").path("you").stringValue();
        }

        void send(Map<String, Object> m) {
            island.receive(sessionId, mapper.valueToTree(m));
        }

        void drive(double cx, double cz, boolean d) {
            send(Map.of("t", "move", "x", cx, "y", 0, "z", cz, "yaw", 0, "a", "sit", "pl", "world",
                    "car", Map.of("x", cx, "z", cz, "h", 0.5, "d", d)));
        }

        /** 걷는 중 (차 없음) move — 동승 중인 화면이 보내는 것과 같음 */
        void walk(double x, double z) {
            Map<String, Object> m = new HashMap<>(Map.of("t", "move", "x", x, "y", 0, "z", z, "yaw", 0, "a", "idle", "pl", "world"));
            m.put("car", null);
            send(m);
        }

        JsonNode last(String type) {
            return got.stream().filter(m -> type.equals(m.path("t").stringValue())).reduce((a, b) -> b).orElse(null);
        }

        long count(String type) {
            return got.stream().filter(m -> type.equals(m.path("t").stringValue())).count();
        }

        Resident r() {
            return resident(id);
        }
    }

    static Map<String, Object> with(Map<String, Object> extra, String k, Object v) {
        Map<String, Object> m = new LinkedHashMap<>(extra);
        m.put(k, v);
        if (!m.containsKey("swap")) {
            m.put("swap", true);
        }
        return m;
    }

    @SuppressWarnings("unchecked")
    @BeforeEach
    void setUp() {
        vehicles = mock(IslandVehicles.class);
        drawn = mock(DrawnVehicleService.class);
        card = new IslandVehicles.Card(asset, null, new LinkedHashMap<>(Map.of("bodyClass", "SPORT")), 1, "#112233", null, Map.of());
        StorageProperties storage = mock(StorageProperties.class);
        ObjectProvider<IslandEntryGate> gates = mock(ObjectProvider.class);
        when(gates.orderedStream()).thenAnswer(i -> Stream.empty());
        ObjectProvider<IslandChatGate> chatGates = mock(ObjectProvider.class);
        when(chatGates.orderedStream()).thenAnswer(i -> Stream.empty());
        FriendCheck friends = mock(FriendCheck.class);
        when(friends.friends(any(), any())).thenReturn(true);
        island = new Island(mapper, 50, vehicles, mock(ObjectStorage.class), storage,
                mock(ObjectProvider.class), mock(PropertyVisits.class), drawn,
                mock(ObjectProvider.class), gates, chatGates, friends);
        island.sendWith(new IslandInterestTest.Direct());
        island.interest(true, 80, 200, Duration.ofSeconds(5));
        island.singleWriter(true);
    }

    void ticks(int n) {
        for (int i = 0; i < n; i++) {
            island.tick();
        }
    }

    @SuppressWarnings("unchecked")
    Map<String, Resident> residents() {
        try {
            Field f = Island.class.getDeclaredField("residents");
            f.setAccessible(true);
            return (Map<String, Resident>) f.get(island);
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException(e);
        }
    }

    @SuppressWarnings("unchecked")
    Map<String, Resident> rideDrivers() throws Exception {
        Field f = Island.class.getDeclaredField("rideDrivers");
        f.setAccessible(true);
        return (Map<String, Resident>) f.get(island);
    }

    Resident resident(String id) {
        synchronized (island) {
            return residents().values().stream().filter(r -> r.id.equals(id)).findFirst().orElse(null);
        }
    }

    /** 주인 o 의 차를 운전 중인 주민 수 (주인 자신 · 넘겨받은 사람) — 차 두 대 · 0대 판정 */
    long drivingOwnersCar(Member o) {
        synchronized (island) {
            Resident owner = o.r();
            return residents().values().stream().filter(r -> r.joined && r.carOn && r.carDriving
                    && (r == owner && r.lentBy == null || r.lentBy == owner)).count();
        }
    }

    /** 주인 o 의 차가 섬에 보이는 수 (운전 중 · 세워 둠 모두) */
    long ownersCars(Member o) {
        synchronized (island) {
            Resident owner = o.r();
            return residents().values().stream().filter(r -> r.joined && r.carOn
                    && (r == owner && r.lentBy == null || r.lentBy == owner)).count();
        }
    }

    /** 주인(카드 있음) + 동승자 f · g, 주인이 운전 중 */
    Member owner;
    Member f;
    Member g;

    void setUpCar() {
        PlayerPrincipal op = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "owner");
        when(vehicles.verify(eq(op.playerId()), eq(asset))).thenReturn(Optional.of(card));
        owner = new Member(10, 10, op, Map.of("swap", true, "vehicle", asset.toString()));
        assertThat(owner.r().vehicle).isNotNull();
        f = new Member(12, 10);
        g = new Member(11, 11);
        owner.drive(10, 10, true);
        ticks(1);
        board(f, owner);
        board(g, owner);
    }

    void board(Member rider, Member driver) {
        driver.got.clear();
        rider.send(Map.of("t", "ride.ask", "to", driver.id));
        JsonNode req = driver.last("ride.req");
        assertThat(req).as("운전자에게 요청").isNotNull();
        driver.send(Map.of("t", "ride.answer", "req", req.path("req").stringValue(), "ok", true));
        assertThat(driver.last("ride").path("riders").toString()).contains(rider.id);
    }

    /** f 가 운전 바꿔 달라고 → 주인 수락 */
    String swap() {
        owner.got.clear();
        f.got.clear();
        g.got.clear();
        f.send(Map.of("t", "swap.ask"));
        JsonNode req = owner.last("ride.req");
        assertThat(req).as("주인에게 운전 바꾸기 요청").isNotNull();
        assertThat(req.path("kind").stringValue()).isEqualTo("swap");
        assertThat(req.path("from").stringValue()).isEqualTo(f.id);
        owner.send(Map.of("t", "ride.answer", "req", req.path("req").stringValue(), "ok", true));
        return req.path("req").stringValue();
    }

    @Test
    @DisplayName("swap: 넘겨받은 사람이 주인 차를 운전 · 주인은 그 좌석으로 · 다른 동승자 좌석 그대로, ride.car · vehicle · ride{owner} 알림, 차 한 대")
    void swap_넘기기() throws Exception {
        setUpCar();
        int fSeat = f.r().seat, gSeat = g.r().seat;
        swap();

        Resident fr = f.r(), or = owner.r(), gr = g.r();
        assertThat(fr.lentBy).isSameAs(or);
        assertThat(fr.carOn && fr.carDriving).isTrue();
        assertThat(fr.vehicle).isSameAs(card);
        assertThat(or.carOn).as("주인 차는 숨김 (넘겨받은 사람 차로 보임)").isFalse();
        assertThat(or.seatOf).isSameAs(fr);
        assertThat(or.seat).as("주인은 넘겨받은 사람 좌석으로").isEqualTo(fSeat);
        assertThat(gr.seatOf).isSameAs(fr);
        assertThat(gr.seat).isEqualTo(gSeat);
        assertThat(drivingOwnersCar(owner)).isEqualTo(1);
        assertThat(ownersCars(owner)).isEqualTo(1);

        JsonNode car = f.last("ride.car");
        assertThat(car.path("park").asBoolean(true)).isFalse();
        assertThat(car.path("x").asDouble()).isEqualTo(10);
        assertThat(car.path("v").path("id").stringValue()).isEqualTo(asset.toString());
        JsonNode v = g.last("vehicle");
        assertThat(v.path("id").stringValue()).isEqualTo(f.id);
        assertThat(v.path("v").path("id").stringValue()).isEqualTo(asset.toString());
        JsonNode ride = g.got.stream().filter(m -> "ride".equals(m.path("t").stringValue())).findFirst().orElseThrow();
        assertThat(ride.path("driver").stringValue()).as("새 운전자 알림이 먼저").isEqualTo(f.id);
        assertThat(ride.path("owner").stringValue()).isEqualTo(owner.id);
        assertThat(ride.path("riders").toString()).contains(owner.id, g.id);
        assertThat(g.last("ride").path("driver").stringValue()).isEqualTo(owner.id);
        assertThat(g.last("ride").path("riders").isEmpty()).isTrue();
        assertThat(rideDrivers()).containsKey(f.sessionId).doesNotContainKey(owner.sessionId);

        // 넘겨받은 사람이 몰면 동승자(주인 포함)가 따라감
        f.drive(30, 10, true);
        ticks(1);
        assertThat(owner.r().x).isEqualTo(30);
        assertThat(g.r().x).isEqualTo(30);
        assertThat(drivingOwnersCar(owner)).isEqualTo(1);
    }

    @Test
    @DisplayName("E5 swap.back: 수락 없이 주인이 이어서 운전, 넘겨받았던 사람은 주인 좌석에 그대로 · ride.car · ride.own, 차 한 대")
    void 돌려받기() throws Exception {
        setUpCar();
        int fSeat = f.r().seat;
        swap();
        f.drive(30, 10, true);
        ticks(1);
        owner.got.clear();
        f.got.clear();
        owner.send(Map.of("t", "swap.back"));

        Resident fr = f.r(), or = owner.r();
        assertThat(fr.lentBy).isNull();
        assertThat(or.carOn && or.carDriving).isTrue();
        assertThat(or.carX).isEqualTo(30);
        assertThat(fr.seatOf).isSameAs(or);
        assertThat(fr.seat).isEqualTo(fSeat);
        assertThat(g.r().seatOf).isSameAs(or);
        assertThat(fr.vehicle).as("내 카드로").isNull();
        assertThat(fr.carOn).isFalse();
        assertThat(owner.last("ride.car").path("park").asBoolean(true)).isFalse();
        assertThat(owner.last("ride.car").path("x").asDouble()).isEqualTo(30);
        assertThat(f.last("ride.own")).isNotNull();
        assertThat(f.last("ride.own").path("car").isNull()).isTrue();
        assertThat(drivingOwnersCar(owner)).isEqualTo(1);
        assertThat(ownersCars(owner)).isEqualTo(1);
        assertThat(rideDrivers()).containsKey(owner.sessionId).doesNotContainKey(f.sessionId);

        // 주인 화면이 ride.car 를 받기 전에 보낸 move (동승 중이라 차 없음) 가 늦게 와도 차는 그대로
        owner.walk(30, 10);
        ticks(1);
        assertThat(drivingOwnersCar(owner)).isEqualTo(1);
        assertThat(f.r().seatOf).as("동승자 그대로").isSameAs(owner.r());
    }

    @Test
    @DisplayName("E2 · E22 넘겨받은 사람이 차에서 내림 → 주인 차는 그 자리에 섬, 주인 · 다른 동승자 모두 내림")
    void 넘겨받은_사람_하차() {
        setUpCar();
        swap();
        f.drive(40, 12, true);
        ticks(1);
        owner.got.clear();
        f.got.clear();
        f.drive(40, 12, false);
        ticks(1);

        Resident or = owner.r(), fr = f.r();
        assertThat(fr.lentBy).isNull();
        assertThat(or.carOn).isTrue();
        assertThat(or.carDriving).as("세워 둠").isFalse();
        assertThat(or.carX).isEqualTo(40);
        assertThat(or.seatOf).isNull();
        assertThat(g.r().seatOf).isNull();
        assertThat(fr.carOn).as("넘겨받은 사람 차는 없음 (빌린 차를 내려놓음)").isFalse();
        assertThat(owner.last("ride.car").path("park").asBoolean(false)).isTrue();
        assertThat(f.last("ride.own")).isNotNull();
        assertThat(ownersCars(owner)).isEqualTo(1);
        assertThat(drivingOwnersCar(owner)).isZero();
    }

    @Test
    @DisplayName("E3 넘겨받은 사람이 끊김(유예 시작) → 즉시 주인이 그 자리에서 이어서 운전, 다른 동승자는 좌석 그대로")
    void 넘겨받은_사람_끊김() throws Exception {
        setUpCar();
        int gSeat = g.r().seat;
        swap();
        f.drive(25, 10, true);
        ticks(1);
        owner.got.clear();
        island.disconnect(f.sessionId);

        Resident or = owner.r(), fr = f.r();
        assertThat(fr.lentBy).isNull();
        assertThat(fr.seatOf).isNull();
        assertThat(or.carOn && or.carDriving).isTrue();
        assertThat(or.carX).isEqualTo(25);
        assertThat(g.r().seatOf).isSameAs(or);
        assertThat(g.r().seat).isEqualTo(gSeat);
        assertThat(owner.last("ride.car").path("park").asBoolean(true)).isFalse();
        assertThat(drivingOwnersCar(owner)).isEqualTo(1);
        assertThat(rideDrivers()).containsKey(owner.sessionId);
        assertThat(g.count("ride.hold")).as("주인이 접속 중이라 멈춤 없음").isZero();
    }

    @Test
    @DisplayName("E11 넘겨받은 사람이 다시 붙어 hello.vehicle = 주인 차 → not-owner, 빌린 차 없음 (주인이 운전 중)")
    void 넘겨받은_사람_재접속_주인_차() {
        setUpCar();
        swap();
        island.disconnect(f.sessionId);
        Member again = new Member(f, 10, 10, Map.of("vehicle", asset.toString(),
                "car", Map.of("x", 10, "z", 10, "h", 0, "d", true)));
        assertThat(again.id).isEqualTo(f.id);
        assertThat(again.last("denied").path("reason").stringValue()).isEqualTo("not-owner");
        assertThat(again.last("welcome").path("vehicle").isNull()).isTrue();
        assertThat(again.r().lentBy).isNull();
        assertThat(drivingOwnersCar(owner)).isEqualTo(1);
    }

    @Test
    @DisplayName("넘겨받은 사람이 끊긴 줄 서버가 모른 채 새 창으로 붙음(resume) → 그때 주인에게 돌려줌, hello 의 빌린 차 값은 안 받음")
    void 넘겨받은_사람_바로_다시_붙음() {
        setUpCar();
        swap();
        f.drive(20, 10, true);
        ticks(1);
        Member again = new Member(f, 20, 10, Map.of("car", Map.of("x", 20, "z", 10, "h", 0, "d", true)));
        assertThat(again.r().lentBy).isNull();
        assertThat(again.r().carOn && again.r().carDriving).as("빌린 차를 내 차처럼 몰지 않음").isFalse();
        assertThat(owner.r().carOn && owner.r().carDriving).isTrue();
        assertThat(drivingOwnersCar(owner)).isEqualTo(1);
    }

    @Test
    @DisplayName("E4 주인(동승 중)이 끊김 → 유예 동안 그대로, 유예가 끝나면 주인 차를 세우고 모두 내림")
    void 주인_끊김() throws Exception {
        island.timing(Duration.ofSeconds(45), Duration.ofSeconds(15), Duration.ofMillis(150), Duration.ofMinutes(10), "t2-secret");
        setUpCar();
        swap();
        island.disconnect(owner.sessionId);
        assertThat(f.r().lentBy).as("유예 중 그대로").isSameAs(owner.r());
        assertThat(drivingOwnersCar(owner)).isEqualTo(1);
        Thread.sleep(250);
        f.got.clear();
        island.sweep();
        assertThat(f.r().lentBy).isNull();
        assertThat(f.last("ride.own")).isNotNull();
        assertThat(g.r().seatOf).isNull();
        assertThat(resident(owner.id)).as("주인은 나감").isNull();
    }

    @Test
    @DisplayName("주인(운전 중)이 끊기면 넘기지 않고 ride.hold (주인 없는 대여 없음)")
    void 운전_중_주인_끊김은_hold() {
        setUpCar();
        island.disconnect(owner.sessionId);
        assertThat(f.last("ride.hold")).isNotNull();
        assertThat(f.r().lentBy).isNull();
        assertThat(f.count("ride.car")).isZero();
        f.send(Map.of("t", "swap.ask"));
        assertThat(f.last("ride.denied").path("reason").stringValue()).as("끊긴 주인에게는 못 넘겨받음").isEqualTo("gone");
    }

    @Test
    @DisplayName("E8c 넘겨받은 사람의 ride.leave → not-owner, 상태 그대로 · E10 vehicle 바꾸기 → busy")
    void 넘겨받은_사람_내려놓기_차바꾸기_거절() {
        setUpCar();
        swap();
        f.send(Map.of("t", "ride.leave"));
        assertThat(f.last("ride.denied").path("reason").stringValue()).isEqualTo("not-owner");
        assertThat(owner.r().seatOf).isSameAs(f.r());
        assertThat(f.r().lentBy).isSameAs(owner.r());

        f.send(Map.of("t", "vehicle", "id", UUID.randomUUID().toString()));
        assertThat(f.last("denied").path("reason").stringValue()).isEqualTo("busy");
        assertThat(f.r().vehicle).isSameAs(card);
        owner.send(Map.of("t", "vehicle", "id", UUID.randomUUID().toString()));
        assertThat(owner.last("denied").path("reason").stringValue()).as("동승 중인 주인도").isEqualTo("busy");
    }

    @Test
    @DisplayName("E8 차 판매 · 무효 → 끝내고 넘겨받은 사람은 자기 차로, 주인 카드 비움 · 주인 차 안 남김 (확인은 잠금 밖)")
    void 차_판매() {
        setUpCar();
        swap();
        when(vehicles.verify(eq(owner.me.playerId()), eq(asset))).thenReturn(Optional.empty());
        g.got.clear();
        f.got.clear();
        island.vehicleOwnershipChanged(asset);

        assertThat(f.r().lentBy).isNull();
        assertThat(f.r().vehicle).isNull();
        assertThat(owner.r().vehicle).isNull();
        assertThat(owner.r().carOn).isFalse();
        assertThat(owner.r().seatOf).isNull();
        assertThat(g.r().seatOf).isNull();
        assertThat(f.last("ride.own")).isNotNull();
        assertThat(owner.count("ride.car")).isZero();
        assertThat(g.got.stream().anyMatch(m -> "vehicle".equals(m.path("t").stringValue())
                && owner.id.equals(m.path("id").stringValue()) && m.path("v").isNull())).as("주인 카드 없음 알림").isTrue();
        assertThat(drivingOwnersCar(owner)).isZero();
    }

    @Test
    @DisplayName("E8 판 차를 주인이 직접 몰던 중이면 카드만 비움 (기본 차) · 아직 주인 것이면 그대로")
    void 차_판매_주인_운전() {
        setUpCar();
        island.vehicleOwnershipChanged(asset);
        assertThat(owner.r().vehicle).as("아직 주인 것").isSameAs(card);
        when(vehicles.verify(eq(owner.me.playerId()), eq(asset))).thenReturn(Optional.empty());
        island.vehicleOwnershipChanged(asset);
        assertThat(owner.r().vehicle).isNull();
        assertThat(owner.r().carOn && owner.r().carDriving).isTrue();
    }

    @Test
    @DisplayName("E8b 넘겨받아 모는 차의 성능 모델이 바뀜 → 주인 기준으로 확인해 새 카드")
    void 성능_모델_바뀜() {
        setUpCar();
        swap();
        IslandVehicles.Card fresh = new IslandVehicles.Card(asset, null, new LinkedHashMap<>(Map.of("bodyClass", "SUV")), 2, "#445566", null, Map.of());
        when(vehicles.verify(eq(owner.me.playerId()), eq(asset))).thenReturn(Optional.of(fresh));
        island.vehicleModelChanged(asset);
        assertThat(f.r().vehicle).isSameAs(fresh);
        verify(vehicles, atLeastOnce()).verify(owner.me.playerId(), asset);
        verify(vehicles, org.mockito.Mockito.never()).verify(f.me.playerId(), asset);
    }

    @Test
    @DisplayName("같은 tick: 주인의 하차 move 가 줄에 있는데 swap 수락 → 하차가 먼저 반영돼 no-car, 차는 세워진 한 대")
    void 하차와_swap_같은_tick() {
        setUpCar();
        f.got.clear();
        f.send(Map.of("t", "swap.ask"));
        String req = owner.last("ride.req").path("req").stringValue();
        owner.drive(10, 10, false); // 아직 tick 전 (움직임 줄)
        owner.send(Map.of("t", "ride.answer", "req", req, "ok", true));
        // 줄에 있던 하차가 먼저 반영돼 모두 내림 → 요청자는 이제 그 차 동승자가 아님 (둘 중 하나만: 하차)
        assertThat(f.last("ride.denied").path("reason").stringValue()).isEqualTo("not-owner");
        assertThat(f.r().seatOf).isNull();
        assertThat(f.r().lentBy).isNull();
        assertThat(f.count("ride.car")).isZero();
        assertThat(ownersCars(owner)).isEqualTo(1);
        assertThat(drivingOwnersCar(owner)).isZero();
    }

    @Test
    @DisplayName("같은 tick: 넘겨받은 사람의 ride.leave(동승자로서)가 수락보다 먼저 → 내림만 적용, swap 은 not-owner")
    void 내리기와_swap_순서() {
        setUpCar();
        f.got.clear();
        f.send(Map.of("t", "swap.ask"));
        String req = owner.last("ride.req").path("req").stringValue();
        f.send(Map.of("t", "ride.leave"));
        owner.send(Map.of("t", "ride.answer", "req", req, "ok", true));
        assertThat(f.r().seatOf).isNull();
        assertThat(f.r().lentBy).isNull();
        assertThat(f.count("ride.car")).isZero();
        assertThat(drivingOwnersCar(owner)).isEqualTo(1);
    }

    @Test
    @DisplayName("swap 직후 넘겨받은 화면이 늦게 보낸 move(동승 중이라 차 없음)는 차를 지우지 않음 → 운전 move 부터 받음")
    void 늦게_온_move() {
        setUpCar();
        swap();
        f.walk(10, 10);
        ticks(1);
        assertThat(drivingOwnersCar(owner)).as("0대 아님").isEqualTo(1);
        assertThat(f.r().lentBy).isNotNull();
        f.drive(12, 10, true);
        ticks(1);
        f.walk(12, 10); // 운전 move 를 받은 뒤의 '차 없음' 은 진짜 차 넣기 → 주인 차를 세움
        ticks(1);
        assertThat(f.r().lentBy).isNull();
        assertThat(ownersCars(owner)).isEqualTo(1);
        assertThat(drivingOwnersCar(owner)).isZero();
    }

    @Test
    @DisplayName("E6 · E7 친구 끊기 · 섬 떠남 → 주인 차를 세우고 모두 내림")
    void 친구_끊기_섬_떠남() {
        setUpCar();
        swap();
        island.friendRemoved(owner.me.playerId(), f.me.playerId());
        assertThat(f.r().lentBy).isNull();
        assertThat(owner.r().carOn && !owner.r().carDriving).isTrue();
        assertThat(g.r().seatOf).isNull();

        // 다시 태우고 바꾼 뒤 넘겨받은 사람이 가게로 (같은 상대 3초 간격 막기를 피해 새 동승자 h)
        owner.drive(10, 10, true);
        ticks(1);
        f = new Member(11, 10);
        board(f, owner);
        swap();
        f.drive(10, 10, true);
        ticks(1);
        f.send(Map.of("t", "move", "x", 10, "y", 0, "z", 10, "yaw", 0, "a", "idle", "pl", "shop:cafe"));
        ticks(1);
        assertThat(f.r().lentBy).isNull();
        assertThat(ownersCars(owner)).isEqualTo(1);
        assertThat(drivingOwnersCar(owner)).isZero();
    }

    @Test
    @DisplayName("막히는 swap.ask: 그린 탈것 drawn · 예전 화면(swap 없음) busy · 거절 declined · 바꾼 차에는 새로 못 탐 busy")
    void swap_막힘() {
        setUpCar();
        // 예전 화면 동승자
        Member old = new Member(10, 11, new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "old"), Map.of());
        board(old, owner);
        old.send(Map.of("t", "swap.ask"));
        assertThat(old.last("ride.denied").path("reason").stringValue()).isEqualTo("busy");
        old.send(Map.of("t", "ride.leave"));

        // 거절
        f.send(Map.of("t", "swap.ask"));
        String req = owner.last("ride.req").path("req").stringValue();
        owner.send(Map.of("t", "ride.answer", "req", req, "ok", false));
        assertThat(f.last("ride.denied").path("reason").stringValue()).isEqualTo("declined");
        assertThat(f.r().lentBy).isNull();

        // 바꾼 차에는 새로 못 탐
        swapLater();
        Member late = new Member(10, 10);
        late.send(Map.of("t", "ride.ask", "to", g.id));
        assertThat(late.last("ride.denied").path("reason").stringValue()).isEqualTo("busy");
    }

    /** 같은 상대 3초 간격 막기를 피해 다른 동승자(g)가 운전을 넘겨받음 */
    private void swapLater() {
        Member tmp = f;
        f = g;
        try {
            swap();
        } finally {
            f = tmp;
        }
        assertThat(g.r().lentBy).isSameAs(owner.r());
    }

    @Test
    @DisplayName("주인이 그린 탈것을 몰면 swap.ask → drawn")
    void 그린_탈것은_안_넘김() {
        PlayerPrincipal op = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "owner");
        when(drawn.shared(op.playerId())).thenReturn(Optional.of(new DrawnVehicleService.Shared(UUID.randomUUID(), 1)));
        owner = new Member(10, 10, op, Map.of("swap", true));
        f = new Member(12, 10);
        owner.drive(10, 10, true);
        ticks(1);
        board(f, owner);
        f.send(Map.of("t", "swap.ask"));
        assertThat(f.last("ride.denied").path("reason").stringValue()).isEqualTo("drawn");
    }
}
