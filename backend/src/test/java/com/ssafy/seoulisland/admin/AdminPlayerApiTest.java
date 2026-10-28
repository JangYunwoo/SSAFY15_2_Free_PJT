package com.ssafy.seoulisland.admin;

import static org.assertj.core.api.Assertions.assertThat;

import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.AdminFixtures.Who;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;
import java.util.HashMap;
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

/** 관리자 유저 조회 · 코인 지급과 회수 · 개인정보 보기 · 감사 로그. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AdminPlayerApiTest {

    @Value("${local.server.port}")
    int port;

    @Autowired
    JdbcTemplate jdbc;

    private ApiClient api() {
        return new ApiClient(port);
    }

    private AdminFixtures fx() {
        return new AdminFixtures(api(), jdbc);
    }

    private Res adjust(Who admin, Who target, long amount, String key) {
        Map<String, String> headers = new HashMap<>(fx().headers(admin));
        headers.put("Idempotency-Key", key);
        return api().sendWithHeaders("POST", "/api/v1/admin/players/" + target.playerId() + "/coin-adjustments",
                Map.of("amount", amount, "reason", "테스트 보상", "mail", true, "publicReason", "점검 보상"), headers);
    }

    private long balance(Who who) {
        return jdbc.queryForObject("SELECT coin_balance FROM players WHERE id = ?", Long.class, who.playerId());
    }

    private static String key() {
        return "k-" + UUID.randomUUID();
    }

    @Test
    @DisplayName("닉네임 일부 · 로그인 id · 플레이어 id 로 찾고, 상세는 로그인 id 를 가린다")
    void 검색과_상세() {
        Who admin = fx().admin();
        Who target = fx().member();
        String nickname = jdbc.queryForObject("SELECT nickname FROM players WHERE id = ?", String.class, target.playerId());

        for (String q : List.of(nickname.substring(1, 5), target.loginId(), target.playerId().toString())) {
            Res found = api().send("GET", "/api/v1/admin/players?q=" + q, null, admin.cookie());
            assertThat(found.status()).isEqualTo(200);
            assertThat(found.list("players")).as(q).anySatisfy(p -> assertThat(((Map<?, ?>) p).get("id")).isEqualTo(target.playerId().toString()));
        }
        Res detail = api().send("GET", "/api/v1/admin/players/" + target.playerId(), null, admin.cookie());
        assertThat(detail.status()).isEqualTo(200);
        assertThat((String) detail.body().get("loginId")).startsWith(target.loginId().substring(0, 2)).contains("*")
                .isNotEqualTo(target.loginId());
        assertThat(detail.body()).containsKeys("coinBalance", "ledger", "sessions", "online");
        // % 와 _ 는 그대로 글자로 찾는다 (전부 나오지 않게)
        assertThat(api().send("GET", "/api/v1/admin/players?q=%25", null, admin.cookie()).list("players")).isEmpty();
    }

    @Test
    @DisplayName("회원 목록은 삭제 계정을 기본 제외하고 현황과 삭제 필터를 제공한다")
    void memberSummaryAndDeletedFilter() {
        Who admin = fx().admin();
        Who active = fx().member();
        Who deleted = fx().member();
        jdbc.update("UPDATE accounts SET status = 'DELETED' WHERE id = (SELECT account_id FROM players WHERE id = ?)",
                deleted.playerId());

        Res defaultList = api().send("GET", "/api/v1/admin/players", null, admin.cookie());
        assertThat(defaultList.status()).isEqualTo(200);
        assertThat(defaultList.list("players")).anySatisfy(p ->
                assertThat(((Map<?, ?>) p).get("id")).isEqualTo(active.playerId().toString()));
        assertThat(defaultList.list("players")).noneSatisfy(p ->
                assertThat(((Map<?, ?>) p).get("id")).isEqualTo(deleted.playerId().toString()));
        long expectedDeleted = jdbc.queryForObject("SELECT count(*) FROM players p JOIN accounts a ON a.id=p.account_id WHERE a.status = 'DELETED'", Long.class);
        long expectedAdmins = jdbc.queryForObject("SELECT count(*) FROM players p JOIN accounts a ON a.id=p.account_id WHERE a.status = 'ACTIVE' AND a.role = 'ADMIN'", Long.class);
        long expectedUsers = jdbc.queryForObject("SELECT count(*) FROM players p JOIN accounts a ON a.id=p.account_id WHERE a.status = 'ACTIVE' AND a.role = 'USER'", Long.class);
        Map<?, ?> summary = (Map<?, ?>) defaultList.body().get("summary");
        assertThat(((Number) summary.get("deletedAccounts")).longValue()).isEqualTo(expectedDeleted);
        assertThat(((Number) summary.get("activeAdmins")).longValue()).isEqualTo(expectedAdmins);
        assertThat(((Number) summary.get("activeUsers")).longValue()).isEqualTo(expectedUsers);
        assertThat(defaultList.body()).containsKey("updatedAt");

        Res deletedList = api().send("GET", "/api/v1/admin/players?filter=deleted", null, admin.cookie());
        assertThat(deletedList.list("players")).anySatisfy(p ->
                assertThat(((Map<?, ?>) p).get("id")).isEqualTo(deleted.playerId().toString()));
    }

    @Test
    @DisplayName("가린 로그인 id 보기는 감사 로그에 남는다 (사유 없으면 CS 조회)")
    void 개인정보_보기() {
        Who admin = fx().admin();
        Who target = fx().member();
        Res res = fx().call(admin, "POST", "/api/v1/admin/players/" + target.playerId() + "/identity", Map.of());
        assertThat(res.status()).isEqualTo(200);
        assertThat(res.body().toString()).contains(target.loginId());
        assertThat(jdbc.queryForObject("""
                SELECT reason FROM admin_actions WHERE admin_player_id = ? AND action = 'PII_REVEAL' AND target_id = ?
                """, String.class, admin.playerId(), target.playerId().toString())).isEqualTo("CS 조회");
    }

    @Test
    @DisplayName("지급: 잔액 · 원장 · 감사 로그 · 폰 메일이 한 번에, 같은 키로 다시 눌러도 한 번만")
    void 지급과_멱등() {
        Who admin = fx().admin();
        Who target = fx().member();
        long before = balance(target);
        String k = key();

        Res first = adjust(admin, target, 5_000, k);
        assertThat(first.status()).as(first.body().toString()).isEqualTo(201);
        assertThat(((Number) first.body().get("balanceAfter")).longValue()).isEqualTo(before + 5_000);
        Res again = adjust(admin, target, 5_000, k);
        assertThat(again.status()).isEqualTo(201);
        assertThat(again.body().get("transactionId")).isEqualTo(first.body().get("transactionId"));

        assertThat(balance(target)).isEqualTo(before + 5_000);
        assertThat(jdbc.queryForObject("""
                SELECT count(*) FROM coin_transactions WHERE player_id = ? AND reason_type = 'ADMIN_ADJUSTMENT'
                """, Long.class, target.playerId())).isEqualTo(1);
        Map<String, Object> audit = jdbc.queryForMap("""
                SELECT reason, business_operation_id, payload->>'amount' AS amount FROM admin_actions
                 WHERE admin_player_id = ? AND action = 'COIN_ADJUST'
                """, admin.playerId());
        assertThat(audit.get("reason")).isEqualTo("테스트 보상");
        assertThat(audit.get("business_operation_id")).isNotNull();
        assertThat(audit.get("amount")).isEqualTo("5000");
        Map<String, Object> mail = jdbc.queryForMap("SELECT kind, body FROM player_mail WHERE player_id = ? ORDER BY id DESC LIMIT 1",
                target.playerId());
        assertThat(mail.get("kind")).isEqualTo("ADMIN_NOTICE");
        assertThat((String) mail.get("body")).contains("+5,000벨").contains("점검 보상");
        // 같은 키에 다른 금액은 거절
        assertThat(adjust(admin, target, 6_000, k).code()).isEqualTo("IDEMPOTENCY_KEY_REUSED");
    }

    @Test
    @DisplayName("회수는 잔액까지만: 넘으면 409 이고 아무것도 바뀌지 않는다")
    void 회수_잔액_초과() {
        Who admin = fx().admin();
        Who target = fx().member();
        assertThat(adjust(admin, target, 1_000, key()).status()).isEqualTo(201);
        long now = balance(target);

        Res over = adjust(admin, target, -(now + 1), key());
        assertThat(over.status()).isEqualTo(409);
        assertThat(over.code()).isEqualTo("INSUFFICIENT_COIN");
        assertThat(balance(target)).isEqualTo(now);

        Res ok = adjust(admin, target, -now, key());
        assertThat(ok.status()).isEqualTo(201);
        assertThat(balance(target)).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM admin_actions WHERE admin_player_id = ? AND action = 'COIN_ADJUST'",
                Long.class, admin.playerId())).isEqualTo(2);
    }

    @Test
    @DisplayName("한도: 한 번 10만, 관리자 하루 100만을 넘으면 거절")
    void 한도() {
        Who admin = fx().admin();
        Who target = fx().member();
        assertThat(adjust(admin, target, 100_001, key()).code()).isEqualTo("ADMIN_SINGLE_LIMIT");
        for (int i = 0; i < 10; i++) {
            assertThat(adjust(admin, target, i % 2 == 0 ? 100_000 : -100_000, key()).status()).isEqualTo(201);
        }
        // 지급·회수 절댓값 합으로 센다
        assertThat(adjust(admin, target, 1, key()).code()).isEqualTo("ADMIN_DAILY_LIMIT");
        // 다른 관리자는 따로 센다
        assertThat(adjust(fx().admin(), target, 1, key()).status()).isEqualTo(201);
    }

    @Test
    @DisplayName("Idempotency-Key 가 없거나 사유가 비면 거절")
    void 입력_검증() {
        Who admin = fx().admin();
        Who target = fx().member();
        Res noKey = api().sendWithHeaders("POST", "/api/v1/admin/players/" + target.playerId() + "/coin-adjustments",
                Map.of("amount", 10, "reason", "x"), fx().headers(admin));
        assertThat(noKey.code()).isEqualTo("INVALID_IDEMPOTENCY_KEY");
        Map<String, String> headers = new HashMap<>(fx().headers(admin));
        headers.put("Idempotency-Key", key());
        Res noReason = api().sendWithHeaders("POST", "/api/v1/admin/players/" + target.playerId() + "/coin-adjustments",
                Map.of("amount", 10, "reason", " "), headers);
        assertThat(noReason.status()).isEqualTo(400);
    }

    @Test
    @DisplayName("감사 로그 조회: 대상별로 거르고 최신순")
    void 감사_로그_조회() {
        Who admin = fx().admin();
        Who target = fx().member();
        adjust(admin, target, 10, key());
        adjust(admin, target, 20, key());
        Res res = api().send("GET", "/api/v1/admin/audit?targetType=PLAYER&targetId=" + target.playerId(), null, admin.cookie());
        assertThat(res.status()).isEqualTo(200);
        List<Object> actions = res.list("actions");
        assertThat(actions).hasSize(2);
        assertThat(((Map<?, ?>) ((Map<?, ?>) actions.get(0)).get("payload")).get("amount")).isEqualTo(20);
    }
}
