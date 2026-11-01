package com.ssafy.seoulisland.island;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.nio.ByteBuffer;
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
 * 위조 메시지 (14번 "화면 조작 방지" F 표): 브라우저가 보낸 좌석 · 운전자 · 동승자 자리 · 차 값을 서버가 믿지 않는지.
 * 소켓 없이 Island 를 직접 만든다 ({@link IslandRideFastTest} 와 같은 방식). T1 은 F1 · F2 · F6 · F7 · F8 · F9 · F13.
 */
class IslandForgeryTest {

    final JsonMapper mapper = JsonMapper.builder().build();
    Island island;
    int seq;

    final class Member {
        final String sessionId = "f" + (seq++);
        final PlayerPrincipal me;
        final List<JsonNode> got = new CopyOnWriteArrayList<>();
        final List<byte[]> frames = new CopyOnWriteArrayList<>();
        String id;

        Member(double x, double z, int v) {
            this(x, z, v, new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "m" + seq));
        }

        /** 같은 회원(principal)으로 다른 창 */
        Member(double x, double z, int v, PlayerPrincipal me) {
            this(x, z, v, me, Map.of());
        }

        /** me 가 null 이면 손님. extra = hello 에 더 실을 칸 (gk · rt · resume · vehicle …) */
        Member(double x, double z, int v, PlayerPrincipal me, Map<String, Object> extra) {
            this.me = me;
            WebSocketSession s = mock(WebSocketSession.class);
            when(s.getId()).thenReturn(sessionId);
            when(s.isOpen()).thenReturn(true);
            when(s.getPrincipal()).thenReturn(me == null ? null : UsernamePasswordAuthenticationToken.authenticated(me, null, List.of()));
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
            island.connect(s);
            Map<String, Object> hello = new LinkedHashMap<>(Map.of("t", "hello", "look", Map.of(), "x", x, "z", z, "pl", "world"));
            if (v > 1) {
                hello.put("v", v);
            }
            hello.putAll(extra);
            island.receive(sessionId, mapper.valueToTree(hello));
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

        List<JsonNode> rcJson() {
            return got.stream().filter(m -> "rc".equals(m.path("t").stringValue())).toList();
        }

        List<IslandWire.RideCar> rcBinary() {
            return frames.stream().map(IslandWire::readRideCar).filter(java.util.Objects::nonNull).toList();
        }

        /** v1 화면이 마지막으로 받은 주민 who 의 자세 */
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
    }

    void ticks(int n) {
        for (int i = 0; i < n; i++) {
            island.tick();
        }
    }

    String ask(Member rider, Member driver) {
        driver.got.clear();
        rider.send(Map.of("t", "ride.ask", "to", driver.id));
        JsonNode req = driver.last("ride.req");
        assertThat(req).as("운전자에게 요청").isNotNull();
        return req.path("req").stringValue();
    }

    void board(Member rider, Member driver) {
        driver.send(Map.of("t", "ride.answer", "req", ask(rider, driver), "ok", true));
        assertThat(driver.last("ride").path("riders").toString()).contains(rider.id);
    }

    @Test
    @DisplayName("F1 동승자가 JSON · 바이너리 move 로 차를 몰려 해도 운전자 차 그대로, 동승자 carOn=false · 자리는 차 자리, rc 안 나감")
    void F1_남의_차_조종() {
        Member driver = new Member(10, 10, 3);
        Member rider = new Member(12, 10, 3);
        Member watcher = new Member(11, 11, 1);
        driver.drive(10, 10, 100);
        ticks(1);
        board(rider, driver);
        ticks(1);

        rider.send(Map.of("t", "move", "x", 300, "y", 150, "z", -300, "yaw", 1, "a", "sit", "pl", "world", "ts", 200,
                "car", Map.of("x", 200, "z", 200, "h", 1, "d", true)));
        ticks(1);
        island.receiveBinary(rider.sessionId,
                ByteBuffer.wrap(IslandWire.move(250, 100, 250, 0, "sit", new double[] {250, 250, 0}, true, 300)));
        ticks(1);

        JsonNode b = watcher.stateOf(rider);
        assertThat(b.path("x").asDouble()).isEqualTo(10);
        assertThat(b.path("z").asDouble()).isEqualTo(10);
        assertThat(b.path("y").asDouble()).isEqualTo(0);
        assertThat(b.path("car").isNull()).as("동승자는 차 없음").isTrue();
        assertThat(b.path("on").stringValue()).isEqualTo(driver.id);
        assertThat(b.path("st").asInt()).isEqualTo(1);
        JsonNode a = watcher.stateOf(driver);
        assertThat(a.path("car").path("x").asDouble()).as("운전자 차 자리 그대로").isEqualTo(10);
        assertThat(driver.rcJson()).isEmpty();
        assertThat(driver.rcBinary()).isEmpty();
        assertThat(watcher.rcJson()).isEmpty();
        assertThat(rider.rcBinary()).as("동승자 move 로는 아무에게도 rc 가 안 나감").isEmpty();
    }

