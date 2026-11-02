package com.ssafy.seoulisland.admin.economy;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.admin.economy.EconomyAnomalyRules.Event;
import com.ssafy.seoulisland.admin.economy.EconomyAnomalyRules.Rule;
import com.ssafy.seoulisland.admin.economy.EconomyAnomalyRules.Thresholds;
import com.ssafy.seoulisland.economy.DailyGameRewardCap;
import com.ssafy.seoulisland.economy.NetWorthService;
import com.ssafy.seoulisland.ops.role.MainJobGate;

import tools.jackson.databind.json.JsonMapper;

/**
 * 관리자 경제 지표 일 스냅샷 (13번 8장 · 10장 #5).
 *
 * <ul>
 *   <li>하루 = 게임 하루 (한국시간 05:00 ~ 다음 날 05:00, {@link DailyGameRewardCap#dayOf}). 매일 05:10 KST 에 막 끝난 하루를 계산한다</li>
 *   <li>main 노드에서 advisory lock 을 잡은 한 곳만 돈다 ({@link MainJobGate}). 예약 스레드에서 돌아 게임 tick 스레드와 무관하다</li>
 *   <li>같은 날을 다시 돌려도 한 벌: 한 트랜잭션에서 그날 잠금(pg_advisory_xact_lock) → 그날 행 지우기 → 다시 넣기.
 *       두 노드 · 두 요청이 동시에 돌려도 줄을 서서 마지막 한 벌만 남는다</li>
 *   <li>관리자 계정은 흐름 · 분포 · 구매 시간 · 거래 규칙에서 뺀다. 원장 불일치는 모든 계정을 본다</li>
 *   <li>카지노는 수입이 아니다: 흐름에는 CASINO_* 사유로 따로 남고, 수입원 합계(income)에서는 빠진다 (화면이 따로 보여 줌)</li>
 *   <li>분포 · 구매 시간 · 원장 불일치는 "계산한 순간" 값이다 (지난 날을 다시 계산하면 지금 값)</li>
 * </ul>
 */
@Service
public class EconomySnapshotService {

    private static final Logger log = LoggerFactory.getLogger(EconomySnapshotService.class);
    static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");
    static final String JOB = "economy-snapshot";
    /** 다시 계산할 수 있는 가장 오래된 날 (오늘 포함 90일) */
    static final int MAX_BACK_DAYS = 89;

    static final String MEMBERS = "SELECT p.id, p.created_at FROM players p JOIN accounts a ON a.id = p.account_id WHERE a.role <> 'ADMIN'";
    static final String TRANSFER_BUY = "'MARKET_BUY','DESIGN_LICENSE_BUY'";
    static final String TRANSFER_SELL = "'MARKET_SELL','DESIGN_LICENSE_SELL'";
    static final String CASINO = "'CASINO_BET','CASINO_PRIZE','CASINO_CHIP_BUY','CASINO_CHIP_SELL'";

    /** 구매 시간 목표 (13번 2장 "목표 기본안", 일반 사용자 하루 2시간) */
    public enum Milestone {
        FIRST_CAR("첫 차", "VEHICLE_MODEL_PURCHASE", 2, 3, 1, 4, 6),
        FIRST_HOUSE("첫 집", "PROPERTY_BUY", 3, 4, 1, 6, 8),
        BUSINESS("사업 등록", "BUSINESS_REGISTRATION", 6, 9, 2, 12, 18),
        PREMIUM_APARTMENT("프리미엄 아파트", null, 14, 18, 3, 28, 36);

        public final String label;
        final String reason;
        public final int daysMin;
        public final int daysMax;
        public final int tolerance;
        public final int hoursMin;
        public final int hoursMax;

        Milestone(String label, String reason, int daysMin, int daysMax, int tolerance, int hoursMin, int hoursMax) {
            this.label = label;
            this.reason = reason;
            this.daysMin = daysMin;
            this.daysMax = daysMax;
            this.tolerance = tolerance;
            this.hoursMin = hoursMin;
            this.hoursMax = hoursMax;
        }
    }

