package com.ssafy.seoulisland.admin.dash;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import tools.jackson.databind.json.JsonMapper;

/**
 * 하루 숫자 {@code daily_metrics} (docs/designs/admin-console.md §1): DAU(회원 · 손님) · 신규 가입 · 최대 동접 · 세션 수 ·
 * 평균 · 중앙 체류 · 장소별 체류 · 미니게임별 판 수 · D1/D7 리텐션.
 *
 * <ul>
 *   <li>날짜는 한국 날짜. 자정을 넘는 세션 · 방문은 그날 안쪽만 잘라 센다. 3초 미만 세션(새로고침 · 연결 실패)은 뺀다</li>
 *   <li>매일 00:05 KST 에 어제까지 최근 8일을 다시 계산한다 (D1 · D7 리텐션이 뒤늦게 채워지게). 같은 날을 다시 돌려도 같은 값 (UPSERT)</li>
 *   <li>기동할 때 비어 있는 지난 날(원본이 남아 있는 최근 90일)을 채운다</li>
 *   <li>"오늘" 은 표에 쓰지 않고 원본에서 바로 계산해 대시보드에 준다</li>
 * </ul>
 */
@Service
public class DailyMetricsService {

    /** 예약 작업 관문: main 역할에서만 · advisory lock 으로 한 번만 (1번 작업 3단계). new 로 만든 테스트에서는 null */
    private com.ssafy.seoulisland.ops.role.MainJobGate mainJobGate;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void mainJobGate(com.ssafy.seoulisland.ops.role.MainJobGate gate) { this.mainJobGate = gate; }

    private static final Logger log = LoggerFactory.getLogger(DailyMetricsService.class);
    static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");
    static final int BACKFILL_DAYS = 90;
    static final int PLACE_TOP = 40;

    private final JdbcClient db;
    private final JsonMapper json;
    private final Clock clock;

    @Autowired
    public DailyMetricsService(JdbcClient db, JsonMapper json) {
        this(db, json, Clock.systemUTC());
    }

    DailyMetricsService(JdbcClient db, JsonMapper json, Clock clock) {
        this.db = db;
        this.json = json;
        this.clock = clock;
    }

    public LocalDate today() {
        return LocalDate.now(clock.withZone(SEOUL));
    }

    static Timestamp startOf(LocalDate day) {
        return Timestamp.from(day.atStartOfDay(SEOUL).toInstant());
    }

    /** 하루 숫자를 원본에서 계산한다 (쓰지 않음). 오늘이면 지금까지 */
    public Map<String, Object> compute(LocalDate day) {
        Timestamp ds = startOf(day);
        Timestamp de = startOf(day.plusDays(1));
        Timestamp now = Timestamp.from(clock.instant());
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("day", day.toString());

        db.sql("""
                WITH s AS (
                  SELECT player_id, guest_key,
                         EXTRACT(EPOCH FROM LEAST(COALESCE(ended_at, :now), :de) - GREATEST(started_at, :ds)) AS sec
                    FROM play_sessions
                   WHERE started_at < :de AND COALESCE(ended_at, :now) > :ds
                     AND COALESCE(ended_at, :now) - started_at >= interval '3 seconds'
                )
                SELECT count(DISTINCT player_id) AS members, count(DISTINCT guest_key) AS guests, count(*) AS sessions,
                       COALESCE(avg(sec), 0) AS avg_sec,
                       COALESCE(percentile_cont(0.5) WITHIN GROUP (ORDER BY sec), 0) AS median_sec
                  FROM s WHERE sec > 0
                """).param("ds", ds).param("de", de).param("now", now).query((rs, i) -> {
                    m.put("dauMembers", rs.getInt("members"));
                    m.put("dauGuests", rs.getInt("guests"));
                    m.put("sessions", rs.getInt("sessions"));
                    m.put("avgSessionSec", (int) Math.round(rs.getDouble("avg_sec")));
                    m.put("medianSessionSec", (int) Math.round(rs.getDouble("median_sec")));
                    return 0;
                }).single();

        m.put("newSignups", db.sql("SELECT count(*) FROM players WHERE created_at >= :ds AND created_at < :de")
                .param("ds", ds).param("de", de).query(Integer.class).single());

        var peak = db.sql("""
                SELECT online, at FROM presence_snapshots WHERE at >= :ds AND at < :de ORDER BY online DESC, at LIMIT 1
                """).param("ds", ds).param("de", de)
                .query((rs, i) -> Map.entry(rs.getInt("online"), rs.getTimestamp("at").toInstant())).optional();
        m.put("peakCcu", peak.map(Map.Entry::getKey).orElse(0));
        m.put("peakAt", peak.map(e -> e.getValue().toString()).orElse(null));

        Map<String, Object> places = new LinkedHashMap<>();
        db.sql("""
                SELECT place_kind || COALESCE(':' || place_ref, '') AS place,
                       count(DISTINCT COALESCE(player_id::text, session_id::text)) AS visitors,
                       SUM(EXTRACT(EPOCH FROM LEAST(COALESCE(left_at, :now), :de) - GREATEST(entered_at, :ds))) / 60.0 AS minutes
                  FROM place_visits
                 WHERE entered_at < :de AND COALESCE(left_at, :now) > :ds
                 GROUP BY 1 ORDER BY minutes DESC LIMIT :top
                """).param("ds", ds).param("de", de).param("now", now).param("top", PLACE_TOP)
                .query((rs, i) -> places.put(rs.getString("place"), Map.of("visitors", rs.getInt("visitors"),
                        "minutes", Math.round(rs.getDouble("minutes") * 10) / 10.0))).list();
        m.put("byPlace", places);

        Map<String, Object> games = new LinkedHashMap<>();
        db.sql("""
                SELECT game_id, count(*) AS runs, count(DISTINCT player_id) AS players, COALESCE(SUM(awarded_coins), 0) AS coins
                  FROM minigame_runs
                 WHERE submitted_at >= :ds AND submitted_at < :de AND status IN ('ACCEPTED', 'LEGACY')
                 GROUP BY game_id ORDER BY runs DESC
                """).param("ds", ds).param("de", de)
                .query((rs, i) -> games.put(rs.getString("game_id"), Map.of("runs", rs.getInt("runs"),
                        "players", rs.getInt("players"), "coins", rs.getLong("coins")))).list();
        m.put("byMinigame", games);

        m.put("d1Retention", retention(day, 1));
        m.put("d7Retention", retention(day, 7));
        return m;
    }