    @Test
    @DisplayName("F2 동승자가 rc 를 직접 보내도 서버에는 rc 받는 길이 없어 무시")
    void F2_rc_위조() {
        Member driver = new Member(10, 10, 1);
        Member rider = new Member(12, 10, 1);
        Member other = new Member(11, 10, 1);
        driver.drive(10, 10, 100);
        ticks(1);
        board(rider, driver);
        board(other, driver);
        ticks(1);
        other.got.clear();

        rider.send(Map.of("t", "rc", "id", driver.id, "ts", 500, "x", 400, "z", 400, "h", 0));
        ticks(1);

        assertThat(other.rcJson()).as("같이 탄 다른 동승자에게도 안 나감").isEmpty();
        assertThat(driver.rcJson()).isEmpty();
        assertThat(other.stateOf(driver) == null || other.stateOf(driver).path("car").path("x").asDouble() == 10).isTrue();
    }

    @Test
    @DisplayName("F6 요청 받은 운전자가 아닌 사람이 ride.answer 를 보내거나 남의 req id 를 대면 무시")
    void F6_좌석_강탈_answer() {
        Member driver = new Member(10, 10, 1);
        Member rider = new Member(12, 10, 1);
        Member thief = new Member(11, 10, 1);
        driver.drive(10, 10, 100);
        ticks(1);
        String req = ask(rider, driver);

        thief.send(Map.of("t", "ride.answer", "req", req, "ok", true)); // 남의 요청 수락
        rider.send(Map.of("t", "ride.answer", "req", req, "ok", true)); // 요청한 본인이 수락
        driver.send(Map.of("t", "ride.answer", "req", "q999", "ok", true)); // 없는 req
        assertThat(driver.count("ride")).isZero();
        assertThat(rider.count("ride")).isZero();

        driver.send(Map.of("t", "ride.answer", "req", req, "ok", true)); // 진짜 운전자는 그대로 수락 가능
        assertThat(driver.last("ride").path("riders").toString()).contains(rider.id);
    }

    @Test
    @DisplayName("F7 꽉 찬 차에 같은 계정 두 창으로 요청: 첫 창은 full, 두 번째 창은 첫 창을 내보내고(duplicate) 역시 full")
    void F7_꽉_찬_차_두_창() {
        Member driver = new Member(10, 10, 1);
        driver.drive(10, 10, 100);
        ticks(1);
        for (int i = 0; i < IslandRides.SEATS_CAR; i++) {
            board(new Member(11 + i * 0.1, 10, 1), driver);
        }
        assertThat(driver.last("ride").path("riders").size()).isEqualTo(3);

        Member one = new Member(9, 10, 1);
        one.send(Map.of("t", "ride.ask", "to", driver.id));
        assertThat(one.last("ride.denied").path("reason").stringValue()).isEqualTo("full");

        Member two = new Member(9, 11, 1, one.me);
        assertThat(one.last("bye").path("reason").stringValue()).isEqualTo("duplicate");
        two.send(Map.of("t", "ride.ask", "to", driver.id));
        assertThat(two.last("ride.denied").path("reason").stringValue()).isEqualTo("full");
        assertThat(driver.last("ride").path("riders").size()).isEqualTo(3);
    }

    @Test
    @DisplayName("F8 동승 중에 다른 차에 ride.ask → busy")
    void F8_중복_탑승() {
        Member a = new Member(10, 10, 1);
        Member d = new Member(13, 10, 1);
        Member rider = new Member(11, 10, 1);
        a.drive(10, 10, 100);
        d.drive(13, 10, 100);
        ticks(1);
        board(rider, a);

        rider.send(Map.of("t", "ride.ask", "to", d.id));
        assertThat(rider.last("ride.denied").path("reason").stringValue()).isEqualTo("busy");
        assertThat(d.last("ride.req")).isNull();
    }

