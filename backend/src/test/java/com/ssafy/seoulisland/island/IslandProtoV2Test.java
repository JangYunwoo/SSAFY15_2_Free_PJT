package com.ssafy.seoulisland.island;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.nio.ByteBuffer;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.stream.Stream;

import org.junit.jupiter.api.BeforeEach;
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

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 바이너리 v2 를 섬에 붙인 것 (S6, 설계 B-2 · B-3 · B-6): v1 · v2 가 한 섬에서 서로 보임 · 바뀐 칸만 · 장소는 pl 사건 ·
 * 느린 접속 다시 맞추기 · 기능 플래그를 끄면 JSON 만. 소켓 없이 Island 를 직접 만든다 ({@link IslandInterestTest} 와 같은 방식).
 */
class IslandProtoV2Test {

    final JsonMapper mapper = JsonMapper.builder().build();
    Island island;
    int seq;

    /** 섬에 들어온 손님 하나. v2 면 받은 바이너리를 클라이언트처럼 읽어 둔다 */
    final class Guest {
        final String sessionId = "s" + (seq++);
        final List<JsonNode> got = new CopyOnWriteArrayList<>();
        final List<byte[]> frames = new CopyOnWriteArrayList<>();
        /** 받은 state 를 주민 id 별로 (v1 은 JSON 그대로, v2 는 읽은 값) */
        final Map<String, List<Map<String, Object>>> seen = new HashMap<>();
        final Map<Integer, IslandWire.Pose> table = new HashMap<>();
        final Map<Integer, String> idOf = new HashMap<>();
        final Map<String, String> placeOf = new HashMap<>();
        final boolean v2;
        final int v;
        JsonNode welcome;
        String id;
        int binarySends;

        Guest(double x, double z, boolean v2) throws Exception {
            this(x, z, v2 ? 2 : 1);
        }

        /** v: 1 (JSON) · 2 (바이너리) · 3 (바이너리 + 보낸 시각 ts) */
        Guest(double x, double z, int v) throws Exception {
            this(x, z, v, Map.of());
        }

        /** hello 에 더 넣을 값 (예: stateMs) */
        Guest(double x, double z, int v, Map<String, Object> extraHello) throws Exception {
            this.v = v;
            this.v2 = v >= 2;
            WebSocketSession s = mock(WebSocketSession.class);
            when(s.getId()).thenReturn(sessionId);
            when(s.isOpen()).thenReturn(true);
            doAnswer(i -> {
                Object m = i.getArgument(0);
                if (m instanceof TextMessage t) {
                    text(mapper.readTree(t.getPayload()));
                } else if (m instanceof BinaryMessage b) {
                    ByteBuffer buf = b.getPayload();
                    byte[] bytes = new byte[buf.remaining()];
                    buf.get(bytes);
                    frames.add(bytes);
                    for (IslandWire.Decoded d : IslandWire.decode(bytes, table)) {
                        String who = idOf.get(d.sid());
                        if (who != null) {
                            Map<String, Object> p = d.pose().view();
                            p.put("pl", placeOf.get(who));
                            p.put("flags", d.flags());
                            if (d.ts() >= 0) {
                                p.put("ts", d.ts());
                            }
                            seen.computeIfAbsent(who, k -> new ArrayList<>()).add(p);
                        }
                    }
                }
                return null;
            }).when(s).sendMessage(any());
            island.connect(s);
            Map<String, Object> hello = new LinkedHashMap<>(Map.of("t", "hello", "name", "g" + sessionId, "look", Map.of(), "x", x, "z", z));
            if (v2) {
                hello.put("v", v);
            }
            hello.putAll(extraHello);
            island.receive(sessionId, mapper.valueToTree(hello));
            welcome = got.stream().filter(m -> "welcome".equals(m.path("t").stringValue())).findFirst().orElseThrow();
            id = welcome.path("you").stringValue();
        }

        private void text(JsonNode m) {
            got.add(m);
            String t = m.path("t").stringValue();
            if ("welcome".equals(t)) {
                for (JsonNode p : m.path("players")) {
                    learn(p);
                }
            } else if ("join".equals(t)) {
                learn(m.path("p"));
            } else if ("pl".equals(t)) {
                for (JsonNode p : m.path("ps")) {
                    placeOf.put(p.path("id").stringValue(), p.path("pl").stringValue());
                }
            } else if ("state".equals(t)) {
                for (JsonNode p : m.path("ps")) {
                    seen.computeIfAbsent(p.path("id").stringValue(), k -> new ArrayList<>()).add(mapper.convertValue(p, Map.class));
                }
            }
        }

