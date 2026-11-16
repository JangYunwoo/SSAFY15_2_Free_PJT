package com.ssafy.seoulisland.island;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.AbstractExecutorService;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.TimeUnit;
import java.util.stream.Stream;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;

import com.ssafy.seoulisland.drawnvehicle.DrawnVehicleService;
import com.ssafy.seoulisland.property.PropertyVisits;
import com.ssafy.seoulisland.storage.ObjectStorage;
import com.ssafy.seoulisland.storage.StorageProperties;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 섬 tick 의 거리로 거르기 (S5, 설계 B-1): 중간 거리 2Hz · 처음 들어오면 바로 전체 자세 · 나가면 마지막 자세 한 번 · roster 5초.
 * 소켓 없이 Island 를 직접 만들고 보내기를 부른 스레드에서 바로 해서(tick 뒤 곧바로 확인) 정확한 tick 수로 센다.
 */
class IslandInterestTest {

    final JsonMapper mapper = JsonMapper.builder().build();
    Island island;
    int seq;

    /** 보내기를 그 자리에서 */
    static final class Direct extends AbstractExecutorService {
        boolean down;
        @Override public void execute(Runnable r) { r.run(); }
        @Override public void shutdown() { down = true; }
        @Override public List<Runnable> shutdownNow() { down = true; return List.of(); }
        @Override public boolean isShutdown() { return down; }
        @Override public boolean isTerminated() { return down; }
        @Override public boolean awaitTermination(long t, TimeUnit u) { return true; }
    }

    /** 섬에 들어온 손님 하나 (받은 메시지를 모음) */
    final class Guest {
        final String sid = "s" + (seq++);
        final List<JsonNode> got = new CopyOnWriteArrayList<>();
        JsonNode welcome;
        String id;

        Guest(double x, double z) throws Exception {
            this(x, z, false);
        }

        Guest(double x, double z, boolean riderHidden) throws Exception {
            this(x, z, riderHidden, Map.of());
        }

        /** hello 에 더 넣을 값 (예: skip) */
        Guest(double x, double z, boolean riderHidden, Map<String, Object> extraHello) throws Exception {
            WebSocketSession s = mock(WebSocketSession.class);
            when(s.getId()).thenReturn(sid);
            when(s.isOpen()).thenReturn(true);
            doAnswer(i -> {
                if (i.getArgument(0) instanceof TextMessage t) {
                    got.add(mapper.readTree(t.getPayload()));
                }
                return null;
            }).when(s).sendMessage(any());
            island.connect(s);
            Map<String, Object> hello = new java.util.HashMap<>(Map.of("t", "hello", "name", "g" + sid, "look", Map.of(), "x", x, "z", z, "riderHidden", riderHidden));
            hello.putAll(extraHello);
            island.receive(sid, mapper.valueToTree(hello));
            welcome = got.stream().filter(m -> "welcome".equals(m.path("t").stringValue())).findFirst().orElseThrow();
            id = welcome.path("you").stringValue();
            got.clear();
        }

        void move(double x, double z, String place) {
            island.receive(sid, mapper.valueToTree(Map.of("t", "move", "x", x, "y", 0, "z", z, "yaw", 0, "a", "walk", "pl", place)));
        }

        /** 받은 state 안의 그 주민 자세들 */
        List<JsonNode> statesOf(Guest o) {
            List<JsonNode> out = new ArrayList<>();
            for (JsonNode m : got) {
                if ("state".equals(m.path("t").stringValue())) {
                    for (JsonNode p : m.path("ps")) {
                        if (o.id.equals(p.path("id").stringValue())) {
                            out.add(p);
                        }
                    }
                }
            }
            return out;
        }

        List<JsonNode> rosters() {
            return got.stream().filter(m -> "roster".equals(m.path("t").stringValue())).toList();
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
        island.sendWith(new Direct());
        island.interest(true, 80, 200, Duration.ofSeconds(5));
    }

