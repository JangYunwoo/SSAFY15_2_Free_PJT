package com.ssafy.seoulisland.fishing;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

import com.ssafy.seoulisland.mvp.ApiProblem;

import tools.jackson.databind.json.JsonMapper;

/**
 * 낚시 매크로 방어 (플레이어별 속도 감시 · 경고 · 일시적 낚시 쉬어가기).
 *
 * <p>끌어올리기 연타 값(presses · hookMs)은 화면이 보내는 <b>자기신고 값</b>이라 서버는 "사람이 낼 수 있는 범위인지"만 확인할 수 있다.
 * 입질 시각(biteInMs)도 화면에 알려 주므로, 자동화 프로그램은 그만큼 기다렸다가 정상처럼 끌어올릴 수 있다.
 * 그래서 한 번의 요청이 아니라 <b>여러 번에 걸친 속도 · 지속 시간 · 규칙성</b>으로 판단한다 (docs/fishing/macro-defense.md).
 *
 * <ul>
 *   <li>확정 한도 (바로 쉬어가기): 최근 10분 · 60분 · 6시간 동안 낚은 수, 쉬지 않고 이어 낚은 시간.
 *       기본값은 사람이 화면으로 낼 수 있는 가장 빠른 속도보다 위에 둔다.</li>
 *   <li>의심 신호 (경고 · 기록만): 60분 낚은 수가 많음, 오래 이어 낚음, 성공률이 거의 100%, 서버가 잰 반응 간격이 일정함.
 *       사람에게도 나올 수 있으므로 의심 신호만으로는 쉬어가기를 적용하지 않는다.</li>
 *   <li>쉬어가기는 새로 던지기만 막는다 — 이미 던진 것 · 가방 · 판매 · 도감은 그대로. 24시간 안에 다시 걸리면 시간이 두 배 (최대값까지).
 *       시간이 지나면 저절로 풀린다. 계정 정지 · 아이템 삭제 · 재화 회수는 하지 않는다.</li>
 *   <li>던지기마다 1회용 challenge 를 발급해 끌어올리기에서 확인한다 (원문은 저장하지 않고 SHA-256 만).</li>
 * </ul>
 * 모든 시각은 DB now() 기준이다. 로그 · 기록에 토큰 · IP · 개인정보를 남기지 않는다.
 */
@Component
public class FishingPaceGuard {
    public static final String COOLDOWN_CODE = "FISH_PACE_COOLDOWN";
    public static final String CHALLENGE_CODE = "FISH_CHALLENGE_INVALID";
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final DateTimeFormatter CLOCK = DateTimeFormatter.ofPattern("HH:mm").withZone(ZoneId.of("Asia/Seoul"));

    /** 조정 가능한 기준 (app.fishing.guard.*). 시간은 분, 간격은 ms. */
    public record Settings(boolean enabled, boolean requireChallenge,
            int max10m, int max60m, int max6h, int warn60m,
            int sessionGapMinutes, int continuousWarnMinutes, int continuousMaxMinutes,
            int successSample, double successWarnRate,
            int timingSample, int timingWarnStddevMs,
            int warningMemoryMinutes, int cooldownBaseMinutes, int cooldownMaxMinutes) {}

    /** 사유 코드 → 화면 문구 */
    static final Map<String, String> REASONS = Map.ofEntries(
            Map.entry("RATE_10M", "10분 동안 너무 많이 낚았어요"),
            Map.entry("RATE_60M", "1시간 동안 너무 많이 낚았어요"),
            Map.entry("RATE_6H", "6시간 동안 너무 많이 낚았어요"),
            Map.entry("CONTINUOUS_MAX", "쉬지 않고 너무 오래 낚았어요"),
            Map.entry("RATE_60M_HIGH", "1시간 동안 낚은 수가 많아요"),
            Map.entry("CONTINUOUS_LONG", "쉬지 않고 오래 낚고 있어요"),
            Map.entry("SUCCESS_HIGH", "놓친 적 없이 계속 낚고 있어요"),
            Map.entry("REGULAR_TIMING", "끌어올리는 박자가 매번 거의 같아요"));
    private static final List<String> HARD_REASONS = List.of("RATE_10M", "RATE_60M", "RATE_6H", "CONTINUOUS_MAX");

    private final JdbcClient db;
    private volatile Settings settings;
    private final AtomicLong blockedCasts = new AtomicLong();