    private MainJobGate mainJobGate;

    @Autowired(required = false)
    void mainJobGate(MainJobGate gate) {
        this.mainJobGate = gate;
    }

    private final JdbcClient db;
    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;
    private final NetWorthService netWorth;
    private final JsonMapper json;
    private final Clock clock;
    private final Thresholds thresholds;

    @Autowired
    public EconomySnapshotService(JdbcClient db, JdbcTemplate jdbc, PlatformTransactionManager tm, NetWorthService netWorth,
                                  JsonMapper json, @Value("${app.game-reward.daily-cap:3000}") long gameCap,
                                  @Value("${app.fishing.daily-sale-cap:1500}") long fishCap) {
        this(db, jdbc, tm, netWorth, json, Clock.systemUTC(), withCaps(Thresholds.defaults(), gameCap, fishCap));
    }

    EconomySnapshotService(JdbcClient db, JdbcTemplate jdbc, PlatformTransactionManager tm, NetWorthService netWorth,
                           JsonMapper json, Clock clock, Thresholds thresholds) {
        this.db = db;
        this.jdbc = jdbc;
        this.tx = new TransactionTemplate(tm);
        this.netWorth = netWorth;
        this.json = json;
        this.clock = clock;
        this.thresholds = thresholds;
    }

    private static Thresholds withCaps(Thresholds t, long gameCap, long fishCap) {
        return new Thresholds(t.hourlyP99Multiplier(), t.hourlyMinSamples(), gameCap, t.gameWindow(), fishCap, t.fishWindow(),
                t.funnelMinTrades(), t.funnelPriceRatio(), t.newAccountDays(), t.newAccountTransfer(),
                t.casinoDailyProfit(), t.casinoRtp(), t.casinoMinStake());
    }

    /** 게임 하루의 시작 (한국시간 05:00) */
    public static Instant start(LocalDate day) {
        return day.atTime(LocalTime.of(5, 0)).atZone(SEOUL).toInstant();
    }

    /** 지금 게임 하루 */
    public LocalDate currentDay() {
        return DailyGameRewardCap.dayOf(clock.instant());
    }

    /** 막 끝난 게임 하루 (배치 대상) */
    public LocalDate lastFinishedDay() {
        return currentDay().minusDays(1);
    }

    /** 다시 계산할 수 있는 날인지 (오늘 포함 최근 90일) */
    public boolean rebuildable(LocalDate day) {
        LocalDate today = currentDay();
        return day != null && !day.isAfter(today) && !day.isBefore(today.minusDays(MAX_BACK_DAYS));
    }

    /** 매일 05:10 KST: 막 끝난 게임 하루. main 노드 · 잠금 잡은 한 곳만 */
    @Scheduled(cron = "0 10 5 * * *", zone = "Asia/Seoul")
    public void nightly() {
        runGated(lastFinishedDay());
    }

    /** 예약 작업과 같은 관문으로 한 날을 계산한다. 실제로 돌았으면 true (다른 노드가 잠금을 잡고 있으면 false) */
    public boolean runGated(LocalDate day) {
        Runnable job = () -> {
            try {
                Map<String, Object> r = rebuild(day);
                log.info("event=economy_snapshot day={} rows={} anomalies={}", day, r.get("rows"), r.get("anomalies"));
            } catch (RuntimeException e) {
                log.warn("event=economy_snapshot_failed day={} error={}", day, e.getClass().getSimpleName(), e);
            }
        };
        if (mainJobGate == null) {
            job.run();
            return true;
        }
        return mainJobGate.runExclusive(JOB, job);
    }