        private void learn(JsonNode p) {
            idOf.put(p.path("s").asInt(), p.path("id").stringValue());
            placeOf.put(p.path("id").stringValue(), p.path("pl").stringValue());
        }

        void moveJson(double x, double z, String place) {
            island.receive(sessionId, mapper.valueToTree(Map.of("t", "move", "x", x, "y", 0, "z", z, "yaw", 0.5, "a", "walk", "pl", place)));
        }

        void moveBinary(double x, double y, double z, double yaw) {
            binarySends++;
            island.receiveBinary(sessionId, ByteBuffer.wrap(IslandWire.move(x, y, z, yaw, "run", null, false)));
        }

        /** v3: 보낸 시각을 붙인 바이너리 move (차 car = {x, z, h} 또는 null) */
        void moveBinaryTs(double x, double z, double[] car, int ts) {
            binarySends++;
            island.receiveBinary(sessionId, ByteBuffer.wrap(IslandWire.move(x, 0, z, 0, "sit", car, car != null, ts)));
        }

        void moveJsonTs(double x, double z, int ts) {
            island.receive(sessionId, mapper.valueToTree(Map.of("t", "move", "x", x, "y", 0, "z", z, "yaw", 0.5, "a", "walk", "pl", "world", "ts", ts)));
        }

        List<Map<String, Object>> statesOf(Guest o) {
            return seen.getOrDefault(o.id, List.of());
        }

        Map<String, Object> lastOf(Guest o) {
            List<Map<String, Object>> l = statesOf(o);
            return l.isEmpty() ? null : l.get(l.size() - 1);
        }

        List<JsonNode> jsonStates() {
            return got.stream().filter(m -> "state".equals(m.path("t").stringValue())).toList();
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
        island = new Island(mapper, 50, mock(IslandVehicles.class), mock(ObjectStorage.class), storage,
                mock(ObjectProvider.class), mock(PropertyVisits.class), mock(DrawnVehicleService.class),
                mock(ObjectProvider.class), gates, chatGates, mock(FriendCheck.class));
        island.sendWith(new IslandInterestTest.Direct());
        island.interest(true, 80, 200, Duration.ofSeconds(5));
    }

    void ticks(int n) {
        for (int i = 0; i < n; i++) {
            island.tick();
        }
    }

    @Test
    @DisplayName("움직임 줄(S17): move 는 잠금 없이 줄에 들어가 다음 tick 에 마지막 자세만 반영 · 여러 스레드가 동시에 보내도 깨지지 않음")
    void 움직임_줄() throws Exception {
        island.singleWriter(true);
        Guest old = new Guest(0, 0, false);
        Guest neo = new Guest(10, 0, true);
        ticks(1);
        int before = old.statesOf(neo).size();
        neo.moveBinary(11, 0, 1, 0.1);
        neo.moveBinary(12, 0, 2, 0.2);
        neo.moveBinary(13, 0, 3, 0.3);
        old.moveJson(1, 1, "world");
        assertThat(old.statesOf(neo)).as("tick 전에는 아무것도 안 바뀜").hasSize(before);
        ticks(1);
        Map<String, Object> last = old.lastOf(neo);
        assertThat(((Number) last.get("x")).doubleValue()).as("마지막 자세만").isEqualTo(13.0);
        assertThat(((Number) last.get("z")).doubleValue()).isEqualTo(3.0);
        assertThat(neo.lastOf(old)).as("JSON move 도 다음 tick 에").isNotNull();

        // 소켓 스레드 8개가 move 를 쏟아붓는 동안 tick 이 돌아도 예외 없이, 끝나고 한 번 더 tick 하면 각자 마지막 자세
        var pool = java.util.concurrent.Executors.newFixedThreadPool(8);
        var errors = new java.util.concurrent.atomic.AtomicInteger();
        for (int t = 0; t < 8; t++) {
            int k = t;
            pool.submit(() -> {
                try {
                    for (int i = 0; i <= 500; i++) {
                        if (k % 2 == 0) neo.moveBinary(20 + i * 0.02, 0, 0, 0);
                        else old.moveJson(30 + i * 0.01, 0, "world");
                    }
                } catch (RuntimeException e) {
                    errors.incrementAndGet();
                }
            });
        }
        for (int i = 0; i < 50; i++) ticks(1);
        pool.shutdown();
        assertThat(pool.awaitTermination(10, java.util.concurrent.TimeUnit.SECONDS)).isTrue();
        ticks(1);
        assertThat(errors.get()).isZero();
        assertThat(((Number) old.lastOf(neo).get("x")).doubleValue()).isEqualTo(30.0);
        assertThat(((Number) neo.lastOf(old).get("x")).doubleValue()).isEqualTo(35.0);
    }

