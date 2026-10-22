package com.ssafy.seoulisland.roadrace;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.economy.CoinLegType;
import com.ssafy.seoulisland.economy.CoinReasonType;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.kart.KartRaceException;
import com.ssafy.seoulisland.kart.KartRaceService;
import com.ssafy.seoulisland.roadrace.RoadRaceDtos.CourseRecord;
import com.ssafy.seoulisland.roadrace.RoadRaceDtos.CourseRecords;
import com.ssafy.seoulisland.roadrace.RoadRaceDtos.RaceResult;
import com.ssafy.seoulisland.roadrace.RoadRaceDtos.Records;
import com.ssafy.seoulisland.roadrace.RoadRaceDtos.Reward;
import com.ssafy.seoulisland.roadrace.RoadRaceDtos.RoadRaceRequest;
import com.ssafy.seoulisland.roadrace.RoadRaceDtos.RoadRaceResponse;

import tools.jackson.databind.json.JsonMapper;

/**
 * 도로 레이스 한 판 저장 + 보상 (카트 레이스와 같은 멱등 규칙).
 *
 * <p>players 행 잠금 → 같은 키/raceId 확인(같은 본문 replay · 다른 본문 409) → business_operations(ROAD_RACE)
 * → 코스 최고 기록 → 잔액 증가 → road_races → coin_transactions(GAME_REWARD, PRIMARY). 같은 raceId 는 한 번만 보상한다.
 */
@Service
public class RoadRaceService {
    public static final String OPERATION_TYPE = "ROAD_RACE";

    private final JdbcClient db;
    private final JsonMapper json;
    private final TransactionTemplate tx;

    public RoadRaceService(JdbcClient db, JsonMapper json, PlatformTransactionManager txManager) {
        this.db = db;
        this.json = json;
        this.tx = new TransactionTemplate(txManager);
    }

    public RoadRaceResponse submit(UUID playerId, String key, RoadRaceRequest req) {
        KartRaceService.requireKey(key);
        String hash = RoadRaceRules.requestHash(req);
        try {
            return tx.execute(status -> submitInTx(playerId, key, req, hash));
        } catch (DataIntegrityViolationException e) {
            Optional<RoadRaceResponse> existing = tx.execute(status -> findExisting(playerId, key, req.raceId(), hash));
            if (existing != null && existing.isPresent()) return existing.get();
            throw e;
        }
    }

    private RoadRaceResponse submitInTx(UUID playerId, String key, RoadRaceRequest req, String hash) {
        Long balance = db.sql("SELECT coin_balance FROM players WHERE id=? FOR UPDATE").param(playerId)
                .query(Long.class).optional().orElseThrow(() -> ApiV1Exception.of(ErrorCode.AUTH_REQUIRED));
        Optional<RoadRaceResponse> existing = findExisting(playerId, key, req.raceId(), hash);
        if (existing.isPresent()) return existing.get();
        requireOwnedModel(playerId, req.vehicleModelCode());

        Instant now = Instant.now().truncatedTo(ChronoUnit.MICROS);
        OffsetDateTime at = now.atOffset(ZoneOffset.UTC);
        UUID operationId = UUID.randomUUID(), rowId = UUID.randomUUID();
        db.sql("""
                INSERT INTO business_operations(id, actor_player_id, operation_type, idempotency_key, request_hash, status, created_at)
                VALUES (?, ?, ?, ?, ?, 'STARTED', ?)
                """).params(operationId, playerId, OPERATION_TYPE, key, hash, at).update();

        boolean newBest = req.finished() && !db.sql("""
                SELECT EXISTS (SELECT 1 FROM road_races WHERE player_id=? AND course_id=? AND finished
                  AND (finish_time, created_at, race_id) <= (?, ?, ?))
                """).params(playerId, req.courseId(), req.finishTime(), at, req.raceId()).query(Boolean.class).single();
        BigDecimal best = newBest ? req.finishTime()
                : db.sql("SELECT MIN(finish_time) FROM road_races WHERE player_id=? AND course_id=? AND finished")
                        .params(playerId, req.courseId()).query(BigDecimal.class).optional().orElse(null);

        long reward = RoadRaceRules.reward(RoadRaceCourses.get(req.courseId()), req.finished(), req.finishTime());
        long total = balance;
        if (reward > 0) {
            total = db.sql("""
                    UPDATE players SET coin_balance = coin_balance + ?, row_version = row_version + 1, updated_at = now()
                    WHERE id = ? RETURNING coin_balance
                    """).params(reward, playerId).query(Long.class).single();
        }
        RoadRaceResponse response = new RoadRaceResponse(req.raceId(), false,
                new RaceResult(req.courseId(), req.finished(), dbl(req.finishTime()), req.splits().size(), req.returns()),
                new Reward(reward, total), new Records(dbl(best), newBest), now.toString());
        String body = json.writeValueAsString(response);
        db.sql("""
                INSERT INTO road_races(id, player_id, race_id, business_operation_id, request_hash, course_id, vehicle_model_code,
                  finished, finish_time, checkpoint_count, splits, returns, off_course_time, awarded_coins, response_json, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS jsonb), ?, ?, ?, CAST(? AS jsonb), ?)
                """).params(rowId, playerId, req.raceId(), operationId, hash, req.courseId(), req.vehicleModelCode(),
                req.finished(), req.finishTime(), req.splits().size(), json.writeValueAsString(req.splits()), req.returns(),
                req.offCourseTime(), reward, body, at).update();
        if (reward > 0) {
            db.sql("""
                    INSERT INTO coin_transactions(id, player_id, amount, balance_after, reason_type, reason_id,
                      business_operation_id, leg_type, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """).params(UUID.randomUUID(), playerId, reward, total, CoinReasonType.GAME_REWARD.name(), rowId,
                    operationId, CoinLegType.PRIMARY.name(), at).update();
        }
        db.sql("""
                UPDATE business_operations SET status='COMMITTED', response_status=200,
                  response_body_json=CAST(? AS jsonb), completed_at=clock_timestamp() WHERE id=?
                """).params(body, operationId).update();
        return response;
    }

