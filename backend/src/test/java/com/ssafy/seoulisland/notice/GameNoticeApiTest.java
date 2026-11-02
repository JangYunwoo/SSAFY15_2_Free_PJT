package com.ssafy.seoulisland.notice;

import static org.assertj.core.api.Assertions.assertThat;

import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.AdminFixtures.Who;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;
import java.net.URI;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.handler.TextWebSocketHandler;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 게임 공지: 섬 방송 · 공개 기록 · 회원별 밀린 공지와 [확인] 커서 · 상점 새 물건 감지. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class GameNoticeApiTest {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    @Value("${local.server.port}")
    int port;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    GameNoticeService notices;

    @Autowired
    NewShopItemsNotice newItems;

    private final List<WebSocketSession> sockets = new ArrayList<>();

    @AfterEach
    void cleanup() throws Exception {
        for (WebSocketSession s : sockets) {
            if (s.isOpen()) {
                s.sendMessage(new TextMessage("{\"t\":\"bye\"}"));
                s.close();
            }
        }
    }

    private ApiClient api() {
        return new ApiClient(port);
    }

    private AdminFixtures fx() {
        return new AdminFixtures(api(), jdbc);
    }

    private static String tag() {
        return UUID.randomUUID().toString().substring(0, 8);
    }

    @SuppressWarnings("unchecked")
    private static List<String> titles(Res res) {
        return res.list("items").stream().map(o -> String.valueOf(((Map<String, Object>) o).get("title"))).toList();
    }

    @SuppressWarnings("unchecked")
    private static long idOf(Res res, String title) {
        return res.list("items").stream().map(o -> (Map<String, Object>) o).filter(m -> title.equals(m.get("title")))
                .map(m -> ((Number) m.get("id")).longValue()).findFirst().orElseThrow();
    }

    @Test
    @DisplayName("공지는 섬에 있는 모두에게 가고, 로그인 없이 기록에서 보인다")
    void 방송과_기록() throws Exception {
        Listener guest = new Listener().open(null);
        guest.await("welcome");
        String title = "방송 " + tag();

        assertThat(notices.post(GameNoticeService.Kind.LOTTO, title, "당첨 번호 1 · 2 · 3", Map.of("roundNo", 1), "test:" + title)).isTrue();
        assertThat(notices.post(GameNoticeService.Kind.LOTTO, title, "두 번째", Map.of(), "test:" + title)).as("같은 dedupeKey").isFalse();

        JsonNode m = guest.await("notice");
        assertThat(m.path("notice").path("title").asString()).isEqualTo(title);
        assertThat(m.path("notice").path("kind").asString()).isEqualTo("LOTTO");
        Res list = api().send("GET", "/api/v1/notices", null, null);
        assertThat(list.status()).isEqualTo(200);
        assertThat(titles(list)).containsOnlyOnce(title);
    }

    @Test
    @DisplayName("섬에 없던 동안 온 공지는 밀린 공지로 오고, [확인] 하면 사라지며 커서는 되돌아가지 않는다")
    void 밀린_공지() {
        Who member = fx().member();
        String a = "밀림A " + tag(), b = "밀림B " + tag();
        notices.post(GameNoticeService.Kind.LOTTO, a, "", Map.of(), null);
        notices.post(GameNoticeService.Kind.NEW_ITEM, b, "", Map.of(), null);

        Res pending = fx().call(member, "GET", "/api/v1/me/notices/pending", null);
        assertThat(pending.status()).isEqualTo(200);
        assertThat(titles(pending)).containsSubsequence(a, b); // 오래된 것부터
        long idA = idOf(pending, a), idB = idOf(pending, b);

        assertThat(fx().call(member, "POST", "/api/v1/me/notices/seen", Map.of("upTo", idA)).status()).isEqualTo(200);
        assertThat(titles(fx().call(member, "GET", "/api/v1/me/notices/pending", null))).doesNotContain(a).contains(b);

        fx().call(member, "POST", "/api/v1/me/notices/seen", Map.of("upTo", idB));
        fx().call(member, "POST", "/api/v1/me/notices/seen", Map.of("upTo", idA)); // 늦게 온 요청
        assertThat(titles(fx().call(member, "GET", "/api/v1/me/notices/pending", null))).doesNotContain(a, b);
        assertThat(jdbc.queryForObject("SELECT seen_id FROM player_notice_cursors WHERE player_id = ?", Long.class, member.playerId()))
                .isGreaterThanOrEqualTo(idB);
    }

    @Test
    @DisplayName("가입하기 전 공지는 밀린 공지로 오지 않는다 (기록에는 있음) · 손님은 밀린 공지를 못 부른다")
    void 새_회원() {
        String old = "옛공지 " + tag();
        notices.post(GameNoticeService.Kind.LOTTO, old, "", Map.of(), null);
        Who member = fx().member();
        assertThat(titles(fx().call(member, "GET", "/api/v1/me/notices/pending", null))).doesNotContain(old);
        assertThat(titles(api().send("GET", "/api/v1/notices", null, null))).contains(old);
        assertThat(api().send("GET", "/api/v1/me/notices/pending", null, null).status()).isEqualTo(401);
    }

    @SuppressWarnings("unchecked")
    private static Object readOf(Res res, String title) {
        // 손님 목록에는 read 가 없다 (null) → 줄을 먼저 찾고 값을 꺼냄 (findFirst 는 null 을 못 담는다)
        return res.list("items").stream().map(o -> (Map<String, Object>) o).filter(m -> title.equals(m.get("title")))
                .findFirst().orElseThrow().get("read");
    }

    private static int unread(Res res) {
        return ((Number) res.body().get("unread")).intValue();
    }

    @Test
    @DisplayName("폰 공지 앱은 메일처럼 읽음 · 안 읽음을 센다 (가입 전 공지는 읽은 것 · 플레이 화면 [확인] 과는 따로 · 손님은 표시 없음)")
    void 읽음_안읽음() {
        String old = "읽음옛 " + tag();
        notices.post(GameNoticeService.Kind.LOTTO, old, "", Map.of(), null);
        Who member = fx().member();
        String a = "읽음A " + tag(), b = "읽음B " + tag();
        notices.post(GameNoticeService.Kind.LOTTO, a, "", Map.of(), null);
        notices.post(GameNoticeService.Kind.NEW_ITEM, b, "", Map.of(), null);

        Res list = fx().call(member, "GET", "/api/v1/notices", null);
        assertThat(readOf(list, old)).isEqualTo(true);
        assertThat(readOf(list, a)).isEqualTo(false);
        assertThat(readOf(list, b)).isEqualTo(false);
        assertThat(unread(list)).isEqualTo(2);
        assertThat(unread(fx().call(member, "GET", "/api/v1/me/notices/unread", null))).isEqualTo(2);

        // 플레이 화면 [확인] 은 읽음이 아니다
        fx().call(member, "POST", "/api/v1/me/notices/seen", Map.of("upTo", idOf(list, b)));
        assertThat(unread(fx().call(member, "GET", "/api/v1/me/notices/unread", null))).isEqualTo(2);

        Res read = fx().call(member, "POST", "/api/v1/me/notices/" + idOf(list, a) + "/read", null);
        assertThat(read.status()).isEqualTo(200);
        assertThat(unread(read)).isEqualTo(1);
        assertThat(unread(fx().call(member, "POST", "/api/v1/me/notices/" + idOf(list, a) + "/read", null))).as("두 번 읽어도").isEqualTo(1);
        assertThat(readOf(fx().call(member, "GET", "/api/v1/notices", null), a)).isEqualTo(true);
        Res missing = fx().call(member, "POST", "/api/v1/me/notices/999999999/read", null);
        assertThat(missing.status()).isEqualTo(404);
        assertThat(missing.body().get("code")).isEqualTo("NOTICE_NOT_FOUND");
        Res invalidSeen = fx().call(member, "POST", "/api/v1/me/notices/seen", Map.of());
        assertThat(invalidSeen.status()).isEqualTo(400);
        assertThat(invalidSeen.body().get("code")).isEqualTo("INVALID_REQUEST");

        assertThat(unread(fx().call(member, "POST", "/api/v1/me/notices/read-all", null))).isZero();
        Res after = fx().call(member, "GET", "/api/v1/notices", null);
        assertThat(unread(after)).isZero();
        assertThat(readOf(after, b)).isEqualTo(true);

        Res guest = api().send("GET", "/api/v1/notices", null, null);
        assertThat(readOf(guest, a)).isNull();
        assertThat(guest.body()).doesNotContainKey("unread");
        assertThat(api().send("POST", "/api/v1/me/notices/read-all", null, null).status()).isEqualTo(401);
    }

    @Test
    @DisplayName("서버가 켜질 때 처음 보는 상점 물건은 공지 하나로 알리고, 다음 번엔 다시 알리지 않는다")
    void 상점_새_물건() {
        // 켜질 때 이미 다 채워져 있음 → 하나를 지워서 '배포로 새로 생긴 물건' 처럼
        String code = jdbc.queryForObject("SELECT code FROM shop_items_seen WHERE source = 'item' ORDER BY code LIMIT 1", String.class);
        jdbc.update("DELETE FROM shop_items_seen WHERE source = 'item' AND code = ?", code);

        List<NewShopItemsNotice.Item> added = newItems.check();
        assertThat(added).extracting(NewShopItemsNotice.Item::code).containsExactly(code);
        String name = added.getFirst().name();
        assertThat(jdbc.queryForObject("SELECT body FROM game_notices WHERE kind = 'NEW_ITEM' ORDER BY id DESC LIMIT 1", String.class))
                .contains(name);

        assertThat(newItems.check()).isEmpty();
    }

    /** NewShopItemsNotice 의 부동산 매물 조건 (p = property_parcels) */
    private static final String PROPERTY_LISTED = """
            p.sale_status <> 'DISABLED' AND p.property_class NOT IN ('SHOP','FARMLAND') AND p.parcel_code NOT LIKE 'FARMISLAND-F%'
            AND p.parcel_code NOT LIKE 'FARMTOWER-%' AND p.parcel_code NOT LIKE 'HOMESITE-%'""";
    /** shop_items_seen s 의 줄이 지금 상점에 보이는 물건인지 (json 상점은 늘 보임) */
    private static final String VISIBLE = """
            (s.source NOT IN ('property','vehicle')
             OR s.source = 'property' AND EXISTS (SELECT 1 FROM property_parcels p WHERE COALESCE(p.building_code, p.parcel_code) = s.code AND\s"""
            + PROPERTY_LISTED + """
            )
             OR s.source = 'vehicle' AND EXISTS (SELECT 1 FROM vehicle_models v WHERE v.model_code = s.code AND v.status = 'ACTIVE' AND NOT v.starter))""";

    @Test
    @DisplayName("옷가게 · 미용실 · 성형외과 · 농장 상점 · 부동산 · 자동차에 새로 들어온 것도 가게 이름과 함께 공지된다")
    void 가게마다_새_물건() {
        newItems.check(); // 다른 테스트가 넣어 둔 물건은 먼저 본 것으로 (이 테스트는 지운 한 개만 본다)
        for (String source : List.of("outfit", "seed", "property", "vehicle")) {
            // 지금 상점에 실제로 보이는 물건 중 하나 (숨김 · 은퇴한 차, 막힌 매물은 다시 넣어도 공지 대상이 아니다)
            String code = jdbc.queryForObject("SELECT code FROM shop_items_seen s WHERE source = ? AND " + VISIBLE + " ORDER BY code LIMIT 1",
                    String.class, source);
            // 상점에 물건이 하나뿐이면(차: super-italia) 지우는 순간 그 종류가 '처음'이 되어 조용히 채우기만 한다 → 자리 지킴 줄
            jdbc.update("INSERT INTO shop_items_seen (source, code) VALUES (?, '__test_keep__') ON CONFLICT DO NOTHING", source);
            jdbc.update("DELETE FROM shop_items_seen WHERE source = ? AND code = ?", source, code);

            List<NewShopItemsNotice.Item> added = newItems.check();
            assertThat(added).as(source).extracting(NewShopItemsNotice.Item::code).containsExactly(code);
            NewShopItemsNotice.Item item = added.getFirst();
            assertThat(jdbc.queryForObject("SELECT body FROM game_notices WHERE kind = 'NEW_ITEM' ORDER BY id DESC LIMIT 1", String.class))
                    .as(source).contains(item.shop() + ": " + item.name());
        }
    }

    @Test
    @DisplayName("송파 아파트 위층이 풀려도 (같은 건물) 새 매물 공지는 다시 뜨지 않는다")
    void 부동산은_건물_단위() {
        newItems.check(); // 다른 테스트가 넣어 둔 매물은 먼저 본 것으로
        // 이미 매물 목록에 보이는 건물 (막힌 건물에 호실을 더하면 건물이 새로 보이게 되어 이 테스트가 보려는 경우가 아니다)
        String building = jdbc.queryForObject("SELECT building_code FROM property_parcels p WHERE building_code IS NOT NULL AND " + PROPERTY_LISTED
                + " ORDER BY building_code LIMIT 1", String.class);
        jdbc.update("""
            INSERT INTO property_parcels (id, parcel_code, name, district, property_type, property_class, base_price, sale_status, furniture_allowance,
                sort_order, development_stage, exterior_style, income_per_minute, maintenance_per_minute, building_code, unit_label, description)
            SELECT gen_random_uuid(), building_code || '-9901', name, district, property_type, property_class, base_price, 'AVAILABLE', furniture_allowance,
                sort_order, development_stage, exterior_style, income_per_minute, maintenance_per_minute, building_code, '9901호', description
              FROM property_parcels WHERE building_code = ? LIMIT 1
            """, building);
        assertThat(newItems.check()).extracting(NewShopItemsNotice.Item::source).doesNotContain("property");
    }

    /** 섬 접속 하나: 받은 메시지를 모은다 */
    private final class Listener extends TextWebSocketHandler {
        final BlockingQueue<JsonNode> inbox = new LinkedBlockingQueue<>();

        Listener open(String cookie) throws Exception {
            WebSocketHttpHeaders headers = new WebSocketHttpHeaders();
            if (cookie != null) {
                headers.add("Cookie", cookie);
            }
            WebSocketSession session = new StandardWebSocketClient().execute(this, headers, URI.create("ws://localhost:" + port + "/ws/island"))
                    .get(5, TimeUnit.SECONDS);
            sockets.add(session);
            session.sendMessage(new TextMessage(JSON.writeValueAsString(Map.of("t", "hello", "name", "손님", "look", Map.of(), "pl", "world"))));
            return this;
        }

        JsonNode await(String type) throws Exception {
            long until = System.currentTimeMillis() + 8_000;
            while (System.currentTimeMillis() < until) {
                JsonNode m = inbox.poll(100, TimeUnit.MILLISECONDS);
                if (m != null && type.equals(m.path("t").asString())) {
                    return m;
                }
            }
            throw new AssertionError(type + " 메시지가 오지 않았어요");
        }

        @Override
        protected void handleTextMessage(WebSocketSession s, TextMessage message) {
            inbox.add(JSON.readTree(message.getPayload()));
        }
    }
}
