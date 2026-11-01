package com.ssafy.seoulisland.admin.economy;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import javax.sql.DataSource;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.ops.role.AppRoles;
import com.ssafy.seoulisland.ops.role.MainJobGate;
import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.AdminFixtures.Who;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

/**
 * 관리자 경제 지표 (13번 8장 · 10장 #5): API 권한(관리자 200 · 회원 403) · 쿼리 값 400(주입 글자 포함) ·
 * 일 스냅샷 멱등(같은 날 두 번 · 동시 두 요청 · 두 노드 관문) · 관리자 제외 · 카지노 분리 · 원장 불일치 · 직접 쓰기 흔적 ·
 * 한도 고속 도달 · 카지노 이상 · 확인함.
 *
 * <p>날짜는 테스트마다 따로 (지난 날 원장을 직접 넣어 다른 테스트의 "지금" 데이터와 섞이지 않게).
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class EconomyMetricsApiTest {

    @Value("${local.server.port}")
    int port;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    EconomySnapshotService snapshots;

    @Autowired
    EconomyMetricsService metrics;

    @Autowired
    AppRoles roles;

    @Autowired
    DataSource dataSource;

    private AdminFixtures fx() {
        return new AdminFixtures(new ApiClient(port), jdbc);
    }

    private UUID player(boolean admin, long balance) {
        UUID account = UUID.randomUUID();
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO accounts (id, role) VALUES (?, ?)", account, admin ? "ADMIN" : "USER");
        jdbc.update("INSERT INTO players (id, account_id, nickname, coin_balance) VALUES (?, ?, ?, ?)",
                id, account, "ec" + id.toString().substring(0, 8), balance);
        return id;
    }

    /** 원장 한 줄 (잔액은 건드리지 않음 — 잔액은 테스트가 맞춘다) */
    private void ledger(UUID player, String reason, long amount, Instant at) {
        jdbc.update("INSERT INTO coin_transactions (player_id, amount, balance_after, reason_type, created_at) VALUES (?, ?, 0, ?, ?)",
                player, amount, reason, Timestamp.from(at));
    }

    private long count(String sql, Object... args) {
        return jdbc.queryForObject(sql, Long.class, args);
    }

    private List<Map<String, Object>> snapshotRows(LocalDate day) {
        return jdbc.queryForList("SELECT metric, dim, value FROM economy_daily_snapshots WHERE day = ? ORDER BY metric, dim", day);
    }

    private double snap(LocalDate day, String metric, String dim) {
        List<Double> v = jdbc.queryForList("SELECT value FROM economy_daily_snapshots WHERE day = ? AND metric = ? AND dim = ?",
                Double.class, day, metric, dim);
        return v.isEmpty() ? 0 : v.get(0);
    }

    private static final List<String> GETS = List.of(
            "/api/v1/admin/economy/flows?days=14",
            "/api/v1/admin/economy/distribution",
            "/api/v1/admin/economy/purchase-times",
            "/api/v1/admin/economy/anomalies?days=7",
            "/api/v1/admin/economy/ledger-check");

    @Test
    @DisplayName("권한: 관리자는 5개 API 200 · 다시 계산 200, 일반 회원은 읽기 · 확인함 · 다시 계산 모두 403")
    void 권한() {
        Who admin = fx().admin();
        Res rebuild = fx().call(admin, "POST", "/api/v1/admin/economy/snapshots/rebuild", Map.of("reason", "지표 확인 테스트"));
        assertThat(rebuild.status()).as(String.valueOf(rebuild.body())).isEqualTo(200);
        assertThat(rebuild.body().get("day")).isEqualTo(snapshots.lastFinishedDay().toString());
        assertThat(count("SELECT count(*) FROM admin_actions WHERE admin_player_id = ? AND action = 'ECONOMY_SNAPSHOT_REBUILD'",
                admin.playerId())).isEqualTo(1);
        for (String path : GETS) {
            Res r = fx().call(admin, "GET", path, null);
            assertThat(r.status()).as(path + " " + r.body()).isEqualTo(200);
        }
        Res flows = fx().call(admin, "GET", "/api/v1/admin/economy/flows?days=7&source=FISH_SALE", null);
        assertThat(flows.body()).containsKeys("series", "reasons", "sources", "from", "to");
        assertThat(fx().call(admin, "GET", "/api/v1/admin/economy/distribution", null).body()).containsKeys("balance", "netWorth", "supply");
        assertThat(fx().call(admin, "GET", "/api/v1/admin/economy/purchase-times", null).list("milestones")).hasSize(4);

        Who member = fx().member();
        for (String path : GETS) {
            Res r = fx().call(member, "GET", path, null);
            assertThat(r.status()).as(path).isEqualTo(403);
            assertThat(r.code()).isEqualTo("NOT_OWNER");
        }
        assertThat(fx().call(member, "POST", "/api/v1/admin/economy/snapshots/rebuild", Map.of("reason", "회원이 다시 계산")).status())
                .isEqualTo(403);
        assertThat(fx().call(member, "POST", "/api/v1/admin/economy/anomalies/" + UUID.randomUUID() + "/ack",
                Map.of("reason", "회원이 확인")).status()).isEqualTo(403);
    }

    @Test
    @DisplayName("쿼리 값 · 본문 위조: 범위 밖 · 숫자 아님 · 목록 밖 · SQL 주입 글자는 400, 표는 그대로")
    void 나쁜_값_400() {
        Who admin = fx().admin();
        long players = count("SELECT count(*) FROM players");
        List<String> bad = List.of(
                "/api/v1/admin/economy/flows?days=0",
                "/api/v1/admin/economy/flows?days=91",
                "/api/v1/admin/economy/flows?days=-3",
                "/api/v1/admin/economy/flows?days=14%3BDROP%20TABLE%20players",
                "/api/v1/admin/economy/flows?source=FISH_SALE'%20OR%20'1'%3D'1",
                "/api/v1/admin/economy/flows?source=NOT_A_REASON",
                "/api/v1/admin/economy/anomalies?limit=0",
                "/api/v1/admin/economy/anomalies?limit=501",
                "/api/v1/admin/economy/anomalies?rule=LEDGER_MISMATCH'%20--",
                "/api/v1/admin/economy/anomalies?status=closed",
                "/api/v1/admin/economy/anomalies?days=abc",
                "/api/v1/admin/economy/ledger-check?limit=1%20OR%201%3D1");
        for (String path : bad) {
            Res r = fx().call(admin, "GET", path, null);
            assertThat(r.status()).as(path + " " + r.body()).isEqualTo(400);
        }
        // 다시 계산: 사유 없음 · 90일보다 오래된 날 · 내일
        assertThat(fx().call(admin, "POST", "/api/v1/admin/economy/snapshots/rebuild", Map.of()).status()).isEqualTo(400);
        assertThat(fx().call(admin, "POST", "/api/v1/admin/economy/snapshots/rebuild",
                Map.of("day", snapshots.currentDay().minusDays(90).toString(), "reason", "너무 오래된 날")).status()).isEqualTo(400);
        assertThat(fx().call(admin, "POST", "/api/v1/admin/economy/snapshots/rebuild",
                Map.of("day", snapshots.currentDay().plusDays(1).toString(), "reason", "내일")).status()).isEqualTo(400);
        assertThat(count("SELECT count(*) FROM players")).isGreaterThanOrEqualTo(players);
    }

    @Test
    @DisplayName("스냅샷 멱등: 같은 날 두 번 → 같은 한 벌, 동시 두 요청 → 한 벌, 두 노드 관문 동시 → 한 곳만 돌고 한 벌")
    void 스냅샷_멱등() throws Exception {
        LocalDate day = snapshots.currentDay().minusDays(75);
        UUID p = player(false, 0);
        ledger(p, "FISH_SALE", 400, EconomySnapshotService.start(day).plusSeconds(3600));
        snapshots.rebuild(day);
        List<Map<String, Object>> first = snapshotRows(day);
        assertThat(first).isNotEmpty();
        snapshots.rebuild(day);
        assertThat(snapshotRows(day)).as("두 번째도 같은 한 벌").hasSameSizeAs(first);
        assertThat(count("SELECT count(*) FROM economy_daily_snapshots WHERE day = ? AND metric = 'computed'", day)).isEqualTo(1);

        // 같은 날 동시 두 요청 (그날 잠금으로 줄 섬, 오류 없음)
        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            CountDownLatch go = new CountDownLatch(1);
            List<Future<?>> fs = new ArrayList<>();
            for (int i = 0; i < 2; i++) {
                fs.add(pool.submit(() -> {
                    go.await();
                    return snapshots.rebuild(day);
                }));
            }
            go.countDown();
            for (Future<?> f : fs) {
                f.get(60, TimeUnit.SECONDS);
            }
            assertThat(snapshotRows(day)).hasSameSizeAs(first);
            assertThat(count("SELECT count(*) FROM economy_daily_snapshots WHERE day = ? AND metric = 'computed'", day)).isEqualTo(1);

            // 두 노드 (각자 MainJobGate): A 가 잠금을 잡고 도는 동안 B 는 건너뛴다
            MainJobGate nodeA = new MainJobGate(roles, dataSource);
            MainJobGate nodeB = new MainJobGate(roles, dataSource);
            CountDownLatch aHolds = new CountDownLatch(1);
            CountDownLatch bDone = new CountDownLatch(1);
            Future<Boolean> a = pool.submit(() -> nodeA.runExclusive(EconomySnapshotService.JOB, () -> {
                aHolds.countDown();
                try {
                    bDone.await(30, TimeUnit.SECONDS);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
                snapshots.rebuild(day);
            }));
            assertThat(aHolds.await(30, TimeUnit.SECONDS)).isTrue();
            boolean bRan = nodeB.runExclusive(EconomySnapshotService.JOB, () -> snapshots.rebuild(day));
            bDone.countDown();
            assertThat(a.get(60, TimeUnit.SECONDS)).as("A 는 돌았다").isTrue();
            assertThat(bRan).as("B 는 잠금을 못 잡아 건너뜀").isFalse();
            assertThat(snapshotRows(day)).hasSameSizeAs(first);
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    @DisplayName("흐름: 관리자 계정 제외 · 카지노는 수입원 합계에서 빠지고 따로 · 수수료(이동 차액)는 소각")
    @SuppressWarnings("unchecked")
    void 흐름() {
        LocalDate day = snapshots.currentDay().minusDays(80);
        Instant at = EconomySnapshotService.start(day).plusSeconds(7200);
        UUID member = player(false, 0);
        UUID admin = player(true, 0);
        ledger(member, "FISH_SALE", 500, at);
        ledger(member, "CASINO_PRIZE", 300, at);
        ledger(member, "CASINO_BET", -100, at);
        ledger(admin, "GAME_REWARD", 9999, at);
        jdbc.update("INSERT INTO income_events (player_id, content_key, base_amount, paid_amount, created_at) VALUES (?, 'FISHING', 500, 500, ?), (?, 'CASINO', 300, 300, ?)",
                member, Timestamp.from(at), member, Timestamp.from(at));
        snapshots.rebuild(day);
        assertThat(snap(day, "flow_in", "FISH_SALE")).isEqualTo(500);
        assertThat(snap(day, "flow_in", "GAME_REWARD")).as("관리자 지급은 뺌").isZero();
        assertThat(snap(day, "flow_out", "CASINO_BET")).isEqualTo(100);
        assertThat(snap(day, "income", "CASINO")).isEqualTo(300);

        // 화면 계산 (가장 최근 스냅샷만 보므로 미래 날 행을 잠깐 넣어 확인)
        LocalDate future = snapshots.currentDay().plusDays(400);
        try {
            jdbc.update("""
                    INSERT INTO economy_daily_snapshots (day, metric, dim, value) VALUES
                    (?, 'computed', '', 1), (?, 'flow_in', 'FISH_SALE', 500), (?, 'flow_in', 'CASINO_PRIZE', 300),
                    (?, 'flow_out', 'CASINO_BET', 100), (?, 'flow_out', 'MARKET_BUY', 1000), (?, 'flow_in', 'MARKET_SELL', 950),
                    (?, 'income', 'FISHING', 500), (?, 'income', 'CASINO', 300)
                    """, future, future, future, future, future, future, future, future);
            Map<String, Object> f = metrics.flows(1, null);
            Map<String, Object> row = ((List<Map<String, Object>>) f.get("series")).get(0);
            assertThat(row.get("created")).isEqualTo(800L);
            assertThat(row.get("burned")).as("카지노 판돈 100 + 수수료 50").isEqualTo(150L);
            assertThat(row.get("transferFee")).isEqualTo(50L);
            assertThat(row.get("casinoNet")).isEqualTo(200L);
            assertThat(row.get("income")).as("카지노 300 은 수입이 아님").isEqualTo(500L);
            Map<String, Object> only = ((List<Map<String, Object>>) metrics.flows(1, "FISH_SALE").get("series")).get(0);
            assertThat(only.get("sourceIn")).isEqualTo(500L);
            assertThat((List<?>) metrics.flows(1, "FISH_SALE").get("reasons")).hasSize(1);
        } finally {
            jdbc.update("DELETE FROM economy_daily_snapshots WHERE day = ?", future);
        }
    }

    @Test
    @DisplayName("원장 불일치 · 직접 쓰기 흔적: 원장 없이 잔액만 바꾸면 불일치, 다음 스냅샷까지 또 바꾸면 직접 쓰기")
    void 원장_불일치() {
        LocalDate d1 = snapshots.currentDay().minusDays(70);
        LocalDate d2 = d1.plusDays(1);
        UUID ok = player(false, 1000);
        ledger(ok, "QUEST_REWARD", 1000, EconomySnapshotService.start(d1).plusSeconds(60));
        UUID bad = player(false, 1000);
        ledger(bad, "QUEST_REWARD", 1000, EconomySnapshotService.start(d1).plusSeconds(60));
        jdbc.update("UPDATE players SET coin_balance = 1500 WHERE id = ?", bad);

        snapshots.rebuild(d1);
        assertThat(snap(d1, "ledger_gap", bad.toString())).isEqualTo(500);
        assertThat(snap(d1, "ledger_gap", ok.toString())).as("맞는 계정은 행 없음").isZero();
        assertThat(count("SELECT count(*) FROM economy_anomalies WHERE day = ? AND rule = 'LEDGER_MISMATCH' AND player_id = ?", d1, bad))
                .isEqualTo(1);
        assertThat(count("SELECT count(*) FROM economy_anomalies WHERE day = ? AND player_id = ?", d1, ok)).isZero();

        jdbc.update("UPDATE players SET coin_balance = 1800 WHERE id = ?", bad);
        snapshots.rebuild(d2);
        assertThat(jdbc.queryForObject("SELECT amount FROM economy_anomalies WHERE day = ? AND rule = 'DIRECT_WRITE' AND player_id = ?",
                Long.class, d2, bad)).isEqualTo(300);
        assertThat(jdbc.queryForObject("SELECT amount FROM economy_anomalies WHERE day = ? AND rule = 'LEDGER_MISMATCH' AND player_id = ?",
                Long.class, d2, bad)).isEqualTo(800);
        assertThat(count("SELECT count(*) FROM economy_anomalies WHERE day = ? AND player_id = ?", d2, ok)).isZero();
    }

    @Test
    @DisplayName("한도 고속 도달 · 카지노 이상 · 확인함: 걸린 계정만, 다시 계산해도 확인 기록 유지, 확인 재전송은 changed:false")
    @SuppressWarnings("unchecked")
    void 고속_카지노_확인함() {
        LocalDate day = snapshots.currentDay().minusDays(60);
        Instant t0 = EconomySnapshotService.start(day).plusSeconds(3 * 3600);
        UUID fast = player(false, 0);
        UUID slow = player(false, 0);
        for (int i = 0; i < 30; i++) {
            ledger(fast, "GAME_REWARD", 100, t0.plus(Duration.ofMinutes(i)));
            ledger(slow, "GAME_REWARD", 100, t0.plus(Duration.ofMinutes(2L * i)));
        }
        UUID lucky = player(false, 0);
        ledger(lucky, "CASINO_CHIP_BUY", -1000, t0);
        ledger(lucky, "CASINO_CHIP_SELL", 25_000, t0.plusSeconds(600));

        snapshots.rebuild(day);
        assertThat(count("SELECT count(*) FROM economy_anomalies WHERE day = ? AND rule = 'CAP_FAST_GAME' AND player_id = ?", day, fast))
                .isEqualTo(1);
        assertThat(count("SELECT count(*) FROM economy_anomalies WHERE day = ? AND rule = 'CAP_FAST_GAME' AND player_id = ?", day, slow))
                .isZero();
        assertThat(count("SELECT count(*) FROM economy_anomalies WHERE day = ? AND rule IN ('CASINO_PROFIT', 'CASINO_RTP') AND player_id = ?",
                day, lucky)).isEqualTo(2);

        Who admin = fx().admin();
        Res list = fx().call(admin, "GET", "/api/v1/admin/economy/anomalies?days=90&rule=CAP_FAST_GAME&limit=500", null);
        assertThat(list.status()).isEqualTo(200);
        Map<String, Object> item = ((List<Map<String, Object>>) list.body().get("items")).stream()
                .filter(m -> fast.toString().equals(m.get("playerId"))).findFirst().orElseThrow();
        String id = (String) item.get("id");
        assertThat(((Map<String, Object>) item.get("evidence")).get("minutes")).isEqualTo(29.0);

        assertThat(fx().call(admin, "POST", "/api/v1/admin/economy/anomalies/" + id + "/ack", Map.of()).status()).as("사유 없음").isEqualTo(400);
        Res ack = fx().call(admin, "POST", "/api/v1/admin/economy/anomalies/" + id + "/ack", Map.of("reason", "테스트 계정 확인"));
        assertThat(ack.status()).isEqualTo(200);
        assertThat(ack.body().get("changed")).isEqualTo(true);
        Res again = fx().call(admin, "POST", "/api/v1/admin/economy/anomalies/" + id + "/ack", Map.of("reason", "한 번 더"));
        assertThat(again.body().get("changed")).isEqualTo(false);
        assertThat(count("SELECT count(*) FROM admin_actions WHERE action = 'ECONOMY_ANOMALY_ACK' AND target_id = ?", id)).isEqualTo(1);
        assertThat(fx().call(admin, "POST", "/api/v1/admin/economy/anomalies/" + UUID.randomUUID() + "/ack",
                Map.of("reason", "없는 행")).status()).isEqualTo(404);

        // 확인한 행은 다시 계산해도 남는다 (한 줄, 확인 그대로). 확인 안 한 목록(open)에서는 빠진다
        snapshots.rebuild(day);
        assertThat(count("SELECT count(*) FROM economy_anomalies WHERE day = ? AND rule = 'CAP_FAST_GAME' AND player_id = ? AND acknowledged_at IS NOT NULL",
                day, fast)).isEqualTo(1);
        assertThat(count("SELECT count(*) FROM economy_anomalies WHERE day = ? AND rule = 'CAP_FAST_GAME' AND player_id = ?", day, fast))
                .isEqualTo(1);
        Res open = fx().call(admin, "GET", "/api/v1/admin/economy/anomalies?days=90&rule=CAP_FAST_GAME&limit=500", null);
        assertThat(((List<Map<String, Object>>) open.body().get("items"))).noneMatch(m -> id.equals(m.get("id")));
        Res all = fx().call(admin, "GET", "/api/v1/admin/economy/anomalies?days=90&rule=CAP_FAST_GAME&status=all&limit=500", null);
        assertThat(((List<Map<String, Object>>) all.body().get("items"))).anyMatch(m -> id.equals(m.get("id")));
    }
}