    @Test
    @DisplayName("움직임 줄: 장소가 바뀐 JSON move 뒤 같은 tick 에 바이너리 move 가 와도 장소를 잃지 않음 (수상택시에서 내렸는데 배를 탄 채 걸어 다니던 것)")
    void 움직임_줄_장소_안_잃음() throws Exception {
        island.singleWriter(true);
        Guest old = new Guest(0, 0, false);
        Guest other = new Guest(5, 0, true);
        Guest neo = new Guest(10, 0, true);
        neo.moveJson(10, 0, "boat");
        ticks(1);
        assertThat(old.lastOf(neo).get("pl")).isEqualTo("boat");
        assertThat(other.placeOf.get(neo.id)).isEqualTo("boat");

        neo.moveJson(11, 0, "world");      // 선착장에서 내림 (장소가 바뀐 한 번은 JSON)
        neo.moveBinary(12, 0, 1, 0.2);     // 같은 tick 안에 이어서 걸음 (바이너리에는 장소 칸이 없음)
        neo.moveBinary(13, 0, 2, 0.3);
        ticks(1);
        assertThat(old.lastOf(neo).get("pl")).as("v1 이 받는 장소").isEqualTo("world");
        assertThat(((Number) old.lastOf(neo).get("x")).doubleValue()).as("자세는 마지막 바이너리").isEqualTo(13.0);
        assertThat(other.placeOf.get(neo.id)).as("v2 가 받는 장소 사건").isEqualTo("world");
        assertThat(((Number) other.lastOf(neo).get("x")).doubleValue()).isCloseTo(13.0, within(0.011));
    }

    @Test
    @DisplayName("v1 과 v2 가 한 섬에서 서로 보인다: v2 의 바이너리 move 를 v1 이 JSON 으로, v1 의 JSON move 를 v2 가 바이너리로")
    void 섞인_섬() throws Exception {
        Guest old = new Guest(0, 0, false);
        Guest neo = new Guest(10, 0, true);
        assertThat(neo.welcome.path("v").asInt()).isEqualTo(2);
        assertThat(old.welcome.has("v")).as("v1 에게는 v 가 없음").isFalse();
        assertThat(neo.idOf).containsValue(old.id);
        assertThat(old.got).anyMatch(m -> "join".equals(m.path("t").stringValue()) && m.path("p").path("s").asInt() > 0);
        ticks(1);

        neo.moveBinary(12.345, 1.5, -3.21, 1.0);
        old.moveJson(1.5, 2.5, "world");
        ticks(1);

        Map<String, Object> neoSeenByOld = old.lastOf(neo);
        assertThat((double) neoSeenByOld.get("x")).isCloseTo(12.345, within(0.011));
        assertThat((double) neoSeenByOld.get("z")).isCloseTo(-3.21, within(0.011));
        assertThat(neoSeenByOld.get("a")).isEqualTo("run");
        assertThat(old.frames).as("v1 은 바이너리를 안 받음").isEmpty();

        Map<String, Object> oldSeenByNeo = neo.lastOf(old);
        assertThat((double) oldSeenByNeo.get("x")).isCloseTo(1.5, within(0.011));
        assertThat((double) oldSeenByNeo.get("z")).isCloseTo(2.5, within(0.011));
        assertThat(oldSeenByNeo.get("a")).isEqualTo("walk");
        assertThat(oldSeenByNeo.get("pl")).isEqualTo("world");
        assertThat(neo.jsonStates()).as("v2 는 JSON state 를 안 받음").isEmpty();
        assertThat(neo.frames).isNotEmpty();
    }

