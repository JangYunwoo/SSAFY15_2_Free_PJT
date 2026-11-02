package com.ssafy.seoulisland.island;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import java.util.stream.Stream;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;

import com.ssafy.seoulisland.drawnvehicle.DrawnVehicleService;
import com.ssafy.seoulisland.game.room.RoomDrain;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.property.PropertyVisits;
import com.ssafy.seoulisland.storage.ObjectStorage;
import com.ssafy.seoulisland.storage.StorageProperties;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 섬 소유권 · drain (14번 T5) + 다른 프로세스로 넘어옴 표시 (T6). 잠금 자체는 {@link IslandOwnershipTest}(Postgres),
 * 여기서는 잠금 결과(owner 메모리 값)에 섬이 어떻게 반응하는지 — 소켓 없이 Island 를 직접 만든다.
 */
class IslandOwnerHandoverTest {

    final JsonMapper mapper = JsonMapper.builder().build();
    /** 보낸 메시지 · 닫기 · 잠금 해제를 한 줄로 (순서 확인) */
    final List<String> events = new CopyOnWriteArrayList<>();
    Island island;
    IslandOwnership lock;
    final AtomicBoolean owner = new AtomicBoolean(true);
    final AtomicReference<Runnable> lost = new AtomicReference<>();
    int seq;

    final class Client {
        final String sid = "o" + (seq++);
        final List<JsonNode> got = new CopyOnWriteArrayList<>();
        CloseStatus closed;

        Client(Map<String, Object> extra) {
            PlayerPrincipal me = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "m" + seq);
            WebSocketSession s = mock(WebSocketSession.class);
            when(s.getId()).thenReturn(sid);
            when(s.isOpen()).thenReturn(true);
            when(s.getPrincipal()).thenReturn(UsernamePasswordAuthenticationToken.authenticated(me, null, List.of()));
            try {
                doAnswer(i -> {
                    if (i.getArgument(0) instanceof TextMessage t) {
                        JsonNode m = mapper.readTree(t.getPayload());
                        got.add(m);
                        events.add(sid + ":" + m.path("t").stringValue());
                    }
                    return null;
                }).when(s).sendMessage(any());
                doAnswer(i -> {
                    closed = i.getArgument(0);
                    events.add(sid + ":close");
                    return null;
                }).when(s).close(any(CloseStatus.class));
            } catch (Exception e) {
                throw new IllegalStateException(e);
            }
            island.connect(s);
            Map<String, Object> hello = new LinkedHashMap<>(Map.of("t", "hello", "look", Map.of(), "x", 10, "z", 10, "pl", "world"));
            hello.putAll(extra);
            send(hello);
        }

        void send(Map<String, Object> m) {
            island.receive(sid, mapper.valueToTree(m));
        }

