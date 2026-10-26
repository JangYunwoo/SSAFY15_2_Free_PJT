package com.ssafy.seoulisland.admin.query;

import static org.assertj.core.api.Assertions.assertThat;

import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.AdminFixtures.Who;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

/**
 * 읽기 전용 SQL 창 (F-4 · F-8 끝 기준): 쓰기 거절 · 가린 칼럼 안 보임 · 5초 제한 · 500줄 · 원문 감사 · 명단 밖 관리자 거절.
 * DB 역할 admin_readonly 는 마이그레이션이 만들고, 비밀번호는 운영처럼 따로 정한다 (여기서는 테스트 값).
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "app.admin.sql-console-admins=SqlTester,other-admin",
        "app.admin.readonly-db-password=" + SqlConsoleApiTest.PASSWORD})
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class SqlConsoleApiTest {

    static final String PASSWORD = "ro-test-pw";

    @Value("${local.server.port}")
    int port;

    @Autowired
    JdbcTemplate jdbc;

    private AdminFixtures fx() {
        return new AdminFixtures(new ApiClient(port), jdbc);
    }

    @BeforeEach
    void role() {
        // 사람이 운영에서 하는 일: 역할에 비밀번호 정하기
        jdbc.execute("ALTER ROLE admin_readonly WITH LOGIN PASSWORD '" + PASSWORD + "'");
    }

    /** GitLab 아이디가 명단에 있는 관리자 */
    private Who consoleAdmin() {
        Who admin = fx().admin();
        jdbc.update("DELETE FROM auth_identities WHERE provider = 'GITLAB' AND provider_subject = 'sqltester'");
        jdbc.update("INSERT INTO auth_identities (account_id, provider, provider_subject) VALUES (?, 'GITLAB', 'sqltester')",
                admin.accountId());
        return admin;
    }

    private Res sql(Who who, String sql) {
        return fx().call(who, "POST", "/api/v1/admin/sql-console", Map.of("sql", sql));
    }

    @Test
    @DisplayName("SELECT 는 되고 결과는 admin_ro 뷰 · 실행 전에 원문 그대로 감사 로그")
    @SuppressWarnings("unchecked")
    void 조회와_감사() {
        Who admin = consoleAdmin();
        String text = "SELECT id, nickname, coin_balance FROM players WHERE id = '" + admin.playerId() + "'";
        Res res = sql(admin, text + " ;");
        assertThat(res.status()).as(String.valueOf(res.body())).isEqualTo(200);
        assertThat((List<String>) res.body().get("columns")).containsExactly("id", "nickname", "coin_balance");
        assertThat((List<?>) res.body().get("rows")).hasSize(1);
        String logged = jdbc.queryForObject(
                "SELECT payload->>'sql' FROM admin_actions WHERE admin_player_id = ? AND action = 'SQL_CONSOLE' ORDER BY created_at DESC LIMIT 1",
                String.class, admin.playerId());
        assertThat(logged).isEqualTo(text);
    }

    @Test
    @DisplayName("개인정보 칼럼은 안 보이고 원본 표는 권한 없음")
    @SuppressWarnings("unchecked")
    void 가린_칼럼() {
        Who admin = consoleAdmin();
        Res ids = sql(admin, "SELECT * FROM auth_identities LIMIT 1");
        assertThat(ids.status()).isEqualTo(200);
        assertThat((List<String>) ids.body().get("columns")).doesNotContain("provider_subject", "password_hash")
                .contains("account_id", "provider");
        assertThat((List<String>) sql(admin, "SELECT * FROM admin_actions LIMIT 1").body().get("columns")).doesNotContain("request_ip");
        assertThat((List<String>) sql(admin, "SELECT * FROM play_sessions LIMIT 1").body().get("columns")).doesNotContain("guest_key");
        Res raw = sql(admin, "SELECT provider_subject, password_hash FROM public.auth_identities");
        assertThat(raw.status()).isEqualTo(400);
        assertThat(raw.code()).isEqualTo("SQL_PERMISSION");
        assertThat(sql(admin, "SELECT email FROM public.accounts").status()).isEqualTo(400);
    }

    @Test
    @DisplayName("쓰기는 모두 거절 (INSERT · UPDATE · DELETE · DDL), DB 는 그대로")
    void 쓰기_거절() {
        Who admin = consoleAdmin();
        long before = jdbc.queryForObject("SELECT coin_balance FROM players WHERE id = ?", Long.class, admin.playerId());
        for (String w : List.of(
                "UPDATE players SET coin_balance = 999999 WHERE id = '" + admin.playerId() + "'",
                "UPDATE public.players SET coin_balance = 999999 WHERE id = '" + admin.playerId() + "'",
                "DELETE FROM sanctions",
                "INSERT INTO admin_actions (admin_player_id, action, reason) VALUES ('" + admin.playerId() + "', 'X_HACK', 'x')",
                "CREATE TABLE admin_ro.hack (id int)",
                "WITH x AS (UPDATE public.players SET coin_balance = 1 RETURNING id) SELECT * FROM x")) {
            Res r = sql(admin, w);
            assertThat(r.status()).as(w + " → " + r.body()).isEqualTo(400);
            assertThat(r.code()).as(w).isIn("SQL_READ_ONLY", "SQL_PERMISSION", "SQL_NOT_QUERY");
        }
        Res chained = sql(admin, "SELECT 1; UPDATE players SET coin_balance = 1");
        assertThat(chained.code()).isEqualTo("SQL_ONE_STATEMENT");
        Res escape = sql(admin, "SELECT set_config('default_transaction_read_only', 'off', false)");
        // 설정을 바꿔도 같은 트랜잭션은 이미 읽기 전용이고 연결은 매번 새로 맺는다
        assertThat(escape.status()).isIn(200, 400);
        assertThat(jdbc.queryForObject("SELECT coin_balance FROM players WHERE id = ?", Long.class, admin.playerId())).isEqualTo(before);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM admin_actions WHERE action = 'X_HACK'", Long.class)).isZero();
    }

    @Test
    @DisplayName("5초 넘으면 멈춤 · 결과는 500줄까지")
    @SuppressWarnings("unchecked")
    void 시간과_줄_제한() {
        Who admin = consoleAdmin();
        Res slow = sql(admin, "SELECT pg_sleep(8)");
        assertThat(slow.status()).isEqualTo(400);
        assertThat(slow.code()).isEqualTo("SQL_TIMEOUT");
        Res many = sql(admin, "SELECT g FROM generate_series(1, 900) g");
        assertThat((List<?>) many.body().get("rows")).hasSize(500);
        assertThat(many.body().get("truncated")).isEqualTo(true);
    }

    @Test
    @DisplayName("명단에 없는 관리자는 403 · 일반 회원 403")
    void 명단_밖() {
        Who plain = fx().admin();
        Res res = sql(plain, "SELECT 1");
        assertThat(res.status()).isEqualTo(403);
        assertThat(res.code()).isEqualTo("SQL_CONSOLE_DENIED");
        assertThat(sql(fx().member(), "SELECT 1").status()).isEqualTo(403);
        assertThat(fx().call(plain, "GET", "/api/v1/admin/queries", null).child("console").get("allowed")).isEqualTo(false);
    }
}
