package com.ssafy.seoulisland.island;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;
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
 * 같은 차 빠른 길 (실시간 동기화 S2, docs/designs/realtime-sync.md A2): 운전자 move 가 오면 tick 을 기다리지 않고
 * 동승자에게만 운전자 차 자세(rc)를 바로 보낸다. 소켓 없이 Island 를 직접 만든다 ({@link IslandProtoV2Test} 와 같은 방식).
 */
class IslandRideFastTest {

    final JsonMapper mapper = JsonMapper.builder().build();
    Island island;
    FriendCheck friends;
    int seq;

    /** 섬에 들어온 회원 하나 (같이 타기는 회원끼리만) */
    final class Member {
        final String sessionId = "s" + (seq++);
        final List<JsonNode> got = new CopyOnWriteArrayList<>();
        final List<byte[]> frames = new CopyOnWriteArrayList<>();
        String id;
        int sid;

        Member(double x, double z, int v) throws Exception {
            WebSocketSession s = mock(WebSocketSession.class);
            when(s.getId()).thenReturn(sessionId);
            when(s.isOpen()).thenReturn(true);
            PlayerPrincipal me = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "m" + sessionId);
            when(s.getPrincipal()).thenReturn(UsernamePasswordAuthenticationToken.authenticated(me, null, List.of()));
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
            island.connect(s);
            Map<String, Object> hello = new LinkedHashMap<>(Map.of("t", "hello", "look", Map.of(), "x", x, "z", z, "pl", "world"));
            if (v > 1) {
                hello.put("v", v);
            }
            island.receive(sessionId, mapper.valueToTree(hello));
            JsonNode welcome = got.stream().filter(m -> "welcome".equals(m.path("t").stringValue())).findFirst().orElseThrow();
            id = welcome.path("you").stringValue();
        }

        void send(Map<String, Object> m) {
            island.receive(sessionId, mapper.valueToTree(m));
        }

        /** 운전 중 JSON move (장소 world · 차 d:true) */
        void driveJson(double cx, double cz, double h, int ts) {
            send(Map.of("t", "move", "x", cx, "y", 0, "z", cz, "yaw", 0, "a", "sit", "pl", "world", "ts", ts,
                    "car", Map.of("x", cx, "z", cz, "h", h, "d", true)));
        }

        void driveBinary(double cx, double cz, double h, int ts) {
            island.receiveBinary(sessionId, ByteBuffer.wrap(IslandWire.move(cx, 0, cz, 0, "sit", new double[] {cx, cz, h}, true, ts)));
        }

        List<IslandWire.RideCar> rcBinary() {
            return frames.stream().map(IslandWire::readRideCar).filter(java.util.Objects::nonNull).toList();
        }