    void ticks(int n) {
        for (int i = 0; i < n; i++) {
            island.tick();
        }
    }

    @Test
    @DisplayName("차량 운전자 숨김 상태는 접속·변경·재접속 인사에 반영하고 잘못된 값은 무시한다")
    void riderVisibility() throws Exception {
        Guest driver = new Guest(0, 0, true);
        Guest watcher = new Guest(1, 0);
        assertThat(watcher.welcome.path("players").get(0).path("rh").asBoolean()).isTrue();

        island.receive(driver.sid, mapper.valueToTree(Map.of("t", "rider.visibility", "hidden", false)));
        assertThat(watcher.got).anyMatch(m -> "rider.visibility".equals(m.path("t").stringValue())
                && driver.id.equals(m.path("id").stringValue()) && !m.path("hidden").asBoolean());
        watcher.got.clear();
        island.receive(driver.sid, mapper.valueToTree(Map.of("t", "rider.visibility", "hidden", "false")));
        island.receive(driver.sid, mapper.valueToTree(Map.of("t", "rider.visibility", "hidden", false)));
        assertThat(watcher.got).noneMatch(m -> "rider.visibility".equals(m.path("t").stringValue()));

        island.receive(driver.sid, mapper.valueToTree(Map.of("t", "rider.visibility", "hidden", true)));
        Guest late = new Guest(2, 0);
        assertThat(late.welcome.path("players").get(0).path("rh").asBoolean()).isTrue();
    }

    @Test
    @DisplayName("AI 동행용 낚시 중 판단: 꺼짐이 아닌 단계가 6초 안에 왔을 때만 낚시 중")
    void fishingNowForCompanions() {
        assertThat(Island.fishingNow("wait", 1_000, 1_000 + Island.FISHING_FRESH_MS)).isTrue();
        assertThat(Island.fishingNow("wait", 1_000, 1_000 + Island.FISHING_FRESH_MS + 1)).as("stale phase = stopped").isFalse();
        assertThat(Island.fishingNow("off", 1_000, 1_000)).isFalse();
        assertThat(Island.fishingNow(null, 1_000, 1_000)).isFalse();
    }

    @Test
    @DisplayName("바다 낚시 단계는 다른 주민에게만 전달하고 잘못된 단계나 실내 신호는 무시한다")
    void fishingPhases() throws Exception {
        Guest angler = new Guest(0, 0);
        Guest watcher = new Guest(1, 0);
        angler.got.clear();
        watcher.got.clear();

        island.receive(angler.sid, mapper.valueToTree(Map.of("t", "fishing", "phase", "fly")));
        assertThat(watcher.got).anyMatch(m -> "fishing".equals(m.path("t").stringValue())
                && angler.id.equals(m.path("id").stringValue()) && "fly".equals(m.path("phase").stringValue()));
        assertThat(angler.got).noneMatch(m -> "fishing".equals(m.path("t").stringValue()));

        watcher.got.clear();
        island.receive(angler.sid, mapper.valueToTree(Map.of("t", "fishing", "phase", "caught",
                "fish", Map.of("speciesCode", "MACKEREL", "shape", "tuna", "color", "#3366aa", "grade", "S", "lengthCm", 42, "evil", "<x>"))));
        assertThat(watcher.got).anyMatch(m -> "caught".equals(m.path("phase").stringValue())
                && "MACKEREL".equals(m.path("fish").path("speciesCode").stringValue())
                && "tuna".equals(m.path("fish").path("shape").stringValue())
                && m.path("fish").path("lengthCm").asInt() == 42
                && m.path("fish").path("evil").isMissingNode());

        watcher.got.clear();
        island.receive(angler.sid, mapper.valueToTree(Map.of("t", "fishing", "phase", "wait",
                "fish", Map.of("speciesCode", "MACKEREL"))));
        island.receive(angler.sid, mapper.valueToTree(Map.of("t", "fishing", "phase", "caught",
                "fish", Map.of("shape", "<script>", "color", "red", "lengthCm", 99999))));
        assertThat(watcher.got).allMatch(m -> !"fishing".equals(m.path("t").stringValue()) || m.path("fish").isMissingNode());

        watcher.got.clear();
        island.receive(angler.sid, mapper.valueToTree(Map.of("t", "fishing", "phase", "unknown")));
        angler.move(0, 0, "shop:cafe");
        island.receive(angler.sid, mapper.valueToTree(Map.of("t", "fishing", "phase", "reel")));
        assertThat(watcher.got).noneMatch(m -> "fishing".equals(m.path("t").stringValue()));
    }