    /** 그 게임 하루의 스냅샷 · 이상 거래를 통째로 다시 만든다 (같은 날을 몇 번 돌려도 한 벌) */
    public Map<String, Object> rebuild(LocalDate day) {
        return tx.execute(status -> {
            db.sql("SELECT pg_advisory_xact_lock(hashtextextended(:k, 0))").param("k", JOB + ":" + day).query().listOfRows();
            List<Object[]> rows = compute(day);
            jdbc.update("DELETE FROM economy_daily_snapshots WHERE day = ?", day);
            jdbc.batchUpdate("INSERT INTO economy_daily_snapshots (day, metric, dim, value) VALUES (?, ?, ?, ?)", rows);
            int anomalies = detect(day, rows);
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("day", day.toString());
            out.put("rows", rows.size());
            out.put("anomalies", anomalies);
            return out;
        });
    }

    // ------------------------------------------------------------------ 스냅샷

    List<Object[]> compute(LocalDate day) {
        Timestamp ds = Timestamp.from(start(day));
        Timestamp de = Timestamp.from(start(day.plusDays(1)));
        List<Object[]> rows = new ArrayList<>();
        rows.add(row(day, "computed", "", 1));

        db.sql("WITH m AS (" + MEMBERS + """
                )
                SELECT c.reason_type,
                       COALESCE(SUM(c.amount) FILTER (WHERE c.amount > 0), 0) AS inflow,
                       COALESCE(-SUM(c.amount) FILTER (WHERE c.amount < 0), 0) AS outflow
                  FROM coin_transactions c JOIN m ON m.id = c.player_id
                 WHERE c.created_at >= :ds AND c.created_at < :de
                 GROUP BY c.reason_type
                """).param("ds", ds).param("de", de).query((rs, i) -> {
                    rows.add(row(day, "flow_in", rs.getString("reason_type"), rs.getLong("inflow")));
                    rows.add(row(day, "flow_out", rs.getString("reason_type"), rs.getLong("outflow")));
                    return 0;
                }).list();

        db.sql("WITH m AS (" + MEMBERS + """
                )
                SELECT e.content_key, SUM(e.paid_amount) AS paid
                  FROM income_events e JOIN m ON m.id = e.player_id
                 WHERE e.created_at >= :ds AND e.created_at < :de
                 GROUP BY e.content_key
                """).param("ds", ds).param("de", de)
                .query((rs, i) -> rows.add(row(day, "income", rs.getString("content_key"), rs.getLong("paid")))).list();

        long fee = db.sql("SELECT COALESCE(SUM(amount), 0) FROM platform_fee_transactions WHERE created_at >= :ds AND created_at < :de")
                .param("ds", ds).param("de", de).query(Long.class).single();
        rows.add(row(day, "platform_fee", "", fee));

        // 순자산은 공용 NetWorthService 로 (원장이 한 줄도 없는 계정은 자산도 없어 잔액 그대로)
        record Member(UUID id, long cash, boolean hasLedger) {
        }
        List<Member> members = db.sql("""
                SELECT p.id, p.coin_balance, EXISTS (SELECT 1 FROM coin_transactions c WHERE c.player_id = p.id) AS has_ledger
                  FROM players p JOIN accounts a ON a.id = p.account_id WHERE a.role <> 'ADMIN'
                """).query((rs, i) -> new Member(rs.getObject(1, UUID.class), rs.getLong(2), rs.getBoolean(3))).list();
        long[] balances = members.stream().mapToLong(Member::cash).toArray();
        long[] worths = members.stream().mapToLong(m -> m.hasLedger() ? netWorth.of(m.id()).total() : m.cash()).toArray();
        EconomyStats.distribution(balances).forEach((k, v) -> rows.add(row(day, "balance", k, v)));
        EconomyStats.distribution(worths).forEach((k, v) -> rows.add(row(day, "networth", k, v)));

        for (Milestone ms : Milestone.values()) {
            List<long[]> reached = milestone(ms);
            long[] secs = reached.stream().mapToLong(v -> v[0]).toArray();
            long[] days = reached.stream().mapToLong(v -> v[1]).toArray();
            EconomyStats.quartiles(secs).forEach((k, v) ->
                    rows.add(row(day, "purchase_hours", ms.name() + ":" + k, "count".equals(k) ? v : v / 3600.0)));
            EconomyStats.quartiles(days).forEach((k, v) -> rows.add(row(day, "purchase_days", ms.name() + ":" + k, v)));
        }

        List<Object[]> gaps = db.sql("""
                SELECT p.id, p.coin_balance - COALESCE(l.total, 0) AS gap
                  FROM players p
                  LEFT JOIN (SELECT player_id, SUM(amount) AS total FROM coin_transactions GROUP BY player_id) l ON l.player_id = p.id
                 WHERE p.coin_balance <> COALESCE(l.total, 0)
                """).query((rs, i) -> row(day, "ledger_gap", rs.getObject(1, UUID.class).toString(), rs.getLong(2))).list();
        rows.addAll(gaps);
        rows.add(row(day, "ledger_gap_count", "", gaps.size()));
        return rows;
    }