    @Test
    @DisplayName("바뀐 칸만: 같은 방향으로 걸으면 x·z 만 (8B), 장소가 바뀌면 pl 사건이 먼저")
    void 바뀐_칸만() throws Exception {
        Guest me = new Guest(0, 0, true);
        Guest walker = new Guest(10, 0, false);
        ticks(1);
        walker.moveJson(10.5, 0, "world");
        ticks(1);
        int full = me.frames.get(me.frames.size() - 1).length;
        walker.moveJson(11, 0, "world");
        ticks(1);
        byte[] last = me.frames.get(me.frames.size() - 1);
        assertThat(last.length).as("1 + 번호 2 + 표시 1 + x·z 4").isEqualTo(8).isLessThan(full);
        assertThat((double) me.lastOf(walker).get("x")).isCloseTo(11, within(0.011));

        walker.moveJson(11, 0, "shop:cafe");
        int before = me.got.size();
        ticks(1);
        List<JsonNode> after = me.got.subList(before, me.got.size());
        assertThat(after).anyMatch(m -> "pl".equals(m.path("t").stringValue())
                && "shop:cafe".equals(m.path("ps").get(0).path("pl").stringValue()));
        assertThat(me.lastOf(walker).get("pl")).isEqualTo("shop:cafe");
        assertThat(((int) me.lastOf(walker).get("flags")) & IslandWire.F_PLACE).isNotZero();
    }

    @Test
    @DisplayName("중간 거리는 F_MID, 가만히 있으면 아무것도 안 보냄")
    void 중간_거리() throws Exception {
        Guest me = new Guest(0, 0, true);
        Guest mid = new Guest(150, 0, false);
        ticks(1);
        for (int i = 1; i <= 10; i++) {
            mid.moveJson(150 + i * 0.2, 0, "world");
            ticks(1);
        }
        ticks(5); // 마지막 움직임이 다음 차례에 나감
        List<Map<String, Object>> got = me.statesOf(mid);
        assertThat(got).hasSizeBetween(2, 3).allMatch(p -> (((int) p.get("flags")) & IslandWire.F_MID) != 0);
        assertThat((double) got.get(got.size() - 1).get("x")).isCloseTo(152, within(0.011));
        int frames = me.frames.size();
        ticks(10);
        assertThat(me.frames).hasSize(frames);
    }

    @Test
    @DisplayName("AOI 전송 기록은 두 map을 재사용하고 범위를 벗어난 주민을 다음 tick에 남기지 않음")
    void aoi_전송_map_재사용() throws Exception {
        Guest me = new Guest(0, 0, true);
        Guest near = new Guest(10, 0, false);
        Resident resident = residentOf(me);
        Map<Resident, Long> first = resident.aoiSent;
        Map<Resident, Long> second = resident.aoiNext;

        ticks(1);
        assertThat(resident.aoiSent).isSameAs(second).containsKey(residentOf(near));
        assertThat(resident.aoiNext).isSameAs(first);

        near.moveJson(500, 0, "world");
        ticks(1);
        assertThat(resident.aoiSent).isSameAs(first).doesNotContainKey(residentOf(near));
        assertThat(resident.aoiNext).isSameAs(second);

        ticks(1);
        assertThat(resident.aoiSent).isSameAs(second).doesNotContainKey(residentOf(near));
        assertThat(resident.aoiNext).isSameAs(first);
    }

    @Test
    @DisplayName("v2 가 아닌 접속의 바이너리 move · 모양이 틀린 바이너리는 무시")
    void 바이너리_무시() throws Exception {
        Guest old = new Guest(0, 0, false);
        Guest watcher = new Guest(5, 0, false);
        ticks(1);
        island.receiveBinary(old.sessionId, ByteBuffer.wrap(IslandWire.move(40, 0, 40, 0, "walk", null, false)));
        Guest neo = new Guest(10, 0, true);
        ticks(1);
        island.receiveBinary(neo.sessionId, ByteBuffer.wrap(new byte[] {2, 9, 0, 0, 0, 0, 0, 0, 0}));
        island.receiveBinary(neo.sessionId, ByteBuffer.wrap(new byte[] {2}));
        ticks(1);
        assertThat(watcher.statesOf(old)).isEmpty();
        assertThat(watcher.statesOf(neo)).isEmpty();
    }

    @Test
    @DisplayName("느린 접속이 state 를 덮어쓰면 다음 tick 에 모든 칸으로 다시")
    void 다시_맞추기() throws Exception {
        Guest me = new Guest(0, 0, true);
        Guest walker = new Guest(10, 0, false);
        ticks(1);
        walker.moveJson(10.5, 0, "world");
        ticks(1);
        // 보내기 줄이 못 보낸 state 를 덮어쓴 것처럼 (IslandOutbox.state 가 true → 섬이 aoiResync 를 켬)
        residentOf(me).aoiResync = true;
        walker.moveJson(11, 0, "world");
        ticks(1);
        byte[] last = me.frames.get(me.frames.size() - 1);
        IslandWire.Decoded d = IslandWire.decode(last, new HashMap<>()).get(0);
        assertThat(d.flags() & (IslandWire.F_POS | IslandWire.F_Y | IslandWire.F_YAW | IslandWire.F_STATUS))
                .as("모든 칸").isEqualTo(IslandWire.F_POS | IslandWire.F_Y | IslandWire.F_YAW | IslandWire.F_STATUS);
    }