        JsonNode last(String type) {
            return got.stream().filter(m -> type.equals(m.path("t").stringValue())).reduce((a, b) -> b).orElse(null);
        }
    }

    @BeforeEach
    @SuppressWarnings("unchecked")
    void setUp() {
        StorageProperties storage = mock(StorageProperties.class);
        ObjectProvider<IslandEntryGate> gates = mock(ObjectProvider.class);
        when(gates.orderedStream()).thenAnswer(i -> Stream.empty());
        ObjectProvider<IslandChatGate> chatGates = mock(ObjectProvider.class);
        when(chatGates.orderedStream()).thenAnswer(i -> Stream.empty());
        island = new Island(mapper, 50, mock(IslandVehicles.class), mock(ObjectStorage.class), storage,
                mock(ObjectProvider.class), mock(PropertyVisits.class), mock(DrawnVehicleService.class),
                mock(ObjectProvider.class), gates, chatGates, mock(FriendCheck.class));
        island.sendWith(new IslandInterestTest.Direct());
        island.timing(Duration.ofSeconds(45), Duration.ofSeconds(15), Duration.ofSeconds(20), Duration.ofMinutes(10), "t5-secret");
        lock = mock(IslandOwnership.class);
        when(lock.enabled()).thenReturn(true);
        when(lock.owner()).thenAnswer(i -> owner.get());
        doAnswer(i -> {
            owner.set(false);
            events.add("stepDown");
            return null;
        }).when(lock).stepDown();
        doAnswer(i -> {
            events.add("release");
            return null;
        }).when(lock).release();
        doAnswer(i -> {
            lost.set(i.getArgument(0));
            return null;
        }).when(lock).onLost(any());
        island.ownership(lock);
    }

    @Test
    @DisplayName("owner 가 아닌 섬에 hello → reconnect(1~2초) + 4002 not-owner, welcome 없음 · 들어온 사람 0")
    void owner_아님_hello() {
        owner.set(false);
        Client c = new Client(Map.of());
        JsonNode re = c.last("reconnect");
        assertThat(re).isNotNull();
        assertThat(re.path("in").asInt()).isBetween(1000, 2000);
        assertThat(c.last("welcome")).isNull();
        assertThat(c.closed.getCode()).isEqualTo(4002);
        assertThat(c.closed.getReason()).isEqualTo("not-owner");
        assertThat(island.joinedCount()).isZero();
    }

    @Test
    @DisplayName("drain → stepDown → 모두에게 reconnect(0~3초) → 그다음에야 잠금 해제. 그 뒤 hello 는 not-owner")
    void drain_순서() {
        Client a = new Client(Map.of()), b = new Client(Map.of());
        assertThat(island.joinedCount()).isEqualTo(2);
        events.clear();
        RoomDrain drain = new RoomDrain("blue", Duration.ofMinutes(10), Duration.ZERO);
        island.roomDrain(drain);
        island.handover(); // drain.begin() 은 같은 일을 다른 스레드로 (아래 테스트)
        assertThat(events).containsExactly("stepDown", a.sid + ":reconnect", b.sid + ":reconnect", "release");
        for (Client c : List.of(a, b)) {
            assertThat(c.last("reconnect").path("in").asInt()).isBetween(0, 3000);
        }
        Client late = new Client(Map.of());
        assertThat(late.last("welcome")).isNull();
        assertThat(late.closed.getCode()).isEqualTo(4002);
    }

    @Test
    @DisplayName("RoomDrain.begin() 이 섬 넘기기를 부른다 (잠금 켬)")
    void drain_시작이_넘기기를_부름() throws Exception {
        new Client(Map.of());
        RoomDrain drain = new RoomDrain("blue", Duration.ofMinutes(10), Duration.ZERO);
        island.roomDrain(drain);
        drain.begin();
        long until = System.currentTimeMillis() + 3_000;
        while (!events.contains("release") && System.currentTimeMillis() < until) {
            Thread.sleep(20);
        }
        assertThat(events).contains("release");
        assertThat(events.indexOf("release")).isGreaterThan(events.indexOf("o0:reconnect"));
    }

    @Test
    @DisplayName("app.island.owner-lock=false: drain 이 와도 섬은 그대로 (reconnect · 해제 없음), hello 도 늘 받음")
    void 꺼짐_그대로() throws Exception {
        when(lock.enabled()).thenReturn(false);
        Client a = new Client(Map.of());
        events.clear();
        RoomDrain drain = new RoomDrain("blue", Duration.ofMinutes(10), Duration.ZERO);
        island.roomDrain(drain);
        drain.begin();
        island.handover();
        Thread.sleep(100);
        assertThat(events).isEmpty();
        verify(lock, never()).stepDown();
        verify(lock, never()).release();
        assertThat(a.last("welcome")).isNotNull();
        assertThat(new Client(Map.of()).last("welcome")).isNotNull();
    }

    @Test
    @DisplayName("잠금을 잃으면(DB 커넥션 끊김) 들어와 있는 모두에게 reconnect(1~3초)")
    void 잠금_잃음() {
        Client a = new Client(Map.of());
        owner.set(false);
        lost.get().run();
        assertThat(a.last("reconnect").path("in").asInt()).isBetween(1000, 3000);
    }

    @Test
    @DisplayName("위조: 화면이 reconnect · drain · owner 메시지나 hello owner:true 를 보내도 소유권 · 남의 접속은 그대로")
    void 위조_메시지() {
        Client a = new Client(Map.of()), b = new Client(Map.of());
        events.clear();
        for (String t : List.of("reconnect", "drain", "owner", "handover", "release")) {
            a.send(Map.of("t", t, "in", 0, "owner", true));
        }
        assertThat(events).as("다른 사람에게 reconnect 없음 · 잠금 그대로").isEmpty();
        verify(lock, never()).stepDown();
        verify(lock, never()).release();
        assertThat(b.closed).isNull();

        owner.set(false);
        Client forged = new Client(Map.of("owner", true, "drain", false, "boot", "x", "resume", true));
        assertThat(forged.last("welcome")).as("owner 가 아니면 hello 의 어떤 칸으로도 못 들어옴").isNull();
        assertThat(forged.closed.getCode()).isEqualTo(4002);
    }

    @Test
    @DisplayName("T6: resume:true 인데 이 섬에 없던 사람 → welcome.restarted (boot 가 이 섬과 같으면 유예가 지난 것이라 아님)")
    void 다른_프로세스에서_넘어옴() {
        Client fresh = new Client(Map.of());
        assertThat(fresh.last("welcome").has("restarted")).as("처음 들어옴").isFalse();
        String boot = fresh.last("welcome").path("boot").stringValue();

        Client moved = new Client(Map.of("resume", true, "boot", "다른섬"));
        assertThat(moved.last("welcome").path("restarted").asBoolean()).isTrue();
        Client old = new Client(Map.of("resume", true)); // boot 를 안 보내는 옛 화면
        assertThat(old.last("welcome").path("restarted").asBoolean()).isTrue();
        Client expired = new Client(Map.of("resume", true, "boot", boot));
        assertThat(expired.last("welcome").has("restarted")).as("같은 섬에서 유예가 지남").isFalse();
    }
}