    @Test
    @DisplayName("hello.skip 에 fishing 을 넣은 접속(시민 실행기)만 낚시 단계 중계를 받지 않고, 다른 사건은 그대로 받는다")
    void 낚시_중계_건너뛰기() throws Exception {
        Guest angler = new Guest(0, 0);
        Guest viewer = new Guest(1, 0);
        Guest runner = new Guest(2, 0, false, Map.of("skip", List.of("fishing")));
        Guest odd = new Guest(3, 0, false, Map.of("skip", "fishing")); // 배열이 아니면 무시 (예전처럼 받음)
        Guest other = new Guest(4, 0, false, Map.of("skip", List.of("emote", 7))); // fishing 이 없으면 무시
        for (Guest g : List.of(angler, viewer, runner, odd, other)) {
            g.got.clear();
        }

        island.receive(angler.sid, mapper.valueToTree(Map.of("t", "fishing", "phase", "wait")));
        island.receive(angler.sid, mapper.valueToTree(Map.of("t", "emote", "e", "wave")));

        java.util.function.Predicate<JsonNode> fishing = m -> "fishing".equals(m.path("t").stringValue())
                && angler.id.equals(m.path("id").stringValue()) && "wait".equals(m.path("phase").stringValue());
        java.util.function.Predicate<JsonNode> emote = m -> "emote".equals(m.path("t").stringValue()) && angler.id.equals(m.path("id").stringValue());
        assertThat(viewer.got).anyMatch(fishing).anyMatch(emote);
        assertThat(odd.got).anyMatch(fishing);
        assertThat(other.got).anyMatch(fishing);
        assertThat(runner.got).noneMatch(m -> "fishing".equals(m.path("t").stringValue())).anyMatch(emote);
        assertThat(angler.got).noneMatch(m -> "fishing".equals(m.path("t").stringValue()));
    }

    @Test
    @DisplayName("낚시 중계를 건너뛰는 접속도 자기 낚시 단계는 다른 사람에게 그대로 전한다")
    void 건너뛰는_접속의_낚시도_전달() throws Exception {
        Guest runner = new Guest(0, 0, false, Map.of("skip", List.of("fishing")));
        Guest viewer = new Guest(1, 0);
        viewer.got.clear();
        island.receive(runner.sid, mapper.valueToTree(Map.of("t", "fishing", "phase", "reel")));
        assertThat(viewer.got).anyMatch(m -> "fishing".equals(m.path("t").stringValue())
                && runner.id.equals(m.path("id").stringValue()) && "reel".equals(m.path("phase").stringValue()));
    }

