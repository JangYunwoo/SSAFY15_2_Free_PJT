package com.ssafy.seoulisland.island;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.nio.ByteBuffer;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.stream.Stream;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.web.socket.BinaryMessage;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;

import com.ssafy.seoulisland.drawnvehicle.DrawnVehicleService;
import com.ssafy.seoulisland.property.PropertyVisits;
import com.ssafy.seoulisland.storage.ObjectStorage;
import com.ssafy.seoulisland.storage.StorageProperties;

import tools.jackson.databind.json.JsonMapper;

/**
 * 섬 tick 일꾼 여럿 (docs/perf/EC2-이벤트부하-실험설계.md P2): 같은 섬 · 같은 움직임이면
 * 일꾼 1명과 4명이 받는 사람마다 <b>똑같은 메시지를 같은 순서로</b> 보낸다 (JSON · 바이너리 v2 · roster 모두).
 */
class IslandTickWorkersTest {

    final JsonMapper mapper = JsonMapper.builder().build();

    @SuppressWarnings("unchecked")
    Island island(int workers) {
        StorageProperties storage = mock(StorageProperties.class);
        ObjectProvider<IslandEntryGate> gates = mock(ObjectProvider.class);
        when(gates.orderedStream()).thenAnswer(i -> Stream.empty());
        ObjectProvider<IslandChatGate> chatGates = mock(ObjectProvider.class);
        when(chatGates.orderedStream()).thenAnswer(i -> Stream.empty());
        Island island = new Island(mapper, 200, mock(IslandVehicles.class), mock(ObjectStorage.class), storage,
                mock(ObjectProvider.class), mock(PropertyVisits.class), mock(DrawnVehicleService.class),
                mock(ObjectProvider.class), gates, chatGates, mock(FriendCheck.class));
        island.sendWith(new IslandInterestTest.Direct());
        island.interest(true, 80, 200, Duration.ofSeconds(1));
        island.seedPhases(42);
        island.tickWorkers(workers);
        return island;
    }

    /** 사람마다 받은 메시지 (글 · 바이너리는 base64) */
    Map<String, List<String>> run(int workers) throws Exception {
        Island island = island(workers);
        Map<String, List<String>> got = new HashMap<>();
        Map<String, String> names = new HashMap<>();
        List<String> sids = new ArrayList<>();
        for (int i = 0; i < 40; i++) {
            String sid = "s" + i;
            List<String> box = new CopyOnWriteArrayList<>();
            got.put(sid, box);
            sids.add(sid);
            WebSocketSession s = mock(WebSocketSession.class);
            when(s.getId()).thenReturn(sid);
            when(s.isOpen()).thenReturn(true);
            doAnswer(inv -> {
                Object m = inv.getArgument(0);
                if (m instanceof TextMessage t) {
                    box.add(t.getPayload());
                } else if (m instanceof BinaryMessage b) {
                    ByteBuffer buf = b.getPayload().duplicate();
                    byte[] a = new byte[buf.remaining()];
                    buf.get(a);
                    box.add("bin:" + Base64.getEncoder().encodeToString(a));
                }
                return null;
            }).when(s).sendMessage(any());
            island.connect(s);
            Map<String, Object> hello = new HashMap<>(Map.of("t", "hello", "name", "g" + i, "look", Map.of(), "x", x(i, 0), "z", z(i, 0)));
            if (i % 2 == 0) {
                hello.put("v", 2); // 절반은 바이너리
            }
            island.receive(sid, mapper.valueToTree(hello));
            String you = box.stream().filter(m -> m.contains("\"t\":\"welcome\"")).findFirst().map(m -> mapper.readTree(m).path("you").stringValue()).orElseThrow();
            names.put(you, "P" + i); // 섬마다 무작위인 공개 번호 → 같은 이름으로
        }
        got.values().forEach(List::clear); // 입장은 일꾼 수와 상관없음 — tick 이 보낸 것만 비교
        for (int t = 1; t <= 40; t++) {
            for (int i = 0; i < sids.size(); i++) {
                if ((i + t) % 3 != 0) { // 일부만 움직임 (안 움직인 사람은 안 보냄)
                    island.receive(sids.get(i), mapper.valueToTree(Map.of("t", "move", "x", x(i, t), "y", 0, "z", z(i, t),
                            "yaw", 0, "a", "walk", "pl", i == 7 && t > 20 ? "shop:cafe" : "world")));
                }
            }
            island.tick();
        }
        Map<String, List<String>> out = new HashMap<>();
        got.forEach((sid, box) -> out.put(sid, box.stream().map(m -> {
            for (Map.Entry<String, String> e : names.entrySet()) {
                m = m.replace(e.getKey(), e.getValue());
            }
            return normal(m);
        }).toList()));
        return out;
    }

    /**
     * 한 메시지 안 주민 순서는 근처 목록(IdentityHashMap)의 순서라 섬마다 다르다 (일꾼 수와 무관) → ps 를 id 순으로.
     * 바이너리도 같은 이유로 레코드 순서가 달라 길이로 비교한다.
     */
    String normal(String m) {
        if (m.startsWith("bin:")) {
            return "bin:" + Base64.getDecoder().decode(m.substring(4)).length;
        }
        tools.jackson.databind.JsonNode j = mapper.readTree(m);
        if (j.path("ps").isArray()) {
            List<String> ps = new ArrayList<>();
            j.path("ps").forEach(p -> ps.add(p.toString()));
            ps.sort(null);
            return j.path("t").stringValue() + ps;
        }
        return m;
    }

    /** 광장에 몰린 30명 + 중간 · 먼 거리 10명 (가까움 · 중간 · 멂 · roster 모두 나오게) */
    static double x(int i, int t) {
        return i < 30 ? Math.cos(i + t * 0.1) * 30 : 120 + i * 25 + t;
    }

    static double z(int i, int t) {
        return i < 30 ? Math.sin(i * 1.7 + t * 0.1) * 30 : (i % 2) * 90;
    }

    @Test
    @DisplayName("일꾼 1명과 4명이 받는 사람마다 같은 메시지를 같은 순서로 보낸다")
    void sameMessages() throws Exception {
        Map<String, List<String>> one = run(1);
        Map<String, List<String>> four = run(4);
        assertThat(one.values().stream().mapToInt(List::size).sum()).as("메시지가 실제로 오갔는지").isGreaterThan(500);
        assertThat(one.values()).anyMatch(l -> l.stream().anyMatch(m -> m.startsWith("roster[")));
        assertThat(one.values()).anyMatch(l -> l.stream().anyMatch(m -> m.startsWith("bin:")));
        for (String sid : one.keySet()) {
            assertThat(four.get(sid)).as(sid).containsExactlyElementsOf(one.get(sid));
        }
    }

    @Test
    @DisplayName("운영 중 일꾼 수 · 정원을 바꾸면 범위 안으로 맞추고 tick 기록을 비운다")
    void tune() {
        Island island = island(1);
        island.tick();
        Map<String, Object> s = island.tune(9, 300);
        assertThat(s.get("workers")).isEqualTo(Island.MAX_TICK_WORKERS);
        assertThat(s.get("maxPlayers")).isEqualTo(300);
        assertThat(s.get("ticks")).isEqualTo(0);
        assertThat(island.tune(0, null).get("workers")).isEqualTo(1);
        assertThat(island.maxPlayers()).isEqualTo(300);
    }
}