    /** 목표에 처음 닿은 사람마다 {그때까지 플레이 초, 그때까지 활동일} */
    private List<long[]> milestone(Milestone ms) {
        String first = ms.reason != null
                ? "SELECT c.player_id, MIN(c.created_at) AS at FROM coin_transactions c WHERE c.reason_type = :reason GROUP BY c.player_id"
                : """
                  SELECT oa.owner_player_id AS player_id, MIN(pi.created_at) AS at
                    FROM property_instances pi
                    JOIN owned_assets oa ON oa.id = pi.owned_asset_id
                    JOIN property_parcels pp ON pp.id = pi.parcel_id
                   WHERE pp.property_class = 'APARTMENT' AND pp.property_type = 'PENTHOUSE'
                   GROUP BY oa.owner_player_id
                  """;
        var q = db.sql("WITH f AS (" + first + "), m AS (" + MEMBERS + """
                )
                SELECT COALESCE((SELECT SUM(GREATEST(0, EXTRACT(EPOCH FROM LEAST(COALESCE(s.ended_at, s.last_seen_at), f.at) - s.started_at)))
                                   FROM play_sessions s WHERE s.player_id = f.player_id AND s.started_at < f.at), 0) AS sec,
                       (SELECT count(*) FROM player_activity_days d
                         WHERE d.player_id = f.player_id AND d.activity_day <= (f.at AT TIME ZONE 'Asia/Seoul')::date) AS days
                  FROM f JOIN m ON m.id = f.player_id
                """);
        if (ms.reason != null) {
            q = q.param("reason", ms.reason);
        }
        return q.query((rs, i) -> new long[] {Math.round(rs.getDouble("sec")), rs.getLong("days")}).list();
    }

    private static Object[] row(LocalDate day, String metric, String dim, double value) {
        return new Object[] {day, metric, dim, java.math.BigDecimal.valueOf(value).setScale(4, java.math.RoundingMode.HALF_UP)};
    }

    // ------------------------------------------------------------------ 이상 거래

    private record Found(Rule rule, UUID player, String dim, long amount, Map<String, Object> evidence) {
    }

