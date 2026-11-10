package com.ssafy.seoulisland;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.PostgresInitializer;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;

import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.ops.RealtimeMeters;

import io.micrometer.core.instrument.MeterRegistry;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class IslandSocketTest {

    @LocalServerPort
    int port;

    @Autowired
    JsonMapper mapper;

    final List<Client> clients = new ArrayList<>();

    /** 받은 메시지를 큐에 모아 두는 테스트용 접속 */
    class Client extends org.springframework.web.socket.handler.AbstractWebSocketHandler {
        final BlockingQueue<JsonNode> inbox = new LinkedBlockingQueue<>();
        /** 받은 바이너리 v2 state 프레임 (S6) */
        final BlockingQueue<byte[]> frames = new LinkedBlockingQueue<>();
        /** 받은 모든 메시지 (await 가 건너뛴 것도) */
        final List<JsonNode> all = new java.util.concurrent.CopyOnWriteArrayList<>();
        WebSocketSession session;
        volatile CloseStatus closed;

        Client open() throws Exception {
            return open(null);
        }

        /** cookie 가 있으면 그 로그인 세션으로 연다 (회원) */
        Client open(String cookie) throws Exception {
            WebSocketHttpHeaders headers = new WebSocketHttpHeaders();
            if (cookie != null) {
                headers.add("Cookie", cookie);
            }
            session = new StandardWebSocketClient()
                    .execute(this, headers, URI.create("ws://localhost:" + port + "/ws/island")).get(5, TimeUnit.SECONDS);
            clients.add(this);
            return this;
        }

        void send(Map<String, Object> msg) throws Exception {
            session.sendMessage(new TextMessage(mapper.writeValueAsString(msg)));
        }

        /** 이 종류(t)의 메시지가 올 때까지 기다림 (다른 종류는 건너뜀) */
        JsonNode await(String type) throws Exception {
            long until = System.currentTimeMillis() + 5_000;
            while (System.currentTimeMillis() < until) {
                JsonNode m = inbox.poll(100, TimeUnit.MILLISECONDS);
                if (m != null && type.equals(m.path("t").stringValue())) {
                    return m;
                }
            }
            throw new AssertionError(type + " 메시지가 오지 않았어요");
        }

        @Override
        protected void handleTextMessage(WebSocketSession s, TextMessage message) {
            JsonNode m = mapper.readTree(message.getPayload());
            all.add(m);
            inbox.add(m);
        }

        @Override
        protected void handleBinaryMessage(WebSocketSession s, org.springframework.web.socket.BinaryMessage message) {
            java.nio.ByteBuffer b = message.getPayload();
            byte[] bytes = new byte[b.remaining()];
            b.get(bytes);
            frames.add(bytes);
        }

        @Override
        public void afterConnectionClosed(WebSocketSession s, CloseStatus status) {
            closed = status;
        }
    }

    @Autowired
    MeterRegistry meterRegistry;

    double serverClosed(String reason) {
        var c = meterRegistry.find(RealtimeMeters.WS_SERVER_CLOSED).tag("game", "island").tag("reason", reason).counter();
        return c == null ? 0 : c.count();
    }

    Client guest(String name) throws Exception {
        Client c = new Client().open();
        c.send(Map.of("t", "hello", "name", name, "look", Map.of("type", "cat", "shirt", "#ff8fa3"), "x", 1.5, "z", -2.0));
        return c;
    }

    @AfterEach
    void closeAll() throws Exception {
        for (Client c : clients) {
            if (c.session.isOpen()) {
                c.send(Map.of("t", "bye")); // 직접 나감: 퇴장 유예 없이 바로 (다음 테스트의 인원 수에 남지 않게)
                c.session.close();
            }
        }
    }

    /** 이 시간 동안 이 종류의 메시지가 오지 않았는지 (오면 실패) */
    static void assertNone(Client c, long ms, String... types) throws Exception {
        long until = System.currentTimeMillis() + ms;
        java.util.Set<String> bad = java.util.Set.of(types);
        while (System.currentTimeMillis() < until) {
            JsonNode m = c.inbox.poll(50, TimeUnit.MILLISECONDS);
            if (m != null && bad.contains(m.path("t").stringValue())) {
                throw new AssertionError("오면 안 되는 메시지: " + m);
            }
        }
    }

    @Test
    void 들어오면_먼저_와_있던_주민이_보이고_서로_알림을_받는다() throws Exception {
        Client a = guest("가나");
        JsonNode wa = a.await("welcome");
        Client b = guest("다라");
        JsonNode wb = b.await("welcome");

        assertThat(wb.path("players").size()).isGreaterThanOrEqualTo(1);
        JsonNode seen = null;
        for (JsonNode p : wb.path("players")) {
            if (p.path("id").stringValue().equals(wa.path("you").stringValue())) {
                seen = p;
            }
        }
        assertThat(seen).isNotNull();
        assertThat(seen.path("name").stringValue()).isEqualTo("가나");
        assertThat(seen.path("look").path("type").stringValue()).isEqualTo("cat");
        assertThat(seen.path("x").asDouble()).isEqualTo(1.5);

        JsonNode join = a.await("join");
        assertThat(join.path("p").path("name").stringValue()).isEqualTo("다라");

        b.session.close();
        JsonNode leave = a.await("leave");
        assertThat(leave.path("id").stringValue()).isEqualTo(wb.path("you").stringValue());
    }

    @Test
    void 바이너리_v2_와_JSON_v1_주민이_한_섬에서_서로_움직임을_본다() throws Exception {
        Client old = guest("옛날");
        String oldId = old.await("welcome").path("you").stringValue();
        Client neo = new Client().open();
        neo.send(Map.of("t", "hello", "name", "새것", "look", Map.of(), "x", 3.0, "z", -2.0, "v", 2));
        JsonNode welcome = neo.await("welcome");
        assertThat(welcome.path("v").asInt()).as("서버가 v2 로 받음").isEqualTo(2);
        String neoId = welcome.path("you").stringValue();
        int oldSid = 0;
        for (JsonNode p : welcome.path("players")) {
            if (p.path("id").stringValue().equals(oldId)) {
                oldSid = p.path("s").asInt();
            }
        }
        assertThat(oldSid).as("welcome 의 짧은 번호").isPositive();

        // v2 → 바이너리 move (9B) → v1 은 JSON state 로
        neo.session.sendMessage(new org.springframework.web.socket.BinaryMessage(
                new byte[] {2, 2, 0x02, 0x69, 0, 100, (byte) 0xFE, (byte) 0xED, 41})); // run · x 12.34 · y 1.00 · z −5.5 · yaw 41칸
        JsonNode moved = null;
        while (moved == null) {
            for (JsonNode p : old.await("state").path("ps")) {
                if (p.path("id").stringValue().equals(neoId)) {
                    moved = p;
                }
            }
        }
        assertThat(moved.path("x").asDouble()).isEqualTo(12.34);
        assertThat(moved.path("y").asDouble()).isEqualTo(1.0);
        assertThat(moved.path("z").asDouble()).isEqualTo(-5.5);
        assertThat(moved.path("a").stringValue()).isEqualTo("run");

        // v1 → JSON move → v2 는 바이너리 state 로 (짧은 번호 · x 0.02m 단위)
        old.send(Map.of("t", "move", "x", 7.5, "y", 0, "z", 8.25, "yaw", 0, "a", "walk", "pl", "world"));
        int want = oldSid;
        long until = System.currentTimeMillis() + 5_000;
        boolean seen = false;
        while (!seen && System.currentTimeMillis() < until) {
            byte[] f = neo.frames.poll(100, TimeUnit.MILLISECONDS);
            if (f == null) {
                continue;
            }
            assertThat(f[0]).as("state 프레임").isEqualTo((byte) 1);
            java.nio.ByteBuffer in = java.nio.ByteBuffer.wrap(f, 1, f.length - 1);
            int sid = in.getShort() & 0xFFFF;
            int flags = in.get() & 0xFF;
            if (sid == want && (flags & 1) != 0) {
                assertThat(in.getShort() * 0.02).isCloseTo(7.5, org.assertj.core.api.Assertions.within(0.011));
                assertThat(in.getShort() * 0.02).isCloseTo(8.25, org.assertj.core.api.Assertions.within(0.011));
                seen = true;
            }
        }
        assertThat(seen).as("v2 가 v1 의 움직임을 바이너리로 받음").isTrue();
        assertNone(neo, 300, "state");
    }

    @Test
    void 움직이면_다른_주민에게_위치가_간다() throws Exception {
        Client a = guest("마바");
        a.await("welcome");
        Client b = guest("사아");
        String bid = b.await("welcome").path("you").stringValue();

        b.send(Map.of("t", "move", "x", 10.25, "y", 0, "z", 20.5, "yaw", 1.2, "a", "run", "pl", "world"));
        JsonNode moved = null;
        while (moved == null) {
            for (JsonNode p : a.await("state").path("ps")) {
                if (p.path("id").stringValue().equals(bid)) {
                    moved = p;
                }
            }
        }
        assertThat(moved.path("x").asDouble()).isEqualTo(10.25);
        assertThat(moved.path("z").asDouble()).isEqualTo(20.5);
        assertThat(moved.path("a").stringValue()).isEqualTo("run");
    }

    @Test
    void 채팅은_모두에게_가고_다듬어지며_새로_온_주민도_최근_채팅을_본다() throws Exception {
        // 채팅은 회원만 (손님은 신고할 수 없어 채팅도 막는다, docs/designs/admin-console.md §4)
        ApiClient api = new ApiClient(port);
        String cookie = api.newSession();
        String nickname = String.valueOf(api.send("GET", "/api/v1/me", null, cookie).child("player").get("nickname"));
        Client a = new Client().open(cookie);
        a.send(Map.of("t", "hello", "look", Map.of()));
        a.await("welcome");
        a.send(Map.of("t", "chat", "text", "  안녕\n  동글서울!  "));
        JsonNode chat = a.await("chat");
        assertThat(chat.path("text").stringValue()).isEqualTo("안녕 동글서울!");
        assertThat(chat.path("name").stringValue()).isEqualTo(nickname);

        Client b = guest("카타");
        JsonNode welcome = b.await("welcome");
        List<String> texts = new ArrayList<>();
        welcome.path("chat").forEach(c -> texts.add(c.path("text").stringValue()));
        assertThat(texts).contains("안녕 동글서울!");
    }

    @Test
    void 회원은_보낸_playerId와_이름을_무시하고_세션_이름으로_들어오며_다른_창으로_들어오면_예전_창은_나간다() throws Exception {
        // 남의 레거시 주민 번호를 보내도 그 사람 이름·모습으로 바뀌지 않는다
        long victim = 1L;
        ApiClient api = new ApiClient(port);
        String cookie = api.newSession();
        String nickname = api.send("GET", "/api/v1/me", null, cookie).child("player").get("nickname").toString();

        Client first = new Client().open(cookie);
        first.send(Map.of("t", "hello", "playerId", victim, "name", "가짜이름", "look", Map.of("type", "cat", "shirt", "#000000")));
        JsonNode w = first.await("welcome");
        assertThat(w.path("name").stringValue()).isEqualTo(nickname);

        double duplicatesBefore = serverClosed("duplicate");
        Client second = new Client().open(cookie);
        second.send(Map.of("t", "hello", "playerId", victim));
        assertThat(second.await("welcome").path("name").stringValue()).isEqualTo(nickname);
        JsonNode bye = first.await("bye");
        assertThat(bye.path("reason").stringValue()).isEqualTo("duplicate");
        // 서버가 닫은 이유가 지표에 남는다 (S0)
        assertThat(serverClosed("duplicate")).isEqualTo(duplicatesBefore + 1);
    }

    @Test
    void 밀려난_탭의_늦은_재접속은_현재_탭을_밀어내지_못한다() throws Exception {
        String cookie = new ApiClient(port).newSession();
        String oldTab = "a513f384-fdea-4f78-8b96-671198e682b8";
        String newTab = "b6921d15-83a3-457d-9b50-6f906d63a5e2";

        Client first = new Client().open(cookie);
        first.send(Map.of("t", "hello", "tab", oldTab));
        first.await("welcome");
        Client second = new Client().open(cookie);
        second.send(Map.of("t", "hello", "tab", newTab));
        second.await("welcome");
        assertThat(first.await("bye").path("reason").stringValue()).isEqualTo("duplicate");

        Client stale = new Client().open(cookie);
        stale.send(Map.of("t", "hello", "tab", oldTab, "resume", true));
        assertThat(stale.await("bye").path("reason").stringValue()).isEqualTo("duplicate");
        assertThat(second.session.isOpen()).isTrue();
    }

    @Test
    void 손님이_남의_playerId를_보내도_그_주민으로_들어오지_못하고_그_주민을_내보내지도_못한다() throws Exception {
        long id = 1L;

        Client first = new Client().open();
        first.send(Map.of("t", "hello", "playerId", id, "name", "첫손님", "look", Map.of("type", "cat")));
        assertThat(first.await("welcome").path("name").stringValue()).isEqualTo("첫손님");

        Client second = new Client().open();
        second.send(Map.of("t", "hello", "playerId", id, "name", "둘손님"));
        assertThat(second.await("welcome").path("name").stringValue()).isEqualTo("둘손님");
        Thread.sleep(300);
        assertThat(first.session.isOpen()).isTrue();
        assertThat(first.closed).isNull();
    }

    @Autowired
    Island island;

    @Test
    void 여럿이_한꺼번에_들어왔다_나가도_남은_주민에게_나감이_가고_인원이_맞는다() throws Exception {
        int before = island.joinedCount();
        Client watcher = guest("지기");
        watcher.await("welcome");
        List<Client> crowd = new ArrayList<>();
        List<String> ids = new ArrayList<>();
        for (int i = 0; i < 20; i++) {
            Client c = guest("손님" + i);
            ids.add(c.await("welcome").path("you").stringValue());
            crowd.add(c);
        }
        assertThat(island.joinedCount()).isEqualTo(before + 21);

        // 모두 한 번씩 움직이고 한꺼번에 나간다
        for (Client c : crowd) {
            c.send(Map.of("t", "move", "x", 3.0, "y", 0, "z", 4.0, "yaw", 0.5, "a", "walk", "pl", "world"));
        }
        for (Client c : crowd) {
            c.session.close();
        }

        java.util.Set<String> left = new java.util.HashSet<>();
        while (left.size() < ids.size()) {
            left.add(watcher.await("leave").path("id").stringValue());
        }
        assertThat(left).containsExactlyInAnyOrderElementsOf(ids);
        long until = System.currentTimeMillis() + 5_000;
        while (island.joinedCount() != before + 1 && System.currentTimeMillis() < until) {
            Thread.sleep(50);
        }
        assertThat(island.joinedCount()).as("끊긴 접속이 섬에 남지 않는다").isEqualTo(before + 1);
    }

    @Test
    void 서_있는_주민의_연결_유지_메시지는_다시_뿌리지_않고_내_위치는_나에게_오지_않는다() throws Exception {
        Client a = guest("차카");
        a.await("welcome");
        Client b = guest("타파");
        String bid = b.await("welcome").path("you").stringValue();
        a.await("join");

        Map<String, Object> pose = Map.of("t", "move", "x", 7.0, "y", 0, "z", 8.0, "yaw", 0.0, "a", "idle", "pl", "world");
        b.send(pose);
        JsonNode first = a.await("state");
        assertThat(first.path("ps").get(0).path("id").stringValue()).isEqualTo(bid);

        // 같은 위치를 2초마다 보내는 연결 유지 메시지: 다른 사람에게 다시 갈 이유가 없다
        a.inbox.clear();
        b.inbox.clear();
        for (int i = 0; i < 3; i++) {
            b.send(pose);
            Thread.sleep(150);
        }
        Thread.sleep(300);
        assertThat(a.inbox).as("바뀐 것이 없으면 state 를 보내지 않는다")
                .noneMatch(m -> "state".equals(m.path("t").stringValue()));
        assertThat(b.inbox).as("자기 위치를 자기에게 되돌려 보내지 않는다")
                .noneMatch(m -> "state".equals(m.path("t").stringValue()));
    }

    // ---------- 접속 안정 (S1, 설계 A장) ----------

    @Test
    void 회원이_끊겼다가_유예_안에_다시_붙으면_같은_번호이고_다른_사람에게_입장_퇴장이_없다() throws Exception {
        ApiClient api = new ApiClient(port);
        String cookie = api.newSession();
        Client watcher = guest("보는이");
        watcher.await("welcome");

        Client a = new Client().open(cookie);
        a.send(Map.of("t", "hello", "look", Map.of(), "x", 5.0, "z", 6.0));
        String id = a.await("welcome").path("you").stringValue();
        assertThat(id).startsWith("m");
        watcher.await("join");
        double resumedBefore = counter(RealtimeMeters.RESUMED);

        a.session.close(); // 망이 끊김 (bye 없음)
        Thread.sleep(300);
        Client again = new Client().open(cookie);
        again.send(Map.of("t", "hello", "look", Map.of(), "x", 7.0, "z", 8.0, "resume", true));
        assertThat(again.await("welcome").path("you").stringValue()).isEqualTo(id);
        assertNone(watcher, 2_500, "join", "leave"); // 유예(1.5초)가 지나도 퇴장 없음
        assertThat(counter(RealtimeMeters.RESUMED)).isEqualTo(resumedBefore + 1);

        // 이어 붙은 뒤 움직임은 같은 번호로 간다
        again.send(Map.of("t", "move", "x", 9.0, "y", 0, "z", 9.5, "yaw", 0, "a", "walk", "pl", "world"));
        JsonNode moved = null;
        while (moved == null) {
            for (JsonNode p : watcher.await("state").path("ps")) {
                if (p.path("id").stringValue().equals(id)) {
                    moved = p;
                }
            }
        }
        assertThat(moved.path("x").asDouble()).isEqualTo(9.0);
    }

    @Test
    void 손님은_welcome_의_표로_같은_번호를_되찾고_위조한_표는_새_번호를_받는다() throws Exception {
        Client watcher = guest("지켜봄");
        watcher.await("welcome");
        String gk = java.util.UUID.randomUUID().toString();
        Client a = new Client().open();
        a.send(Map.of("t", "hello", "name", "손님가", "look", Map.of(), "gk", gk));
        JsonNode w = a.await("welcome");
        String id = w.path("you").stringValue();
        String rt = w.path("rt").stringValue();
        assertThat(id).startsWith("g");
        assertThat(rt).isNotBlank();
        watcher.await("join");

        a.session.close();
        Thread.sleep(200);
        Client again = new Client().open();
        again.send(Map.of("t", "hello", "name", "손님가", "look", Map.of(), "gk", gk, "rt", rt, "resume", true));
        assertThat(again.await("welcome").path("you").stringValue()).isEqualTo(id);
        assertNone(watcher, 500, "join", "leave");

        Client forged = new Client().open();
        forged.send(Map.of("t", "hello", "name", "가짜", "look", Map.of(), "rt", rt.substring(0, rt.indexOf('.')) + ".AAAA"));
        assertThat(forged.await("welcome").path("you").stringValue()).isNotEqualTo(id);
        assertThat(again.session.isOpen()).as("위조한 표로 남을 내보내지 못한다").isTrue();
    }

    @Test
    void 유예가_지나면_그때_퇴장하고_bye_로_나가면_바로_퇴장한다() throws Exception {
        Client watcher = guest("기다림");
        watcher.await("welcome");
        Client a = guest("끊김");
        String aid = a.await("welcome").path("you").stringValue();
        watcher.await("join");
        long closedAt = System.currentTimeMillis();
        a.session.close();
        assertThat(watcher.await("leave").path("id").stringValue()).isEqualTo(aid);
        assertThat(System.currentTimeMillis() - closedAt).as("유예(1.5초) 뒤에").isGreaterThanOrEqualTo(1_400);

        Client b = guest("인사");
        String bid = b.await("welcome").path("you").stringValue();
        watcher.await("join");
        long byeAt = System.currentTimeMillis();
        b.send(Map.of("t", "bye"));
        JsonNode leave = watcher.await("leave");
        assertThat(leave.path("id").stringValue()).isEqualTo(bid);
        assertThat(System.currentTimeMillis() - byeAt).isLessThan(1_000);
    }

    @Test
    void 아무것도_안_보내도_pong_으로_살아_있고_서버가_닫지_않는다() throws Exception {
        Client watcher = guest("깨어있음");
        watcher.await("welcome");
        Client quiet = guest("백그라운드");
        quiet.await("welcome");
        watcher.await("join");
        double timeoutsBefore = serverClosed("timeout");
        // 테스트 timeout 3초 · ping 0.5초. 메시지 없이 4.5초 — 클라이언트는 ping 에 pong 만 자동으로 답한다
        assertNone(watcher, 4_500, "leave", "join");
        assertThat(quiet.session.isOpen()).isTrue();
        assertThat(quiet.closed).isNull();
        assertThat(serverClosed("timeout")).isEqualTo(timeoutsBefore);
    }

    @Test
    void 자리_비움은_다른_사람에게_가고_새로_온_사람도_본다() throws Exception {
        Client a = guest("숨김");
        String aid = a.await("welcome").path("you").stringValue();
        Client b = guest("봄");
        b.await("welcome");
        a.send(Map.of("t", "away", "on", true));
        JsonNode away = b.await("away");
        assertThat(away.path("id").stringValue()).isEqualTo(aid);
        assertThat(away.path("on").asBoolean()).isTrue();

        Client late = guest("늦게옴");
        JsonNode seen = null;
        for (JsonNode p : late.await("welcome").path("players")) {
            if (p.path("id").stringValue().equals(aid)) {
                seen = p;
            }
        }
        assertThat(seen).isNotNull();
        assertThat(seen.path("aw").asBoolean()).isTrue();

        a.send(Map.of("t", "away", "on", false));
        assertThat(b.await("away").path("on").asBoolean()).isFalse();
    }

    @Test
    void 머리_위_상태는_회원만_아는_값만_모두에게_가고_새로_온_사람도_보며_빈_값이면_지워진다() throws Exception {
        // 작업지시 4번: 운전면허 진행 (교육 · 시험 · 불합격 · 재도전 · 합격) 을 월드에서 본다
        ApiClient api = new ApiClient(port);
        Client a = new Client().open(api.newSession());
        a.send(Map.of("t", "hello", "look", Map.of("type", "cat"), "x", 1.0, "z", 1.0));
        String aid = a.await("welcome").path("you").stringValue();
        Client b = guest("구경");
        b.await("welcome");
        a.send(Map.of("t", "status", "s", "license_testing"));
        JsonNode st = b.await("status");
        assertThat(st.path("id").stringValue()).isEqualTo(aid);
        assertThat(st.path("s").stringValue()).isEqualTo("license_testing");

        a.send(Map.of("t", "status", "s", "hacked<b>"));
        assertNone(b, 400, "status"); // 모르는 값은 무시 (지난 상태 그대로)

        Client late = guest("늦게봄");
        JsonNode seen = null;
        for (JsonNode p : late.await("welcome").path("players")) if (p.path("id").stringValue().equals(aid)) seen = p;
        assertThat(seen).isNotNull();
        assertThat(seen.path("st").stringValue()).isEqualTo("license_testing");

        a.send(Map.of("t", "status", "s", ""));
        assertThat(b.await("status").path("s").isNull()).isTrue();

        Client g = guest("손님상태");
        g.await("welcome");
        g.send(Map.of("t", "status", "s", "license_done"));
        assertNone(b, 400, "status"); // 손님은 못 씀
    }

    @Test
    void 이_서버에_없던_주민이_resume_으로_들어오면_조용한_입장이다() throws Exception {
        Client watcher = guest("새서버");
        watcher.await("welcome");
        Client moved = new Client().open();
        // 배포 전환 뒤 새 프로세스로 넘어옴: 마지막 자세를 싣고, 지도 밖 좌표는 믿지 않는다
        moved.send(Map.of("t", "hello", "name", "이사옴", "look", Map.of(), "resume", true, "x", 12.0, "z", 3.0, "pl", "world"));
        moved.await("welcome");
        JsonNode join = watcher.await("join");
        assertThat(join.path("q").asBoolean()).isTrue();
        assertThat(join.path("p").path("x").asDouble()).isEqualTo(12.0);

        Client far = new Client().open();
        far.send(Map.of("t", "hello", "name", "바다밖", "look", Map.of(), "x", 900.0, "z", 3.0, "pl", "world"));
        far.await("welcome");
        JsonNode farJoin = watcher.await("join");
        assertThat(farJoin.path("q").isMissingNode()).isTrue();
        assertThat(farJoin.path("p").path("x").asDouble()).as("지도 밖 hello 좌표는 버림").isEqualTo(0.0);
    }

    // ---------- 거리로 거르기 (S5, 설계 B-1) ----------

    @Test
    void 멀리_떨어진_두_주민은_서로_위치를_안_받고_roster_로_대강의_자리만_받는다() throws Exception {
        Client west = new Client().open();
        west.send(Map.of("t", "hello", "name", "서쪽", "look", Map.of(), "x", -150.0, "z", 0.0));
        String westId = west.await("welcome").path("you").stringValue();
        Client east = new Client().open();
        east.send(Map.of("t", "hello", "name", "동쪽", "look", Map.of(), "x", 150.0, "z", 0.0));
        String eastId = east.await("welcome").path("you").stringValue();
        west.await("join"); // 입장 알림 · 목록은 거리와 상관없이 모두에게

        for (int i = 0; i < 8; i++) {
            east.send(Map.of("t", "move", "x", 150.0 + i, "y", 0, "z", 0.0, "yaw", 0.0, "a", "walk", "pl", "world"));
            Thread.sleep(120);
        }
        JsonNode roster = west.await("roster"); // 들어오고 1초 뒤 첫 roster
        List<String> ids = new ArrayList<>();
        JsonNode eastCoarse = null;
        for (JsonNode p : roster.path("ps")) {
            ids.add(p.path("id").stringValue());
            if (eastId.equals(p.path("id").stringValue())) {
                eastCoarse = p;
            }
        }
        assertThat(eastCoarse).as("먼 주민은 roster 에").isNotNull();
        assertThat(eastCoarse.path("x").asDouble()).isBetween(150.0, 158.0);
        assertThat(ids).doesNotContain(westId);
        for (JsonNode m : west.all) {
            if ("state".equals(m.path("t").stringValue())) {
                for (JsonNode p : m.path("ps")) {
                    assertThat(p.path("id").stringValue()).as("300m 밖 주민의 위치는 안 온다").isNotEqualTo(eastId);
                }
            }
        }

        // 다가가면 (가까움 안) 바로 그 주민의 자세가 온다
        west.send(Map.of("t", "move", "x", 100.0, "y", 0, "z", 0.0, "yaw", 0.0, "a", "run", "pl", "world"));
        JsonNode seen = null;
        long until = System.currentTimeMillis() + 3_000;
        while (seen == null && System.currentTimeMillis() < until) {
            for (JsonNode p : west.await("state").path("ps")) {
                if (eastId.equals(p.path("id").stringValue())) {
                    seen = p;
                }
            }
        }
        assertThat(seen).isNotNull();
        assertThat(seen.path("x").asDouble()).isEqualTo(157.0);
    }

    double counter(String name) {
        var c = meterRegistry.find(name).tag("game", "island").counter();
        return c == null ? 0 : c.count();
    }
}