        List<JsonNode> rcJson() {
            return got.stream().filter(m -> "rc".equals(m.path("t").stringValue())).toList();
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
        friends = mock(FriendCheck.class);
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

    /** rider 가 driver 차에 탐 (요청 → 수락) */
    void board(Member rider, Member driver) {
        rider.send(Map.of("t", "ride.ask", "to", driver.id));
        JsonNode req = driver.last("ride.req");
        assertThat(req).as("운전자에게 요청").isNotNull();
        driver.send(Map.of("t", "ride.answer", "req", req.path("req").stringValue(), "ok", true));
        assertThat(driver.last("ride").path("riders").toString()).contains(rider.id);
    }

    @Test
    @DisplayName("boarding publishes the rider attachment even when rider already matches the car position")
    void boardingAtSamePositionPublishesAttachment() throws Exception {
        Member driver = new Member(10, 10, 1);
        Member rider = new Member(10, 10, 1);
        Member watcher = new Member(12, 10, 1);
        driver.driveJson(10, 10, 0, 100);
        ticks(1);
        watcher.got.clear();

        board(rider, driver);
        ticks(1);

        boolean attached = watcher.got.stream()
                .filter(m -> "state".equals(m.path("t").stringValue()))
                .flatMap(m -> m.path("ps").valueStream())
                .anyMatch(p -> rider.id.equals(p.path("id").stringValue())
                        && driver.id.equals(p.path("on").stringValue()));
        assertThat(attached).isTrue();
    }

    @Test
    @DisplayName("운전자 move → 동승자에게 tick 없이 바로 rc (v3 는 바이너리 · v1 은 JSON), 다른 주민은 안 받음, 내리면 끝")
    void 동승자_빠른_길() throws Exception {
        Member driver = new Member(10, 10, 3);
        Member rider = new Member(12, 10, 3);
        Member old = new Member(11, 11, 1);
        Member walker = new Member(13, 10, 3);
        driver.driveJson(10, 10, 0, 100);
        ticks(1);
        board(rider, driver);
        board(old, driver);
        int driverSid = rider.got.stream().filter(m -> "welcome".equals(m.path("t").stringValue())).findFirst().orElseThrow()
                .path("players").valueStream().filter(p -> driver.id.equals(p.path("id").stringValue())).findFirst().orElseThrow()
                .path("s").asInt();

        rider.frames.clear();
        walker.frames.clear();
        driver.driveBinary(20, 30, 1.0, 4242); // tick 없이

        List<IslandWire.RideCar> rc = rider.rcBinary();
        assertThat(rc).as("동승자(v3)는 바로 바이너리 rc").hasSize(1);
        assertThat(rc.get(0).sid()).isEqualTo(driverSid);
        assertThat(rc.get(0).ts()).isEqualTo(4242);
        assertThat(rc.get(0).x()).isCloseTo(20, within(0.02));
        assertThat(rc.get(0).z()).isCloseTo(30, within(0.02));
        assertThat(rc.get(0).h()).isCloseTo(1.0, within(0.03));
        List<JsonNode> json = old.rcJson();
        assertThat(json).as("동승자(v1)는 JSON rc").hasSize(1);
        assertThat(json.get(0).path("id").stringValue()).isEqualTo(driver.id);
        assertThat(json.get(0).path("ts").asInt()).isEqualTo(4242);
        assertThat(json.get(0).path("x").asDouble()).isCloseTo(20, within(0.02));
        assertThat(walker.rcBinary()).as("탄 사람이 아니면 rc 없음").isEmpty();
        assertThat(walker.rcJson()).isEmpty();
        assertThat(driver.rcBinary()).as("운전자 자신도 안 받음").isEmpty();

        driver.driveJson(21, 31, 1.1, 4342); // JSON move 도 빠른 길
        assertThat(rider.rcBinary()).hasSize(2);
        assertThat(rider.rcBinary().get(1).ts()).isEqualTo(4342);

        // 다른 주민에게는 여전히 tick 으로 (서버 자리도 tick 이 반영)
        ticks(1);
        assertThat(walker.frames).as("걷는 주민은 tick 의 state 로").isNotEmpty();

        // 내리면 더는 안 받음 (남은 동승자는 계속)
        rider.send(Map.of("t", "ride.leave"));
        int before = rider.rcBinary().size();
        int oldBefore = old.rcJson().size();
        driver.driveBinary(22, 32, 1.2, 4442);
        assertThat(rider.rcBinary()).as("내린 뒤엔 rc 없음").hasSize(before);
        assertThat(old.rcJson()).as("아직 탄 사람은 계속").hasSize(oldBefore + 1);

        // 운전자가 모두 내려 주면 아무에게도
        driver.send(Map.of("t", "ride.leave"));
        driver.driveBinary(23, 33, 1.3, 4542);
        assertThat(old.rcJson()).hasSize(oldBefore + 1);
    }

    @Test
    @DisplayName("rc 프레임: 10B 왕복")
    void rc_프레임() {
        byte[] f = IslandWire.rideCar(513, 65535, -123.45, 67.89, -2.0);
        assertThat(f).hasSize(IslandWire.RIDE_CAR_BYTES);
        assertThat(f[0]).isEqualTo((byte) IslandWire.KIND_RIDE_CAR);
        IslandWire.RideCar rc = IslandWire.readRideCar(f);
        assertThat(rc.sid()).isEqualTo(513);
        assertThat(rc.ts()).isEqualTo(65535);
        assertThat(rc.x()).isCloseTo(-123.45, within(0.011));
        assertThat(rc.z()).isCloseTo(67.89, within(0.011));
        assertThat(rc.h()).isCloseTo(-2.0, within(0.013));
        assertThat(IslandWire.readRideCar(new byte[] {3, 0})).isNull();
    }
}