    public FishingPaceGuard(JdbcClient db,
            @Value("${app.fishing.guard.enabled:true}") boolean enabled,
            @Value("${app.fishing.guard.require-challenge:true}") boolean requireChallenge,
            @Value("${app.fishing.guard.max-10m:60}") int max10m,
            @Value("${app.fishing.guard.max-60m:320}") int max60m,
            @Value("${app.fishing.guard.max-6h:900}") int max6h,
            @Value("${app.fishing.guard.warn-60m:160}") int warn60m,
            @Value("${app.fishing.guard.session-gap-minutes:10}") int sessionGap,
            @Value("${app.fishing.guard.continuous-warn-minutes:120}") int continuousWarn,
            @Value("${app.fishing.guard.continuous-max-minutes:240}") int continuousMax,
            @Value("${app.fishing.guard.success-sample:40}") int successSample,
            @Value("${app.fishing.guard.success-warn-rate:0.98}") double successWarnRate,
            @Value("${app.fishing.guard.timing-sample:20}") int timingSample,
            @Value("${app.fishing.guard.timing-warn-stddev-ms:60}") int timingStddev,
            @Value("${app.fishing.guard.warning-memory-minutes:30}") int warningMemory,
            @Value("${app.fishing.guard.cooldown-base-minutes:10}") int cooldownBase,
            @Value("${app.fishing.guard.cooldown-max-minutes:120}") int cooldownMax) {
        this.db = db;
        this.settings = new Settings(enabled, requireChallenge, max10m, max60m, max6h, warn60m, sessionGap, continuousWarn,
                continuousMax, successSample, successWarnRate, timingSample, timingStddev, warningMemory, cooldownBase,
                cooldownMax);
    }

    public Settings settings() {
        return settings;
    }

    /** 테스트 · 운영 조정용 */
    void settings(Settings next) {
        this.settings = next;
    }

    // ------------------------------------------------------------------ challenge

    /** 던지기 1회용 challenge: 원문(화면에 줌)과 SHA-256(저장) */
    public record Challenge(String token, byte[] hash) {}

    public Challenge issueChallenge() {
        byte[] raw = new byte[24];
        RANDOM.nextBytes(raw);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(raw);
        return new Challenge(token, sha256(token));
    }

    /**
     * 끌어올리기의 challenge 확인. 저장된 해시가 없으면(예전 행) 통과. 설정으로 끌 수 있다 (require-challenge=false).
     * 일회성은 claim 의 CASTING → OWNED 한 번 바꾸기가 보장한다 (같은 cast 를 두 번 끌어올릴 수 없다).
     */
    public void verifyChallenge(byte[] stored, String provided) {
        if (!settings.requireChallenge() || stored == null) return;
        if (provided == null || provided.isBlank() || provided.length() > 100 || !MessageDigest.isEqual(stored, sha256(provided)))
            throw FishingLiveBite.lost(409, CHALLENGE_CODE, provided == null || provided.isBlank() ? "claim: challenge missing" : "claim: challenge mismatch", null);
    }

    private static byte[] sha256(String s) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    // ------------------------------------------------------------------ 던지기 전

    /** 쉬어가는 중이면 던지기를 거절한다 (429, 사유 · 해제 시각). 호출자는 players 행을 먼저 잠근다. */
    public void checkCanCast(UUID player) {
        if (!settings.enabled()) return;
        var active = db.sql("""
                SELECT cooldown_until,cooldown_reasons,EXTRACT(EPOCH FROM cooldown_until - now()) AS left_s
                FROM fishing_pace_state WHERE player_id=? AND cooldown_until > now()
                """).param(player).query((rs, i) -> new Object[] { rs.getObject(1, OffsetDateTime.class), rs.getString(2), rs.getDouble(3) })
                .optional();
        if (active.isEmpty()) return;
        List<String> reasons = codes((String) active.get()[1]);
        // 예전 규칙은 사람에게도 나오는 소프트 신호만으로 cooldown을 저장했다.
        // 배포 마이그레이션을 놓친 행도 첫 던지기에서 즉시 복구한다.
        if (reasons.stream().noneMatch(HARD_REASONS::contains)) {
            db.sql("""
                    UPDATE fishing_pace_state SET cooldown_until=NULL,cooldown_reasons=NULL,cooldown_count=0,
                           last_cooldown_at=NULL,warned_at=NULL,warn_reasons=NULL,updated_at=now()
                    WHERE player_id=? AND cooldown_until > now()
                    """).param(player).update();
            return;
        }
        blockedCasts.incrementAndGet();
        Instant until = ((OffsetDateTime) active.get()[0]).toInstant();
        long left = Math.max(1, (long) Math.ceil((Double) active.get()[2]));
        Map<String, Object> details = new LinkedHashMap<>();
        details.put("retryAt", until.toString());
        details.put("retryAfterSeconds", left);
        details.put("reasons", reasons);
        details.put("reasonText", texts(reasons));
        throw new ApiProblem(429, COOLDOWN_CODE, cooldownMessage(reasons, until), details);
    }