    @Test
    @DisplayName("기능 플래그를 끄면 v:2 를 보내도 JSON 만 (welcome 에 v 없음 · 바이너리 move 무시)")
    void 플래그_끔() throws Exception {
        island.protocol(false);
        Guest neo = new Guest(0, 0, true);
        Guest other = new Guest(10, 0, true);
        assertThat(neo.welcome.has("v")).isFalse();
        ticks(1);
        other.moveJson(11, 0, "world");
        other.moveBinary(50, 0, 50, 0);
        ticks(1);
        assertThat(neo.frames).isEmpty();
        assertThat(neo.jsonStates()).isNotEmpty();
        assertThat((double) neo.lastOf(other).get("x")).isEqualTo(11.0);
    }

    @Test
    @DisplayName("짧은 번호는 섬 안에서 겹치지 않고, 나간 번호는 바로 다시 주지 않는다")
    void 짧은_번호() throws Exception {
        Guest a = new Guest(0, 0, true);
        Guest b = new Guest(1, 0, true);
        int sa = residentOf(a).sid, sb = residentOf(b).sid;
        assertThat(sa).isNotEqualTo(sb).isPositive();
        island.receive(b.sessionId, mapper.valueToTree(Map.of("t", "bye")));
        Guest c = new Guest(2, 0, true);
        assertThat(residentOf(c).sid).isNotIn(sa, sb);
    }

    @Test
    @DisplayName("v3 (S1): welcome v:3 · 바이너리 move 의 ts 가 v3 에게는 그대로 (F_TS), v2 에게는 v2 모양 그대로, v1 에게는 JSON ts")
    void v3_보낸_시각() throws Exception {
        Guest v1 = new Guest(0, 0, 1);
        Guest v2 = new Guest(1, 0, 2);
        Guest v3 = new Guest(2, 0, 3);
        Guest driver = new Guest(10, 0, 3);
        assertThat(v3.welcome.path("v").asInt()).isEqualTo(3);
        assertThat(v2.welcome.path("v").asInt()).as("v2 는 그대로 v:2").isEqualTo(2);
        ticks(1);

        driver.moveBinaryTs(12, 1, new double[] {12, 1, 0.5}, 65530);
        ticks(1);
        Map<String, Object> seen3 = v3.lastOf(driver);
        assertThat(seen3.get("ts")).isEqualTo(65530);
        assertThat(((int) seen3.get("flags")) & IslandWire.F_TS).isNotZero();
        assertThat(v1.lastOf(driver).get("ts")).as("v1 은 JSON ts").isEqualTo(65530);
        assertThat(v2.lastOf(driver)).doesNotContainKey("ts");
        assertThat(((int) v2.lastOf(driver).get("flags")) & IslandWire.F_TS).as("v2 에게는 F_TS 를 안 씀").isZero();
        assertThat((double) v2.lastOf(driver).get("x")).isCloseTo(12, within(0.011));

        // u16 감김: 65530 → 4 도 해석 없이 그대로
        driver.moveBinaryTs(14.5, 1, new double[] {14.5, 1, 0.5}, 4);
        ticks(1);
        assertThat(v3.lastOf(driver).get("ts")).isEqualTo(4);
        assertThat(v1.lastOf(driver).get("ts")).isEqualTo(4);

        // v2 받는 사람의 바이트는 v2 모양 그대로: v2 클라이언트 해석으로도 끝까지 읽힘 (차 x·z 만 바뀜 → 1 + 2 + 1 + x·z 4 + 차 5)
        byte[] last2 = v2.frames.get(v2.frames.size() - 1);
        assertThat(last2.length).isEqualTo(13);
        byte[] last3 = v3.frames.get(v3.frames.size() - 1);
        assertThat(last3.length).as("v3 는 +2B").isEqualTo(15);
    }

