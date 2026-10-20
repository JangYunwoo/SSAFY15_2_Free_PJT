package com.ssafy.seoulisland.room;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.handler.TextWebSocketHandler;

import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 멀티플레이 벌레 잡기 전체 흐름: 진짜 서버 · 세션 쿠키 · WebSocket · PostgreSQL 원장.
 * 한 판을 짧게(카운트다운 0.3초 · 경기 4초) 줄여서 실제 시간으로 돌린다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "app.rooms.countdown-ms=300",
        "app.rooms.duration-ms=4000",
        "app.rooms.max-players=3",
        "app.rooms.rewards=40,20,10"
})
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class RoomApiTest {

    @LocalServerPort
    int port;

    @Autowired
    JsonMapper mapper;

    @Autowired
    JdbcClient db;

    @Autowired
    RoomService rooms;

    @Autowired
    RoomRewards rewards;

    ApiClient api;
    final List<Client> clients = new ArrayList<>();

    ApiClient api() {
        if (api == null) {
            api = new ApiClient(port);
        }
        return api;
    }

    @AfterEach
    void close() throws Exception {
        for (Client c : clients) {
            if (c.session.isOpen()) {
                c.session.close();
            }
        }
    }

    record User(String cookie, UUID playerId) {
    }

    User user() {
        String cookie = api().newSession();
        Res me = api().send("GET", "/api/v1/me", null, cookie);
        return new User(cookie, UUID.fromString(String.valueOf(me.child("player").get("id"))));
    }

    Res post(User u, String path, Object body) {
        return api().send("POST", "/api/v1" + path, body, u.cookie());
    }

    /** 받은 메시지를 모아 두는 테스트용 접속 */
    class Client extends TextWebSocketHandler {
        final BlockingQueue<JsonNode> inbox = new LinkedBlockingQueue<>();
        final List<JsonNode> all = new java.util.concurrent.CopyOnWriteArrayList<>();
        WebSocketSession session;
        volatile CloseStatus closed;

        Client open(User u, String roomId) throws Exception {
            WebSocketHttpHeaders headers = new WebSocketHttpHeaders();
            if (u != null) {
                headers.add("Cookie", u.cookie());
            }
            session = new StandardWebSocketClient()
                    .execute(this, headers, URI.create("ws://localhost:" + port + "/ws/v1/rooms/" + roomId))
                    .get(5, TimeUnit.SECONDS);
            clients.add(this);
            return this;
        }

        void send(Map<String, Object> msg) throws Exception {
            session.sendMessage(new TextMessage(mapper.writeValueAsString(msg)));
        }

        JsonNode await(String type, long ms) throws Exception {
            long until = System.currentTimeMillis() + ms;
            while (System.currentTimeMillis() < until) {
                JsonNode m = inbox.poll(50, TimeUnit.MILLISECONDS);
                if (m != null && type.equals(m.path("t").asString(""))) {
                    return m;
                }
            }
            throw new AssertionError(type + " 메시지가 오지 않았어요");
        }

        JsonNode await(String type) throws Exception {
            return await(type, 5_000);
        }

        @Override
        protected void handleTextMessage(WebSocketSession s, TextMessage message) {
            JsonNode m = mapper.readTree(message.getPayload());
            all.add(m);
            inbox.add(m);
        }

        @Override
        public void afterConnectionClosed(WebSocketSession s, CloseStatus status) {
            closed = status;
        }
    }

    long rewardRows(UUID player, String session) {
        return db.sql("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='GAME_REWARD' AND reason_id=?::uuid")
                .params(player, session).query(Long.class).single();
    }

    long balance(UUID player) {
        return db.sql("SELECT coin_balance FROM players WHERE id=?").param(player).query(Long.class).single();
    }

    // ---------- 방 만들기 · 목록 · 참가 ----------

    @Test
    void 방_만들기_목록_참가_최대_인원_중복_참가() {
        User a = user(), b = user(), c = user(), d = user();
        Res created = post(a, "/rooms", Map.of("name", "벌레방", "maxPlayers", 2));
        assertThat(created.status()).isEqualTo(201);
        String roomId = String.valueOf(created.body().get("roomId"));
        assertThat(created.body()).containsEntry("status", "WAITING").containsEntry("gameCode", "bug").containsEntry("maxPlayers", 2);

        Res list = api().send("GET", "/api/v1/rooms", null, b.cookie());
        assertThat(list.status()).isEqualTo(200);
        assertThat(list.list("items")).anySatisfy(r -> assertThat(((Map<?, ?>) r).get("roomId")).isEqualTo(roomId));

        assertThat(post(b, "/rooms/" + roomId + "/join", null).status()).isEqualTo(200);
        Res again = post(b, "/rooms/" + roomId + "/join", null);
        assertThat(again.status()).isEqualTo(409);
        assertThat(again.code()).isEqualTo("ALREADY_IN_ROOM");
        Res full = post(c, "/rooms/" + roomId + "/join", null);
        assertThat(full.status()).isEqualTo(409);
        assertThat(full.code()).isEqualTo("ROOM_FULL");

        // 한 사람은 진행 중인 방 하나만
        Res second = post(a, "/rooms", Map.of());
        assertThat(second.code()).isEqualTo("ALREADY_IN_ROOM");
        String other = String.valueOf(post(d, "/rooms", Map.of()).body().get("roomId"));
        assertThat(post(b, "/rooms/" + other + "/join", null).code()).isEqualTo("ALREADY_IN_ROOM");

        Res mine = api().send("GET", "/api/v1/me/room", null, b.cookie());
        assertThat(mine.body()).containsEntry("roomId", roomId);

        // 나가면 다른 방에 들어갈 수 있고, 빈 방은 바로 사라진다
        assertThat(post(b, "/rooms/" + roomId + "/leave", null).status()).isEqualTo(200);
        assertThat(post(b, "/rooms/" + other + "/join", null).status()).isEqualTo(200);
        post(a, "/rooms/" + roomId + "/leave", null);
        assertThat(api().send("GET", "/api/v1/rooms/" + roomId, null, a.cookie()).status()).isEqualTo(404);
        assertThat(api().send("GET", "/api/v1/me/room", null, a.cookie()).status()).isEqualTo(204);

        assertThat(api().send("POST", "/api/v1/rooms", Map.of(), null).status()).as("로그인 필요").isEqualTo(401);
    }

    @Test
    void 로그인_안_했거나_참가자가_아니면_소켓을_끊는다() throws Exception {
        User a = user(), stranger = user();
        String roomId = String.valueOf(post(a, "/rooms", Map.of()).body().get("roomId"));
        Client anon = new Client().open(null, roomId);
        assertThat(anon.await("bye").path("reason").asString()).isEqualTo("AUTH_REQUIRED");
        Client other = new Client().open(stranger, roomId);
        assertThat(other.await("bye").path("reason").asString()).isEqualTo("NOT_IN_ROOM");
        post(a, "/rooms/" + roomId + "/leave", null);
    }

    // ---------- 한 판 전체 ----------

    @Test
    void 준비_시작_서버_판정_중도_퇴장_재접속_종료_보상_한_번() throws Exception {
        User a = user(), b = user(), c = user();
        String roomId = String.valueOf(post(a, "/rooms", Map.of("maxPlayers", 3)).body().get("roomId"));
        post(b, "/rooms/" + roomId + "/join", null);
        post(c, "/rooms/" + roomId + "/join", null);
        Client ca = new Client().open(a, roomId);
        Client cb = new Client().open(b, roomId);
        Client cc = new Client().open(c, roomId);
        assertThat(ca.await("welcome").path("room").path("players")).hasSize(3);

        // 서버만 시작을 정한다: 둘만 준비하면 아직 대기
        post(a, "/rooms/" + roomId + "/ready", Map.of("ready", true));
        post(b, "/rooms/" + roomId + "/ready", Map.of("ready", true));
        Thread.sleep(500);
        assertThat(rooms.get(UUID.fromString(roomId))).containsEntry("status", "WAITING");
        Res last = post(c, "/rooms/" + roomId + "/ready", null);
        assertThat(last.body()).containsEntry("status", "READY");

        JsonNode startA = ca.await("start");
        JsonNode startB = cb.await("start");
        String session = startA.path("room").path("sessionId").asString();
        assertThat(startB.path("room").path("sessionId").asString()).isEqualTo(session);

        // 점수 조작 시도: 서버는 무시한다
        cb.send(Map.of("t", "score", "score", 9999));
        cb.send(Map.of("t", "finish"));
        cb.send(Map.of("t", "whack", "hole", 99));
        cb.send(Map.of("t", "whack", "hole", "0"));
        assertThat(post(b, "/rooms/" + roomId + "/finish", Map.of("score", 9999)).status()).isIn(404, 405);
        assertThat(post(b, "/rooms/" + roomId + "/result", Map.of("score", 9999)).status()).isIn(404, 405);

        // c 는 경기 중에 나감 → 몰수패
        post(c, "/rooms/" + roomId + "/leave", null);
        assertThat(post(c, "/rooms/" + roomId + "/join", null).code()).isEqualTo("ROOM_NOT_JOINABLE");

        // b 는 연결이 끊겼다가 다시 붙음 → 같은 판 상태를 받음
        cb.session.close();
        Thread.sleep(200);
        Client cb2 = new Client().open(b, roomId);
        JsonNode back = cb2.await("welcome");
        assertThat(back.path("room").path("status").asString()).isEqualTo("PLAYING");
        assertThat(back.path("room").path("sessionId").asString()).isEqualTo(session);
        assertThat(back.path("room").path("remainingMs").asLong()).isPositive();
        assertThat(back.path("room").has("bugs")).isTrue();

        // a 는 서버가 알려 준 벌레만 친다 (무당벌레는 피함)
        long until = System.currentTimeMillis() + 6_000;
        JsonNode end = null;
        while (end == null && System.currentTimeMillis() < until) {
            JsonNode m = ca.inbox.poll(50, TimeUnit.MILLISECONDS);
            if (m == null) {
                continue;
            }
            String t = m.path("t").asString("");
            if ("bug".equals(t) && !"lady".equals(m.path("kind").asString())) {
                ca.send(Map.of("t", "whack", "hole", m.path("hole").asInt()));
            } else if ("end".equals(t)) {
                end = m;
            }
        }
        assertThat(end).as("서버가 시간에 맞춰 끝냄").isNotNull();

        // 다중 클라이언트 동기화: 같은 결과
        JsonNode endB = cb2.await("end");
        assertThat(endB.path("room").path("results")).isEqualTo(end.path("room").path("results"));
        // 모든 hit 이벤트가 두 화면에 같은 순서로
        List<String> hitsA = ca.all.stream().filter(m -> "hit".equals(m.path("t").asString(""))).map(JsonNode::toString).toList();
        List<String> hitsB = cb2.all.stream().filter(m -> "hit".equals(m.path("t").asString(""))).map(JsonNode::toString).toList();
        assertThat(hitsA).isNotEmpty();
        assertThat(hitsB).isEqualTo(hitsA.subList(hitsA.size() - hitsB.size(), hitsA.size()));

        JsonNode results = end.path("room").path("results");
        JsonNode ra = find(results, a.playerId());
        JsonNode rb = find(results, b.playerId());
        JsonNode rc = find(results, c.playerId());
        assertThat(ra.path("score").asInt()).isPositive();
        assertThat(rb.path("score").asInt()).as("b 는 한 번도 안 맞힘").isZero();
        assertThat(ra.path("outcome").asString()).isEqualTo("WIN");
        assertThat(ra.path("reward").asInt()).isEqualTo(40);
        assertThat(rb.path("outcome").asString()).isEqualTo("LOSE");
        assertThat(rb.path("reward").asInt()).isZero();
        assertThat(rc.path("outcome").asString()).isEqualTo("FORFEIT");

        // 보상: 서버가 한 번만 지급
        JsonNode reward = ca.await("reward");
        assertThat(reward.path("reward").asInt()).isEqualTo(40);
        assertThat(rewardRows(a.playerId(), session)).isEqualTo(1);
        assertThat(rewardRows(b.playerId(), session)).isZero();
        assertThat(rewardRows(c.playerId(), session)).isZero();
        long before = balance(a.playerId());

        // 중복 종료 · 재정산 요청이 겹쳐도 그대로
        UUID rid = UUID.fromString(roomId);
        assertThat(rooms.finish(rid, System.currentTimeMillis() + 60_000)).isFalse();
        rooms.sweep(System.currentTimeMillis());
        rooms.tick(System.currentTimeMillis() + 60_000);
        assertThat(rewardRows(a.playerId(), session)).isEqualTo(1);
        assertThat(balance(a.playerId())).isEqualTo(before);
        assertThat(rooms.get(rid).get("status")).isEqualTo("FINISHED");

        // 끝난 방은 결과 시간이 지나면 정리
        rooms.sweep(System.currentTimeMillis() + 10 * 60_000);
        assertThat(api().send("GET", "/api/v1/rooms/" + roomId, null, a.cookie()).status()).isEqualTo(404);
    }

    JsonNode find(JsonNode results, UUID player) {
        for (JsonNode r : results) {
            if (player.toString().equals(r.path("playerId").asString())) {
                return r;
            }
        }
        throw new AssertionError(player + " 결과 없음");
    }

    // ---------- 보상 동시 지급 ----------

    @Test
    void 같은_판_보상을_동시에_여러_번_불러도_한_번만_지급() throws Exception {
        User a = user();
        UUID session = UUID.randomUUID();
        long before = balance(a.playerId());
        ExecutorService pool = Executors.newFixedThreadPool(8);
        CountDownLatch go = new CountDownLatch(1);
        List<Future<Long>> calls = new ArrayList<>();
        for (int i = 0; i < 8; i++) {
            calls.add(pool.submit(() -> {
                go.await();
                return rewards.pay(session, a.playerId(), 40, 1, 7);
            }));
        }
        go.countDown();
        for (Future<Long> f : calls) {
            assertThat(f.get(10, TimeUnit.SECONDS)).isEqualTo(before + 40);
        }
        pool.shutdown();
        assertThat(balance(a.playerId())).isEqualTo(before + 40);
        assertThat(rewardRows(a.playerId(), session.toString())).isEqualTo(1);
    }

    // ---------- 오래된 방 정리 ----------

    @Test
    void 끊긴_채_오래된_대기방과_빈_방은_자동_정리() {
        User a = user(), b = user();
        UUID roomId = UUID.fromString(String.valueOf(post(a, "/rooms", Map.of()).body().get("roomId")));
        post(b, "/rooms/" + roomId + "/join", null);
        rooms.sweep(System.currentTimeMillis());
        assertThat(rooms.get(roomId).get("status")).isEqualTo("WAITING");
        // 아무도 소켓을 붙이지 않은 채 유예 시간이 지남 → 모두 빠짐 → 빈 방 삭제
        rooms.sweep(System.currentTimeMillis() + 60_000);
        assertThat(api().send("GET", "/api/v1/rooms/" + roomId, null, a.cookie()).status()).isEqualTo(404);
        assertThat(post(a, "/rooms", Map.of()).status()).as("다시 방을 만들 수 있음").isEqualTo(201);
        post(a, "/rooms/" + rooms.mine(a.playerId()).get("roomId") + "/leave", null);
    }
}
