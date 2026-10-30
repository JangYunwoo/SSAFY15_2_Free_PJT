package com.ssafy.seoulisland.admin;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.AdminFixtures.Who;
import com.ssafy.seoulisland.support.ApiClient;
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

/**
 * 관리자 확인을 {@link AdminGuard} 한 곳으로 모은 뒤에도 모든 관리자 API 가 같은 결과를 내는지,
 * 그리고 관리자 쓰기가 {@code admin_actions} 에 남는지 본다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AdminGuardApiTest {

    /** 새 관리자 API 를 만들면 여기에 한 줄 더한다. */
    private static final List<String[]> ADMIN_ENDPOINTS = List.of(
            new String[] {"GET", "/api/v1/admin/chat-history?from=2026-10-01T00:00:00Z&to=2026-11-01T00:00:00Z"},
            new String[] {"GET", "/api/v1/admin/analytics/funnel"},
            new String[] {"GET", "/api/v1/admin/ops/status"},
            new String[] {"GET", "/api/v1/admin/content-reports"},
            new String[] {"GET", "/api/v1/admin/design-versions"},
            new String[] {"GET", "/api/v1/admin/market/metrics"},
            new String[] {"GET", "/api/v1/admin/market/vehicle-metrics"},
            new String[] {"POST", "/api/v1/admin/race-seasons"},
            new String[] {"GET", "/api/v1/admin/players?q=a"},
            new String[] {"GET", "/api/v1/admin/players/00000000-0000-0000-0000-000000000000"},
            new String[] {"POST", "/api/v1/admin/players/00000000-0000-0000-0000-000000000000/identity"},
            new String[] {"POST", "/api/v1/admin/players/00000000-0000-0000-0000-000000000000/coin-adjustments"},
            new String[] {"POST", "/api/v1/admin/players/00000000-0000-0000-0000-000000000000/main-story/restart"},
            new String[] {"PUT", "/api/v1/admin/players/00000000-0000-0000-0000-000000000000/main-story/status"},
            new String[] {"POST", "/api/v1/admin/players/00000000-0000-0000-0000-000000000000/mail"},
            new String[] {"POST", "/api/v1/admin/players/00000000-0000-0000-0000-000000000000/kick"},
            new String[] {"POST", "/api/v1/admin/players/00000000-0000-0000-0000-000000000000/nickname-reset"},
            new String[] {"PATCH", "/api/v1/admin/players/00000000-0000-0000-0000-000000000000/nickname"},
            new String[] {"POST", "/api/v1/admin/players/00000000-0000-0000-0000-000000000000/npc-nicknames-reset"},
            new String[] {"GET", "/api/v1/admin/audit"},
            new String[] {"GET", "/api/v1/admin/audit?action=MAIL_SEND&from=2026-01-01&to=2026-12-31&admin=a&target=b"},
            new String[] {"GET", "/api/v1/admin/audit/actions"},
            new String[] {"GET", "/api/v1/admin/announcements"},
            new String[] {"POST", "/api/v1/admin/announcements"},
            new String[] {"POST", "/api/v1/admin/announcements/00000000-0000-0000-0000-000000000000/cancel"},
            new String[] {"GET", "/api/v1/admin/maintenance"},
            new String[] {"POST", "/api/v1/admin/maintenance"},
            new String[] {"POST", "/api/v1/admin/maintenance/00000000-0000-0000-0000-000000000000/end"},
            new String[] {"GET", "/api/v1/admin/players/00000000-0000-0000-0000-000000000000/sanctions"},
            new String[] {"POST", "/api/v1/admin/players/00000000-0000-0000-0000-000000000000/sanctions"},
            new String[] {"POST", "/api/v1/admin/sanctions/00000000-0000-0000-0000-000000000000/revoke"},
            new String[] {"GET", "/api/v1/admin/tickets"},
            new String[] {"GET", "/api/v1/admin/tickets/assignees"},
            new String[] {"GET", "/api/v1/admin/tickets/00000000-0000-0000-0000-000000000000"},
            new String[] {"PATCH", "/api/v1/admin/tickets/00000000-0000-0000-0000-000000000000"},
            new String[] {"POST", "/api/v1/admin/tickets/00000000-0000-0000-0000-000000000000/notes"},
            new String[] {"GET", "/api/v1/admin/qa-checklist?release=v1"},
            new String[] {"PUT", "/api/v1/admin/qa-checklist/v1/items/entry.login"},
            new String[] {"POST", "/api/v1/admin/qa-checklist/v1/items/entry.login/ticket"},
            new String[] {"GET", "/api/v1/admin/player-reports"},
            new String[] {"GET", "/api/v1/admin/player-reports?status=ALL&reason=ABUSE"},
            new String[] {"GET", "/api/v1/admin/player-reports/00000000-0000-0000-0000-000000000000"},
            new String[] {"POST", "/api/v1/admin/player-reports/00000000-0000-0000-0000-000000000000/resolve"},
            new String[] {"GET", "/api/v1/admin/dashboard"},
            new String[] {"GET", "/api/v1/admin/metrics/daily"},
            new String[] {"POST", "/api/v1/admin/metrics/daily/rebuild"},
            new String[] {"GET", "/api/v1/admin/reward-campaigns"},
            new String[] {"POST", "/api/v1/admin/reward-campaigns"},
            new String[] {"GET", "/api/v1/admin/reward-campaigns/00000000-0000-0000-0000-000000000000"},
            new String[] {"POST", "/api/v1/admin/reward-campaigns/00000000-0000-0000-0000-000000000000/preview"},
            new String[] {"POST", "/api/v1/admin/reward-campaigns/00000000-0000-0000-0000-000000000000/run"},
            new String[] {"POST", "/api/v1/admin/reward-campaigns/00000000-0000-0000-0000-000000000000/cancel"},
            new String[] {"GET", "/api/v1/admin/queries"},
            new String[] {"GET", "/api/v1/admin/queries/top-coins"},
            new String[] {"POST", "/api/v1/admin/sql-console"},
            new String[] {"GET", "/api/v1/admin/drawn-vehicles"},
            new String[] {"POST", "/api/v1/admin/drawn-vehicles/00000000-0000-0000-0000-000000000000/hide"},
            new String[] {"POST", "/api/v1/admin/drawn-vehicles/00000000-0000-0000-0000-000000000000/unhide"},
            new String[] {"GET", "/api/v1/admin/race-seasons"});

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

    @Test
    @DisplayName("모든 관리자 API: 비로그인 401, 일반 회원 403, 정지된 관리자 403")
    void 권한_표() {
        Who member = fx().member();
        Who suspended = fx().admin();
        jdbc.update("UPDATE accounts SET status = 'SUSPENDED' WHERE id = ?", suspended.accountId());
        for (String[] e : ADMIN_ENDPOINTS) {
            Map<String, Object> body = e[0].equals("GET") ? null : Map.of();
            // 쓰기는 CSRF 확인이 로그인 확인보다 먼저라 403 일 수 있다. 어느 쪽이든 막히면 된다.
            assertThat(api().send(e[0], e[1], body, null).status()).as("anonymous %s %s", e[0], e[1])
                    .isIn(e[0].equals("GET") ? List.of(401) : List.of(401, 403));
            assertThat(fx().call(member, e[0], e[1], body).status()).as("member %s %s", e[0], e[1]).isEqualTo(403);
        }
        // 정지된 계정은 세션이 있어도 관리자 확인에서 막힌다 (요청마다 DB 를 본다)
        assertThat(api().send("GET", "/api/v1/admin/ops/status", null, suspended.cookie()).status()).isIn(401, 403);
    }

    @Test
    @DisplayName("관리자 응답은 그대로: 관리자는 200, 일반 회원은 NOT_OWNER")
    void 관리자_응답_유지() {
        Who admin = fx().admin();
        assertThat(api().send("GET", "/api/v1/admin/ops/status", null, admin.cookie()).status()).isEqualTo(200);
        assertThat(api().send("GET", "/api/v1/admin/analytics/funnel", null, admin.cookie()).status()).isEqualTo(200);
        assertThat(api().send("GET", "/api/v1/admin/market/metrics", null, admin.cookie()).status()).isEqualTo(200);
        Who member = fx().member();
        assertThat(api().send("GET", "/api/v1/admin/ops/status", null, member.cookie()).code()).isEqualTo("NOT_OWNER");
        assertThat(api().send("GET", "/api/v1/admin/market/metrics", null, member.cookie()).code()).isEqualTo("ADMIN_REQUIRED");
    }

    @Test
    @DisplayName("관리자 쓰기는 CSRF 토큰이 없으면 막힌다")
    void 관리자_쓰기_CSRF() {
        Who admin = fx().admin();
        ApiClient.Res res = api().send("POST", "/api/v1/admin/race-seasons", Map.of(), admin.cookie());
        assertThat(res.status()).isEqualTo(403);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM admin_actions WHERE admin_player_id = ?", Long.class,
                admin.playerId())).isZero();
    }

    @Test
    @DisplayName("레이스 시즌 만들기 · 켜기 · 끝내기가 감사 로그에 남는다")
    void 시즌_감사_로그() {
        Who admin = fx().admin();
        String code = "audit-" + UUID.randomUUID().toString().substring(0, 8);
        Map<String, Object> season = Map.of("code", code, "name", "감사 테스트", "tracks", List.of(firstTrack()),
                "badgeCode", code, "badgeLabel", "배지", "badgeEmoji", "🏁");
        ApiClient.Res created = fx().call(admin, "POST", "/api/v1/admin/race-seasons", season);
        assertThat(created.status()).isEqualTo(200);
        String id = String.valueOf(created.body().get("id"));
        // 다른 테스트가 켜 둔 시즌이 있으면 켜기가 409 일 수 있다. 그때는 만들기 기록만 본다.
        boolean activated = fx().call(admin, "POST", "/api/v1/admin/race-seasons/" + id + "/activate", null).status() == 200;
        if (activated) {
            assertThat(fx().call(admin, "POST", "/api/v1/admin/race-seasons/" + id + "/end", null).status()).isEqualTo(200);
        }

        List<String> actions = jdbc.queryForList(
                "SELECT action FROM admin_actions WHERE admin_player_id = ? AND target_id = ? ORDER BY created_at",
                String.class, admin.playerId(), id);
        assertThat(actions).first().isEqualTo("RACE_SEASON_CREATE");
        if (activated) {
            assertThat(actions).containsExactly("RACE_SEASON_CREATE", "RACE_SEASON_ACTIVATE", "RACE_SEASON_END");
        }
    }

    @Test
    @DisplayName("거절된 관리자 쓰기는 감사 로그도 남기지 않는다 (같은 트랜잭션)")
    void 실패한_쓰기는_기록_없음() {
        Who admin = fx().admin();
        ApiClient.Res res = fx().call(admin, "POST", "/api/v1/admin/race-seasons/" + UUID.randomUUID() + "/activate", null);
        assertThat(res.status()).isGreaterThanOrEqualTo(400);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM admin_actions WHERE admin_player_id = ?", Long.class,
                admin.playerId())).isZero();
    }

    @Test
    @DisplayName("감사 로그는 고치거나 지울 수 없다")
    void 감사_로그_불변() {
        Who admin = fx().admin();
        jdbc.update("INSERT INTO admin_actions (admin_player_id, action, reason) VALUES (?, 'TEST_ACTION', '테스트')",
                admin.playerId());
        assertThatThrownBy(() -> jdbc.update("UPDATE admin_actions SET reason = '바꿈' WHERE admin_player_id = ?",
                admin.playerId())).hasMessageContaining("append-only");
        assertThatThrownBy(() -> jdbc.update("DELETE FROM admin_actions WHERE admin_player_id = ?", admin.playerId()))
                .hasMessageContaining("append-only");
        assertThatThrownBy(() -> jdbc.update(
                "INSERT INTO admin_actions (admin_player_id, action, reason) VALUES (?, 'TEST_ACTION', '  ')",
                admin.playerId())).hasMessageContaining("ck_admin_action_reason");
    }

    private String firstTrack() {
        return com.ssafy.seoulisland.kart.KartTracks.DEFAULT_TRACK;
    }
}
