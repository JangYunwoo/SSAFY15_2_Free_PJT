package com.ssafy.seoulisland.kart;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.UUID;
import java.util.regex.Pattern;

import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.kart.KartRaceDtos.FieldError;
import com.ssafy.seoulisland.racing.RaceBoardDtos.Ghost;
import com.ssafy.seoulisland.racing.RaceBoardDtos.GhostRequest;
import com.ssafy.seoulisland.racing.RaceBoardDtos.GhostSaved;

import tools.jackson.databind.json.JsonMapper;

/**
 * 카트 고스트 (17단계): 서버에 저장된 타임어택 완주 기록 한 판의 입력 trace.
 *
 * <p>서버는 물리를 다시 돌리지 않는다. 대신 기록과 trace 가 서로 맞는지 본다: 같은 플레이어의 저장된 완주 기록이어야 하고,
 * {@code finishTick / hz} 와 기록 시간의 차이는 복구 벌점(2초)의 정수배여야 한다. 입력 값 범위 · tick 순서도 본다.
 * 재생하는 쪽(클라이언트)은 같은 시뮬레이션 버전에서 trace 를 다시 돌려 저장된 checksum · finishTick 이 나올 때만 고스트를 보여 준다.
 */
@Service
public class KartGhostService {
    public static final int MAX_INPUTS = 20000;
    static final BigDecimal PENALTY = new BigDecimal("2");
    private static final Pattern CHECKSUM = Pattern.compile("^[0-9a-f]{8}$");

    private final JdbcClient db;
    private final JsonMapper json;

    public KartGhostService(JdbcClient db, JsonMapper json) {
        this.db = db;
        this.json = json;
    }

    record Race(BigDecimal finishTime, boolean dnf, String mode, String track) {
    }

    public GhostSaved save(UUID playerId, UUID raceId, GhostRequest g) {
        Race race = db.sql("SELECT finish_time, dnf, mode, track_id FROM kart_races WHERE player_id=? AND race_id=?")
                .params(playerId, raceId).query((rs, i) -> new Race(rs.getBigDecimal(1), rs.getBoolean(2), rs.getString(3), rs.getString(4)))
                .optional().orElseThrow(() -> ApiV1Exception.of(ErrorCode.RESOURCE_NOT_FOUND));
        List<FieldError> errors = validate(race, g);
        if (!errors.isEmpty()) throw KartRaceException.invalid(errors);
        String hash = hash(raceId, g);
        var existing = db.sql("SELECT request_hash FROM kart_ghosts WHERE player_id=? AND race_id=?").params(playerId, raceId)
                .query(String.class).optional();
        if (existing.isPresent()) {
            if (!existing.get().equals(hash)) throw KartRaceException.conflict();
            return new GhostSaved(raceId, true);
        }
        try {
            db.sql("""
                    INSERT INTO kart_ghosts(player_id, race_id, track_id, mode, sim_version, hz, seed, checksum, finish_tick, finish_time, request_hash, inputs)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS jsonb))
                    """).params(playerId, raceId, race.track(), race.mode(), g.simVersion(), g.hz(), g.seed(), g.checksum(),
                    g.finishTick(), race.finishTime(), hash, json.writeValueAsString(g.inputs())).update();
        } catch (DuplicateKeyException e) { // 같은 판을 동시에 올림 → 먼저 들어간 것과 비교
            String now = db.sql("SELECT request_hash FROM kart_ghosts WHERE player_id=? AND race_id=?").params(playerId, raceId).query(String.class).single();
            if (!now.equals(hash)) throw KartRaceException.conflict();
            return new GhostSaved(raceId, true);
        }
        return new GhostSaved(raceId, false);
    }