    /** 그날 가입한 사람 중 n 일 뒤(한국 날짜)에 새로 들어온(3초 넘는 세션을 시작한) 비율. 그 날이 아직 안 끝났거나 가입자가 없으면 null */
    BigDecimal retention(LocalDate day, int after) {
        LocalDate target = day.plusDays(after);
        if (!clock.instant().isAfter(startOf(target.plusDays(1)).toInstant())) {
            return null;
        }
        var r = db.sql("""
                SELECT count(*) AS cohort,
                       count(*) FILTER (WHERE EXISTS (
                           SELECT 1 FROM play_sessions s WHERE s.player_id = p.id AND s.started_at >= :ts AND s.started_at < :te
                              AND COALESCE(s.ended_at, s.last_seen_at) - s.started_at >= interval '3 seconds')) AS back
                  FROM players p WHERE p.created_at >= :ds AND p.created_at < :de
                """).param("ds", startOf(day)).param("de", startOf(day.plusDays(1)))
                .param("ts", startOf(target)).param("te", startOf(target.plusDays(1)))
                .query((rs, i) -> new long[] {rs.getLong("cohort"), rs.getLong("back")}).single();
        if (r[0] == 0) {
            return null;
        }
        return BigDecimal.valueOf(r[1]).divide(BigDecimal.valueOf(r[0]), 4, RoundingMode.HALF_UP);
    }

    /** 하루를 계산해 표에 쓴다 (다시 돌려도 같은 값) */
    public Map<String, Object> rebuild(LocalDate day) {
        Map<String, Object> m = compute(day);
        db.sql("""
                INSERT INTO daily_metrics (day, dau_members, dau_guests, new_signups, peak_ccu, peak_at, sessions,
                    avg_session_sec, median_session_sec, by_place, by_minigame, d1_retention, d7_retention, computed_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?::jsonb, ?, ?, now())
                ON CONFLICT (day) DO UPDATE SET dau_members = EXCLUDED.dau_members, dau_guests = EXCLUDED.dau_guests,
                    new_signups = EXCLUDED.new_signups, peak_ccu = EXCLUDED.peak_ccu, peak_at = EXCLUDED.peak_at,
                    sessions = EXCLUDED.sessions, avg_session_sec = EXCLUDED.avg_session_sec,
                    median_session_sec = EXCLUDED.median_session_sec, by_place = EXCLUDED.by_place,
                    by_minigame = EXCLUDED.by_minigame, d1_retention = EXCLUDED.d1_retention,
                    d7_retention = EXCLUDED.d7_retention, computed_at = now()
                """).params(day, m.get("dauMembers"), m.get("dauGuests"), m.get("newSignups"), m.get("peakCcu"),
                        m.get("peakAt") == null ? null : Timestamp.from(Instant.parse((String) m.get("peakAt"))),
                        m.get("sessions"), m.get("avgSessionSec"), m.get("medianSessionSec"),
                        json.writeValueAsString(m.get("byPlace")), json.writeValueAsString(m.get("byMinigame")),
                        m.get("d1Retention"), m.get("d7Retention"))
                .update();
        return m;
    }