    static String cooldownMessage(List<String> reasons, Instant until) {
        return "잠깐 쉬어 가요 — " + String.join(" · ", texts(reasons)) + ". " + CLOCK.format(until) + "부터 다시 던질 수 있어요.";
    }

    // ------------------------------------------------------------------ 끌어올린 뒤

    /** 지금 숫자 (관측 · 판단용) */
    record Metrics(int c10, int c60, int c6h, double continuousMinutes, int successSample, int successCount,
            int timingSample, double timingStddevMs, int hookSample, double hookStddevMs) {
        Map<String, Object> toMap() {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("catches10m", c10);
            m.put("catches60m", c60);
            m.put("catches6h", c6h);
            m.put("continuousMinutes", Math.round(continuousMinutes));
            m.put("successSample", successSample);
            m.put("successCount", successCount);
            m.put("timingSample", timingSample);
            m.put("timingStddevMs", Math.round(timingStddevMs));
            m.put("hookSample", hookSample);
            m.put("hookStddevMs", Math.round(hookStddevMs));
            return m;
        }
    }

    Metrics measure(UUID player) {
        Settings s = settings;
        int[] counts = db.sql("""
                SELECT count(*) FILTER (WHERE caught_at > now() - make_interval(mins => 10)),
                       count(*) FILTER (WHERE caught_at > now() - make_interval(mins => 60)),
                       count(*)
                FROM sea_fish_catches WHERE player_id=? AND status IN ('OWNED','SOLD','BUSINESS','AQUARIUM') AND caught_at > now() - make_interval(hours => 6)
                """).param(player).query((rs, i) -> new int[] { rs.getInt(1), rs.getInt(2), rs.getInt(3) }).single();
        // 쉬지 않고 이어 낚은 시간: 던지기 사이 간격이 session-gap 보다 짧게 이어진 마지막 묶음의 시작부터 지금까지
        double continuous = db.sql("""
                WITH c AS (SELECT cast_at, lag(cast_at) OVER (ORDER BY cast_at) AS prev FROM sea_fish_catches
                           WHERE player_id=? AND cast_at > now() - make_interval(mins => ?))
                SELECT COALESCE(EXTRACT(EPOCH FROM now() - max(cast_at)) / 60.0, 0) FROM c
                WHERE prev IS NULL OR cast_at - prev > make_interval(mins => ?)
                """).params(player, s.continuousMaxMinutes() + s.sessionGapMinutes(), s.sessionGapMinutes())
                .query(Double.class).single();
        int[] success = db.sql("""
                SELECT count(*), count(*) FILTER (WHERE status <> 'CASTING') FROM (
                    SELECT status FROM sea_fish_catches WHERE player_id=? ORDER BY cast_at DESC LIMIT ?) t
                """).params(player, s.successSample()).query((rs, i) -> new int[] { rs.getInt(1), rs.getInt(2) }).single();
        double[] timing = db.sql("""
                SELECT count(d), COALESCE(stddev_samp(d), 0), count(hook_ms), COALESCE(stddev_samp(hook_ms), 0) FROM (
                    -- 실시간 입질이면 서버가 잰 반응 시간(입질 → 처음 당기기), 아니면 입질 → 끌어올리기
                    SELECT COALESCE(hook_delay_ms, claim_delay_ms) AS d, hook_ms FROM sea_fish_catches WHERE player_id=? AND claim_delay_ms IS NOT NULL
                    ORDER BY caught_at DESC LIMIT ?) t
                """).params(player, s.timingSample())
                .query((rs, i) -> new double[] { rs.getInt(1), rs.getDouble(2), rs.getInt(3), rs.getDouble(4) }).single();
        return new Metrics(counts[0], counts[1], counts[2], continuous, success[0], success[1], (int) timing[0], timing[1],
                (int) timing[2], timing[3]);
    }

