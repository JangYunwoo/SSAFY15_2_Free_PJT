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
 * 소켓 없이 Island 를 직접 만든다 ({@link IslandRideFastTest} 와 같은 방식). T1 은 F1 · F2 · F6 · F7 · F8 · F9 · F13,
 * T4 는 F4 · F5 (이동 판정 observe · enforce) · F10 · F11 (순번 q) · F15.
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

    @Test
    void admin_map_teleport_requires_current_server_role_and_updates_broadcast() {
        var admins = mock(com.ssafy.seoulisland.admin.AdminGuard.class);
        island.teleportAdmins(admins);
        Member admin = new Member(0, 0, 1), watcher = new Member(1, 1, 1);
        when(admins.isActiveAdminPlayer(admin.me.playerId())).thenReturn(true);
        admin.send(Map.of("t", "move", "x", 2, "y", 0, "z", 2, "a", "idle", "pl", "world"));
        admin.send(Map.of("t", "admin.teleport", "requestId", "first", "x", 30, "y", 2.5, "z", -20));
        assertThat(admin.last("admin.teleport").path("ok").asBoolean()).isTrue();
        ticks(1);
        assertThat(watcher.stateOf(admin).path("x").asDouble()).isEqualTo(30);
        assertThat(watcher.stateOf(admin).path("y").asDouble()).isEqualTo(2.5);
        assertThat(watcher.count("admin.teleport")).isZero();
        when(admins.isActiveAdminPlayer(admin.me.playerId())).thenReturn(false);
        admin.send(Map.of("t", "admin.teleport", "requestId", "revoked", "x", 90, "y", 0, "z", -60));
        assertThat(admin.last("admin.teleport").path("reason").asText()).isEqualTo("forbidden");
        ticks(1);
        assertThat(watcher.stateOf(admin).path("x").asDouble()).isEqualTo(30);
    }

    @Test
    void admin_map_teleport_rejects_members_guests_and_invalid_destinations() {
        var admins = mock(com.ssafy.seoulisland.admin.AdminGuard.class);
        island.teleportAdmins(admins);
        Member user = new Member(0, 0, 1), guest = new Member(0, 0, 1, null);
        for (Member member : List.of(user, guest)) {
            member.send(Map.of("t", "admin.teleport", "requestId", "bad-role", "x", 80, "y", 0, "z", -50, "role", "ADMIN"));
            assertThat(member.last("admin.teleport").path("reason").asText()).isEqualTo("forbidden");
        }
        when(admins.isActiveAdminPlayer(user.me.playerId())).thenReturn(true);
        for (Object x : List.of(1001, "80")) {
            user.send(Map.of("t", "admin.teleport", "requestId", "bad-position", "x", x, "y", 0, "z", -50));
            assertThat(user.last("admin.teleport").path("reason").asText()).isEqualTo("invalid");
        }
        user.send(Map.of("t", "move", "x", 0, "y", 0, "z", 0, "a", "idle", "pl", "boat"));
        ticks(1);
        user.send(Map.of("t", "admin.teleport", "requestId", "boat", "x", 80, "y", 0, "z", -50));
        assertThat(user.last("admin.teleport").path("reason").asText()).isEqualTo("busy");
    }

    @Test
    void admin_water_teleport_requires_boat_mode_and_sets_authoritative_boat_presence() {
        var admins=mock(com.ssafy.seoulisland.admin.AdminGuard.class);
        island.teleportAdmins(admins);
        Member admin=new Member(0,0,1);
        when(admins.isActiveAdminPlayer(admin.me.playerId())).thenReturn(true);
        double[] p=AdminTeleportTerrainTest.openWater();
        Member watcher=new Member(p[0],p[1],1);
        admin.send(Map.of("t","admin.teleport","requestId","invalid-mode","x",p[0],"y",0,"z",p[1],"sea","true"));
        assertThat(admin.last("admin.teleport").path("reason").asText()).isEqualTo("invalid");
        admin.send(Map.of("t","admin.teleport","requestId","land-boat","x",30,"y",0,"z",-20,"sea",true));
        assertThat(admin.last("admin.teleport").path("reason").asText()).isEqualTo("terrain");
        admin.send(Map.of("t","admin.teleport","requestId","foot-water","x",p[0],"y",0,"z",p[1]));
        assertThat(admin.last("admin.teleport").path("reason").asText()).isEqualTo("terrain");
        admin.send(Map.of("t","admin.teleport","requestId","outside","x",999,"y",0,"z",0));
        assertThat(admin.last("admin.teleport").path("reason").asText()).isEqualTo("terrain");
        admin.send(Map.of("t","admin.teleport","requestId","boat-water","x",p[0],"y",99,"z",p[1],"sea",true));
        assertThat(admin.last("admin.teleport").path("ok").asBoolean()).isTrue();
        assertThat(admin.last("admin.teleport").path("sea").asBoolean()).isTrue();
        assertThat(admin.last("admin.teleport").path("y").asDouble()).isEqualTo(-.42);
        ticks(1);
        assertThat(watcher.stateOf(admin).path("pl").asText()).isEqualTo("boat");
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

    // ---------- 14번 T4: 위치 · 속도 판정 (F4 F5 F15) · 순번 (F10 F11) ----------

    /** 이동 판정 시계 (테스트가 손으로 돌림) */
    static final class Tock extends java.time.Clock {
        long ms = 1_000_000;

        @Override public java.time.ZoneId getZone() { return java.time.ZoneOffset.UTC; }
        @Override public java.time.Clock withZone(java.time.ZoneId zone) { return this; }
        @Override public java.time.Instant instant() { return java.time.Instant.ofEpochMilli(ms); }
        @Override public long millis() { return ms; }
    }

    final io.micrometer.core.instrument.simple.SimpleMeterRegistry meters = new io.micrometer.core.instrument.simple.SimpleMeterRegistry();
    final Tock clock = new Tock();

    void guarded(String mode) {
        island.realtimeMeters(new com.ssafy.seoulisland.ops.RealtimeMeters(meters));
        island.moveClock(clock);
        island.moveGuard(mode);
    }

    double counted(String name, String tag, String value) {
        var c = meters.find(name).tag(tag, value).counter();
        return c == null ? 0 : c.count();
    }

    double flags(String reason) {
        return counted("island.move.flag", "reason", reason);
    }

    double dropped(String reason) {
        return counted("island.move.dropped", "reason", reason);
    }

    static Map<String, Object> walk(double x, double z, Object q) {
        Map<String, Object> m = new LinkedHashMap<>(Map.of("t", "move", "x", x, "y", 0, "z", z, "yaw", 0, "a", "walk", "pl", "world", "car", "none"));
        m.put("car", null);
        if (q != null) {
            m.put("q", q);
        }
        return m;
    }

    /** 걷는 사람이 걸어서 x 까지 (ms 뒤, 순번 q) */
    void step(Member who, long ms, double x, double z, Object q) {
        clock.ms += ms;
        who.send(walk(x, z, q));
        ticks(1);
    }

    @Test
    @DisplayName("F4 observe(기본): 걷기 1초에 50m · 1 tick 에 300m → 받아들이고 island.move.flag{walk_speed} +1, pose.fix 없음")
    void F4_순간이동_observe() {
        guarded("observe");
        Member walker = new Member(10, 10, 4);
        Member watcher = new Member(11, 11, 1);
        step(walker, 100, 10, 10, 1); // hello 뒤 첫 move 는 재지 않음
        step(walker, 1000, 15, 10, 2); // 5m/s 정상
        assertThat(flags("walk_speed")).isZero();

        step(walker, 1000, 65, 10, 3);
        assertThat(flags("walk_speed")).isEqualTo(1);
        assertThat(watcher.stateOf(walker).path("x").asDouble()).as("observe 는 받아들임").isEqualTo(65);
        step(walker, 100, 365, 10, 4);
        assertThat(flags("walk_speed")).isEqualTo(2);
        assertThat(walker.count("pose.fix")).isZero();
        assertThat(dropped("walk_speed")).isZero();
    }

    @Test
    @DisplayName("F4 enforce: 걷기 1초에 50m → 버리고 그 사람에게만 pose.fix(서버 자리), 남들 화면은 그대로 · 이어서 정상 걸음은 받음")
    void F4_순간이동_enforce() {
        guarded("enforce");
        Member walker = new Member(10, 10, 4);
        Member watcher = new Member(11, 11, 1);
        step(walker, 100, 10, 10, 1);
        step(walker, 1000, 60, 10, 2);
        assertThat(dropped("walk_speed")).isEqualTo(1);
        assertThat(flags("walk_speed")).isZero();
        JsonNode fix = walker.last("pose.fix");
        assertThat(fix).isNotNull();
        assertThat(fix.path("x").asDouble()).isEqualTo(10);
        assertThat(fix.path("car").isNull()).isTrue();
        assertThat(watcher.count("pose.fix")).isZero();
        assertThat(watcher.stateOf(walker).path("x").asDouble()).isEqualTo(10);

        step(walker, 1000, 14, 10, 3); // 서버 자리에서 정상 걸음
        assertThat(watcher.stateOf(walker).path("x").asDouble()).isEqualTo(14);
        assertThat(dropped("walk_speed")).isEqualTo(1);
    }

    @Test
    @DisplayName("F4 정상 순간이동은 통과: pl 이 바뀐 move · warp{why:taxi} 뒤 한 번 · 모르는 why 는 무시 · 3초 안 두 번째 warp 는 warp_spam")
    void F4_정상_순간이동() {
        guarded("enforce");
        Member walker = new Member(10, 10, 4);
        Member watcher = new Member(11, 11, 1);
        step(walker, 100, 10, 10, 1);

        Map<String, Object> shop = walk(10, 10, 2);
        shop.put("pl", "shop:home");
        clock.ms += 100;
        walker.send(shop);
        ticks(1);
        step(walker, 100, 300, 300, 3); // 실내에서 나와 다른 곳 (장소가 바뀐 move)
        assertThat(dropped("walk_speed")).isZero();

        walker.send(Map.of("t", "warp", "why", "taxi"));
        step(walker, 100, 10, 10, 4); // 택시로 290m
        assertThat(dropped("walk_speed")).as("warp 뒤 한 번은 통과").isZero();
        assertThat(counted("island.move.warp", "why", "taxi")).isEqualTo(1);
        step(walker, 100, 300, 10, 5); // warp 는 한 번만
        assertThat(dropped("walk_speed")).isEqualTo(1);

        walker.send(Map.of("t", "warp", "why", "fly")); // 모르는 이유 → 무시
        step(walker, 100, 300, 10, 6);
        assertThat(dropped("walk_speed")).isEqualTo(2);

        clock.ms += 5000;
        walker.send(Map.of("t", "warp", "why", "subway"));
        walker.send(Map.of("t", "warp", "why", "subway")); // 3초 안 두 번째
        assertThat(dropped("warp_spam")).isEqualTo(1);
        assertThat(watcher.stateOf(walker).path("x").asDouble()).isEqualTo(10);
    }

    @Test
    @DisplayName("F4 warp 연타 observe: 두 번째는 island.move.flag{warp_spam}, 막지는 않음")
    void F4_warp_연타_observe() {
        guarded("observe");
        Member walker = new Member(10, 10, 4);
        walker.send(Map.of("t", "warp", "why", "respawn"));
        clock.ms += 1000;
        walker.send(Map.of("t", "warp", "why", "respawn"));
        assertThat(flags("warp_spam")).isEqualTo(1);
        clock.ms += 3000;
        walker.send(Map.of("t", "warp", "why", "respawn"));
        assertThat(flags("warp_spam")).isEqualTo(1);
    }

    @Test
    @DisplayName("F4 move-guard=off: 아무것도 재지 않음")
    void F4_off() {
        guarded("off");
        Member walker = new Member(10, 10, 4);
        step(walker, 100, 10, 10, 1);
        step(walker, 100, 500, 10, 2);
        assertThat(flags("walk_speed") + dropped("walk_speed")).isZero();
    }

    void driveQ(Member who, long ms, double x, double z, double cx, double cz, int ts, Object q) {
        clock.ms += ms;
        Map<String, Object> m = new LinkedHashMap<>(Map.of("t", "move", "x", x, "y", 0, "z", z, "yaw", 0, "a", "sit", "pl", "world", "ts", ts,
                "car", Map.of("x", cx, "z", cz, "h", 0, "d", true)));
        if (q != null) {
            m.put("q", q);
        }
        who.send(m);
        ticks(1);
    }

    @Test
    @DisplayName("F5 observe: 차 자리만 500m 밖 → car_far flag (받아들임)")
    void F5_차_순간이동_observe() {
        guarded("observe");
        Member driver = new Member(10, 10, 4);
        driveQ(driver, 100, 10, 10, 10, 10, 100, 1);
        driveQ(driver, 100, 12, 10, 12, 10, 200, 2);
        assertThat(flags("car_far") + flags("car_speed")).isZero();
        driveQ(driver, 100, 12, 10, 512, 10, 300, 3);
        assertThat(flags("car_far")).isEqualTo(1);
        driveQ(driver, 100, 600, 10, 600, 10, 400, 4); // 차째 0.1초에 88m
        assertThat(flags("car_speed")).isEqualTo(1);
    }

    @Test
    @DisplayName("F5 enforce: 차 자리만 500m 밖 · 차째 500m → 버림 + pose.fix(차 자리), 동승자 rc 에도 안 나감")
    void F5_차_순간이동_enforce() {
        guarded("enforce");
        Member driver = new Member(10, 10, 4);
        Member rider = new Member(12, 10, 1);
        driveQ(driver, 100, 10, 10, 10, 10, 100, 1);
        board(rider, driver);
        driveQ(driver, 100, 11, 10, 11, 10, 200, 2);
        int rcBefore = rider.rcJson().size();
        assertThat(rcBefore).as("정상 운전은 rc 로 바로").isPositive();

        driveQ(driver, 100, 11, 10, 511, 10, 300, 3);
        assertThat(dropped("car_far")).isEqualTo(1);
        assertThat(driver.last("pose.fix").path("car").path("x").asDouble()).isEqualTo(11);

        clock.ms += 300; // pose.fix 간격
        driveQ(driver, 100, 511, 10, 511, 10, 400, 4);
        assertThat(dropped("car_speed")).isEqualTo(1);
        assertThat(dropped("rc")).as("빠른 길도 직전 서버 차 자리에서 멂 → 안 보냄").isEqualTo(2);
        assertThat(rider.rcJson()).hasSize(rcBefore);
        assertThat(rider.stateOf(driver) == null || rider.stateOf(driver).path("car").path("x").asDouble() == 11).isTrue();

        driveQ(driver, 1000, 20, 10, 20, 10, 500, 5); // 서버 자리에서 정상 운전은 다시 rc
        assertThat(rider.rcJson()).hasSize(rcBefore + 1);
    }

    @Test
    @DisplayName("F10 재전송: 같은 q 두 번 → 두 번째 버림 (JSON · 바이너리 · 빠른 길 rc 모두), dropped{seq}")
    void F10_같은_순번() {
        guarded("observe");
        Member driver = new Member(10, 10, 4);
        Member rider = new Member(12, 10, 1);
        Member watcher = new Member(11, 11, 1);
        assertThat(driver.last("welcome").path("v").asInt()).isEqualTo(4);
        driveQ(driver, 100, 10, 10, 10, 10, 100, 7);
        board(rider, driver);
        driveQ(driver, 100, 14, 10, 14, 10, 200, 8);
        int rc = rider.rcJson().size();
        driveQ(driver, 100, 18, 10, 18, 10, 300, 8); // 같은 q
        assertThat(watcher.stateOf(driver).path("car").path("x").asDouble()).isEqualTo(14);
        assertThat(rider.rcJson()).as("빠른 길도 같은 q 는 다시 안 보냄").hasSize(rc);

        clock.ms += 100;
        island.receiveBinary(driver.sessionId, ByteBuffer.wrap(IslandWire.move(30, 0, 10, 0, "sit", new double[] {30, 10, 0}, true, 400, 8)));
        ticks(1);
        assertThat(watcher.stateOf(driver).path("car").path("x").asDouble()).as("바이너리 같은 q").isEqualTo(14);
        assertThat(dropped("seq")).isGreaterThanOrEqualTo(4);

        clock.ms += 100;
        island.receiveBinary(driver.sessionId, ByteBuffer.wrap(IslandWire.move(16, 0, 10, 0, "sit", new double[] {16, 10, 0}, true, 500, 9)));
        ticks(1);
        assertThat(watcher.stateOf(driver).path("car").path("x").asDouble()).isEqualTo(16);
    }

    @Test
    @DisplayName("F11 순서 뒤집기: q=10 다음 q=9 → 9 버림 (tick 사이 · 같은 tick 의 움직임 줄), 65535 → 1 감김은 통과")
    void F11_순서_역전() {
        Member walker = new Member(10, 10, 4);
        Member watcher = new Member(11, 11, 1);
        walker.send(walk(12, 10, 10));
        ticks(1);
        walker.send(walk(11, 10, 9));
        ticks(1);
        assertThat(watcher.stateOf(walker).path("x").asDouble()).isEqualTo(12);

        walker.send(walk(13, 10, 12)); // 같은 tick 안에 늦게 온 11: 줄에 있는 12 를 덮지 않음
        walker.send(walk(5, 10, 11));
        ticks(1);
        assertThat(watcher.stateOf(walker).path("x").asDouble()).isEqualTo(13);

        for (int q : new int[] {30000, 60000, 65535}) { // 한 번에 반 바퀴(32768) 넘게 뛰면 "앞" 으로 봄 → 차례로
            walker.send(walk(14, 10, q));
            ticks(1);
        }
        walker.send(walk(15, 10, 1));
        ticks(1);
        assertThat(watcher.stateOf(walker).path("x").asDouble()).as("감김").isEqualTo(15);
    }

    @Test
    @DisplayName("F11 v3 클라이언트(순번 없음)는 예전처럼 · v4 와 한 섬에 섞여도 됨 · 다시 붙으면(resume) 순번 처음부터")
    void F11_옛_클라이언트와_resume() {
        Member old = new Member(10, 10, 3);
        Member neu = new Member(20, 10, 4);
        Member watcher = new Member(11, 11, 1);
        assertThat(old.last("welcome").path("v").asInt()).isEqualTo(3);
        island.receiveBinary(old.sessionId, ByteBuffer.wrap(IslandWire.move(12, 0, 10, 0, "walk", null, false, 100)));
        ticks(1);
        island.receiveBinary(old.sessionId, ByteBuffer.wrap(IslandWire.move(11, 0, 10, 0, "walk", null, false, 50)));
        ticks(1);
        assertThat(watcher.stateOf(old).path("x").asDouble()).as("순번 없음 → 늦게 온 것도 받음 (예전 동작)").isEqualTo(11);
        neu.send(walk(21, 10, 500));
        ticks(1);
        assertThat(watcher.stateOf(neu).path("x").asDouble()).isEqualTo(21);

        // 같은 회원이 resume 으로 다시 붙음 → 새 접속은 q=1 부터
        Member again = new Member(21, 10, 4, neu.me, Map.of("resume", true));
        again.send(walk(22, 10, 1));
        ticks(1);
        assertThat(watcher.stateOf(neu).path("x").asDouble()).isEqualTo(22);
    }

    @Test
    @DisplayName("F15 범위 밖 숫자: q 음수 · 65536 넘음 · 문자 → 순번 없음으로(예전처럼), x NaN 무시 · 1e9 는 ±1000 으로 자름 (observe 는 flag)")
    void F15_범위_밖() {
        guarded("observe");
        Member walker = new Member(10, 10, 4);
        Member watcher = new Member(11, 11, 1);
        step(walker, 100, 12, 10, 5);
        step(walker, 100, 13, 10, -1);
        step(walker, 100, 14, 10, 70000);
        step(walker, 100, 15, 10, "6");
        assertThat(watcher.stateOf(walker).path("x").asDouble()).isEqualTo(15);
        step(walker, 100, 16, 10, 6); // 앞의 틀린 q 들은 순번을 안 바꿈
        assertThat(watcher.stateOf(walker).path("x").asDouble()).isEqualTo(16);

        Map<String, Object> nan = walk(0, 10, 7);
        nan.put("x", "NaN");
        clock.ms += 100;
        walker.send(nan);
        ticks(1);
        assertThat(watcher.stateOf(walker).path("x").asDouble()).isEqualTo(16);
        step(walker, 100, 1e9, 10, 8);
        assertThat(watcher.stateOf(walker).path("x").asDouble()).isEqualTo(1000);
        assertThat(flags("walk_speed")).isEqualTo(1);
    }

    @Test
    void fish_showcase_reaches_nearby_players_only_and_rejects_spam_and_absent_owner() {
        Member owner = new Member(0, 0, 1), nearby = new Member(3, 0, 1), far = new Member(100, 0, 1);
        var fish = Map.<String,Object>of("speciesCode", "MINNOW", "name", "피라미", "lengthCm", 42);
        island.showFish(owner.me.playerId(), fish);
        assertThat(nearby.last("fish-showcase").path("fish").path("lengthCm").asInt()).isEqualTo(42);
        assertThat(nearby.last("fish-showcase").path("id").asText()).isEqualTo(owner.id);
        assertThat(owner.last("fish-showcase")).isNull(); assertThat(far.last("fish-showcase")).isNull();
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> island.showFish(owner.me.playerId(), fish))
            .isInstanceOf(com.ssafy.seoulisland.mvp.ApiProblem.class).hasFieldOrPropertyWithValue("code", "FISH_SHOW_BUSY");
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> island.showFish(UUID.randomUUID(), fish))
            .isInstanceOf(com.ssafy.seoulisland.mvp.ApiProblem.class).hasFieldOrPropertyWithValue("code", "FISH_SHOW_LOCATION");
    }

}