    @Test
    @DisplayName("v3 (S1): JSON move 의 ts 도 전함 · ts 없는 옛 클라이언트는 ts 없음 · 가만히 있으면 ts 만으로는 안 보냄")
    void v3_JSON_ts() throws Exception {
        Guest v3 = new Guest(0, 0, 3);
        Guest json = new Guest(5, 0, 1);
        Guest old = new Guest(6, 0, 2);
        ticks(1);
        json.moveJsonTs(5.5, 0, 1234);
        old.moveBinary(6.5, 0, 0, 0);
        ticks(1);
        assertThat(v3.lastOf(json).get("ts")).isEqualTo(1234);
        assertThat(v3.lastOf(old)).as("v2 보낸 사람은 ts 없음 → 받는 쪽은 도착 시각").doesNotContainKey("ts");
        assertThat(((int) v3.lastOf(old).get("flags")) & IslandWire.F_TS).isZero();

        // 틀린 ts 는 버림
        json.moveJsonTs(6, 0, 70000);
        ticks(1);
        assertThat(v3.lastOf(json)).doesNotContainKey("ts");

        // 가만히 있는 keepalive move 는 ts 만 바뀌어도 다시 안 보냄
        json.moveJsonTs(6, 0, 1500);
        int frames = v3.frames.size();
        ticks(1);
        assertThat(v3.frames).hasSize(frames);
    }

    @Test
    @DisplayName("v3 바이너리 move 모양: 11B · 16B 를 읽고, ts 를 돌려줌 · 길이가 틀리면 무시")
    void v3_move_모양() {
        byte[] m = IslandWire.move(1, 2, 3, 0.5, "walk", null, false, 40000);
        assertThat(m).hasSize(11);
        IslandWire.Move mv = IslandWire.readMove(ByteBuffer.wrap(m));
        assertThat(mv.ts()).isEqualTo(40000);
        assertThat(mv.x()).isCloseTo(1, within(0.011));
        byte[] car = IslandWire.move(1, 2, 3, 0.5, "sit", new double[] {4, 5, 1}, true, 7);
        assertThat(car).hasSize(16);
        IslandWire.Move c = IslandWire.readMove(ByteBuffer.wrap(car));
        assertThat(c.ts()).isEqualTo(7);
        assertThat(c.carOn()).isTrue();
        assertThat(c.carX()).isCloseTo(4, within(0.011));
        assertThat(IslandWire.readMove(ByteBuffer.wrap(IslandWire.move(1, 2, 3, 0.5, "walk", null, false))).ts()).isEqualTo(IslandWire.NO_TS);
        assertThat(IslandWire.readMove(ByteBuffer.wrap(java.util.Arrays.copyOf(m, 12)))).isNull();
        assertThat(IslandWire.readMove(ByteBuffer.wrap(java.util.Arrays.copyOf(m, 16)))).as("차 없는데 16B").isNull();
    }

    private Resident residentOf(Guest g) throws Exception {
        java.lang.reflect.Field f = Island.class.getDeclaredField("residents");
        f.setAccessible(true);
        @SuppressWarnings("unchecked")
        Map<String, Resident> all = (Map<String, Resident>) f.get(island);
        return all.get(g.sessionId);
    }

    // ---------- 시민 실행기 위치 묶음 (hello.stateMs: 200 → 0.2초마다) ----------

    static double num(Map<String, Object> p, String k) {
        return ((Number) p.get(k)).doubleValue();
    }

    @Test
    @DisplayName("묶음: 실행기는 2 tick 마다 받고 브라우저는 그대로 매 tick, 끝 상태는 서버 · 브라우저와 같다")
    void 묶음_주기와_끝_상태() throws Exception {
        Guest browser = new Guest(0, 0, 2);
        Guest runner = new Guest(1, 0, 2, Map.of("stateMs", 200));
        Guest mover = new Guest(5, 0, true);
        ticks(2);
        int b0 = browser.frames.size(), r0 = runner.frames.size();
        for (int i = 1; i <= 10; i++) {
            mover.moveBinary(5 + i * 0.5, 0, i * 0.25, 0.1 * i);
            ticks(1);
        }
        assertThat(browser.frames.size() - b0).as("브라우저 매 tick").isEqualTo(10);
        assertThat(runner.frames.size() - r0).as("실행기 2 tick 마다").isEqualTo(5);
        ticks(1); // 마지막 이동이 건너뛴 tick 이었으면 다음 차례에
        Map<String, Object> r = runner.lastOf(mover), b = browser.lastOf(mover);
        assertThat(num(r, "x")).isCloseTo(10.0, within(0.02));
        assertThat(num(r, "z")).isCloseTo(2.5, within(0.02));
        assertThat(num(r, "x")).isEqualTo(num(b, "x"));
        assertThat(num(r, "z")).isEqualTo(num(b, "z"));
        assertThat(num(r, "yaw")).isEqualTo(num(b, "yaw"));
    }