    int detect(LocalDate day, List<Object[]> rows) {
        Instant dsI = start(day);
        Instant deI = start(day.plusDays(1));
        Timestamp ds = Timestamp.from(dsI);
        Timestamp de = Timestamp.from(deI);
        Timestamp week = Timestamp.from(deI.minus(Duration.ofDays(7)));
        Thresholds t = thresholds;
        List<Found> found = new ArrayList<>();

        // 시간당 과다: 최근 14일 (플레이어 · 콘텐츠 · 1시간) 칸의 p99 × 3 을 넘은 그날 칸 (카지노 제외)
        Map<String, Found> hourly = new LinkedHashMap<>();
        db.sql("WITH m AS (" + MEMBERS + """
                ), b AS (
                    SELECT e.content_key, e.player_id, date_trunc('hour', e.created_at) AS h, SUM(e.paid_amount) AS paid
                      FROM income_events e JOIN m ON m.id = e.player_id
                     WHERE e.created_at >= :hs AND e.created_at < :de AND e.content_key <> 'CASINO'
                     GROUP BY 1, 2, 3
                ), p AS (
                    SELECT content_key, percentile_cont(0.99) WITHIN GROUP (ORDER BY paid) AS p99, count(*) AS n FROM b GROUP BY 1
                )
                SELECT b.player_id, b.content_key, b.h, b.paid, p.p99, p.n
                  FROM b JOIN p ON p.content_key = b.content_key
                 WHERE b.h >= date_trunc('hour', CAST(:ds AS timestamptz)) AND b.paid > p.p99
                """).param("hs", Timestamp.from(deI.minus(Duration.ofDays(14)))).param("ds", ds).param("de", de)
                .query((rs, i) -> {
                    long paid = rs.getLong("paid");
                    double p99 = rs.getDouble("p99");
                    long n = rs.getLong("n");
                    if (EconomyAnomalyRules.hourlyExcess(paid, p99, n, t)) {
                        UUID p = rs.getObject("player_id", UUID.class);
                        String content = rs.getString("content_key");
                        String key = p + "|" + content;
                        Found prev = hourly.get(key);
                        if (prev == null || prev.amount() < paid) {
                            hourly.put(key, new Found(Rule.HOURLY_EXCESS, p, content, paid, Map.of("content", content,
                                    "hour", rs.getTimestamp("h").toInstant().toString(), "p99", Math.round(p99), "samples", n,
                                    "multiplier", t.hourlyP99Multiplier())));
                        }
                    }
                    return 0;
                }).list();
        found.addAll(hourly.values());

        capFast(found, Rule.CAP_FAST_GAME, "GAME_REWARD", t.gameCap(), t.gameWindow(), ds, de);
        capFast(found, Rule.CAP_FAST_FISH, "FISH_SALE", t.fishCap(), t.fishWindow(), ds, de);

        // 몰아주기 (같은 두 계정): 7일 거래 3회 이상 + 평균 가격이 같은 종류 시세 중앙값의 3배 이상 · 1/3 이하. 그날 거래가 있는 쌍만
        db.sql("WITH m AS (" + MEMBERS + "), t AS (SELECT b.reason_type AS kind, b.player_id AS buyer, s.player_id AS seller, "
                + "-b.amount AS price, b.created_at FROM coin_transactions b JOIN coin_transactions s "
                + "ON s.business_operation_id = b.business_operation_id AND s.amount > 0 AND s.reason_type IN (" + TRANSFER_SELL + ") "
                + "WHERE b.reason_type IN (" + TRANSFER_BUY + ") AND b.amount < 0 AND b.business_operation_id IS NOT NULL "
                + "AND b.created_at >= :ws AND b.created_at < :de "
                + "AND b.player_id IN (SELECT id FROM m) AND s.player_id IN (SELECT id FROM m)"
                + """
                ), med AS (SELECT kind, percentile_cont(0.5) WITHIN GROUP (ORDER BY price) AS med FROM t GROUP BY kind)
                SELECT t.seller, t.buyer, t.kind, count(*) AS n, AVG(t.price) AS avg_price, SUM(t.price) AS total, med.med
                  FROM t JOIN med ON med.kind = t.kind
                 GROUP BY t.seller, t.buyer, t.kind, med.med
                HAVING count(*) >= :minTrades AND MAX(t.created_at) >= :ds
                """).param("ws", week).param("ds", ds).param("de", de).param("minTrades", t.funnelMinTrades())
                .query((rs, i) -> {
                    long n = rs.getLong("n");
                    double avg = rs.getDouble("avg_price");
                    double med = rs.getDouble("med");
                    if (EconomyAnomalyRules.funnelPair(n, avg, med, t)) {
                        UUID buyer = rs.getObject("buyer", UUID.class);
                        String kind = rs.getString("kind");
                        found.add(new Found(Rule.FUNNEL_PAIR, rs.getObject("seller", UUID.class), kind + ":" + buyer,
                                rs.getLong("total"), Map.of("buyer", buyer.toString(), "kind", kind, "trades", n,
                                        "avgPrice", Math.round(avg), "medianPrice", Math.round(med))));
                    }
                    return 0;
                }).list();

        // 몰아주기 (새 계정): 생성 7일 안 계정이 7일 동안 판매 대금으로 받은 합계 > 5,000. 그날 받은 게 있는 계정만
        db.sql("SELECT s.player_id, SUM(s.amount) AS received, MIN(p.created_at) AS created FROM coin_transactions s "
                + "JOIN players p ON p.id = s.player_id JOIN accounts a ON a.id = p.account_id AND a.role <> 'ADMIN' "
                + "WHERE s.reason_type IN (" + TRANSFER_SELL + ") AND s.amount > 0 AND s.created_at >= :ws AND s.created_at < :de "
                + "AND p.created_at >= :ws GROUP BY s.player_id HAVING MAX(s.created_at) >= :ds")
                .param("ws", week).param("ds", ds).param("de", de)
                .query((rs, i) -> {
                    long received = rs.getLong("received");
                    Instant created = rs.getTimestamp("created").toInstant();
                    if (EconomyAnomalyRules.funnelNewAccount(Duration.between(created, deI), received, t)) {
                        found.add(new Found(Rule.FUNNEL_NEW_ACCOUNT, rs.getObject("player_id", UUID.class), "", received,
                                Map.of("received", received, "accountCreatedAt", created.toString(), "limit", t.newAccountTransfer())));
                    }
                    return 0;
                }).list();

        // 원장 불일치 · 직접 쓰기 흔적 (모든 계정)
        Map<String, Long> gaps = new HashMap<>();
        for (Object[] r : rows) {
            if ("ledger_gap".equals(r[1])) {
                gaps.put((String) r[2], ((java.math.BigDecimal) r[3]).longValue());
            }
        }
        LocalDate prevDay = db.sql("SELECT MAX(day) FROM economy_daily_snapshots WHERE metric = 'computed' AND day < :day")
                .param("day", day).query(LocalDate.class).optional().orElse(null);
        Map<String, Long> prevGaps = new HashMap<>();
        if (prevDay != null) {
            db.sql("SELECT dim, value FROM economy_daily_snapshots WHERE day = :d AND metric = 'ledger_gap'").param("d", prevDay)
                    .query((rs, i) -> prevGaps.put(rs.getString(1), rs.getBigDecimal(2).longValue())).list();
        }
        java.util.Set<String> players = new java.util.HashSet<>(gaps.keySet());
        players.addAll(prevGaps.keySet());
        for (String p : players) {
            long gap = gaps.getOrDefault(p, 0L);
            long prev = prevGaps.getOrDefault(p, 0L);
            if (EconomyAnomalyRules.ledgerMismatch(gap)) {
                found.add(new Found(Rule.LEDGER_MISMATCH, UUID.fromString(p), "", gap, Map.of("gap", gap)));
            }
            if (EconomyAnomalyRules.directWrite(prevDay != null, prev, gap)) {
                found.add(new Found(Rule.DIRECT_WRITE, UUID.fromString(p), "", gap - prev,
                        Map.of("gap", gap, "previousGap", prev, "previousDay", String.valueOf(prevDay))));
            }
        }

        // 카지노: 하루 순이익 > 20,000 · 7일 RTP > 1.2 (그날 카지노를 한 계정만)
        db.sql("WITH m AS (" + MEMBERS + ") SELECT c.player_id, "
                + "COALESCE(SUM(c.amount) FILTER (WHERE c.created_at >= :ds), 0) AS day_net, "
                + "COALESCE(-SUM(c.amount) FILTER (WHERE c.amount < 0), 0) AS stake, "
                + "COALESCE(SUM(c.amount) FILTER (WHERE c.amount > 0), 0) AS payout "
                + "FROM coin_transactions c JOIN m ON m.id = c.player_id "
                + "WHERE c.reason_type IN (" + CASINO + ") AND c.created_at >= :ws AND c.created_at < :de "
                + "GROUP BY c.player_id HAVING count(*) FILTER (WHERE c.created_at >= :ds) > 0")
                .param("ws", week).param("ds", ds).param("de", de)
                .query((rs, i) -> {
                    UUID p = rs.getObject("player_id", UUID.class);
                    long dayNet = rs.getLong("day_net");
                    long stake = rs.getLong("stake");
                    long payout = rs.getLong("payout");
                    if (EconomyAnomalyRules.casinoProfit(dayNet, t)) {
                        found.add(new Found(Rule.CASINO_PROFIT, p, "", dayNet, Map.of("dayNet", dayNet, "limit", t.casinoDailyProfit())));
                    }
                    if (EconomyAnomalyRules.casinoRtp(stake, payout, t)) {
                        found.add(new Found(Rule.CASINO_RTP, p, "", payout - stake, Map.of("stake7d", stake, "payout7d", payout,
                                "rtp", Math.round((double) payout / stake * 1000) / 1000.0, "limit", t.casinoRtp())));
                    }
                    return 0;
                }).list();

        jdbc.update("DELETE FROM economy_anomalies WHERE day = ? AND acknowledged_at IS NULL", day);
        List<Object[]> batch = new ArrayList<>();
        for (Found f : found) {
            batch.add(new Object[] {day, f.rule().name(), f.player(), f.dim(), f.amount(), json.writeValueAsString(f.evidence())});
        }
        jdbc.batchUpdate("""
                INSERT INTO economy_anomalies (day, rule, player_id, dim_key, amount, evidence)
                VALUES (?, ?, ?, ?, ?, ?::jsonb)
                ON CONFLICT (day, rule, player_id, dim_key)
                DO UPDATE SET amount = EXCLUDED.amount, evidence = EXCLUDED.evidence, detected_at = now()
                """, batch);
        return found.size();
    }