    @Test
    @DisplayName("가까운 주민은 매 tick, 중간 거리는 5 tick 에 한 번(hz:2), 먼 주민은 안 보낸다")
    void 거리별_빈도() throws Exception {
        Guest me = new Guest(0, 0);
        Guest near = new Guest(30, 0);
        Guest mid = new Guest(150, 0);
        Guest far = new Guest(300, 0);
        ticks(1); // 들어온 직후 정리
        me.got.clear();
        for (int i = 1; i <= 20; i++) {
            near.move(30 + i * 0.1, 0, "world");
            mid.move(150 + i * 0.1, 0, "world");
            far.move(300 + i * 0.1, 0, "world");
            ticks(1);
        }
        assertThat(me.statesOf(near)).hasSize(20).allMatch(p -> !p.has("hz"));
        List<JsonNode> mids = me.statesOf(mid);
        assertThat(mids).as("20 tick 중 4번 (2Hz)").hasSize(4).allMatch(p -> p.path("hz").asInt() == 2);
        assertThat(mids.get(mids.size() - 1).path("x").asDouble()).as("보낼 때는 그때의 최신 자세").isGreaterThan(151.5);
        assertThat(me.statesOf(far)).isEmpty();
    }

    @Test
    @DisplayName("내가 다가가 범위에 처음 들어온 주민은 그 주민이 가만히 있어도 바로 전체 자세를 받는다")
    void 처음_들어오면_바로() throws Exception {
        Guest me = new Guest(0, 0);
        Guest standing = new Guest(250, 0);
        ticks(1);
        me.got.clear();
        me.move(60, 0, "world"); // 190m → 중간 안
        ticks(1);
        List<JsonNode> first = me.statesOf(standing);
        assertThat(first).hasSize(1);
        assertThat(first.get(0).path("x").asDouble()).isEqualTo(250);
        assertThat(first.get(0).path("pl").stringValue()).isEqualTo("world");
        ticks(10);
        assertThat(me.statesOf(standing)).as("그 뒤로는 바뀔 때만").hasSize(1);
    }

    @Test
    @DisplayName("가까운 주민이 가게에 들어가면 그 장소가 담긴 마지막 자세 한 번, 그 뒤 가게 안 움직임은 안 온다")
    void 실내로_나가면_마지막_한_번() throws Exception {
        Guest me = new Guest(0, 0);
        Guest other = new Guest(10, 0);
        ticks(1);
        me.got.clear();
        other.move(2, 3, "shop:cafe");
        ticks(1);
        List<JsonNode> last = me.statesOf(other);
        assertThat(last).hasSize(1);
        assertThat(last.get(0).path("pl").stringValue()).isEqualTo("shop:cafe");
        for (int i = 0; i < 10; i++) {
            other.move(2 + i, 3, "shop:cafe");
            ticks(1);
        }
        assertThat(me.statesOf(other)).hasSize(1);
        // 같은 가게 안 사람끼리는 보인다
        Guest cafe = new Guest(0, 0);
        cafe.move(0, 0, "shop:cafe");
        ticks(1);
        cafe.got.clear();
        other.move(5, 5, "shop:cafe");
        ticks(1);
        assertThat(cafe.statesOf(other)).hasSize(1);
    }

    @Test
    @DisplayName("층이 있는 건물: 같은 층 사람끼리만 보이고 다른 층과는 섞이지 않는다")
    void 건물_층까지_장소() throws Exception {
        Guest a = new Guest(0, 0);
        Guest b = new Guest(0, 0);
        Guest c = new Guest(0, 0);
        a.move(1, 1, "shop:farmtower:2");
        b.move(2, 2, "shop:farmtower:2");
        c.move(3, 3, "shop:farmtower:3");
        ticks(1);
        a.got.clear();
        b.move(4, 4, "shop:farmtower:2");
        c.move(5, 5, "shop:farmtower:3");
        ticks(1);
        assertThat(a.statesOf(b)).as("같은 층").hasSize(1);
        assertThat(a.statesOf(b).get(0).path("pl").stringValue()).isEqualTo("shop:farmtower:2");
        assertThat(a.statesOf(c)).as("다른 층").isEmpty();
    }