    @Test
    @DisplayName("묶음: 건너뛴 tick 에만 바뀐 칸(방향 · 자리)도 다음 묶음에 간다 — 보낸 값 기준이 실제로 보낸 값과 같다")
    void 건너뛴_tick_변경분() throws Exception {
        Guest runner = new Guest(0, 0, 2, Map.of("stateMs", 200));
        Guest browser = new Guest(0, 1, 2);
        Guest mover = new Guest(5, 0, true);
        ticks(3);
        boolean skippedFound = false;
        for (int i = 0; i < 4 && !skippedFound; i++) {
            int before = runner.frames.size();
            mover.moveBinary(6 + i, 0, 1, 0.5 + i);
            ticks(1);
            if (runner.frames.size() == before) {
                skippedFound = true;
                ticks(1); // 다음 차례 (그사이 움직임 없음)
                assertThat(runner.frames.size()).as("다음 차례에 한 묶음").isEqualTo(before + 1);
                Map<String, Object> got = runner.lastOf(mover), seen = browser.lastOf(mover);
                assertThat(num(got, "x")).isCloseTo(6 + i, within(0.02));
                assertThat(num(got, "yaw")).isEqualTo(num(seen, "yaw"));
            }
        }
        assertThat(skippedFound).isTrue();
        // 방향만 건너뛴 tick 에 바꾸고 → 다음 차례에는 자리도 바뀜: 둘 다 반영 (브라우저가 본 값과 같음)
        for (int i = 0; i < 4; i++) {
            int before = runner.frames.size();
            mover.moveBinary(20, 0, 1, 2.0 + i * 0.3);
            ticks(1);
            if (runner.frames.size() == before) {
                mover.moveBinary(21, 0, 1, 2.0 + i * 0.3);
                ticks(1);
                Map<String, Object> got = runner.lastOf(mover), seen = browser.lastOf(mover);
                assertThat(num(got, "x")).isCloseTo(21, within(0.02));
                assertThat(num(got, "yaw")).isEqualTo(num(seen, "yaw"));
                assertThat(num(got, "z")).isEqualTo(num(seen, "z"));
                return;
            }
        }
        throw new AssertionError("건너뛴 tick 을 찾지 못함");
    }

    @Test
    @DisplayName("묶음: 범위 밖 → 안 들어오면 다음 차례에 전체 자세, 나가면 마지막 자세 한 번, 장소 사건 · 퇴장은 빠지지 않음")
    void 등장_이탈_장소_퇴장() throws Exception {
        Guest runner = new Guest(0, 0, 2, Map.of("stateMs", 200));
        Guest browser = new Guest(0, 1, 2);
        Guest far = new Guest(400, 0, true);
        ticks(4);
        far.moveBinary(10, 0, 0, 0.3); // 범위 안으로
        ticks(2);
        assertThat(runner.lastOf(far)).as("들어오면 다음 차례에 전체 자세").isNotNull();
        assertThat(num(runner.lastOf(far), "x")).isCloseTo(10, within(0.02));
        far.moveJson(12, 0, "shop:cafe"); // 장소 바뀜: pl 사건 + 자세
        ticks(2);
        assertThat(runner.placeOf.get(far.id)).isEqualTo("shop:cafe");
        assertThat(num(runner.lastOf(far), "x")).isCloseTo(12, within(0.02));
        far.moveJson(12, 0, "world"); // 다시 밖(범위 안)으로
        ticks(2);
        assertThat(runner.placeOf.get(far.id)).isEqualTo("world");
        far.moveBinary(400, 0, 0, 0.3); // 걸어서 범위 밖으로: 마지막 자세 한 번
        ticks(2);
        assertThat(num(runner.lastOf(far), "x")).isCloseTo(400, within(0.02));
        assertThat(runner.placeOf.get(far.id)).isEqualTo(browser.placeOf.get(far.id));
        assertThat(num(runner.lastOf(far), "x")).isEqualTo(num(browser.lastOf(far), "x"));
        int seen = runner.statesOf(far).size();
        ticks(6);
        assertThat(runner.statesOf(far)).as("범위 밖이면 더 안 감").hasSize(seen);
        island.receive(far.sessionId, mapper.valueToTree(Map.of("t", "bye")));
        assertThat(runner.got).as("퇴장은 tick 을 기다리지 않는 사건").anyMatch(m -> "leave".equals(m.path("t").stringValue())
                && far.id.equals(m.path("id").stringValue()));
    }

