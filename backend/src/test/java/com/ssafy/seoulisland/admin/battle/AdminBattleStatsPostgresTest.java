package com.ssafy.seoulisland.admin.battle;

import static org.assertj.core.api.Assertions.assertThat;

import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.AdminFixtures.Who;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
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
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 관리자 한 판 길이 분포 (5번 추가할 일 2장 B-3): 칸 경계 · p50/p90 · NULL 대체(estimated) · 인원별 · 끝난 이유별 · 연습판
 * + 위조 요청 (days 0 · 91 · 정수 아님 · SQL 끼우기 → 400 INVALID_REQUEST, 일반 회원 403 NOT_OWNER).
 *
 * <p>분포 수치 시험은 한 트랜잭션 안에서 배틀 기록을 비우고 넣은 뒤 되돌린다 (다른 시험의 판과 섞이지 않게).
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AdminBattleStatsPostgresTest {

    private static final String PATH = "/api/v1/admin/battle/durations";

    @Value("${local.server.port}")
    int port;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    AdminBattleStats stats;

    @Autowired
    PlatformTransactionManager manager;

    private AdminFixtures fx() {
        return new AdminFixtures(new ApiClient(port), jdbc);
    }

    private UUID player() {
        UUID account = UUID.randomUUID();
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO accounts(id) VALUES (?)", account);
        jdbc.update("INSERT INTO players(id, account_id, nickname, coin_balance) VALUES (?, ?, ?, 0)", id, account,
                "dur-" + id.toString().substring(0, 8));
        return id;
    }

    /** 일반 판 한 줄. finishedDaysAgo 일 전에 끝남 */
    private UUID match(String status, Double elapsed, Integer humans, String reason, int finishedDaysAgo) {
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO battle_matches(id, rule_version, server_run_id, status, started_at, finished_at, game_mode, humans, elapsed_seconds, end_reason)
                VALUES (?, 'test', ?, ?, now() - make_interval(days => ?) - interval '10 minutes', now() - make_interval(days => ?), 'solo', ?, ?, ?)
                """, id, UUID.randomUUID(), status, finishedDaysAgo, finishedDaysAgo, humans, elapsed, reason);
        return id;
    }

    private void result(UUID match, UUID player, double survived) {
        jdbc.update("INSERT INTO battle_results(match_id, player_id, placement, kills, damage, survived) VALUES (?, ?, 1, 0, 0, ?)",
                match, player, survived);
    }

    private void practice(UUID match, UUID player, Double matchElapsed, double survived) {
        jdbc.update("""
                INSERT INTO battle_practice_results(match_id, player_id, difficulty, placement, participants, kills, damage, survived, engaged, left_match, match_elapsed_seconds)
                VALUES (?, ?, 'normal', 1, 8, 0, 0, ?, true, false, ?)
                """, match, player, survived, matchElapsed);
    }

    private Map<String, Object> inRollback(Runnable seed, int days) {
        TransactionTemplate tx = new TransactionTemplate(manager);
        return tx.execute(status -> {
            status.setRollbackOnly();
            jdbc.update("DELETE FROM battle_results");
            jdbc.update("DELETE FROM battle_practice_results");
            jdbc.update("DELETE FROM battle_matches");
            seed.run();
            return stats.durations(days);
        });
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> list(Map<String, Object> m, String key) {
        return (List<Map<String, Object>>) m.get(key);
    }

    @Test
    @DisplayName("칸 경계 59.9초 → 0~60, 60.0초 → 60~120 · p50/p90 · NULL 경기 초는 max(survived) 로 estimated · 인원별 · 이유별 · 연습판")
    void 분포() {
        UUID a = player();
        UUID b = player();
        Map<String, Object> r = inRollback(() -> {
            match("finished", 59.9, 2, "last_standing", 0);
            match("finished", 60.0, 4, "last_standing", 0);
            UUID old = match("finished", null, null, null, 1); // 예전 판: 경기 초 · 인원 NULL → 생존 최대 250초 · 결과 2줄
            result(old, a, 100);
            result(old, b, 250);
            match("finished", 300.0, 5, "last_standing", 2);
            match("finished", 400.0, 8, "all_left", 3);
            match("finished", 479.0, 3, "time_limit", 13);
            match("finished", null, null, "last_standing", 0); // 경기 초도 결과도 없음 → 분포에서 빠지고 이유별에만
            match("finished", 200.0, 4, "last_standing", 20); // 기간 밖
            match("aborted", null, 2, "countdown_cancel", 0);
            match("aborted", null, 3, "server_stop", 0);
            match("aborted", 120.0, 4, "admin", 0);
            UUID p1 = UUID.randomUUID();
            practice(p1, a, 200.0, 120);
            practice(p1, b, 200.0, 200);
            UUID p2 = UUID.randomUUID();
            practice(p2, a, null, 100); // 연습판 경기 초 NULL → 그 판 생존 최대 150
            practice(p2, b, null, 150);
            practice(UUID.randomUUID(), a, 300.0, 300);
        }, 14);

        assertThat(r.get("days")).isEqualTo(14);
        assertThat(r.get("target")).isEqualTo(Map.of("minSec", 480, "maxSec", 720));
        assertThat(r.get("zoneCloseSec")).isEqualTo(480);
        assertThat(r.get("matches")).isEqualTo(6L);
        assertThat(r.get("estimated")).isEqualTo(1L);
        // [59.9, 60, 250, 300, 400, 479]: p50 = (250+300)/2 = 275, p90 = 400 + .5*79 = 439.5 → 440
        assertThat(r.get("p50Sec")).isEqualTo(275L);
        assertThat(r.get("p90Sec")).isEqualTo(440L);

        List<Map<String, Object>> buckets = list(r, "buckets");
        assertThat(buckets).hasSize(10);
        assertThat(buckets.get(0)).isEqualTo(Map.of("fromSec", 0, "toSec", 60, "count", 1L));
        assertThat(buckets.get(1)).isEqualTo(Map.of("fromSec", 60, "toSec", 120, "count", 1L));
        assertThat(buckets.get(9)).isEqualTo(Map.of("fromSec", 540, "toSec", 600, "count", 0L));
        assertThat(buckets.stream().map(x -> x.get("count")).toList())
                .containsExactly(1L, 1L, 0L, 0L, 1L, 1L, 1L, 1L, 0L, 0L);

        List<Map<String, Object>> humans = list(r, "byHumans");
        assertThat(humans).extracting(x -> x.get("group")).containsExactly("2-3", "4", "5-8");
        assertThat(humans).extracting(x -> x.get("matches")).containsExactly(3L, 1L, 2L);
        assertThat(humans).extracting(x -> x.get("p50Sec")).containsExactly(250L, 60L, 350L);

        assertThat(r.get("byEndReason")).isEqualTo(Map.of(
                "last_standing", 4L, "all_left", 1L, "time_limit", 1L, "unknown", 1L,
                "countdown_cancel", 1L, "server_stop", 1L, "admin", 1L));
        assertThat(r.get("practice")).isEqualTo(Map.of("matches", 3L, "p50Sec", 200L));
    }

    @Test
    @DisplayName("판이 없으면 0 · p50/p90 null · 칸 10개 · 인원 3줄")
    void 빈_기간() {
        Map<String, Object> r = inRollback(() -> { }, 1);
        assertThat(r.get("matches")).isEqualTo(0L);
        assertThat(r.get("p50Sec")).isNull();
        assertThat(r.get("p90Sec")).isNull();
        assertThat(list(r, "buckets")).hasSize(10).allSatisfy(b -> assertThat(b.get("count")).isEqualTo(0L));
        assertThat(list(r, "byHumans")).extracting(x -> x.get("matches")).containsExactly(0L, 0L, 0L);
        assertThat(r.get("byEndReason")).isEqualTo(Map.of());
        assertThat(((Map<?, ?>) r.get("practice")).get("matches")).isEqualTo(0L);
    }

    @Test
    @DisplayName("관리자: days 기본 14 · 1 · 90 은 200, 0 · 91 · -1 · abc · 1.5 · SQL 끼우기 · 아주 큰 수 → 400 INVALID_REQUEST, 표는 그대로")
    void days_검사() {
        Who admin = fx().admin();
        Res ok = fx().call(admin, "GET", PATH, null);
        assertThat(ok.status()).isEqualTo(200);
        assertThat(ok.body().get("days")).isEqualTo(14);
        assertThat(ok.list("buckets")).hasSize(10);
        for (String days : List.of("1", "90")) {
            assertThat(fx().call(admin, "GET", PATH + "?days=" + days, null).status()).as(days).isEqualTo(200);
        }
        for (String bad : List.of("0", "91", "-1", "abc", "1.5", "14;DROP TABLE battle_matches;--", "14 OR 1=1", "99999999999")) {
            Res res = fx().call(admin, "GET", PATH + "?days=" + URLEncoder.encode(bad, StandardCharsets.UTF_8), null);
            assertThat(res.status()).as(bad).isEqualTo(400);
            assertThat(res.code()).as(bad).isEqualTo("INVALID_REQUEST");
        }
        assertThat(jdbc.queryForObject("SELECT count(*) >= 0 FROM battle_matches", Boolean.class)).isTrue();
    }

    @Test
    @DisplayName("일반 회원 403 NOT_OWNER · 비로그인 401")
    void 권한() {
        Who member = fx().member();
        Res res = fx().call(member, "GET", PATH + "?days=14", null);
        assertThat(res.status()).isEqualTo(403);
        assertThat(res.code()).isEqualTo("NOT_OWNER");
        assertThat(new ApiClient(port).send("GET", PATH, null, null).status()).isEqualTo(401);
    }
}