    /** 확정 한도 위반 (바로 쉬어가기) */
    static List<String> hardReasons(Settings s, Metrics m) {
        List<String> out = new ArrayList<>();
        if (m.c10() > s.max10m()) out.add("RATE_10M");
        if (m.c60() > s.max60m()) out.add("RATE_60M");
        if (m.c6h() > s.max6h()) out.add("RATE_6H");
        if (m.continuousMinutes() >= s.continuousMaxMinutes()) out.add("CONTINUOUS_MAX");
        return out;
    }

    /** 의심 신호 (경고 · 기록만, 자동 차단하지 않음) */
    static List<String> softReasons(Settings s, Metrics m) {
        List<String> out = new ArrayList<>();
        if (m.c60() > s.warn60m()) out.add("RATE_60M_HIGH");
        if (m.continuousMinutes() >= s.continuousWarnMinutes()) out.add("CONTINUOUS_LONG");
        if (m.successSample() >= s.successSample() && m.successCount() >= Math.ceil(m.successSample() * s.successWarnRate()))
            out.add("SUCCESS_HIGH");
        // 서버가 잰 반응 간격만 본다. 화면이 보내는 hookMs 는 연타 최소 간격 때문에 사람도 고르게 나와서 기록만 한다 (2026-11-10 오탐).
        if (m.timingSample() >= s.timingSample() && m.timingStddevMs() < s.timingWarnStddevMs()) out.add("REGULAR_TIMING");
        return out;
    }

    /**
     * 끌어올린 뒤 (같은 트랜잭션, players 행 잠금 뒤) 속도를 다시 보고 경고 · 쉬어가기를 정한다.
     * 이번 물고기는 그대로 준다. 돌려주는 값은 claim 응답 "pace" (아무 일 없으면 null).
     */
    public Map<String, Object> afterClaim(UUID player) {
        Settings s = settings;
        if (!s.enabled()) return null;
        Metrics m = measure(player);
        List<String> hard = hardReasons(s, m);
        List<String> soft = softReasons(s, m);
        if (hard.isEmpty() && soft.isEmpty()) return null;

        db.sql("INSERT INTO fishing_pace_state(player_id) VALUES (?) ON CONFLICT DO NOTHING").param(player).update();
        var state = db.sql("""
                SELECT warned_at > now() - make_interval(mins => ?) AS warned, warn_reasons,
                       CASE WHEN last_cooldown_at > now() - interval '24 hours' THEN cooldown_count ELSE 0 END AS recent
                FROM fishing_pace_state WHERE player_id=? FOR UPDATE
                """).params(s.warningMemoryMinutes(), player)
                .query((rs, i) -> new Object[] { rs.getBoolean(1), rs.getString(2), rs.getInt(3) }).single();
        boolean warned = (Boolean) state[0];
        int recent = (Integer) state[2];

        List<String> reasons = new ArrayList<>(hard);
        soft.stream().filter(r -> !reasons.contains(r)).forEach(reasons::add);
        String metricsJson = JSON.writeValueAsString(m.toMap());
        // 소프트 신호는 관측일 뿐 자동화의 증거가 아니다. 경고·감사에는 남겨도 플레이는 막지 않는다.
        if (!hard.isEmpty()) {
            long minutes = Math.min(s.cooldownMaxMinutes(), (long) s.cooldownBaseMinutes() << Math.min(recent, 10));
            OffsetDateTime until = db.sql("""
                    UPDATE fishing_pace_state SET cooldown_until=now() + make_interval(mins => ?),cooldown_reasons=?,
                           cooldown_count=CASE WHEN last_cooldown_at > now() - interval '24 hours' THEN cooldown_count + 1 ELSE 1 END,
                           last_cooldown_at=now(),warned_at=NULL,warn_reasons=NULL,updated_at=now()
                    WHERE player_id=? RETURNING cooldown_until
                    """).params((int) minutes, String.join(",", reasons), player).query(OffsetDateTime.class).single();
            db.sql("INSERT INTO fishing_pace_events(player_id,kind,reasons,metrics,cooldown_until) VALUES (?,'COOLDOWN',?,CAST(? AS jsonb),?)")
                    .params(player, String.join(",", reasons), metricsJson, until).update();
            return pace("COOLDOWN", reasons, until.toInstant(), cooldownMessage(reasons, until.toInstant()));
        }
        // 경고: 처음 보이거나 사유가 바뀌었을 때만 기록. 신호가 이어지는 동안 경고를 기억한다.
        String joined = String.join(",", soft);
        boolean fresh = !warned || !joined.equals(state[1]);
        db.sql("UPDATE fishing_pace_state SET warned_at=now(),warn_reasons=?,updated_at=now() WHERE player_id=?").params(joined, player).update();
        if (fresh)
            db.sql("INSERT INTO fishing_pace_events(player_id,kind,reasons,metrics) VALUES (?,'WARN',?,CAST(? AS jsonb))")
                    .params(player, joined, metricsJson).update();
        // 경고는 관리자 「낚시 속도 감시」 기록에만 남기고 플레이어 화면에는 보내지 않는다 (2026-11-10).
        // 낚시가 무조건 잡히게 바뀐 뒤로 SUCCESS_HIGH 는 모든 사람에게 켜지고, 소프트 신호로는 막지도 않으므로 "쉬어 가세요" 안내는 틀린 말이 된다.
        return null;
    }