    /** 한도 고속 도달: 그날 한도 이상 받은 계정의 원장 줄을 시각 순으로 보고 한도를 채운 가장 짧은 구간 */
    private void capFast(List<Found> found, Rule rule, String reason, long cap, Duration window, Timestamp ds, Timestamp de) {
        Map<UUID, List<Event>> events = new LinkedHashMap<>();
        db.sql("WITH m AS (" + MEMBERS + """
                )
                SELECT c.player_id, c.created_at, c.amount
                  FROM coin_transactions c JOIN m ON m.id = c.player_id
                 WHERE c.reason_type = :reason AND c.amount > 0 AND c.created_at >= :ds AND c.created_at < :de
                   AND c.player_id IN (SELECT player_id FROM coin_transactions
                                        WHERE reason_type = :reason AND amount > 0 AND created_at >= :ds AND created_at < :de
                                        GROUP BY player_id HAVING SUM(amount) >= :cap)
                 ORDER BY c.player_id, c.created_at
                """).param("reason", reason).param("ds", ds).param("de", de).param("cap", cap)
                .query((rs, i) -> events.computeIfAbsent(rs.getObject(1, UUID.class), k -> new ArrayList<>())
                        .add(new Event(rs.getTimestamp(2).toInstant(), rs.getLong(3)))).list();
        events.forEach((player, list) -> EconomyAnomalyRules.fastestFill(list, cap)
                .filter(d -> EconomyAnomalyRules.capFast(list, cap, window))
                .ifPresent(d -> found.add(new Found(rule, player, "", list.stream().mapToLong(Event::amount).sum(),
                        Map.of("reason", reason, "cap", cap, "minutes", Math.round(d.toSeconds() / 6.0) / 10.0,
                                "windowMinutes", window.toMinutes())))));
    }
}
