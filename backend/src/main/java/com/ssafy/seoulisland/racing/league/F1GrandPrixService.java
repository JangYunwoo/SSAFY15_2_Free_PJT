package com.ssafy.seoulisland.racing.league;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.FieldError;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * F1 그랑프리 (/f1/, F1 레포 그대로) 의 회원 진행: 시즌 상태 · 최고 랩.
 * 경기는 브라우저에서 돌아 서버가 시간을 확인할 수 없으므로 리그 기록 · 랭킹 · RP 에는 쓰지 않고,
 * 저장만 맡되 모양 · 크기 · 범위는 서버가 정한 것만 받는다.
 * 시즌 JSON 은 화면 표시용이다. 포인트 · 시즌 · 보상은 서버 인정 결과({@link F1RaceResultService}, f1_race_results) 만 쓴다.
 */
@Service
public class F1GrandPrixService {
    /** 시즌 상태 JSON 최대 크기 (24라운드 · 20명 포인트표가 약 4KB). */
    static final int MAX_SEASON_BYTES = 32 * 1024;
    /** 2026 캘린더 라운드 수 상한 (지금 24). */
    static final int MAX_ROUNDS = 30;
    static final int MAX_LAP_KEYS = 300;
    static final BigDecimal MIN_LAP = new BigDecimal("20");
    static final BigDecimal MAX_LAP = new BigDecimal("600");
    static final Pattern LAP_KEY = Pattern.compile("best:[a-z0-9-]{1,40}:[a-z0-9-]{1,30}");
    private static final Pattern ID = Pattern.compile("[a-z0-9-]{1,40}");

    private final JdbcClient db;
    private final JsonMapper json;

    public F1GrandPrixService(JdbcClient db, JsonMapper json) {
        this.db = db;
        this.json = json;
    }

    public record State(JsonNode season, Map<String, BigDecimal> bestLaps) {
    }

    public record BestLap(String key, BigDecimal lap) {
    }

    public State state(UUID player) {
        JsonNode season = db.sql("SELECT state::text FROM f1_seasons WHERE player_id=?").param(player).query(String.class).optional()
                .map(json::readTree).orElse(null);
        Map<String, BigDecimal> laps = new LinkedHashMap<>();
        db.sql("SELECT lap_key, lap_time FROM f1_best_laps WHERE player_id=? ORDER BY lap_key").param(player)
                .query((rs, i) -> Map.entry(rs.getString(1), rs.getBigDecimal(2))).list().forEach(e -> laps.put(e.getKey(), e.getValue()));
        return new State(season, laps);
    }

    public void saveSeason(UUID player, JsonNode season) {
        checkSeason(season);
        String text = json.writeValueAsString(season);
        if (text.length() > MAX_SEASON_BYTES) throw invalid("season", "너무 큽니다.");
        db.sql("""
                INSERT INTO f1_seasons(player_id, state, updated_at) VALUES (?, CAST(? AS jsonb), ?)
                ON CONFLICT (player_id) DO UPDATE SET state = EXCLUDED.state, updated_at = EXCLUDED.updated_at
                """).params(player, text, Instant.now().atOffset(ZoneOffset.UTC)).update();
    }

    /** 최고 랩: 더 빠를 때만 바꾼다. 자기 보고만으로 바뀐 기록은 verified=false (순위에 안 나감, F1LapCheckService). */
    public void saveBestLap(UUID player, BestLap body) {
        if (body == null || body.key() == null || !LAP_KEY.matcher(body.key()).matches()) throw invalid("key", "best:<차>:<서킷> 입니다.");
        if (body.lap() == null || body.lap().compareTo(MIN_LAP) < 0 || body.lap().compareTo(MAX_LAP) > 0)
            throw invalid("lap", MIN_LAP + "~" + MAX_LAP + " 초입니다.");
        BigDecimal lap = body.lap().setScale(3, RoundingMode.HALF_UP);
        F1LapCheckService.checkMinLap(F1LapCheckService.trackOf(body.key()), lap); // 서킷별 최소 랩 (S9)
        Integer count = db.sql("SELECT count(*) FROM f1_best_laps WHERE player_id=? AND lap_key<>?").params(player, body.key()).query(Integer.class).single();
        if (count >= MAX_LAP_KEYS) throw invalid("key", "기록 수가 너무 많습니다.");
        db.sql("""
                INSERT INTO f1_best_laps(player_id, lap_key, lap_time, updated_at) VALUES (?, ?, ?, ?)
                ON CONFLICT (player_id, lap_key) DO UPDATE SET lap_time = EXCLUDED.lap_time, updated_at = EXCLUDED.updated_at, verified = false
                WHERE EXCLUDED.lap_time < f1_best_laps.lap_time
                """).params(player, body.key(), lap, Instant.now().atOffset(ZoneOffset.UTC)).update();
    }

    /** SeasonState (race/Season.ts) 모양만 받는다. */
    static void checkSeason(JsonNode s) {
        if (s == null || !s.isObject()) throw invalid("season", "객체여야 합니다.");
        if (s.path("version").asInt(0) != 1) throw invalid("version", "1 이어야 합니다.");
        if (!s.path("carId").isString() || !ID.matcher(s.path("carId").asString()).matches()) throw invalid("carId", "올바르지 않습니다.");
        int round = s.path("round").asInt(-1);
        if (!s.path("round").isInt() || round < 0 || round > MAX_ROUNDS) throw invalid("round", "0~" + MAX_ROUNDS + " 입니다.");
        int driver = s.path("driver").asInt(-1);
        if (driver < 0 || driver > 1) throw invalid("driver", "0 또는 1 입니다.");
        int laps = s.path("laps").asInt(0);
        if (laps < 1 || laps > 80) throw invalid("laps", "1~80 입니다.");
        if (!s.path("quali").isBoolean()) throw invalid("quali", "true/false 입니다.");
        for (String table : List.of("drivers", "teams")) {
            JsonNode t = s.path(table);
            if (!t.isObject() || t.size() > 40) throw invalid(table, "포인트표가 올바르지 않습니다.");
            for (JsonNode v : t.values()) if (!v.isInt() || v.asInt() < 0 || v.asInt() > 26 * MAX_ROUNDS) throw invalid(table, "점수 범위를 벗어났습니다.");
        }
        if (!s.path("info").isObject() || s.path("info").size() > 40) throw invalid("info", "올바르지 않습니다.");
        JsonNode mine = s.path("mine");
        if (!mine.isArray() || mine.size() > round) throw invalid("mine", "라운드 수보다 많습니다.");
        for (JsonNode v : mine) if (!v.isInt() || v.asInt() < 1 || v.asInt() > 40) throw invalid("mine", "순위 범위를 벗어났습니다.");
    }

    private static RacingLeagueException invalid(String field, String message) {
        return RacingLeagueException.invalid(List.of(new FieldError(field, message)));
    }
}
