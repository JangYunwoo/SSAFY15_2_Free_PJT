package com.ssafy.seoulisland;

import static org.assertj.core.api.Assertions.assertThat;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import javax.imageio.ImageIO;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.handler.TextWebSocketHandler;

import com.ssafy.seoulisland.generation.validation.GlbFixtures;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 다른 주민의 AI 차가 섬에서 보이는지 (/ws/island).
 *
 * <p>계정 둘을 실제 로그인 세션으로 만들고, A 는 생성 → 저장 → 동글서울 활성 차량 지정까지 실제 API 로 거친다.
 * 그 뒤 WebSocket 을 세션 쿠키와 함께 열어 B 가 A 의 차를 받는지 본다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class IslandVehicleSyncTest {

    private static final String WORKER_ID = "test-worker";
    private static final String WORKER_SECRET = "test-worker-secret";

    @LocalServerPort
    int port;

    @Autowired
    JsonMapper mapper;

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
    @DisplayName("A 가 고른 AI 차가 늦게 들어온 B 에게 모델·위치·회전과 함께 보인다")
    void 늦게_들어와도_A의_차가_보인다() throws Exception {
        Member a = memberWithVehicle();
        Client ca = open(a.session());
        ca.send(hello(a.assetId(), car(12.5, -4.25, 1.57, false)));
        String aid = ca.await("welcome").path("you").stringValue();

        Member b = member();
        Client cb = open(b.session());
        cb.send(hello(null, null));
        JsonNode seen = find(cb.await("welcome").path("players"), aid);

        assertThat(seen).isNotNull();
        assertThat(seen.path("v").path("id").stringValue()).isEqualTo(a.assetId());
        assertThat(seen.path("v").path("tpl").path("code").stringValue()).isEqualTo("seoul-car");
        assertThat(seen.path("car").path("x").asDouble()).isEqualTo(12.5);
        assertThat(seen.path("car").path("z").asDouble()).isEqualTo(-4.25);
        assertThat(seen.path("car").path("h").asDouble()).isEqualTo(1.57);
        assertThat(seen.path("car").path("d").asBoolean()).isFalse();

        // 받은 주소로 실제 GLB 를 받을 수 있다
        String glb = seen.path("v").path("glb").stringValue();
        HttpResponse<byte[]> res = HttpClient.newHttpClient().send(
                HttpRequest.newBuilder(URI.create(glb)).GET().build(), HttpResponse.BodyHandlers.ofByteArray());
        assertThat(res.statusCode()).isEqualTo(200);
        assertThat(new String(res.body(), 0, 4)).isEqualTo("glTF");
    }

    @Test
    @DisplayName("A 가 저장한 그린 탈것을 소환하면 B 에게 dv 로 보이고, 늦게 들어와도 보이고, 내리면 null 이 된다")
    void 그린_탈것_공유() throws Exception {
        Member a = member();
        java.util.UUID op = java.util.UUID.randomUUID(), drawn = java.util.UUID.randomUUID();
        jdbc.update("INSERT INTO business_operations(id, actor_player_id, operation_type, idempotency_key, request_hash, status) VALUES (?, ?::uuid, 'SEED', ?, ?, 'COMMITTED')",
                op, a.id(), "seed-" + op, "0".repeat(64));
        jdbc.update("INSERT INTO drawn_vehicles(id, owner_player_id, name, generator_version, mesh_json, look_json, model_code, business_operation_id) VALUES (?, ?::uuid, 'seed', 1, '{}', '{}', 'open-common', ?)",
                drawn, a.id(), op);
        Client ca = open(a.session());
        ca.send(hello(null, car(3, 4, 0, true)));
        String aid = ca.await("welcome").path("you").stringValue();
        Client cb = open(member().session());
        cb.send(hello(null, null));
        assertThat(find(cb.await("welcome").path("players"), aid).path("dv").isNull()).isTrue();

        Res selected = api().send("PUT", "/api/v1/me/drawn-vehicles/" + drawn + "/active", null, a.session());
        assertThat(selected.status()).as("소환: %s", selected.body()).isEqualTo(200);
        JsonNode shown = cb.await("drawn");
        assertThat(shown.path("id").stringValue()).isEqualTo(aid);
        assertThat(shown.path("dv").path("id").stringValue()).isEqualTo(drawn.toString());
        assertThat(shown.path("dv").path("r").asLong()).isEqualTo(jdbc.queryForObject("SELECT revision FROM drawn_vehicles WHERE id = ?", Long.class, drawn));

        Client late = open(member().session());
        late.send(hello(null, null));
        assertThat(find(late.await("welcome").path("players"), aid).path("dv").path("id").stringValue()).isEqualTo(drawn.toString());

        assertThat(api().send("DELETE", "/api/v1/me/drawn-vehicles/active", null, a.session()).status()).isEqualTo(204);
        JsonNode gone = cb.await("drawn");
        assertThat(gone.path("id").stringValue()).isEqualTo(aid);
        assertThat(gone.path("dv").isNull()).isTrue();
    }

    @Test
    @DisplayName("성능 모델(차종·등급)을 적용하면 B 화면의 A 차종 외형이 커밋 뒤 바로 바뀐다")
    void 차종_외형_동기화() throws Exception {
        Member a = memberWithVehicle();
        Client ca = open(a.session());
        ca.send(hello(a.assetId(), car(1, 2, 0, false)));
        String aid = ca.await("welcome").path("you").stringValue();
        Client cb = open(member().session());
        cb.send(hello(null, null));
        JsonNode before = find(cb.await("welcome").path("players"), aid);
        assertThat(before.path("v").path("tpl").path("bodyClass").stringValue()).isEqualTo("OPEN");
        assertThat(before.path("v").path("tpl").path("grade").stringValue()).isEqualTo("COMMON");

        // 산 모델만 적용된다 (서버가 소유 확인)
        jdbc.update("UPDATE players SET coin_balance = 100000 WHERE id = ?::uuid", a.id());
        Res bought = api().sendWithHeaders("POST", "/api/v1/me/vehicle-models/super-italia/purchase", null,
                Map.of("Idempotency-Key", java.util.UUID.randomUUID().toString(), "Cookie", a.session()));
        assertThat(bought.status()).as("구매: %s", bought.body()).isEqualTo(201);
        Res applied = api().send("PUT", "/api/v1/me/vehicles/" + a.assetId() + "/model",
                Map.of("modelCode", "super-italia"), a.session());
        assertThat(applied.status()).as("적용: %s", applied.body()).isEqualTo(200);

        JsonNode v = cb.await("vehicle");
        assertThat(v.path("id").stringValue()).isEqualTo(aid);
        assertThat(v.path("v").path("vehicleAssetId").stringValue()).isEqualTo(a.assetId());
        assertThat(v.path("v").path("tpl").path("bodyClass").stringValue()).isEqualTo("SPORTS");
        assertThat(v.path("v").path("tpl").path("grade").stringValue()).isEqualTo("PREMIUM");
        assertThat(v.path("v").path("tpl").path("code").stringValue()).isEqualTo("seoul-car");

        // 늦게 들어온 C 도 같은 차종으로 본다
        Client cc = open(member().session());
        cc.send(hello(null, null));
        JsonNode late = find(cc.await("welcome").path("players"), aid);
        assertThat(late.path("v").path("tpl").path("bodyClass").stringValue()).isEqualTo("SPORTS");
    }

    @Test
    @DisplayName("절차형 차의 장착 꾸미기 색(차체·보조·마감)이 B 에게 보이고, 장착 preset 을 고치면 커밋 뒤 바뀐다")
    @SuppressWarnings("unchecked")
    void 꾸미기_색_동기화() throws Exception {
        Member a = memberWithBaseVehicle();
        Client ca = open(a.session());
        ca.send(hello(a.assetId(), car(3, 4, 0, false)));
        String aid = ca.await("welcome").path("you").stringValue();
        Client cb = open(member().session());
        cb.send(hello(null, null));
        JsonNode look = find(cb.await("welcome").path("players"), aid).path("v").path("tpl").path("look");
        assertThat(look.path("b").stringValue()).isEqualTo("#FF8FA3");
        assertThat(look.path("s").stringValue()).isEqualTo("#FFFFFF");
        assertThat(look.path("f").stringValue()).isEqualTo("matte");
        assertThat(look.has("decals")).as("스티커 · 업로드 파일은 보내지 않음").isFalse();

        // 장착 중인 preset 의 색을 고친다 → B 가 새 색을 받는다
        String presetId = jdbc.queryForObject(
                "SELECT active_customization_id::text FROM vehicle_instances WHERE owned_asset_id = ?::uuid",
                String.class, a.assetId());
        Res got = api().send("GET", "/api/v1/customizations/" + presetId, null, a.session());
        Map<String, Object> data = new LinkedHashMap<>((Map<String, Object>) got.body().get("data"));
        data.put("bodyColor", "#123456");
        data.put("secondaryColor", "#ABCDEF");
        data.put("finish", "glossy");
        Res patched = api().send("PATCH", "/api/v1/customizations/" + presetId,
                Map.of("version", ((Number) got.body().get("version")).longValue(), "data", data), a.session());
        assertThat(patched.status()).as("수정: %s", patched.body()).isEqualTo(200);

        JsonNode v = cb.await("vehicle");
        assertThat(v.path("id").stringValue()).isEqualTo(aid);
        JsonNode next = v.path("v").path("tpl").path("look");
        assertThat(next.path("b").stringValue()).isEqualTo("#123456");
        assertThat(next.path("s").stringValue()).isEqualTo("#ABCDEF");
        assertThat(next.path("f").stringValue()).isEqualTo("glossy");
        assertThat(next.path("k").stringValue()).isNotEqualTo(look.path("k").stringValue());
        assertThat(next.has("art")).as("스티커 그림(cache)이 아직 없으면 색만").isFalse();

        // 장착 preset 의 두 면 cache PNG(지금 차종 OPEN 으로 합성)가 붙으면 B 가 서명 주소 · 해시를 받는다 (원본 업로드 · 저장 키 아님)
        long version = ((Number) patched.body().get("version")).longValue();
        byte[] mask = com.ssafy.seoulisland.support.CustomizationFixtures.shared("templates/seoul-car/v1/body-mask.png");
        String hash = "577193f56a9303ca0c4d22961a6975e272906f1be6b9b6d6bbd4d859f83b7053";
        for (String side : List.of("left", "right")) {
            String file = upload(a, mask);
            Res put = api().send("PUT", "/api/v1/customizations/" + presetId + "/artifacts/" + side,
                    Map.of("version", version, "fileId", file, "rawRgbaSha256", hash, "bodyClass", "OPEN"), a.session());
            assertThat(put.status()).as("cache: %s", put.body()).isEqualTo(200);
        }
        JsonNode withArt = null;
        for (int i = 0; i < 3 && (withArt == null || !withArt.has("art")); i++) {
            withArt = cb.await("vehicle").path("v").path("tpl").path("look");
        }
        assertThat(withArt.path("art").path("l").path("h").stringValue()).isEqualTo(hash);
        assertThat(withArt.path("art").path("r").path("u").stringValue()).startsWith("http");
        String sourceKey = jdbc.queryForObject("SELECT storage_key FROM uploaded_files u JOIN vehicle_customization_artifacts a"
                + " ON a.file_id = u.id WHERE a.customization_id = ?::uuid AND a.side = 'left'", String.class, presetId);
        assertThat(withArt.toString()).as("저장 키는 보내지 않음").doesNotContain("\"" + sourceKey + "\"");
    }

    /** presign → PUT → finalize (CustomizationFixtures 와 같은 경로) */
    private String upload(Member m, byte[] body) {
        return new com.ssafy.seoulisland.support.CustomizationFixtures(api(), jdbc)
                .upload(new com.ssafy.seoulisland.support.CustomizationFixtures.Player(m.session(), m.id()), body, "image/png");
    }

    @Test
    @DisplayName("A 가 차를 몰면 B 화면에 차 위치·방향·타는 중이 따라간다")
    void 차_위치와_회전이_따라간다() throws Exception {
        Member a = memberWithVehicle();
        Client ca = open(a.session());
        ca.send(hello(a.assetId(), car(0, 0, 0, false)));
        String aid = ca.await("welcome").path("you").stringValue();
        Client cb = open(member().session());
        cb.send(hello(null, null));
        cb.await("welcome");

        Map<String, Object> move = new LinkedHashMap<>(Map.of("t", "move", "x", 30.0, "y", 0.3, "z", 40.0,
                "yaw", 2.0, "a", "sit", "pl", "world"));
        move.put("car", car(30.4, 40.2, -2.25, true));
        ca.send(move);

        JsonNode moved = awaitState(cb, aid);
        assertThat(moved.path("car").path("x").asDouble()).isEqualTo(30.4);
        assertThat(moved.path("car").path("z").asDouble()).isEqualTo(40.2);
        assertThat(moved.path("car").path("h").asDouble()).isEqualTo(-2.25);
        assertThat(moved.path("car").path("d").asBoolean()).isTrue();

        // 차를 집어넣으면 (car:null) 차 자리도 사라진다
        Map<String, Object> away = new LinkedHashMap<>(move);
        away.put("x", 31.0);
        away.put("car", null);
        ca.send(away);
        assertThat(awaitState(cb, aid).path("car").isNull()).isTrue();
    }

    @Test
    @DisplayName("나가면 차도 사라지고, 다시 들어오면 타던 차 그대로 한 대만 보인다")
    void 퇴장과_재접속() throws Exception {
        Member a = memberWithVehicle();
        Client watcher = open(member().session());
        watcher.send(hello(null, null));
        watcher.await("welcome");

        Client first = open(a.session());
        first.send(hello(a.assetId(), car(5, 5, 0, false)));
        String firstId = first.await("welcome").path("you").stringValue();
        assertThat(watcher.await("join").path("p").path("v").path("id").stringValue()).isEqualTo(a.assetId());

        first.session.close();
        assertThat(watcher.await("leave").path("id").stringValue()).isEqualTo(firstId);

        Client again = open(a.session());
        again.send(hello(a.assetId(), car(6, 7, 0.5, false)));
        String againId = again.await("welcome").path("you").stringValue();
        JsonNode join = watcher.await("join").path("p");
        assertThat(join.path("id").stringValue()).isEqualTo(againId);
        assertThat(join.path("v").path("id").stringValue()).isEqualTo(a.assetId());
        assertThat(join.path("car").path("x").asDouble()).isEqualTo(6.0);

        // 같은 계정이 창을 하나 더 열면 예전 창은 나가서 차가 두 대 보이지 않는다
        Client third = open(a.session());
        third.send(hello(a.assetId(), null));
        third.await("welcome");
        assertThat(again.await("bye").path("reason").stringValue()).isEqualTo("duplicate");
        assertThat(watcher.await("leave").path("id").stringValue()).isEqualTo(againId);
    }

    @Test
    @DisplayName("같은 차 바꿈 메시지가 여러 번 와도 한 번만 알린다")
    void 중복_메시지() throws Exception {
        Member a = memberWithVehicle();
        Client ca = open(a.session());
        ca.send(hello(null, null));
        String aid = ca.await("welcome").path("you").stringValue();
        Client cb = open(member().session());
        cb.send(hello(null, null));
        cb.await("welcome");

        ca.send(Map.of("t", "vehicle", "id", a.assetId()));
        ca.send(Map.of("t", "vehicle", "id", a.assetId()));
        ca.send(Map.of("t", "vehicle", "id", a.assetId()));

        JsonNode v = cb.await("vehicle");
        assertThat(v.path("id").stringValue()).isEqualTo(aid);
        assertThat(v.path("v").path("id").stringValue()).isEqualTo(a.assetId());
        assertThat(cb.none("vehicle", 800)).as("두 번째부터는 알리지 않음").isTrue();
        assertThat(ca.none("denied", 100)).isTrue();

        // 기본 차로 돌아가기도 알린다 (v:null)
        Map<String, Object> reset = new LinkedHashMap<>();
        reset.put("t", "vehicle");
        reset.put("id", null);
        ca.send(reset);
        assertThat(cb.await("vehicle").path("v").isNull()).isTrue();
    }

    @Test
    @DisplayName("남의 차 id 를 보내면 거절되고, 손님은 AI 차를 띄울 수 없다")
    void 남의_차는_못_띄운다() throws Exception {
        Member a = memberWithVehicle();
        Member b = member();
        Client watcher = open(member().session());
        watcher.send(hello(null, null));
        watcher.await("welcome");

        Client cb = open(b.session());
        cb.send(hello(a.assetId(), null)); // 들어올 때부터 남의 차
        assertThat(cb.await("denied").path("reason").stringValue()).isEqualTo("not-owner");
        String bid = cb.await("welcome").path("you").stringValue();
        assertThat(watcher.await("join").path("p").path("v").isNull()).isTrue();

        Thread.sleep(600); // 차 바꿈 간격
        cb.send(Map.of("t", "vehicle", "id", a.assetId()));
        assertThat(cb.await("denied").path("reason").stringValue()).isEqualTo("not-owner");
        assertThat(watcher.none("vehicle", 600)).isTrue();

        // B 가 차를 움직여도 B 자기 차 자리만 바뀐다 (A 의 상태에 닿는 메시지가 없음)
        Map<String, Object> move = new LinkedHashMap<>(Map.of("t", "move", "x", 1.0, "z", 1.0, "yaw", 0, "a", "idle", "pl", "world"));
        move.put("car", car(2, 2, 0, false));
        move.put("id", "r1"); // 다른 주민 id 를 끼워 넣어도 무시
        cb.send(move);
        JsonNode state = awaitState(watcher, bid);
        assertThat(state.path("car").path("x").asDouble()).isEqualTo(2.0);
        assertThat(state.path("v").isMissingNode()).isTrue();

        Client guest = open(null);
        guest.send(Map.of("t", "hello", "name", "손님", "vehicle", a.assetId()));
        assertThat(guest.await("denied").path("reason").stringValue()).isEqualTo("login");
        assertThat(guest.await("welcome").path("vehicle").isNull()).isTrue();
    }

    @Test
    @DisplayName("검사를 통과하지 못한 모델이면 차는 인정하되 GLB 없이 내려서 기본 차로 그린다")
    void 미검증_모델은_기본_차() throws Exception {
        Member a = memberWithVehicle();
        jdbc.update("""
                UPDATE generation_artifacts SET validation_status='FAILED'
                 WHERE id = (SELECT generation_artifact_id FROM generated_assets WHERE owned_asset_id=?::uuid)
                """, a.assetId());

        Client ca = open(a.session());
        ca.send(hello(a.assetId(), null));
        String aid = ca.await("welcome").path("you").stringValue();
        Client cb = open(member().session());
        cb.send(hello(null, null));
        JsonNode seen = find(cb.await("welcome").path("players"), aid);

        assertThat(seen.path("v").path("id").stringValue()).isEqualTo(a.assetId());
        assertThat(seen.path("v").path("glb").isNull()).isTrue();
    }

    // --- 접속 ---------------------------------------------------------------

    class Client extends TextWebSocketHandler {
        final BlockingQueue<JsonNode> inbox = new LinkedBlockingQueue<>();
        WebSocketSession session;
        volatile CloseStatus closed;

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

        /** ms 동안 이 종류의 메시지가 안 오면 true */
        boolean none(String type, long ms) throws Exception {
            long until = System.currentTimeMillis() + ms;
            while (System.currentTimeMillis() < until) {
                JsonNode m = inbox.poll(50, TimeUnit.MILLISECONDS);
                if (m != null && type.equals(m.path("t").stringValue())) {
                    return false;
                }
            }
            return true;
        }

        @Override
        protected void handleTextMessage(WebSocketSession s, TextMessage message) {
            inbox.add(mapper.readTree(message.getPayload()));
        }

        @Override
        public void afterConnectionClosed(WebSocketSession s, CloseStatus status) {
            closed = status;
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

    private static Map<String, Object> hello(String vehicle, Map<String, Object> car) {
        Map<String, Object> m = new LinkedHashMap<>(Map.of("t", "hello", "name", "주민",
                "look", Map.of("type", "cat"), "x", 0, "z", 0, "pl", "world"));
        if (vehicle != null) {
            m.put("vehicle", vehicle);
        }
        m.put("car", car);
        return m;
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

    private static JsonNode awaitState(Client c, String id) throws Exception {
        while (true) {
            JsonNode p = find(c.await("state").path("ps"), id);
            if (p != null) {
                return p;
            }
        }
    }

    // --- 계정·차 준비 (SaveApiTest 와 같은 실제 경로) ----------------------

    private record Member(String session, String id, String assetId) {
    }

    private Member member() {
        String session = api().newSession();
        String id = (String) api().send("GET", "/api/v1/me", null, session).child("player").get("id");
        return new Member(session, id, null);
    }

    private Member memberWithVehicle() {
        Member m = member();
        String jobId = finishedJob(m);
        Res saved = api().sendWithHeaders("POST", "/api/v1/generation-jobs/" + jobId + "/save", null,
                Map.of("Idempotency-Key", java.util.UUID.randomUUID().toString(), "Cookie", m.session()));
        assertThat(saved.status()).as("저장: %s", saved.body()).isEqualTo(201);
        String assetId = (String) saved.body().get("assetId");
        String worldId = jdbc.queryForObject("SELECT id::text FROM worlds WHERE code='seoul-island'", String.class);
        Res chosen = api().send("PUT", "/api/v1/me/worlds/" + worldId + "/active-vehicle",
                Map.of("vehicleAssetId", assetId), m.session());
        assertThat(chosen.status()).isEqualTo(200);
        return new Member(m.session(), m.id(), assetId);
    }

    /** 무료 절차형 기준 차를 받아 동글서울 활성 차로 */
    private Member memberWithBaseVehicle() {
        Member m = member();
        Res base = api().sendWithHeaders("POST", "/api/v1/me/base-vehicle", null,
                Map.of("Idempotency-Key", java.util.UUID.randomUUID().toString(), "Cookie", m.session()));
        assertThat(base.status()).as("기준 차: %s", base.body()).isIn(200, 201);
        String assetId = (String) base.body().get("vehicleAssetId");
        String worldId = jdbc.queryForObject("SELECT id::text FROM worlds WHERE code='seoul-island'", String.class);
        Res chosen = api().send("PUT", "/api/v1/me/worlds/" + worldId + "/active-vehicle",
                Map.of("vehicleAssetId", assetId), m.session());
        assertThat(chosen.status()).as("활성: %s", chosen.body()).isEqualTo(200);
        return new Member(m.session(), m.id(), assetId);
    }

    @SuppressWarnings("unchecked")
    private String finishedJob(Member buyer) {
        jdbc.update("""
                UPDATE generation_jobs
                   SET status='CANCELLED', finished_at=COALESCE(finished_at, now()),
                       leased_by=NULL, lease_token_hash=NULL, lease_expires_at=NULL
                 WHERE status NOT IN ('SUCCEEDED','FAILED','TIMEOUT','CANCELLED')
                """);
        byte[] png = png();
        Res presign = api().send("POST", "/api/v1/uploads/presign", Map.of(
                "mimeType", "image/png", "sizeBytes", png.length,
                "checksum", ApiClient.sha256(png)), buyer.session());
        api().uploadTo((String) presign.body().get("uploadUrl"), (String) presign.body().get("method"),
                (Map<String, String>) presign.body().get("requiredHeaders"), png);
        String fileId = (String) presign.body().get("fileId");
        api().send("POST", "/api/v1/uploads/" + fileId + "/finalize", null, buyer.session());
        Res created = com.ssafy.seoulisland.support.GenerationFixtures.submit(api(), Map.of("inputs", List.of(Map.of("fileId", fileId, "viewRole", "FRONT"))), buyer.session());
        assertThat(created.status()).as("작업 생성: %s", created.body()).isEqualTo(202);
        String jobId = (String) created.body().get("jobId");

        Res claimed = api().sendWithHeaders("POST", "/internal/v1/generation-jobs/claim", com.ssafy.seoulisland.support.GenerationFixtures.workerReadyBody(), workerHeaders(null));
        Map<String, Object> model = (Map<String, Object>) claimed.child("upload").get("model");
        Map<String, Object> thumbnail = (Map<String, Object>) claimed.child("upload").get("thumbnail");
        byte[] glb = GlbFixtures.car();
        api().uploadTo((String) model.get("url"), (String) model.get("method"),
                (Map<String, String>) model.get("requiredHeaders"), glb);
        api().uploadTo((String) thumbnail.get("url"), (String) thumbnail.get("method"),
                (Map<String, String>) thumbnail.get("requiredHeaders"), png);
        api().sendWithHeaders("POST", "/internal/v1/generation-jobs/" + jobId + "/complete", Map.of(
                "modelFileId", model.get("fileId"),
                "thumbnailFileId", thumbnail.get("fileId"),
                "polygonCount", 1000, "fileSizeBytes", glb.length,
                "widthM", "1.80", "heightM", "1.45", "lengthM", "4.30",
                "metadata", Map.of("seed", 1234)),
                workerHeaders((String) claimed.body().get("leaseToken")));
        return jobId;
    }

    private static Map<String, String> workerHeaders(String leaseToken) {
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("X-Worker-Id", WORKER_ID);
        headers.put("X-Worker-Secret", WORKER_SECRET);
        if (leaseToken != null) {
            headers.put("X-Lease-Token", leaseToken);
        }
        return headers;
    }

    private static byte[] png() {
        try {
            BufferedImage image = new BufferedImage(64, 48, BufferedImage.TYPE_INT_RGB);
            for (int x = 0; x < 64; x++) {
                for (int y = 0; y < 48; y++) {
                    image.setRGB(x, y, (x * 13 + y * 7) & 0xFFFFFF);
                }
            }
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            ImageIO.write(image, "png", out);
            return out.toByteArray();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }
}