    @Test
    @DisplayName("묶음: 중간 거리 주민도 브라우저와 같은 빈도 (묶음 차례와 엇갈려도 0.5초마다 유지)")
    void 중간_거리_주기() throws Exception {
        Guest runner = new Guest(0, 0, 2, Map.of("stateMs", 200));
        Guest browser = new Guest(0, 0.5, 2);
        Guest mid = new Guest(150, 0, true);
        ticks(3);
        int r0 = runner.statesOf(mid).size(), b0 = browser.statesOf(mid).size();
        for (int i = 1; i <= 40; i++) {
            mid.moveBinary(150 + i * 0.1, 0, 0, 0);
            ticks(1);
        }
        int r = runner.statesOf(mid).size() - r0, b = browser.statesOf(mid).size() - b0;
        assertThat(b).isBetween(7, 9);
        assertThat(r).as("4초에 약 8번 (브라우저와 같은 빈도)").isBetween(7, 9);
    }

    @Test
    @DisplayName("묶음 옵션: 200(정수) 만. 없음 · 문자열 · 다른 수 · 음수 · 소수 · null 이면 예전처럼 매 tick")
    void 잘못된_옵션은_예전대로() throws Exception {
        List<Object> bad = new ArrayList<>(java.util.Arrays.asList("200", 150, 100, 0, -200, 400, 200.5, true));
        Guest mover = new Guest(5, 0, true);
        List<Guest> guests = new ArrayList<>();
        for (Object v : bad) {
            guests.add(new Guest(0, 1, 2, Map.of("stateMs", v)));
        }
        Map<String, Object> nullHello = new HashMap<>();
        nullHello.put("stateMs", null);
        guests.add(new Guest(0, 2, 2, nullHello));
        ticks(2);
        int[] before = guests.stream().mapToInt(g -> g.frames.size()).toArray();
        for (int i = 1; i <= 6; i++) {
            mover.moveBinary(5 + i, 0, 0, 0);
            ticks(1);
        }
        for (int k = 0; k < guests.size(); k++) {
            assertThat(guests.get(k).frames.size() - before[k]).as("옵션 " + k).isEqualTo(6);
        }
        assertThat(Island.stateEveryOf(mapper.valueToTree(200))).isEqualTo(2);
        assertThat(Island.stateEveryOf(null)).isEqualTo(1);
        assertThat(Island.stateEveryOf(mapper.valueToTree("200"))).isEqualTo(1);
    }

    @Test
    @DisplayName("묶음 차례는 접속마다 나뉜다 (짧은 번호 홀짝) — 한 tick 에 몰아 보내지 않음 · 중간 차례 판정 단위")
    void 차례_분산() throws Exception {
        Guest a = new Guest(0, 0, 2, Map.of("stateMs", 200));
        Guest b = new Guest(0, 1, 2, Map.of("stateMs", 200));
        Guest mover = new Guest(5, 0, true);
        ticks(2);
        List<Integer> aTicks = new ArrayList<>(), bTicks = new ArrayList<>();
        for (int i = 1; i <= 8; i++) {
            int fa = a.frames.size(), fb = b.frames.size();
            mover.moveBinary(5 + i, 0, 0, 0);
            ticks(1);
            if (a.frames.size() > fa) aTicks.add(i);
            if (b.frames.size() > fb) bTicks.add(i);
        }
        assertThat(aTicks).hasSize(4);
        assertThat(bTicks).hasSize(4);
        assertThat(aTicks).as("홀짝이 다른 두 접속은 서로 다른 tick").doesNotContainAnyElementsOf(bTicks);
        assertThat(Island.stateTurn(10, 3, 1)).isTrue();
        assertThat(Island.stateTurn(10, 3, 2)).isFalse();
        assertThat(Island.stateTurn(11, 3, 2)).isTrue();
        assertThat(Island.midDue(10, 0, 1)).isTrue();
        assertThat(Island.midDue(11, 0, 1)).isFalse();
        assertThat(Island.midDue(11, 0, 2)).as("지난 tick(10)이 중간 차례").isTrue();
        assertThat(Island.midDue(12, 0, 2)).isFalse();
    }
}
