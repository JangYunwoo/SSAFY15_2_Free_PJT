package com.ssafy.seoulisland.racing.league;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.support.PostgresInitializer;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 6번 작업 4장: F1 보상 차량은 한 사람에 한 대.
 * 다이아 승급 보상(promo:diamond) · 관리자 F1 지급(admin:f1) · 관리자 진행 채우기(grantAllPromotions)가 어떤 순서로 겹쳐도
 * 쓸 수 있는 F1 은 한 대, 다시 로그인한 새 세션의 차고(GET /me/assets)에도 한 대.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class RacingF1RewardOnceTest {
    @LocalServerPort int port;
    @Autowired JdbcClient db;
    @Autowired JsonMapper json;
    @Autowired RacingRewardService rewards;
    @Autowired PlatformTransactionManager txManager;
    final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();

    record Who(UUID id, String loginId) {}

    <T> T tx(Supplier<T> work) {
        return new TransactionTemplate(txManager).execute(status -> work.get());
    }

    String login(String loginId) throws Exception {
        var res = http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/auth/login")).header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(Map.of("loginId", loginId, "password", "testpassword1")))).build(), HttpResponse.BodyHandlers.ofString());
        return res.headers().allValues("Set-Cookie").stream().filter(v -> v.startsWith("SEOULISLAND_SESSION=")).map(v -> v.substring(0, v.indexOf(';'))).findFirst().orElseThrow();
    }

    Who member() throws Exception {
        String uid = "f" + UUID.randomUUID().toString().replace("-", "").substring(0, 7);
        http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/auth/signup")).header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(Map.of("loginId", "k" + uid, "password", "testpassword1", "nickname", uid)))).build(),
                HttpResponse.BodyHandlers.ofString());
        UUID id = db.sql("SELECT p.id FROM players p WHERE p.nickname = ?").param(uid).query(UUID.class).single();
        return new Who(id, "k" + uid);
    }

    List<UUID> activeF1(Who w) {
        return db.sql("""
                SELECT a.id FROM owned_assets a JOIN vehicle_instances vi ON vi.owned_asset_id = a.id
                 WHERE a.owner_player_id = ? AND a.lifecycle_status = 'ACTIVE' AND vi.model_code = 'racing-f1'
                """).param(w.id()).query(UUID.class).list();
    }

    /** 다시 로그인한 새 세션에서 본 차고의 F1 수 */
    long garageF1(Who w) throws Exception {
        String cookie = login(w.loginId());
        var res = http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/me/assets?type=VEHICLE&size=50")).header("Cookie", cookie).GET().build(),
                HttpResponse.BodyHandlers.ofString());
        assertThat(res.statusCode()).as(res.body()).isEqualTo(200);
        List<UUID> f1 = activeF1(w);
        long n = 0;
        for (JsonNode item : json.readTree(res.body()).path("items")) if (f1.contains(UUID.fromString(item.path("assetId").asString()))) n++;
        return n;
    }

    int rewardRows(Who w, String code) {
        return db.sql("SELECT count(*) FROM racing_rewards WHERE player_id=? AND code=?").params(w.id(), code).query(Integer.class).single();
    }

    @Test
    void 다이아_승급_F1_은_두_번_승급해도_한_대() throws Exception {
        Who w = member();
        assertThat(tx(() -> rewards.promoted(w.id(), "platinum", "diamond"))).isNotEmpty();
        assertThat(tx(() -> rewards.promoted(w.id(), "platinum", "diamond"))).isEmpty();
        assertThat(activeF1(w)).hasSize(1);
        assertThat(rewardRows(w, "promo:diamond")).isEqualTo(1);
        assertThat(garageF1(w)).isEqualTo(1);
    }

    @Test
    void 관리자_F1_을_먼저_받고_다이아로_승급해도_한_대_승급_보상에_이어진다() throws Exception {
        Who w = member();
        assertThat(tx(() -> rewards.grantOperatorF1(w.id()))).isTrue();
        UUID operator = activeF1(w).getFirst();
        tx(() -> rewards.promoted(w.id(), "platinum", "diamond"));
        assertThat(activeF1(w)).containsExactly(operator);
        assertThat(rewardRows(w, "promo:diamond")).isEqualTo(1);
        assertThat(db.sql("SELECT reward_code FROM racing_reward_vehicles WHERE owned_asset_id=?").param(operator).query(String.class).single())
                .isEqualTo("promo:diamond");
        // 다시 켜도 이미 있으니 그대로
        assertThat(tx(() -> rewards.grantOperatorF1(w.id()))).isFalse();
        assertThat(activeF1(w)).hasSize(1);
        assertThat(garageF1(w)).isEqualTo(1);
    }

    @Test
    void 승급_F1_이_있으면_관리자_지급과_진행_채우기는_새_차를_주지_않는다() throws Exception {
        Who w = member();
        tx(() -> rewards.promoted(w.id(), "platinum", "diamond"));
        assertThat(tx(() -> rewards.grantOperatorF1(w.id()))).isFalse();
        tx(() -> { rewards.grantAllPromotions(w.id()); return null; });
        tx(() -> { rewards.grantAllPromotions(w.id()); return null; });
        assertThat(activeF1(w)).hasSize(1);
        assertThat(rewardRows(w, "promo:diamond")).isEqualTo(1);
        assertThat(rewardRows(w, RacingRewardService.OPERATOR_F1)).isZero();
        assertThat(garageF1(w)).isEqualTo(1);
    }

    @Test
    void 관리자가_거둔_뒤_다시_켜면_한_대만_다시() throws Exception {
        Who w = member();
        tx(() -> rewards.promoted(w.id(), "platinum", "diamond"));
        assertThat(tx(() -> rewards.revokeF1(w.id()))).isEqualTo(1);
        assertThat(activeF1(w)).isEmpty();
        assertThat(garageF1(w)).isZero();
        // 승급 보상 줄은 남아 있어 다시 승급해도 새로 주지 않는다 (같은 보상 두 번 없음)
        assertThat(tx(() -> rewards.promoted(w.id(), "platinum", "diamond"))).isEmpty();
        assertThat(activeF1(w)).isEmpty();
        assertThat(tx(() -> rewards.grantOperatorF1(w.id()))).isTrue();
        assertThat(tx(() -> rewards.grantOperatorF1(w.id()))).isFalse();
        assertThat(activeF1(w)).hasSize(1);
        assertThat(garageF1(w)).isEqualTo(1);
    }
}
