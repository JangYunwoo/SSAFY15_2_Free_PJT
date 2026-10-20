package com.ssafy.seoulisland.market;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

/**
 * 게임 저장 데이터와 창작 장터를 서버로 옮긴 것(V10) 확인.
 *
 * <p>장터에서 지켜야 할 것은 벨이다. 구매자에게서 가격만큼 한 번 빠지고, 작가에게 수수료를 뺀
 * 몫만 들어가고, 두 움직임이 모두 원장에 남는다. 같은 작품을 두 번 사거나 내 작품을 사는 길은
 * 막혀 있어야 한다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class ServerSideSaveApiTest {

    private static final String ART = "data:image/png;base64,iVBORw0KGgo=";
    private static final List<String> SEEDS = List.of(
            "heart", "star", "seoul", "bearchair", "cloudsofa", "flowerpot", "minicar", "bluevan", "lemon");

    @Value("${local.server.port}")
    private int port;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private MarketReviewJob reviewJob;

    private ApiClient api;

    private ApiClient api() {
        if (api == null) {
            api = new ApiClient(port);
        }
        return api;
    }

    // --- 저장 데이터 ---------------------------------------------------------------

    @Test
    @DisplayName("저장한 적이 없으면 기본값을 주고, 저장한 키만 바뀌며, 위치는 null 로 지울 수 있다")
    void 저장_데이터_왕복() {
        Player me = newPlayer(0);

        Res empty = api().send("GET", "/api/v1/me/profile", null, me.session());
        assertThat(empty.status()).isEqualTo(200);
        assertThat(empty.body().get("look")).isNull();
        assertThat(empty.child("best")).isEmpty();
        assertThat(empty.child("dex")).isEmpty();
        assertThat(empty.list("house")).isEmpty();
        assertThat(empty.child("settings")).isEmpty();
        assertThat(empty.body().get("position")).isNull();
        assertThat(count("SELECT count(*) FROM player_profiles WHERE player_id=?::uuid", me.id()))
                .as("읽기만으로는 행을 만들지 않는다").isZero();

        Map<String, Object> patch = new LinkedHashMap<>();
        patch.put("look", Map.of("hair", 3, "color", "#ff0000"));
        patch.put("best", Map.of("fruit", 120));
        patch.put("house", List.of(Map.of("id", "bearchair", "x", 1)));
        patch.put("position", Map.of("x", 12.5, "z", -3, "ry", 1.57));
        Res saved = api().send("PATCH", "/api/v1/me/profile", patch, me.session());
        assertThat(saved.status()).isEqualTo(200);
        assertThat(saved.child("look").get("hair")).isEqualTo(3);

        // 일부 키만 다시 보낸다 → 나머지는 그대로
        Res partial = api().send("PATCH", "/api/v1/me/profile",
                Map.of("dex", Map.of("apple", true), "best", Map.of("taxi", 7)), me.session());
        assertThat(partial.status()).isEqualTo(200);

        Res loaded = api().send("GET", "/api/v1/me/profile", null, me.session());
        assertThat(loaded.child("look").get("color")).isEqualTo("#ff0000");
        assertThat(loaded.child("best")).as("키 단위 교체, 깊은 병합 없음").containsOnlyKeys("taxi");
        assertThat(loaded.child("dex").get("apple")).isEqualTo(true);
        assertThat(loaded.list("house")).hasSize(1);
        Map<String, Object> position = loaded.child("position");
        assertThat(((Number) position.get("x")).doubleValue()).isEqualTo(12.5);
        assertThat(((Number) position.get("z")).doubleValue()).isEqualTo(-3.0);
        assertThat(((Number) position.get("ry")).doubleValue()).isEqualTo(1.57);

        Map<String, Object> clear = new LinkedHashMap<>();
        clear.put("position", null);
        clear.put("look", null);
        Res cleared = api().send("PATCH", "/api/v1/me/profile", clear, me.session());
        assertThat(cleared.body().get("position")).isNull();
        assertThat(cleared.body().get("look")).isNull();
        assertThat(cleared.child("dex").get("apple")).isEqualTo(true);
    }

    @Test
    @DisplayName("저장 데이터 모양이 틀리면 400 이고 아무것도 바뀌지 않는다")
    void 저장_데이터_검사() {
        Player me = newPlayer(0);

        assertThat(patch(me, Map.of("best", List.of(1, 2))).code()).isEqualTo("INVALID_REQUEST");
        assertThat(patch(me, Map.of("house", Map.of())).code()).isEqualTo("INVALID_REQUEST");
        assertThat(patch(me, Map.of("look", "red")).code()).isEqualTo("INVALID_REQUEST");
        assertThat(patch(me, Map.of("position", Map.of("x", 1, "z", "a", "ry", 0))).code())
                .isEqualTo("INVALID_REQUEST");
        assertThat(patch(me, Map.of("position", Map.of("x", 1, "z", 2))).code()).isEqualTo("INVALID_REQUEST");
        assertThat(patch(me, Map.of("settings", Map.of("blob", "x".repeat(70_000)))).code())
                .isEqualTo("INVALID_REQUEST");
        // 한 키라도 틀리면 다른 키도 저장하지 않는다
        Res mixed = patch(me, Map.of("dex", Map.of("a", 1), "house", "nope"));
        assertThat(mixed.status()).isEqualTo(400);

        assertThat(api().send("GET", "/api/v1/me/profile", null, me.session()).child("dex")).isEmpty();
        assertThat(api().send("GET", "/api/v1/me/profile", null, null).status()).isEqualTo(401);
    }

    // --- 장터 ---------------------------------------------------------------------

    @Test
    @DisplayName("로그인하지 않아도 장터를 볼 수 있고 진열품 9개가 있다")
    void 익명_장터() {
        Res res = api().send("GET", "/api/v1/market/listings", null, null);

        assertThat(res.status()).isEqualTo(200);
        List<Map<String, Object>> listings = listings(res);
        assertThat(listings).extracting(l -> l.get("seedKey")).containsAll(SEEDS);
        Map<String, Object> heart = bySeed(listings, "heart");
        assertThat(heart.get("kind")).isEqualTo("top");
        assertThat(heart.get("review")).isEqualTo("approved");
        assertThat(heart.get("base")).isEqualTo("#ffd6e0");
        assertThat(heart.get("creatorPlayerId")).isNull();
        assertThat(heart.get("mine")).isEqualTo(false);
        assertThat(heart.get("owned")).isEqualTo(false);
        assertThat(((Number) heart.get("at")).longValue()).isPositive();
        assertThat(listings).allSatisfy(l -> assertThat(l.get("review")).isEqualTo("approved"));
    }

    @Test
    @DisplayName("올린 작품은 심사 중엔 나만 보이고, 자동 심사를 통과하면 모두에게 보인다")
    void 올리기_심사() {
        Player creator = newPlayer(0);
        Player other = newPlayer(0);

        Res created = register(creator, "car", "내 자동차", 500);
        assertThat(created.status()).isEqualTo(201);
        String id = (String) created.body().get("id");
        assertThat(created.body().get("review")).isEqualTo("pending");
        assertThat(created.body().get("mine")).isEqualTo(true);
        assertThat(created.body().get("creatorName")).isEqualTo(creator.nickname());
        assertThat(created.body().get("art")).isEqualTo(ART);

        assertThat(ids(api().send("GET", "/api/v1/market/listings", null, other.session()))).doesNotContain(id);
        assertThat(ids(api().send("GET", "/api/v1/market/listings", null, null))).doesNotContain(id);
        Map<String, Object> mine = byId(listings(api().send("GET", "/api/v1/market/listings", null,
                creator.session())), id);
        assertThat(mine.get("mine")).isEqualTo(true);
        assertThat(mine.get("review")).isEqualTo("pending");

        // 심사 대기 중에는 살 수 없다
        assertThat(api().send("POST", "/api/v1/market/listings/" + id + "/purchase", null, other.session()).status())
                .isEqualTo(422);

        reviewJob.approve(Instant.now().plus(Duration.ofMinutes(1)));

        assertThat(byId(listings(api().send("GET", "/api/v1/market/listings", null, other.session())), id)
                .get("review")).isEqualTo("approved");
        assertThat(ids(api().send("GET", "/api/v1/market/listings", null, null))).contains(id);
    }

    @Test
    @DisplayName("올리기 입력 검사")
    void 올리기_검사() {
        Player creator = newPlayer(0);

        assertThat(register(creator, "hat", "모자", 500).status()).isEqualTo(400);
        assertThat(register(creator, "top", " ", 500).status()).isEqualTo(400);
        assertThat(register(creator, "top", "가".repeat(13), 500).status()).isEqualTo(400);
        assertThat(register(creator, "top", "티", 40).status()).isEqualTo(400);
        assertThat(register(creator, "top", "티", 3010).status()).isEqualTo(400);
        assertThat(register(creator, "top", "티", 155).status()).isEqualTo(400);
        assertThat(api().send("POST", "/api/v1/market/listings",
                Map.of("kind", "top", "name", "티", "price", 100, "art", "http://x"), creator.session()).status())
                .isEqualTo(400);
        assertThat(api().send("POST", "/api/v1/market/listings",
                Map.of("kind", "top", "name", "티", "price", 100, "art", ART, "base", "red"), creator.session())
                .status()).isEqualTo(400);
        assertThat(api().send("POST", "/api/v1/market/listings",
                Map.of("kind", "top", "name", "티", "price", 100, "art", ART), null).status()).isEqualTo(401);
    }

    @Test
    @DisplayName("사면 구매자 벨이 빠지고 작가에게 수수료를 뺀 몫이 들어가며 원장이 두 줄 남는다")
    void 구매() {
        Player creator = newPlayer(100);
        Player buyer = newPlayer(1000);
        String id = approvedListing(creator, 450);

        Res bought = purchase(buyer, id);

        assertThat(bought.status()).isEqualTo(200);
        long fee = Math.round(450 * 0.1);
        assertThat(((Number) bought.body().get("fee")).longValue()).isEqualTo(fee);
        assertThat(((Number) bought.body().get("net")).longValue()).isEqualTo(450 - fee);
        assertThat(((Number) bought.body().get("coinBalance")).longValue()).isEqualTo(550);
        assertThat(bought.child("listing").get("owned")).isEqualTo(true);
        assertThat(((Number) bought.child("listing").get("soldCount")).longValue()).isEqualTo(1);
        assertThat(coinBalance(buyer)).isEqualTo(550);
        assertThat(coinBalance(creator)).isEqualTo(100 + 450 - fee);

        Map<String, Object> debit = jdbc.queryForMap("""
                SELECT amount, balance_after, leg_type FROM coin_transactions
                 WHERE player_id=?::uuid AND reason_type='MARKET_BUY' AND reason_id=?::uuid
                """, buyer.id(), id);
        assertThat(((Number) debit.get("amount")).longValue()).isEqualTo(-450);
        assertThat(((Number) debit.get("balance_after")).longValue()).isEqualTo(550);
        assertThat(debit.get("leg_type")).isEqualTo("BUYER_DEBIT");
        Map<String, Object> credit = jdbc.queryForMap("""
                SELECT amount, balance_after, leg_type FROM coin_transactions
                 WHERE player_id=?::uuid AND reason_type='CREATOR_ROYALTY' AND reason_id=?::uuid
                """, creator.id(), id);
        assertThat(((Number) credit.get("amount")).longValue()).isEqualTo(450 - fee);
        assertThat(((Number) credit.get("balance_after")).longValue()).isEqualTo(100 + 450 - fee);
        assertThat(credit.get("leg_type")).isEqualTo("CREATOR_CREDIT");

        // 산 작품은 목록에 owned 로 보인다
        assertThat(byId(listings(api().send("GET", "/api/v1/market/listings", null, buyer.session())), id)
                .get("owned")).isEqualTo(true);
    }

    @Test
    @DisplayName("진열품을 사면 구매자만 빠지고 원장은 한 줄이다")
    void 진열품_구매() {
        Player buyer = newPlayer(1000);
        String id = bySeed(listings(api().send("GET", "/api/v1/market/listings", null, null)), "seoul")
                .get("id").toString();

        Res bought = purchase(buyer, id);

        assertThat(bought.status()).isEqualTo(200);
        assertThat(coinBalance(buyer)).isEqualTo(1000 - 180);
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE reason_id=?::uuid AND player_id=?::uuid",
                id, buyer.id())).isEqualTo(1);
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE reason_id=?::uuid AND reason_type='CREATOR_ROYALTY'",
                id)).isZero();
    }

    @Test
    @DisplayName("같은 작품을 두 번 살 수 없고, 내 작품도 살 수 없고, 벨이 모자라면 못 산다")
    void 구매_거절() {
        Player creator = newPlayer(5000);
        Player buyer = newPlayer(1000);
        Player poor = newPlayer(10);
        String id = approvedListing(creator, 300);

        assertThat(purchase(buyer, id).status()).isEqualTo(200);
        Res twice = purchase(buyer, id);
        assertThat(twice.status()).isEqualTo(409);
        assertThat(twice.code()).isEqualTo("ALREADY_PURCHASED");
        assertThat(twice.body().get("message")).isEqualTo("이미 산 작품이에요");
        assertThat(coinBalance(buyer)).isEqualTo(700);

        Res own = purchase(creator, id);
        assertThat(own.status()).isEqualTo(400);
        assertThat(own.code()).isEqualTo("INVALID_REQUEST");
        assertThat(own.body().get("message")).isEqualTo("내가 만든 작품이에요");

        Res broke = purchase(poor, id);
        assertThat(broke.status()).isEqualTo(422);
        assertThat(broke.code()).isEqualTo("INSUFFICIENT_COIN");
        assertThat(broke.body().get("message")).isEqualTo("벨이 모자라요");
        assertThat(coinBalance(poor)).isEqualTo(10);
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE player_id=?::uuid", poor.id())).isZero();

        assertThat(purchase(buyer, UUID.randomUUID().toString()).status()).isEqualTo(404);
    }

    @Test
    @DisplayName("판매를 멈추면 새로 살 수 없지만 이미 산 사람에게는 계속 보인다")
    void 판매_중지() {
        Player creator = newPlayer(0);
        Player buyer = newPlayer(1000);
        Player late = newPlayer(1000);
        String id = approvedListing(creator, 200);
        purchase(buyer, id);

        assertThat(api().send("POST", "/api/v1/market/listings/" + id + "/stop", null, buyer.session()).status())
                .as("작가만 멈출 수 있다").isEqualTo(404);
        Res stopped = api().send("POST", "/api/v1/market/listings/" + id + "/stop", null, creator.session());
        assertThat(stopped.status()).isEqualTo(200);
        assertThat(stopped.body().get("active")).isEqualTo(false);

        Res tooLate = purchase(late, id);
        assertThat(tooLate.status()).isEqualTo(422);
        assertThat(tooLate.code()).isEqualTo("INVALID_STATE_TRANSITION");
        assertThat(tooLate.body().get("message")).isEqualTo("판매가 끝난 작품이에요");

        assertThat(ids(api().send("GET", "/api/v1/market/listings", null, late.session()))).doesNotContain(id);
        assertThat(ids(api().send("GET", "/api/v1/market/listings", null, buyer.session()))).contains(id);
        assertThat(ids(api().send("GET", "/api/v1/market/listings", null, creator.session()))).contains(id);
    }

    @Test
    @DisplayName("판매 수익은 내 작품이 팔린 내역과 합계를 돌려준다")
    void 판매_수익() {
        Player creator = newPlayer(0);
        Player a = newPlayer(5000);
        Player b = newPlayer(5000);
        String cheap = approvedListing(creator, 250);
        String pricey = approvedListing(creator, 1230);
        purchase(a, cheap);
        purchase(b, cheap);
        purchase(a, pricey);

        Res res = api().send("GET", "/api/v1/market/earnings", null, creator.session());

        assertThat(res.status()).isEqualTo(200);
        long gross = 250 + 250 + 1230;
        long commission = Math.round(25.0) * 2 + Math.round(123.0);
        assertThat(((Number) res.body().get("count")).longValue()).isEqualTo(3);
        assertThat(((Number) res.body().get("gross")).longValue()).isEqualTo(gross);
        assertThat(((Number) res.body().get("commission")).longValue()).isEqualTo(commission);
        assertThat(((Number) res.body().get("net")).longValue()).isEqualTo(gross - commission);
        assertThat(coinBalance(creator)).isEqualTo(gross - commission);
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> sales = (List<Map<String, Object>>) (List<?>) res.list("sales");
        assertThat(sales.get(0).get("listingId")).isEqualTo(pricey);
        assertThat(sales.get(0).get("buyerName")).isEqualTo(a.nickname());
        assertThat(sales.get(0).get("kind")).isEqualTo("furniture");

        Res nobody = api().send("GET", "/api/v1/market/earnings", null, a.session());
        assertThat(((Number) nobody.body().get("count")).longValue()).isZero();
        assertThat(api().send("GET", "/api/v1/market/earnings", null, null).status()).isEqualTo(401);
    }

    // --- 도우미 -----------------------------------------------------------------------

    private record Player(String session, String id, String nickname) {
    }

    private Player newPlayer(long coins) {
        String session = api().newSession();
        Res me = api().send("GET", "/api/v1/me", null, session);
        String id = (String) me.child("player").get("id");
        String nickname = (String) me.child("player").get("nickname");
        jdbc.update("UPDATE players SET coin_balance = ? WHERE id = ?::uuid", coins, id);
        return new Player(session, id, nickname);
    }

    private Res patch(Player player, Map<String, Object> body) {
        return api().send("PATCH", "/api/v1/me/profile", body, player.session());
    }

    private Res register(Player creator, String kind, String name, long price) {
        return api().send("POST", "/api/v1/market/listings",
                Map.of("kind", kind, "name", name, "price", price, "art", ART, "base", "#aabbcc"),
                creator.session());
    }

    private String approvedListing(Player creator, long price) {
        Res created = register(creator, "furniture", "작품", price);
        assertThat(created.status()).isEqualTo(201);
        String id = (String) created.body().get("id");
        jdbc.update("UPDATE market_listings SET review_status='APPROVED', reviewed_at=now() WHERE id=?::uuid", id);
        return id;
    }

    private Res purchase(Player buyer, String listingId) {
        return api().send("POST", "/api/v1/market/listings/" + listingId + "/purchase", null, buyer.session());
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> listings(Res res) {
        return (List<Map<String, Object>>) (List<?>) res.list("listings");
    }

    private static List<Object> ids(Res res) {
        return listings(res).stream().map(l -> l.get("id")).toList();
    }

    private static Map<String, Object> byId(List<Map<String, Object>> listings, String id) {
        return listings.stream().filter(l -> id.equals(l.get("id"))).findFirst()
                .orElseThrow(() -> new AssertionError("목록에 없음: " + id));
    }

    private static Map<String, Object> bySeed(List<Map<String, Object>> listings, String seed) {
        return listings.stream().filter(l -> seed.equals(l.get("seedKey"))).findFirst()
                .orElseThrow(() -> new AssertionError("진열품 없음: " + seed));
    }

    private long coinBalance(Player player) {
        return jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?::uuid", Long.class, player.id());
    }

    private int count(String sql, Object... args) {
        return jdbc.queryForObject(sql, Integer.class, args);
    }
}