    /** 매일 00:05 KST: 어제까지 최근 8일 (리텐션이 뒤늦게 채워진다) */
    @Scheduled(cron = "0 5 0 * * *", zone = "Asia/Seoul")
    public void nightly() {
        com.ssafy.seoulisland.ops.role.MainJobGate.run(mainJobGate, "daily-metrics", this::nightlyNow);
    }

    void nightlyNow() {
        LocalDate yesterday = today().minusDays(1);
        try {
            for (int i = 7; i >= 0; i--) {
                rebuild(yesterday.minusDays(i));
            }
            backfill();
            log.info("event=daily_metrics_nightly day={}", yesterday);
        } catch (RuntimeException e) {
            log.warn("event=daily_metrics_failed error={}", e.getClass().getSimpleName(), e);
        }
    }

    /** 기동할 때 비어 있는 지난 날을 채운다 (실패해도 기동은 계속) */
    @EventListener(ApplicationReadyEvent.class)
    public void onReady() {
        try {
            int n = backfill();
            if (n > 0) {
                log.info("event=daily_metrics_backfill days={}", n);
            }
        } catch (RuntimeException e) {
            log.warn("event=daily_metrics_backfill_failed error={}", e.getClass().getSimpleName());
        }
    }

    /** 원본이 있는 최근 90일 중 표에 없는 날(어제까지)을 계산한다. 채운 날 수 */
    public int backfill() {
        LocalDate yesterday = today().minusDays(1);
        LocalDate floor = yesterday.minusDays(BACKFILL_DAYS - 1);
        Timestamp first = db.sql("SELECT min(started_at) FROM play_sessions").query(Timestamp.class).optional().orElse(null);
        if (first == null) {
            return 0;
        }
        LocalDate from = first.toInstant().atZone(SEOUL).toLocalDate();
        if (from.isBefore(floor)) {
            from = floor;
        }
        List<LocalDate> have = db.sql("SELECT day FROM daily_metrics WHERE day >= ?").param(from)
                .query(LocalDate.class).list();
        List<LocalDate> missing = new ArrayList<>();
        for (LocalDate d = from; !d.isAfter(yesterday); d = d.plusDays(1)) {
            if (!have.contains(d)) {
                missing.add(d);
            }
        }
        missing.forEach(this::rebuild);
        return missing.size();
    }

    /** 표에서 기간 읽기 (오래된 날부터) */
    public List<Map<String, Object>> range(LocalDate from, LocalDate to) {
        return db.sql("""
                SELECT day, dau_members, dau_guests, new_signups, peak_ccu, peak_at, sessions, avg_session_sec,
                       median_session_sec, by_place::text AS by_place, by_minigame::text AS by_minigame,
                       d1_retention, d7_retention
                  FROM daily_metrics WHERE day >= ? AND day <= ? ORDER BY day
                """).params(from, to).query((rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("day", rs.getObject("day", LocalDate.class).toString());
                    m.put("dauMembers", rs.getInt("dau_members"));
                    m.put("dauGuests", rs.getInt("dau_guests"));
                    m.put("newSignups", rs.getInt("new_signups"));
                    m.put("peakCcu", rs.getInt("peak_ccu"));
                    Timestamp at = rs.getTimestamp("peak_at");
                    m.put("peakAt", at == null ? null : at.toInstant().toString());
                    m.put("sessions", rs.getInt("sessions"));
                    m.put("avgSessionSec", rs.getInt("avg_session_sec"));
                    m.put("medianSessionSec", rs.getInt("median_session_sec"));
                    m.put("byPlace", json.readTree(rs.getString("by_place")));
                    m.put("byMinigame", json.readTree(rs.getString("by_minigame")));
                    m.put("d1Retention", rs.getBigDecimal("d1_retention"));
                    m.put("d7Retention", rs.getBigDecimal("d7_retention"));
                    return m;
                }).list();
    }
}