    static List<FieldError> validate(Race race, GhostRequest g) {
        List<FieldError> errors = new ArrayList<>();
        if (race.dnf() || !"TIME_ATTACK".equals(race.mode())) {
            errors.add(new FieldError("raceId", "타임어택 완주 기록에만 고스트를 저장합니다."));
            return errors;
        }
        if (g.simVersion() < 1 || g.simVersion() > 1000) errors.add(new FieldError("simVersion", "1~1000"));
        if (g.hz() < 30 || g.hz() > 240) errors.add(new FieldError("hz", "30~240"));
        if (g.checksum() == null || !CHECKSUM.matcher(g.checksum()).matches()) errors.add(new FieldError("checksum", "16진 8자리"));
        if (g.finishTick() <= 0) errors.add(new FieldError("finishTick", "양수"));
        if (!errors.isEmpty()) return errors;
        // 기록 시간 = finishTick / hz + 복구 벌점(2초 × n)
        BigDecimal active = BigDecimal.valueOf(g.finishTick()).divide(BigDecimal.valueOf(g.hz()), 6, java.math.RoundingMode.HALF_UP);
        BigDecimal penalty = race.finishTime().subtract(active);
        BigDecimal n = penalty.divide(PENALTY, 0, java.math.RoundingMode.HALF_UP);
        if (penalty.compareTo(new BigDecimal("-0.002")) < 0 || penalty.subtract(n.multiply(PENALTY)).abs().compareTo(new BigDecimal("0.002")) > 0)
            errors.add(new FieldError("finishTick", "저장된 기록 시간과 맞지 않습니다."));
        List<List<Double>> in = g.inputs();
        if (in == null || in.isEmpty() || in.size() > MAX_INPUTS) {
            errors.add(new FieldError("inputs", "1~" + MAX_INPUTS + "개여야 합니다."));
            return errors;
        }
        double prev = 0;
        for (List<Double> e : in) {
            if (e == null || e.size() != 6 || e.stream().anyMatch(v -> v == null || !Double.isFinite(v))) { errors.add(new FieldError("inputs", "[tick, throttle, brake, steer, drift, recover]")); break; }
            double tick = e.get(0);
            if (tick != Math.rint(tick) || tick <= prev || tick > g.finishTick()) { errors.add(new FieldError("inputs", "tick 은 1~finishTick 사이에서 늘어나야 합니다.")); break; }
            if (e.get(1) < 0 || e.get(1) > 1 || e.get(2) < 0 || e.get(2) > 1 || e.get(3) < -1 || e.get(3) > 1
                    || (e.get(4) != 0 && e.get(4) != 1) || (e.get(5) != 0 && e.get(5) != 1)) {
                errors.add(new FieldError("inputs", "입력 값 범위를 벗어났습니다."));
                break;
            }
            prev = tick;
        }
        return errors;
    }

    String hash(UUID raceId, GhostRequest g) {
        String canon = "kart-ghost-v1|" + raceId + "|" + g.simVersion() + "|" + g.hz() + "|" + g.seed() + "|" + g.checksum() + "|"
                + g.finishTick() + "|" + json.writeValueAsString(g.inputs());
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(canon.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    /** from = me: 내 최고 기록 고스트 · top: 이 트랙 타임어택 1위(고스트가 있는 판 중 가장 빠른 것). */
    public Ghost find(UUID playerId, String track, String from) {
        if (KartTracks.get(track) == null || !("me".equals(from) || "top".equals(from))) throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST);
        String where = "me".equals(from) ? "AND g.player_id = :me" : "";
        return db.sql("""
                SELECT g.race_id, p.nickname, g.player_id = :me, g.track_id, g.mode, g.finish_time, g.sim_version, g.hz, g.seed,
                  g.checksum, g.finish_tick, g.inputs::text
                FROM kart_ghosts g JOIN players p ON p.id = g.player_id
                WHERE g.track_id = :track AND g.mode = 'TIME_ATTACK' %s
                ORDER BY g.finish_time, g.created_at, g.race_id LIMIT 1
                """.formatted(where)).param("me", playerId).param("track", track)
                .query((rs, i) -> new Ghost(rs.getObject(1, UUID.class), rs.getString(2), rs.getBoolean(3), rs.getString(4), rs.getString(5),
                        rs.getBigDecimal(6).doubleValue(), rs.getInt(7), rs.getInt(8), rs.getLong(9), rs.getString(10), rs.getInt(11),
                        readInputs(rs.getString(12))))
                .optional().orElseThrow(() -> ApiV1Exception.of(ErrorCode.RESOURCE_NOT_FOUND));
    }

    @SuppressWarnings("unchecked")
    private List<List<Double>> readInputs(String text) {
        List<List<Number>> raw = json.readValue(text, List.class);
        List<List<Double>> out = new ArrayList<>(raw.size());
        for (List<Number> e : raw) out.add(e.stream().map(Number::doubleValue).toList());
        return out;
    }
}
