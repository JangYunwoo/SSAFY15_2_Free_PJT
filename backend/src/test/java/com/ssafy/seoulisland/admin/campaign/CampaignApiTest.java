package com.ssafy.seoulisland.admin.campaign;

import static org.assertj.core.api.Assertions.assertThat;

import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.AdminFixtures.Who;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;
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

/** 보상 캠페인 (F-5, admin-console.md §3): 명단 고정 · 미리보기 · 하루 예산 · 멱등 이어하기 · 정지자 건너뛰기 · 메일 · 감사. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class CampaignApiTest {

    @Value("${local.server.port}")
    int port;

    @Autowired
    JdbcTemplate jdbc;

    private AdminFixtures fx() {
        return new AdminFixtures(new ApiClient(port), jdbc);
    }

    private long balance(Who who) {
        return jdbc.queryForObject("SELECT coin_balance FROM players WHERE id = ?", Long.class, who.playerId());
    }

    private long count(String sql, Object... args) {
        return jdbc.queryForObject(sql, Long.class, args);
    }

    /** ACTIVE_SINCE 대상이 되게 오늘 접속 기록 하나 */
    private void visited(Who who) {
        jdbc.update("""
                INSERT INTO play_sessions (id, instance_id, player_id, started_at, last_seen_at, ended_at, end_reason)
                VALUES (?, ?, ?, now() - interval '10 minutes', now() - interval '1 minute', now() - interval '1 minute', 'CLOSE')
                """, UUID.randomUUID(), UUID.randomUUID(), who.playerId());
    }

    private String create(Who admin, long amount) {
        Res res = fx().call(admin, "POST", "/api/v1/admin/reward-campaigns", Map.of("title", "점검 보상", "mailBody",
                "점검 동안 기다려 줘서 고마워요", "amount", amount, "target", "ACTIVE_SINCE", "days", 1, "reason", "10/25 점검"));
        assertThat(res.status()).as(String.valueOf(res.body())).isEqualTo(200);
        assertThat(res.body().get("status")).isEqualTo("DRAFT");
        return String.valueOf(res.body().get("id"));
    }

    /** 미리보기 → 그 인원 · 확인 토큰 그대로 실행 본문 */
    private Map<String, Object> confirmed(Who admin, String id) {
        Res p = fx().call(admin, "POST", "/api/v1/admin/reward-campaigns/" + id + "/preview", null);
        assertThat(p.status()).isEqualTo(200);
        return Map.of("expectedCount", ((Number) p.body().get("count")).longValue(), "confirmToken", p.body().get("confirmToken"));
    }

    @Test
    @DisplayName("미리보기 N명 → 실행: 명단 고정 · 한 사람씩 지급 · 메일 · 감사 한 줄(총액) · 정지자는 처음부터 빠짐 · 운영 계정 제외")
    void 실행() {
        Who admin = fx().admin();
        Who a = fx().member();
        Who b = fx().member();
        Who banned = fx().member();
        visited(a);
        visited(b);
        visited(banned);
        visited(admin);
        jdbc.update("INSERT INTO sanctions (player_id, type, reason, issued_by) VALUES (?, 'GAME_BAN', '테스트', ?)",
                banned.playerId(), admin.playerId());
        String id = create(admin, 700);

        Res preview = fx().call(admin, "POST", "/api/v1/admin/reward-campaigns/" + id + "/preview", null);
        long n = ((Number) preview.body().get("count")).longValue();
        assertThat(n).isGreaterThanOrEqualTo(2);
        assertThat(((Number) preview.body().get("total")).longValue()).isEqualTo(n * 700);
        assertThat(count("SELECT count(*) FROM campaign_recipients WHERE campaign_id = ?::uuid", id)).as("미리보기는 고정 안 함").isZero();

        long beforeA = balance(a);
        Res run = fx().call(admin, "POST", "/api/v1/admin/reward-campaigns/" + id + "/run",
                Map.of("expectedCount", n, "confirmToken", preview.body().get("confirmToken")));
        assertThat(run.status()).as(String.valueOf(run.body())).isEqualTo(200);
        assertThat(run.body().get("status")).isEqualTo("DONE");
        assertThat(balance(a)).isEqualTo(beforeA + 700);
        assertThat(count("SELECT count(*) FROM campaign_recipients WHERE campaign_id = ?::uuid AND player_id = ?", id, banned.playerId()))
                .as("정지자는 명단에 없음").isZero();
        assertThat(count("SELECT count(*) FROM campaign_recipients WHERE campaign_id = ?::uuid AND player_id = ?", id, admin.playerId()))
                .as("운영 계정은 명단에 없음").isZero();
        assertThat(count("SELECT count(*) FROM player_mail WHERE player_id = ? AND dedupe_key = ?", a.playerId(), "campaign:" + id))
                .isEqualTo(1);
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE player_id = ? AND reason_type = 'ADMIN_ADJUSTMENT' AND reason_id = ?::uuid",
                a.playerId(), id)).isEqualTo(1);
        Map<String, Object> audit = jdbc.queryForMap(
                "SELECT payload::text AS p FROM admin_actions WHERE action = 'CAMPAIGN_RUN' AND target_id = ?", id);
        assertThat(String.valueOf(audit.get("p"))).contains("\"total\": " + n * 700).contains("\"recipients\": " + n);
        assertThat(count("SELECT count(*) FROM admin_actions WHERE target_id = ? AND action IN ('CAMPAIGN_RUN', 'CAMPAIGN_DONE')", id))
                .isEqualTo(2);

        // 끝난 캠페인은 다시 못 돌린다
        assertThat(fx().call(admin, "POST", "/api/v1/admin/reward-campaigns/" + id + "/run", Map.of()).code())
                .isEqualTo("CAMPAIGN_FINISHED");
    }

    @Test
    @DisplayName("미리 본 뒤 대상이 늘어 고정 인원이 다르면 0명 지급 · 409 + 새 숫자 · DRAFT 그대로")
    void 미리보기_바뀜() {
        Who admin = fx().admin();
        Who a = fx().member();
        visited(a);
        String id = create(admin, 100);
        Map<String, Object> body = confirmed(admin, id);
        long n = (long) body.get("expectedCount");
        Who newcomer = fx().member();
        visited(newcomer);
        long before = balance(a);
        Res run = fx().call(admin, "POST", "/api/v1/admin/reward-campaigns/" + id + "/run", body);
        assertThat(run.status()).isEqualTo(409);
        assertThat(run.code()).isEqualTo("PREVIEW_CHANGED");
        assertThat(((Number) run.details().get("count")).longValue()).isEqualTo(n + 1);
        assertThat(balance(a)).isEqualTo(before);
        assertThat(count("SELECT count(*) FROM campaign_recipients WHERE campaign_id = ?::uuid", id)).isZero();
        assertThat(jdbc.queryForObject("SELECT status FROM reward_campaigns WHERE id = ?::uuid", String.class, id)).isEqualTo("DRAFT");
    }

    @Test
    @DisplayName("서버 하루 캠페인 예산을 넘으면 한 명도 안 주고 거절, 단건 조정은 별도")
    void 예산_초과() {
        Who admin = fx().admin();
        Who a = fx().member();
        visited(a);
        // 실행 중인 다른 캠페인이 예산을 거의 다 잡아 둔 상태를 만든다
        UUID big = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO reward_campaigns (id, title, amount, target, reason, status, created_by, recipients)
                VALUES (?, '큰 캠페인', 1000000000000, 'ALL_MEMBERS', '예산 테스트', 'RUNNING', ?, 1)
                """, big, admin.playerId());
        jdbc.update("INSERT INTO campaign_recipients (campaign_id, player_id) VALUES (?, ?)", big, admin.playerId());
        try {
            String id = create(admin, 100);
            long before = balance(a);
            Res run = fx().call(admin, "POST", "/api/v1/admin/reward-campaigns/" + id + "/run", confirmed(admin, id));
            assertThat(run.status()).isEqualTo(409);
            assertThat(run.code()).isEqualTo("ISSUE_BUDGET_EXCEEDED");
            assertThat(balance(a)).isEqualTo(before);
            assertThat(jdbc.queryForObject("SELECT status FROM reward_campaigns WHERE id = ?::uuid", String.class, id)).isEqualTo("DRAFT");
            assertThat(count("SELECT count(*) FROM admin_actions WHERE action = 'CAMPAIGN_RUN' AND target_id = ?", id)).isZero();
            // 운영자 단건 지급은 캠페인 예산과 별개라 제한 없이 처리한다.
            Res single = new ApiClient(port).sendWithHeaders("POST", "/api/v1/admin/players/" + a.playerId() + "/coin-adjustments",
                    Map.of("amount", 10, "reason", "예산 테스트"), withKey(admin));
            assertThat(single.status()).isEqualTo(201);
        } finally {
            jdbc.update("UPDATE reward_campaigns SET status = 'CANCELLED' WHERE id = ?", big);
        }
    }

    private Map<String, String> withKey(Who admin) {
        Map<String, String> h = new java.util.HashMap<>(fx().headers(admin));
        h.put("Idempotency-Key", "k-" + UUID.randomUUID());
        return h;
    }

    @Test
    @DisplayName("1인당 금액은 단건 한도 이하 · 대상은 ALL_MEMBERS · ACTIVE_SINCE 만")
    void 한도와_대상() {
        Who admin = fx().admin();
        Res tooMuch = fx().call(admin, "POST", "/api/v1/admin/reward-campaigns", Map.of("title", "큰 돈", "amount", 100_001,
                "target", "ALL_MEMBERS", "reason", "테스트"));
        assertThat(tooMuch.code()).isEqualTo("ADMIN_SINGLE_LIMIT");
        Res list = fx().call(admin, "POST", "/api/v1/admin/reward-campaigns", Map.of("title", "한 명", "amount", 10,
                "target", "PLAYER_LIST", "reason", "테스트"));
        assertThat(list.status()).isEqualTo(400);
        assertThat(list.code()).isEqualTo("INVALID_TARGET");
    }

    @Test
    @DisplayName("중간에 멈춘 캠페인을 다시 실행하면 남은 사람만 · 같은 사람에게 두 번 안 줌 · 그 사이 정지되면 SKIPPED")
    void 이어하기() {
        Who admin = fx().admin();
        Who a = fx().member();
        Who late = fx().member();
        visited(a);
        String id = create(admin, 300);
        Res run = fx().call(admin, "POST", "/api/v1/admin/reward-campaigns/" + id + "/run", confirmed(admin, id));
        assertThat(run.body().get("status")).isEqualTo("DONE");
        long afterFirst = balance(a);

        // 서버가 죽어 "a 의 PAID 표시" 가 안 남은 것처럼 · 명단에 있던 late 는 그 사이 정지됨
        jdbc.update("UPDATE reward_campaigns SET status = 'RUNNING', finished_at = NULL WHERE id = ?::uuid", id);
        jdbc.update("UPDATE campaign_recipients SET status = 'PENDING', transaction_id = NULL, paid_at = NULL WHERE campaign_id = ?::uuid AND player_id = ?",
                id, a.playerId());
        jdbc.update("INSERT INTO campaign_recipients (campaign_id, player_id) VALUES (?::uuid, ?)", id, late.playerId());
        jdbc.update("INSERT INTO sanctions (player_id, type, reason, issued_by) VALUES (?, 'GAME_BAN', '테스트', ?)",
                late.playerId(), admin.playerId());
        long lateBefore = balance(late);

        Res again = fx().call(admin, "POST", "/api/v1/admin/reward-campaigns/" + id + "/run", Map.of());
        assertThat(again.status()).as(String.valueOf(again.body())).isEqualTo(200);
        assertThat(again.body().get("resumed")).isEqualTo(true);
        assertThat(again.body().get("status")).isEqualTo("DONE");
        assertThat(balance(a)).as("두 번 안 줌").isEqualTo(afterFirst);
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE player_id = ? AND reason_id = ?::uuid", a.playerId(), id)).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT status FROM campaign_recipients WHERE campaign_id = ?::uuid AND player_id = ?",
                String.class, id, a.playerId())).isEqualTo("PAID");
        assertThat(jdbc.queryForList("SELECT status || ':' || skip_reason FROM campaign_recipients WHERE campaign_id = ?::uuid AND player_id = ?",
                String.class, id, late.playerId())).isEqualTo(List.of("SKIPPED:BANNED"));
        assertThat(balance(late)).isEqualTo(lateBefore);
        assertThat(((Number) again.body().get("skipped")).intValue()).isEqualTo(1);
    }

    @Test
    @DisplayName("취소: DRAFT 는 CANCELLED, 일반 회원은 403")
    void 취소와_권한() {
        Who admin = fx().admin();
        String id = create(admin, 50);
        Res cancel = fx().call(admin, "POST", "/api/v1/admin/reward-campaigns/" + id + "/cancel", Map.of("reason", "잘못 만듦"));
        assertThat(cancel.body().get("status")).isEqualTo("CANCELLED");
        Who member = fx().member();
        assertThat(fx().call(member, "POST", "/api/v1/admin/reward-campaigns/" + id + "/run", Map.of()).status()).isEqualTo(403);
        assertThat(fx().call(member, "GET", "/api/v1/admin/reward-campaigns", null).status()).isEqualTo(403);
    }
}