    @Test
    @DisplayName("roster: 들어오고 1초 뒤 처음, 그 뒤 5초마다 — 먼 주민만(대강 자리), 가까움 · 중간은 빠짐")
    void roster_간격() throws Exception {
        Guest me = new Guest(0, 0);
        Guest mid = new Guest(150, 0);
        Guest far = new Guest(-190, 170);
        far.move(-190.4, 170.6, "world");
        ticks(9);
        assertThat(me.rosters()).isEmpty();
        ticks(1);
        assertThat(me.rosters()).hasSize(1);
        JsonNode ps = me.rosters().get(0).path("ps");
        List<String> ids = new ArrayList<>();
        ps.forEach(p -> ids.add(p.path("id").stringValue()));
        assertThat(ids).containsExactly(far.id).doesNotContain(mid.id, me.id);
        assertThat(ps.get(0).path("x").asLong()).isEqualTo(-190);
        assertThat(ps.get(0).path("z").asLong()).isEqualTo(171);
        ticks(49);
        assertThat(me.rosters()).hasSize(1);
        ticks(1);
        assertThat(me.rosters()).hasSize(2);
        ticks(50);
        assertThat(me.rosters()).hasSize(3);
    }

    @Test
    @DisplayName("hello.skip 에 roster 를 넣은 접속(시민 실행기)만 먼 주민 대강 자리를 받지 않고, 가까운 주민 state 는 그대로 받는다")
    void roster_건너뛰기() throws Exception {
        Guest me = new Guest(0, 0);
        Guest runner = new Guest(1, 0, false, Map.of("skip", List.of("fishing", "roster")));
        Guest wrong = new Guest(2, 0, false, Map.of("skip", "roster")); // 배열이 아니면 무시 (예전처럼 받음)
        Guest far = new Guest(-190, 170);
        Guest near = new Guest(3, 0);
        far.move(-190.4, 170.6, "world");
        near.move(3.5, 0, "world");
        ticks(10);
        assertThat(me.rosters()).hasSize(1);
        assertThat(wrong.rosters()).hasSize(1);
        assertThat(runner.rosters()).isEmpty();
        assertThat(runner.statesOf(near)).isNotEmpty();
        ticks(50);
        assertThat(me.rosters()).hasSize(2);
        assertThat(runner.rosters()).isEmpty();
    }

    @Test
    @DisplayName("hello.skip 에 tram 을 넣은 접속은 열차를 기다리거나 탈 때만 열차 자리를 받는다 — 다른 접속은 예전처럼 0.2초마다")
    void 열차_자리_필요할_때만() throws Exception {
        Guest me = new Guest(0, 0);
        Guest runner = new Guest(1, 0, false, Map.of("skip", List.of("tram")));
        ticks(10);
        long mine = me.got.stream().filter(m -> "tram".equals(m.path("t").stringValue())).count();
        assertThat(mine).isGreaterThanOrEqualTo(4);
        assertThat(runner.got).noneMatch(m -> "tram".equals(m.path("t").stringValue()));

        island.receive(runner.sid, mapper.valueToTree(Map.of("t", "tram.wait", "from", "cityhall", "to", "gangnam")));
        ticks(10);
        assertThat(runner.got.stream().filter(m -> "tram".equals(m.path("t").stringValue())).count()).isGreaterThanOrEqualTo(4);

        island.receive(runner.sid, mapper.valueToTree(Map.of("t", "tram.cancel")));
        runner.got.clear();
        ticks(10);
        assertThat(runner.got).noneMatch(m -> "tram".equals(m.path("t").stringValue()));
    }

    @Test
    @DisplayName("거리 거르기를 끄면 예전처럼 움직인 주민을 모두에게")
    void 끄면_예전처럼() throws Exception {
        island.interest(false, 80, 200, Duration.ofSeconds(5));
        Guest me = new Guest(0, 0);
        Guest far = new Guest(300, 0);
        ticks(1);
        me.got.clear();
        far.move(301, 0, "world");
        ticks(1);
        assertThat(me.statesOf(far)).hasSize(1);
        ticks(60);
        assertThat(me.rosters()).isEmpty();
    }
}