    private static Map<String, Object> pace(String stage, List<String> reasons, Instant until, String message) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("stage", stage);
        out.put("reasons", List.copyOf(reasons));
        out.put("reasonText", texts(reasons));
        if (until != null) out.put("cooldownUntil", until.toString());
        out.put("message", message);
        return out;
    }

    private static List<String> codes(String joined) {
        if (joined == null || joined.isBlank()) return List.of();
        return List.of(joined.split(","));
    }

    private static List<String> texts(List<String> reasons) {
        return reasons.stream().map(r -> REASONS.getOrDefault(r, r)).toList();
    }

    // ------------------------------------------------------------------ 관리자 관측

    /** 관리자: 기준값 · 지금 쉬는 플레이어 · 최근 기록 · 24시간 횟수 · (이 서버 프로세스) 쉬는 중 던지기 거절 수 */
    public Map<String, Object> overview(int limit) {
        int n = Math.max(1, Math.min(limit, 500));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("settings", settings);
        out.put("blockedCastsSinceStart", blockedCasts.get());
        out.put("last24h", db.sql("""
                SELECT kind, count(*) AS n, count(DISTINCT player_id) AS players FROM fishing_pace_events
                WHERE created_at > now() - interval '24 hours' GROUP BY kind ORDER BY kind
                """).query((rs, i) -> Map.<String, Object>of("kind", rs.getString(1), "count", rs.getLong(2), "players", rs.getLong(3))).list());
        out.put("active", db.sql("""
                SELECT s.player_id,p.nickname,s.cooldown_until,s.cooldown_reasons,s.cooldown_count FROM fishing_pace_state s
                JOIN players p ON p.id=s.player_id WHERE s.cooldown_until > now() ORDER BY s.cooldown_until DESC LIMIT ?
                """).param(n).query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("playerId", rs.getObject(1, UUID.class));
            m.put("nickname", rs.getString(2));
            m.put("cooldownUntil", rs.getObject(3, OffsetDateTime.class).toInstant().toString());
            List<String> reasons = codes(rs.getString(4));
            m.put("reasons", reasons);
            m.put("reasonText", texts(reasons));
            m.put("cooldownCount24h", rs.getInt(5));
            return m;
        }).list());
        out.put("events", db.sql("""
                SELECT e.id,e.player_id,p.nickname,e.kind,e.reasons,e.metrics::text,e.cooldown_until,e.created_at FROM fishing_pace_events e
                JOIN players p ON p.id=e.player_id ORDER BY e.created_at DESC, e.id DESC LIMIT ?
                """).param(n).query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", rs.getLong(1));
            m.put("playerId", rs.getObject(2, UUID.class));
            m.put("nickname", rs.getString(3));
            m.put("kind", rs.getString(4));
            List<String> reasons = codes(rs.getString(5));
            m.put("reasons", reasons);
            m.put("reasonText", texts(reasons));
            m.put("metrics", JSON.readTree(rs.getString(6)));
            OffsetDateTime until = rs.getObject(7, OffsetDateTime.class);
            m.put("cooldownUntil", until == null ? null : until.toInstant().toString());
            m.put("createdAt", rs.getObject(8, OffsetDateTime.class).toInstant().toString());
            return m;
        }).list());
        return out;
    }
}