    @Test
    @DisplayName("F9 같은 ride.answer{ok:true} 두 번 → 두 번째는 대기 요청이 없어 무시, 좌석 하나")
    void F9_수락_재전송() {
        Member driver = new Member(10, 10, 1);
        Member rider = new Member(12, 10, 1);
        driver.drive(10, 10, 100);
        ticks(1);
        String req = ask(rider, driver);
        driver.send(Map.of("t", "ride.answer", "req", req, "ok", true));
        driver.send(Map.of("t", "ride.answer", "req", req, "ok", true));

        assertThat(driver.count("ride")).isEqualTo(1);
        JsonNode ride = driver.last("ride");
        assertThat(ride.path("riders").size()).isEqualTo(1);
        assertThat(ride.path("seats").path(rider.id).asInt()).isEqualTo(1);
    }

    /** 운전 바꾸기를 아는 화면 (hello swap:true, 14번 T2) */
    Member swapper(double x, double z) {
        return new Member(x, z, 1, new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "s" + seq), Map.of("swap", true));
    }

    @Test
    @DisplayName("F3 남의 차 운전석: swap 수락 없이 swap.back · 걷는 사람 · 운전자 · 빌린 차 동승자 · 넘겨받은 사람의 swap.ask/back → not-owner, 상태 그대로")
    void F3_운전석_위조() {
        Member owner = swapper(10, 10);
        Member rider = swapper(12, 10);
        Member other = swapper(11, 11);
        Member walker = swapper(13, 10);
        owner.drive(10, 10, 100);
        ticks(1);
        board(rider, owner);
        board(other, owner);

        owner.got.clear();
        // 바꾼 적 없는데 swap.back (동승자 · 주인 둘 다)
        rider.send(Map.of("t", "swap.back"));
        assertThat(rider.last("ride.denied").path("reason").stringValue()).isEqualTo("not-owner");
        owner.send(Map.of("t", "swap.back"));
        assertThat(owner.last("ride.denied").path("reason").stringValue()).isEqualTo("not-owner");
        // 타지 않은 사람 · 운전자 자신의 swap.ask
        walker.send(Map.of("t", "swap.ask"));
        assertThat(walker.last("ride.denied").path("reason").stringValue()).isEqualTo("not-owner");
        owner.send(Map.of("t", "swap.ask"));
        assertThat(owner.last("ride.denied").path("reason").stringValue()).isEqualTo("not-owner");
        assertThat(owner.last("ride.req")).as("주인에게 간 요청 없음").isNull();
        assertThat(rider.count("ride.car") + owner.count("ride.car") + walker.count("ride.car")).isZero();

        // 진짜 swap 뒤: 빌린 차의 다른 동승자 swap.ask · 넘겨받은 사람 swap.ask/back · 다른 동승자 swap.back
        rider.send(Map.of("t", "swap.ask"));
        owner.send(Map.of("t", "ride.answer", "req", owner.last("ride.req").path("req").stringValue(), "ok", true));
        assertThat(rider.last("ride.car")).isNotNull();
        other.got.clear();
        rider.got.clear();
        other.send(Map.of("t", "swap.ask"));
        assertThat(other.last("ride.denied").path("reason").stringValue()).as("빌린 차는 다시 못 바꿈").isEqualTo("not-owner");
        other.send(Map.of("t", "swap.back"));
        assertThat(other.last("ride.denied").path("reason").stringValue()).isEqualTo("not-owner");
        rider.send(Map.of("t", "swap.back"));
        assertThat(rider.last("ride.denied").path("reason").stringValue()).as("넘겨받은 사람은 돌려받기를 못 씀").isEqualTo("not-owner");
        rider.send(Map.of("t", "swap.ask"));
        assertThat(rider.last("ride.denied").path("reason").stringValue()).isEqualTo("not-owner");
        assertThat(rider.count("ride.own")).as("상태 그대로 (넘겨받은 사람이 운전)").isZero();
        assertThat(other.count("ride")).isZero();
    }

    @Test
    @DisplayName("F3 재전송: 같은 swap 수락 두 번 → 한 번만 바뀜 · 주인이 아닌 사람이 그 req 로 수락 → 무시")
    void F3_swap_재전송() {
        Member owner = swapper(10, 10);
        Member rider = swapper(12, 10);
        owner.drive(10, 10, 100);
        ticks(1);
        board(rider, owner);
        owner.got.clear();
        rider.send(Map.of("t", "swap.ask"));
        String req = owner.last("ride.req").path("req").stringValue();
        owner.send(Map.of("t", "ride.answer", "req", req, "ok", true));
        owner.send(Map.of("t", "ride.answer", "req", req, "ok", true));
        assertThat(rider.count("ride.car")).isEqualTo(1);
        assertThat(owner.count("ride")).as("새 운전자 · 옛 운전자 알림 한 쌍만").isEqualTo(2);
        // 남이 그 req 로 수락 (요청 받은 주인이 아님) → 무시
        rider.send(Map.of("t", "ride.answer", "req", req, "ok", true));
        assertThat(rider.count("ride.car")).isEqualTo(1);
    }

    void F13_장소_위조() {
        Member driver = new Member(10, 10, 1);
        Member first = new Member(12, 10, 1);
        Member second = new Member(11, 10, 1);
        Member third = new Member(9, 10, 1);
        driver.drive(10, 10, 100);
        ticks(1);
        board(first, driver);
        board(second, driver);
        assertThat(driver.last("ride").path("seats").path(second.id).asInt()).isEqualTo(2);

        first.send(Map.of("t", "move", "x", 10, "y", 0, "z", 10, "yaw", 0, "a", "idle", "pl", "shop:cafe"));
        ticks(1);
        JsonNode after = driver.last("ride");
        assertThat(after.path("riders").toString()).doesNotContain(first.id).contains(second.id);

        board(third, driver);
        JsonNode seats = driver.last("ride").path("seats");
        assertThat(seats.path(third.id).asInt()).as("비어 있는 가장 작은 좌석").isEqualTo(1);
        assertThat(seats.path(second.id).asInt()).isEqualTo(2);
    }

    @Test
    @DisplayName("F14 hello 위조: 남의 손님 표(rt) + resume:true → 새 손님 번호 (원래 주인은 그대로) · 동승 좌석도 못 가져감")
    void F14_남의_rt로_resume() {
        Member victim = new Member(10, 10, 1, null, Map.of("gk", UUID.randomUUID().toString()));
        String rt = victim.last("welcome").path("rt").stringValue();
        assertThat(rt).isNotBlank();
        String thiefKey = UUID.randomUUID().toString();

        Member thief = new Member(11, 10, 1, null, Map.of("gk", thiefKey, "rt", rt, "resume", true));
        assertThat(thief.id).as("다른 브라우저 열쇠(gk)로는 그 번호를 못 씀").isNotEqualTo(victim.id);
        assertThat(thief.last("welcome").path("ride").isNull()).isTrue();
        assertThat(victim.count("bye")).as("원래 주인은 안 쫓겨남").isZero();

        Member forged = new Member(12, 10, 1, null, Map.of("gk", thiefKey, "rt", "g.zzzz.1.abc", "resume", true));
        assertThat(forged.id).isNotEqualTo(victim.id).isNotEqualTo(thief.id);

        // 회원 동승자가 끊긴 사이, 다른 회원이 resume:true 로 들어와도 그 좌석은 안 받음 (번호는 로그인 회원 기준)
        Member driver = new Member(20, 20, 1);
        Member rider = new Member(21, 20, 1);
        driver.drive(20, 20, 100);
        ticks(1);
        board(rider, driver);
        island.disconnect(rider.sessionId);
        Member other = new Member(21, 20, 1, new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "x"), Map.of("resume", true));
        assertThat(other.id).isNotEqualTo(rider.id);
        assertThat(other.last("welcome").path("ride").isNull()).as("남의 좌석 없음").isTrue();
    }

    @Test
    @DisplayName("F14 hello 위조: vehicle=친구 차 → not-owner, 내 차는 없음 (동승 중 다시 붙어도 같음)")
    void F14_친구_차_hello() {
        Member owner = new Member(10, 10, 1);
        String friendsCar = UUID.randomUUID().toString(); // 친구 차 카드 — verify 가 이 회원 차가 아니라고 함 (mock: empty)
        Member me = new Member(12, 10, 1, new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "me"), Map.of("vehicle", friendsCar));
        assertThat(me.last("denied").path("reason").stringValue()).isEqualTo("not-owner");
        assertThat(me.last("welcome").path("vehicle").isNull()).isTrue();
        assertThat(owner.id).isNotEqualTo(me.id);
    }
}