    private Optional<RoadRaceResponse> findExisting(UUID playerId, String key, UUID raceId, String hash) {
        var byKey = db.sql("""
                SELECT o.request_hash, r.race_id, r.response_json::text
                FROM business_operations o LEFT JOIN road_races r ON r.business_operation_id = o.id
                WHERE o.actor_player_id=? AND o.operation_type=? AND o.idempotency_key=?
                """).params(playerId, OPERATION_TYPE, key)
                .query((rs, i) -> new Stored(rs.getString(1), rs.getObject(2, UUID.class), rs.getString(3))).optional();
        if (byKey.isPresent()) return Optional.of(replayOrConflict(byKey.get(), raceId, hash));
        return db.sql("SELECT request_hash, race_id, response_json::text FROM road_races WHERE player_id=? AND race_id=?")
                .params(playerId, raceId)
                .query((rs, i) -> new Stored(rs.getString(1), rs.getObject(2, UUID.class), rs.getString(3))).optional()
                .map(s -> replayOrConflict(s, raceId, hash));
    }

    private RoadRaceResponse replayOrConflict(Stored s, UUID raceId, String hash) {
        if (!hash.equals(s.hash()) || s.body() == null || !raceId.equals(s.raceId())) throw KartRaceException.conflict();
        return json.readValue(s.body(), RoadRaceResponse.class).asReplay();
    }

    /** 17단계 랭킹 공정성: 기록에 적은 성능 모델은 실제로 가진 모델이어야 한다 (없으면 기본 차 open-common). */
    private void requireOwnedModel(UUID playerId, String modelCode) {
        if (modelCode == null) return;
        Boolean starter = db.sql("SELECT starter FROM vehicle_models WHERE model_code=?").param(modelCode).query(Boolean.class).optional().orElse(null);
        boolean owned = starter != null && (starter || db.sql("SELECT EXISTS (SELECT 1 FROM player_vehicle_models WHERE player_id=? AND model_code=?)")
                .params(playerId, modelCode).query(Boolean.class).single());
        if (!owned) throw KartRaceException.invalid(List.of(new com.ssafy.seoulisland.kart.KartRaceDtos.FieldError("vehicleModelCode", "가지고 있지 않은 성능 모델입니다.")));
    }

    private record Stored(String hash, UUID raceId, String body) {
    }

    public CourseRecords records(UUID playerId) {
        List<CourseRecord> rows = db.sql("""
                SELECT course_id, MIN(finish_time) FILTER (WHERE finished), COUNT(*), COUNT(*) FILTER (WHERE finished)
                FROM road_races WHERE player_id=? GROUP BY course_id
                """).param(playerId).query((rs, i) -> new CourseRecord(rs.getString(1), dbl(rs.getBigDecimal(2)), rs.getInt(3), rs.getInt(4))).list();
        List<String> order = new ArrayList<>(RoadRaceCourses.all().keySet());
        return new CourseRecords(rows.stream().sorted(Comparator.comparingInt((CourseRecord r) -> order.indexOf(r.courseId()))).toList());
    }

    private static Double dbl(BigDecimal d) {
        return d == null ? null : d.doubleValue();
    }
}
