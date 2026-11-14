package com.ssafy.seoulisland;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.handler.TextWebSocketHandler;

import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 친구 차 같이 타기 (/ws/island ride.*, docs/designs/car-ride-along.md 1단계).
 *
 * <p>실제 로그인 세션으로 섬에 들어가, 운전 중인 친구 차에 타기 → 따라가기 → 내리기와 막히는 경우를 본다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class IslandRideTest {

    @LocalServerPort
    int port;

    @Autowired
    JsonMapper mapper;

    @Autowired com.ssafy.seoulisland.island.Island island;

    @Autowired
    JdbcTemplate jdbc;

    private ApiClient api;
    private final List<Client> clients = new ArrayList<>();

    private ApiClient api() {
        if (api == null) {
            api = new ApiClient(port);
        }
        return api;
    }

    @AfterEach
    void closeAll() throws Exception {
        for (Client c : clients) {
            if (c.session.isOpen()) {
                c.session.sendMessage(new org.springframework.web.socket.TextMessage("{\"t\":\"bye\"}")); // 직접 나감: 퇴장 유예 없이
                c.session.close();
            }
        }
    }

    // --- 테스트 -------------------------------------------------------------

    @Test
    @DisplayName("친구 차에 타면 모두에게 알리고, 동승자 위치는 보낸 값이 아니라 운전자 차 자리로 보인다")
    void 타기_따라가기() throws Exception {
        Ride r = ride();
        Client watcher = join(member(), 0, 0, null);

        // 동승자가 엉뚱한 자리를 보내도 무시
        r.rider.send(move(500, 500, null));
        r.driver.send(move(30, 31, car(30, 31, 0.5, true)));
        JsonNode seen = awaitState(watcher, r.riderId, p -> p.path("x").asDouble() == 30);
        assertThat(seen.path("z").asDouble()).isEqualTo(31);
        assertThat(seen.path("on").stringValue()).isEqualTo(r.driverId);
        var driver=java.util.UUID.fromString(r.driverMember.id());var rider=java.util.UUID.fromString(r.riderMember.id());
        var transport=island.conversationVehicles(driver,rider);
        assertThat(transport.get(rider).driver()).isEqualTo(driver);assertThat(transport.get(driver).riders()).containsExactly(rider);
        assertThat(transport.get(driver).publicId()).isEqualTo(r.driverId);assertThat(transport.get(rider).x()).isEqualTo(30);
        assertThat(island.conversationVehicles(java.util.UUID.randomUUID(),java.util.UUID.randomUUID())).isEmpty();
    }

    @Test
    @DisplayName("그린 탈것을 타고 있는 친구 차에도 같이 탈 수 있고, 동승자는 그 탈것 자리를 따라간다")
    void 그린_탈것_동승() throws Exception {
        Member d = member(), b = member();
        befriend(d, b);
        java.util.UUID op = java.util.UUID.randomUUID(), drawn = java.util.UUID.randomUUID();
        jdbc.update("INSERT INTO business_operations(id, actor_player_id, operation_type, idempotency_key, request_hash, status) VALUES (?, ?::uuid, 'SEED', ?, ?, 'COMMITTED')",
                op, d.id(), "seed-" + op, "0".repeat(64));
        jdbc.update("INSERT INTO drawn_vehicles(id, owner_player_id, name, generator_version, mesh_json, look_json, model_code, business_operation_id) VALUES (?, ?::uuid, 'seed', 1, '{}', '{}', 'open-common', ?)",
                drawn, d.id(), op);
        assertThat(api().send("PUT", "/api/v1/me/drawn-vehicles/" + drawn + "/active", null, d.session()).status()).isEqualTo(200);

        Client driver = join(d, 10, 10, car(10, 10, 0, true));
        Client rider = join(b, 12, 10, null);
        rider.send(ask(driver.you));
        JsonNode req = driver.await("ride.req");
        driver.send(Map.of("t", "ride.answer", "req", req.path("req").stringValue(), "ok", true));
        JsonNode on = rider.await("ride");
        assertThat(on.path("driver").stringValue()).isEqualTo(driver.you);
        assertThat(on.path("riders").get(0).stringValue()).isEqualTo(rider.you);
        driver.await("ride");

        Client watcher = join(member(), 0, 0, null);
        driver.send(move(20, 21, car(20, 21, 0.3, true)));
        JsonNode seen = awaitState(watcher, rider.you, p -> p.path("x").asDouble() == 20);
        assertThat(seen.path("z").asDouble()).isEqualTo(21);
        assertThat(seen.path("on").stringValue()).isEqualTo(driver.you);

        // 그린 탈것은 동승 1자리: 두 번째 친구는 full
        Member c = member();
        befriend(d, c);
        Client second = join(c, 21, 21, null);
        second.send(ask(driver.you));
        assertThat(second.await("ride.denied").path("reason").stringValue()).isEqualTo("full");
    }

    @Test
    @DisplayName("좌석은 차 3자리: 4번째 동승 요청은 full, 좌석 번호는 서버가 1 · 2 · 3 으로 겹치지 않게 준다")
    void 좌석_꽉_참() throws Exception {
        Member d = member();
        Client driver = join(d, 10, 10, car(10, 10, 0, true));
        List<Client> riders = new ArrayList<>();
        for (int i = 0; i < 3; i++) {
            Member m = member();
            befriend(d, m);
            Client c = join(m, 11 + i * 0.2, 10, null);
            c.send(ask(driver.you));
            driver.send(Map.of("t", "ride.answer", "req", driver.await("ride.req").path("req").stringValue(), "ok", true));
            riders.add(c);
        }
        JsonNode full = awaitRide(driver, 3);
        java.util.Set<Integer> seats = new java.util.HashSet<>();
        for (Client c : riders) {
            seats.add(full.path("seats").path(c.you).asInt());
        }
        assertThat(seats).containsExactlyInAnyOrder(1, 2, 3);

        Member fourth = member();
        befriend(d, fourth);
        Client f = join(fourth, 9, 10, null);
        f.send(ask(driver.you));
        assertThat(f.await("ride.denied").path("reason").stringValue()).isEqualTo("full");
    }

    @Test
    @DisplayName("두 사람이 같은 운전자에게 거의 동시에 요청하면 한 명만 대기 · 다른 한 명은 busy, 마지막 한 자리 수락은 정확히 한 명만")
    void 동시_요청_마지막_자리() throws Exception {
        Member d = member();
        Client driver = join(d, 10, 10, car(10, 10, 0, true));
        for (int i = 0; i < 2; i++) { // 2자리 먼저 채움
            Member m = member();
            befriend(d, m);
            Client c = join(m, 11, 10 + i * 0.2, null);
            c.send(ask(driver.you));
            driver.send(Map.of("t", "ride.answer", "req", driver.await("ride.req").path("req").stringValue(), "ok", true));
        }
        awaitRide(driver, 2);
        Member x = member(), y = member();
        befriend(d, x);
        befriend(d, y);
        Client cx = join(x, 9, 10, null), cy = join(y, 9, 10.2, null);
        Thread tx = new Thread(() -> { try { cx.send(ask(driver.you)); } catch (Exception e) { throw new RuntimeException(e); } });
        Thread ty = new Thread(() -> { try { cy.send(ask(driver.you)); } catch (Exception e) { throw new RuntimeException(e); } });
        tx.start();
        ty.start();
        tx.join();
        ty.join();
        String req = driver.await("ride.req").path("req").stringValue();
        JsonNode busy = firstOf(List.of(cx, cy), "ride.denied");
        assertThat(busy.path("reason").stringValue()).isEqualTo("busy");

        // 같은 수락을 연달아 두 번: 정확히 한 명 (3번 좌석)
        driver.send(Map.of("t", "ride.answer", "req", req, "ok", true));
        driver.send(Map.of("t", "ride.answer", "req", req, "ok", true));
        JsonNode ride = awaitRide(driver, 3);
        java.util.Set<Integer> seats = new java.util.HashSet<>();
        ride.path("seats").forEach(n -> seats.add(n.asInt()));
        assertThat(seats).containsExactlyInAnyOrder(1, 2, 3);
        // 다른 한 명이 다시 요청하면 full
        Client loser = ride.path("riders").toString().contains(cx.you) ? cy : cx;
        loser.send(ask(driver.you));
        assertThat(loser.await("ride.denied").path("reason").stringValue()).isEqualTo("full");
    }

    @Test
    @DisplayName("동승자가 car{d:true} · 먼 x,z · y=150 을 보내도 다른 사람 화면은 차 자리 · car:null")
    void 동승자_입력_무시() throws Exception {
        Ride r = ride();
        Client watcher = join(member(), 0, 0, null);
        Map<String, Object> forged = new LinkedHashMap<>(Map.of("t", "move", "x", 400, "y", 150, "z", -400, "yaw", 1.5, "a", "sit", "pl", "world"));
        forged.put("car", car(300, 300, 0, true));
        r.rider.send(forged);
        r.driver.send(move(30, 31, car(30, 31, 0.5, true)));
        JsonNode seen = awaitState(watcher, r.riderId, p -> p.path("x").asDouble() == 30);
        assertThat(seen.path("z").asDouble()).isEqualTo(31);
        assertThat(seen.path("y").asDouble()).isEqualTo(0);
        assertThat(seen.path("car").isNull()).isTrue();
        assertThat(seen.path("st").asInt()).isEqualTo(1);
    }

    @Test
    @DisplayName("늦게 들어온 사람도 누가 누구 차에 탔는지(on) 안다")
    void 늦게_들어와도_보인다() throws Exception {
        Ride r = ride();
        Client late = open(member().session());
        late.send(hello(0, 0, null));
        JsonNode p = find(late.await("welcome").path("players"), r.riderId);
        assertThat(p.path("on").stringValue()).isEqualTo(r.driverId);
    }

    @Test
    @DisplayName("동승자가 ride.leave 하면 내리고, 운전자가 차에서 내리면 동승자도 내린다")
    void 내리기() throws Exception {
        Ride r = ride();
        r.rider.send(Map.of("t", "ride.leave"));
        JsonNode end = r.driver.await("ride");
        assertThat(end.path("riders").isEmpty()).isTrue();

        Ride again = ride();
        again.driver.send(move(10, 10, car(10, 10, 0, false)));
        assertThat(again.rider.await("ride").path("riders").isEmpty()).isTrue();
    }

    @Test
    @DisplayName("동승자가 나가면(접속 끊김) 조수석이 비고, 운전자가 나가도 같이 타기가 끝난다")
    void 접속_끊김() throws Exception {
        Ride r = ride();
        r.rider.session.close();
        assertThat(r.driver.await("ride").path("riders").isEmpty()).isTrue();

        Ride again = ride();
        again.driver.session.close();
        assertThat(again.rider.await("ride").path("riders").isEmpty()).isTrue();
    }

    @Test
    @DisplayName("친구를 끊으면(커밋 뒤) 바로 내린다")
    void 친구_끊기() throws Exception {
        Ride r = ride();
        var res = api().send("DELETE", "/api/v1/me/friends/" + r.driverMember.id(), null, r.riderMember.session());
        assertThat(res.status()).isBetween(200, 204);
        assertThat(r.driver.await("ride").path("riders").isEmpty()).isTrue();
    }

    @Test
    @DisplayName("친구가 아니면 not-friend, 멀면 far, 손님이면 guest, 걷는 사람에게는 no-car")
    void 막히는_경우() throws Exception {
        Member d = member();
        Client driver = join(d, 10, 10, car(10, 10, 0, true));
        String driverId = driver.you;

        Client stranger = join(member(), 11, 10, null);
        stranger.send(ask(driverId));
        assertThat(stranger.await("ride.denied").path("reason").stringValue()).isEqualTo("not-friend");

        Member far = member();
        befriend(d, far);
        Client farC = join(far, 40, 10, null);
        farC.send(ask(driverId));
        assertThat(farC.await("ride.denied").path("reason").stringValue()).isEqualTo("far");

        Client guest = open(null);
        guest.send(hello(11, 10, null));
        guest.await("welcome");
        guest.send(ask(driverId));
        assertThat(guest.await("ride.denied").path("reason").stringValue()).isEqualTo("guest");

        Member walker = member();
        Member asker = member();
        befriend(walker, asker);
        Client w = join(walker, 0, 0, null);
        Client a = join(asker, 1, 0, null);
        a.send(ask(w.you));
        assertThat(a.await("ride.denied").path("reason").stringValue()).isEqualTo("no-car");
    }

    @Test
    @DisplayName("거절하면 declined, 수락 전 취소하면 운전자 팝업이 닫히고, 여럿이 탄다")
    void 거절_취소_여럿() throws Exception {
        Member d = member(), b = member(), c = member();
        befriend(d, b);
        befriend(d, c);
        Client driver = join(d, 10, 10, car(10, 10, 0, true));
        Client cb = join(b, 11, 10, null);
        Client cc = join(c, 9, 10, null);

        cb.send(ask(driver.you));
        String req = driver.await("ride.req").path("req").stringValue();
        driver.send(Map.of("t", "ride.answer", "req", req, "ok", false));
        assertThat(cb.await("ride.denied").path("reason").stringValue()).isEqualTo("declined");

        cc.send(ask(driver.you));
        String req2 = driver.await("ride.req").path("req").stringValue();
        cc.send(Map.of("t", "ride.cancel"));
        assertThat(driver.await("ride.req.gone").path("req").stringValue()).isEqualTo(req2);

        Thread.sleep(3_100); // 같은 상대에게 다시 보내려면 3초
        cc.send(ask(driver.you));
        driver.send(Map.of("t", "ride.answer", "req", driver.await("ride.req").path("req").stringValue(), "ok", true));
        driver.await("ride");

        cb.send(ask(driver.you));
        driver.send(Map.of("t", "ride.answer", "req", driver.await("ride.req").path("req").stringValue(), "ok", true));
        awaitRiders(cb, 2); // cc 가 탈 때 받은 알림(1명)은 건너뜀

        // 한 명이 내리면 그 사람만, 운전자가 차를 넣으면 남은 사람 전부 내린다
        cc.send(Map.of("t", "ride.leave"));
        awaitRiders(cb, 1);
        driver.send(move(10, 10, null));
        awaitRiders(cb, 0);
    }

    @Test
    @DisplayName("동승자를 태운 채로는 차를 바꿀 수 없다")
    void 타는_동안_차_바꾸기_막기() throws Exception {
        Ride r = ride();
        r.driver.send(Map.of("t", "vehicle", "id", java.util.UUID.randomUUID().toString()));
        JsonNode denied = r.driver.await("denied");
        assertThat(denied.path("reason").stringValue()).isEqualTo("busy");
    }

    // --- 준비 ---------------------------------------------------------------

    private record Member(String session, String id) {
    }

    private record Ride(Member driverMember, Member riderMember, Client driver, Client rider, String driverId, String riderId) {
    }

    /** 친구 둘: 운전자는 (10,10) 에서 운전 중, 동승자는 옆에서 타기 요청 → 수락 */
    private Ride ride() throws Exception {
        Member d = member(), b = member();
        befriend(d, b);
        Client driver = join(d, 10, 10, car(10, 10, 0, true));
        Client rider = join(b, 12, 10, null);
        rider.send(ask(driver.you));
        JsonNode req = driver.await("ride.req");
        assertThat(req.path("from").stringValue()).isEqualTo(rider.you);
        driver.send(Map.of("t", "ride.answer", "req", req.path("req").stringValue(), "ok", true));
        JsonNode on = rider.await("ride");
        assertThat(on.path("driver").stringValue()).isEqualTo(driver.you);
        assertThat(on.path("riders").get(0).stringValue()).isEqualTo(rider.you);
        driver.await("ride"); // 운전자도 같은 알림을 받음 (뒤 테스트가 끝 알림을 기다릴 때 헷갈리지 않게 비움)
        return new Ride(d, b, driver, rider, driver.you, rider.you);
    }

    /** riders 가 n 명인 ride 알림 (앞선 알림은 건너뜀) */
    private JsonNode awaitRide(Client c, int n) throws Exception {
        long until = System.currentTimeMillis() + 5_000;
        while (System.currentTimeMillis() < until) {
            JsonNode m = c.await("ride");
            if (m.path("riders").size() == n) {
                return m;
            }
        }
        throw new AssertionError("riders " + n + "명 알림이 오지 않았어요");
    }

    /** 여럿 중 먼저 type 메시지를 받은 쪽의 그 메시지 */
    private static JsonNode firstOf(List<Client> cs, String type) throws Exception {
        long until = System.currentTimeMillis() + 5_000;
        while (System.currentTimeMillis() < until) {
            for (Client c : cs) {
                JsonNode m = c.inbox.poll(20, TimeUnit.MILLISECONDS);
                if (m != null && type.equals(m.path("t").stringValue())) {
                    return m;
                }
            }
        }
        throw new AssertionError(type + " 메시지가 오지 않았어요");
    }

    /** riders 가 n 명인 ride 알림이 올 때까지 (앞선 알림은 건너뜀) */
    private void awaitRiders(Client c, int n) throws Exception {
        long until = System.currentTimeMillis() + 5_000;
        int last = -1;
        while (System.currentTimeMillis() < until) {
            last = c.await("ride").path("riders").size();
            if (last == n) {
                return;
            }
        }
        assertThat(last).isEqualTo(n);
    }

    private void befriend(Member a, Member b) {
        jdbc.update("INSERT INTO friendships(requester_id, addressee_id, status, accepted_at) VALUES (?::uuid, ?::uuid, 'ACCEPTED', now())", a.id(), b.id());
    }

    private Member member() {
        String session = api().newSession();
        String id = (String) api().send("GET", "/api/v1/me", null, session).child("player").get("id");
        return new Member(session, id);
    }

    private Client join(Member m, double x, double z, Map<String, Object> car) throws Exception {
        Client c = open(m.session());
        c.send(hello(x, z, car));
        c.you = c.await("welcome").path("you").stringValue();
        return c;
    }

    class Client extends TextWebSocketHandler {
        final BlockingQueue<JsonNode> inbox = new LinkedBlockingQueue<>();
        WebSocketSession session;
        String you;

        void send(Map<String, Object> msg) throws Exception {
            session.sendMessage(new TextMessage(mapper.writeValueAsString(msg)));
        }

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
            inbox.add(mapper.readTree(message.getPayload()));
        }
    }

    private Client open(String cookie) throws Exception {
        Client c = new Client();
        WebSocketHttpHeaders headers = new WebSocketHttpHeaders();
        if (cookie != null) {
            headers.add("Cookie", cookie);
        }
        c.session = new StandardWebSocketClient()
                .execute(c, headers, URI.create("ws://localhost:" + port + "/ws/island")).get(5, TimeUnit.SECONDS);
        clients.add(c);
        return c;
    }

    private static Map<String, Object> hello(double x, double z, Map<String, Object> car) {
        Map<String, Object> m = new LinkedHashMap<>(Map.of("t", "hello", "name", "주민",
                "look", Map.of("type", "cat"), "x", x, "z", z, "pl", "world"));
        m.put("car", car);
        return m;
    }

    private static Map<String, Object> move(double x, double z, Map<String, Object> car) {
        Map<String, Object> m = new LinkedHashMap<>(Map.of("t", "move", "x", x, "y", 0, "z", z, "yaw", 0, "a", "sit", "pl", "world"));
        m.put("car", car);
        return m;
    }

    private static Map<String, Object> ask(String to) {
        return Map.of("t", "ride.ask", "to", to);
    }

    private static Map<String, Object> car(double x, double z, double h, boolean driving) {
        return Map.of("x", x, "z", z, "h", h, "d", driving);
    }

    private static JsonNode find(JsonNode players, String id) {
        for (JsonNode p : players) {
            if (p.path("id").stringValue().equals(id)) {
                return p;
            }
        }
        return null;
    }

    private static JsonNode awaitState(Client c, String id, java.util.function.Predicate<JsonNode> ok) throws Exception {
        while (true) {
            JsonNode p = find(c.await("state").path("ps"), id);
            if (p != null && ok.test(p)) {
                return p;
            }
        }
    }
}
