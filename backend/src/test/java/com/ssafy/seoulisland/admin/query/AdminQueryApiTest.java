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
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

/** DB 빠른 조회 프리셋 (F-4): 모두 관리자만 · 매개변수 검사 · 이상치 프리셋 · SQL 창은 명단이 비면 꺼짐. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AdminQueryApiTest {

    @Value("${local.server.port}")
    int port;

    @Autowired
    JdbcTemplate jdbc;

    private AdminFixtures fx() {
        return new AdminFixtures(new ApiClient(port), jdbc);
    }

    @Test
    @DisplayName("프리셋 15개 이상이 모두 관리자에게 200 (표: columns · rows), 일반 회원은 403")
    @SuppressWarnings("unchecked")
    void 모든_프리셋() {
        Who admin = fx().admin();
        Who member = fx().member();
        Res list = fx().call(admin, "GET", "/api/v1/admin/queries", null);
        assertThat(list.status()).isEqualTo(200);
        List<Map<String, Object>> presets = (List<Map<String, Object>>) (List<?>) list.list("presets");
        assertThat(presets).hasSizeGreaterThanOrEqualTo(15);
        for (Map<String, Object> p : presets) {
            String path = "/api/v1/admin/queries/" + p.get("id");
            Res r = fx().call(admin, "GET", path, null);
            assertThat(r.status()).as("%s %s", path, r.body()).isEqualTo(200);
            assertThat(r.body()).containsKeys("columns", "rows", "truncated");
            assertThat(fx().call(member, "GET", path, null).status()).as(path).isEqualTo(403);
        }
        assertThat(new ApiClient(port).send("GET", "/api/v1/admin/queries/top-coins", null, null).status()).isEqualTo(401);
    }

    @Test
    @DisplayName("매개변수는 정수 · 범위 안만, 없는 프리셋은 404")
    void 매개변수() {
        Who admin = fx().admin();
        assertThat(fx().call(admin, "GET", "/api/v1/admin/queries/recent-signups?days=999", null).code()).isEqualTo("INVALID_PARAM");
        assertThat(fx().call(admin, "GET", "/api/v1/admin/queries/recent-signups?days=abc", null).code()).isEqualTo("INVALID_PARAM");
        assertThat(fx().call(admin, "GET", "/api/v1/admin/queries/nope", null).status()).isEqualTo(404);
    }

    @Test
    @SuppressWarnings("unchecked")
    void 오래된_신고_프리셋에_자동_욕설_신고도_표시된다() {
        Who admin = fx().admin();
        Who target = fx().member();
        UUID reportId = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO player_reports
                    (id, reporter_player_id, target_player_id, type, description, evidence, place, source, created_at)
                VALUES (?, NULL, ?, 'ABUSE', '욕설 필터 자동 신고', '{}'::jsonb, 'world', 'PROFANITY', now() - interval '2 hours')
                """, reportId, target.playerId());

        Res out = fx().call(admin, "GET", "/api/v1/admin/queries/stale-player-reports?hours=1", null);
        List<String> columns = (List<String>) out.body().get("columns");
        List<List<Object>> rows = (List<List<Object>>) out.body().get("rows");
        assertThat(rows).anySatisfy(row -> {
            assertThat(row.get(columns.indexOf("id")).toString()).isEqualTo(reportId.toString());
            assertThat(row.get(columns.indexOf("reporter"))).isEqualTo("욕설 필터 자동 신고");
        });
    }

    @Test
    @DisplayName("미니게임 점수 상위 0.1% 프리셋이 튀는 판을 찾고, 거절 까닭 프리셋이 S9 거절을 센다")
    @SuppressWarnings("unchecked")
    void 이상치() {
        Who admin = fx().admin();
        Who cheat = fx().member();
        String game = "zz" + UUID.randomUUID().toString().substring(0, 6);
        for (int i = 0; i < 50; i++) {
            jdbc.update("""
                    INSERT INTO minigame_runs (id, player_id, game_id, seed, started_at, status, submitted_at, score)
                    VALUES (?, ?, ?, 1, now() - interval '2 minutes', 'ACCEPTED', now(), ?)
                    """, UUID.randomUUID(), cheat.playerId(), game, i == 0 ? 99_999 : 100 + i);
        }
        jdbc.update("""
                INSERT INTO minigame_runs (id, player_id, game_id, seed, started_at, status, submitted_at, score, reject_reason)
                VALUES (?, ?, ?, 1, now() - interval '1 minute', 'REJECTED', now(), 5000, 'score_rate')
                """, UUID.randomUUID(), cheat.playerId(), game);
        Res out = fx().call(admin, "GET", "/api/v1/admin/queries/minigame-outliers?days=1&limit=500", null);
        List<String> columns = (List<String>) out.body().get("columns");
        int gameCol = columns.indexOf("game_id");
        int scoreCol = columns.indexOf("score");
        List<List<Object>> mine = ((List<List<Object>>) out.body().get("rows")).stream().filter(r -> game.equals(r.get(gameCol))).toList();
        assertThat(mine).hasSize(1);
        assertThat(((Number) mine.getFirst().get(scoreCol)).intValue()).isEqualTo(99_999);

        Res rej = fx().call(admin, "GET", "/api/v1/admin/queries/game-rejections?days=1", null);
        List<String> rc = (List<String>) rej.body().get("columns");
        assertThat(((List<List<Object>>) rej.body().get("rows")).stream()
                .anyMatch(r -> game.equals(r.get(rc.indexOf("game_id"))) && "score_rate".equals(r.get(rc.indexOf("reject_reason"))))).isTrue();
    }

    @Test
    @DisplayName("SQL 창: app.admin.sql-console-admins 가 비면(기본) 꺼짐 — 관리자여도 403, 감사 로그도 없음")
    void SQL_창_꺼짐() {
        Who admin = fx().admin();
        Res status = fx().call(admin, "GET", "/api/v1/admin/queries", null);
        assertThat(status.child("console").get("enabled")).isEqualTo(false);
        Res res = fx().call(admin, "POST", "/api/v1/admin/sql-console", Map.of("sql", "SELECT 1"));
        assertThat(res.status()).isEqualTo(403);
        assertThat(res.code()).isEqualTo("SQL_CONSOLE_DISABLED");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM admin_actions WHERE admin_player_id = ? AND action = 'SQL_CONSOLE'",
                Long.class, admin.playerId())).isZero();
    }
}
