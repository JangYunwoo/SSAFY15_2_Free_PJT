package com.ssafy.seoulisland.roadrace;

import java.math.BigDecimal;
import java.time.Duration;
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
import com.ssafy.seoulisland.economy.DailyGameRewardCap;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.kart.KartRaceDtos.FieldError;
import com.ssafy.seoulisland.kart.KartRaceException;
import com.ssafy.seoulisland.kart.KartRaceService;
import com.ssafy.seoulisland.roadrace.RoadRaceDtos.CourseRecord;
import com.ssafy.seoulisland.roadrace.RoadRaceDtos.CourseRecords;
import com.ssafy.seoulisland.roadrace.RoadRaceDtos.RaceResult;
import com.ssafy.seoulisland.roadrace.RoadRaceDtos.Records;
import com.ssafy.seoulisland.roadrace.RoadRaceDtos.Reward;
import com.ssafy.seoulisland.roadrace.RoadRaceDtos.RoadRaceRequest;
import com.ssafy.seoulisland.roadrace.RoadRaceDtos.RoadRaceResponse;
import com.ssafy.seoulisland.roadrace.RoadRaceDtos.StartRequest;
import com.ssafy.seoulisland.roadrace.RoadRaceDtos.StartResponse;

import tools.jackson.databind.json.JsonMapper;

/**
 * 도로 레이스 한 판 저장 + 보상 (카트 레이스와 같은 멱등 규칙).
 *
 * <p>players 행 잠금 → 같은 키/raceId 확인(같은 본문 replay · 다른 본문 409) → business_operations(ROAD_RACE)
 * → 출발 티켓 확인·사용 → 코스 최고 기록 → 잔액 증가 → road_races → coin_transactions(GAME_REWARD, PRIMARY).
 * 같은 raceId 는 한 번만 보상한다.
 *
 * <p>출발 티켓(카트 V65 와 같은 방식): 카운트다운을 시작할 때 {@link #start} 로 서버가 출발 시각을 남긴다.
 * 결과는 그 티켓이 있는 판만 받고, 실제 달린 시간(기록 − 복귀 벌점)이 출발 뒤 지난 서버 시간과 맞아야 한다.
 * 콘솔에서 새 raceId 로 결과만 지어 보내 매번 보상을 받는 것을 막는다.
 */
@Service
public class RoadRaceService {
    public static final String OPERATION_TYPE = "ROAD_RACE";
    /** 서버·브라우저 시계와 출발 신호 사이 오차 (실제 달린 시간이 지난 서버 시간보다 이만큼까지 길어도 됨) */
    static final BigDecimal CLOCK_SLACK = new BigDecimal("1.5");
    /** 출발 카운트다운 (shared/road-race-courses.json rules.countdown). start 는 카운트다운 시작 때 부르고 기록 시계는 그 뒤에 돈다 */
    static final BigDecimal COUNTDOWN = new BigDecimal("3");
    /** 실제 달린 시간이 지난 서버 시간 − 카운트다운보다 이만큼 넘게 짧으면 거절 (자동 재시도 · 느린 네트워크 · 느린 프레임 여유) */
    static final BigDecimal LATE_SLACK = new BigDecimal("20");
    /** 출발 티켓 유효 시간 (코스 제한 시간은 70초 이하) */
    static final long TICKET_TTL_SECONDS = 30 * 60;

    private final JdbcClient db;
    private final JsonMapper json;
    private final TransactionTemplate tx;
    private final DailyGameRewardCap rewardCap;

    public RoadRaceService(JdbcClient db, JsonMapper json, PlatformTransactionManager txManager, DailyGameRewardCap rewardCap) {
        this.db = db;
        this.json = json;
        this.tx = new TransactionTemplate(txManager);
        this.rewardCap = rewardCap;
    }

    /**
     * 출발: 이 판(raceId)의 출발 시각을 서버가 기록한다. 결과는 이 티켓이 있는 판만 받는다.
     * 새로 출발하면 그 플레이어의 아직 안 쓴 티켓은 지운다 (여러 판을 열어 두고 결과만 찍어 보내지 못하게).
     * 같은 raceId 로 다시 부르면(재시도) 처음 출발 시각 그대로.
     */
    public StartResponse start(UUID playerId, StartRequest req) {
        List<FieldError> errors = new ArrayList<>();
        if (req == null || req.raceId() == null) errors.add(new FieldError("raceId", "필요합니다."));
        if (req == null || req.courseId() == null || RoadRaceCourses.get(req.courseId()) == null) errors.add(new FieldError("courseId", "없는 코스입니다."));
        if (!errors.isEmpty()) throw KartRaceException.invalid(errors);
        return tx.execute(status -> {
            db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(playerId).query(UUID.class).optional()
                    .orElseThrow(() -> ApiV1Exception.of(ErrorCode.AUTH_REQUIRED));
            Optional<Ticket> mine = ticket(req.raceId(), false);
            if (mine.isPresent()) {
                Ticket t = mine.get();
                if (!t.player().equals(playerId) || !t.course().equals(req.courseId())) throw KartRaceException.conflict();
                return new StartResponse(req.raceId(), t.startedAt().toInstant().toString());
            }
            db.sql("DELETE FROM road_race_tickets WHERE player_id=? AND used_at IS NULL").param(playerId).update();
            OffsetDateTime at = Instant.now().truncatedTo(ChronoUnit.MICROS).atOffset(ZoneOffset.UTC);
            db.sql("INSERT INTO road_race_tickets(race_id, player_id, course_id, started_at) VALUES (?, ?, ?, ?)")
                    .params(req.raceId(), playerId, req.courseId(), at).update();
            return new StartResponse(req.raceId(), at.toInstant().toString());
        });
    }

    private record Ticket(UUID player, String course, OffsetDateTime startedAt, OffsetDateTime usedAt) {
    }

    private Optional<Ticket> ticket(UUID raceId, boolean lock) {
        return db.sql("SELECT player_id, course_id, started_at, used_at FROM road_race_tickets WHERE race_id=?" + (lock ? " FOR UPDATE" : ""))
                .param(raceId).query((rs, i) -> new Ticket(rs.getObject(1, UUID.class), rs.getString(2),
                        rs.getObject(3, OffsetDateTime.class), rs.getObject(4, OffsetDateTime.class))).optional();
    }

    /**
     * 결과를 받아도 되는 판인지: 내 티켓 · 같은 코스 · 안 씀 · 유효 시간 안 · 완주면
     * 지난 서버 시간 − 카운트다운 − 여유 ≤ 실제 달린 시간(기록 − 복귀 벌점) ≤ 지난 서버 시간 + 여유. 통과하면 티켓을 씀.
     * 같은 키·본문 재전송은 이보다 먼저 findExisting 이 저장된 응답으로 돌려주므로 재시도는 여기서 거절되지 않는다.
     */
    private void useTicket(UUID playerId, RoadRaceRequest req, Instant now) {
        Ticket t = ticket(req.raceId(), true).orElseThrow(KartRaceException::notStarted);
        if (!t.player().equals(playerId) || t.usedAt() != null || !t.course().equals(req.courseId())) throw KartRaceException.notStarted();
        BigDecimal elapsed = BigDecimal.valueOf(Duration.between(t.startedAt().toInstant(), now).toMillis()).movePointLeft(3);
        if (elapsed.compareTo(BigDecimal.valueOf(TICKET_TTL_SECONDS)) > 0) throw KartRaceException.expired();
        if (req.finished() && req.finishTime() != null) {
            BigDecimal driven = req.finishTime().subtract(RoadRaceCourses.rules().returnPenalty().multiply(BigDecimal.valueOf(req.returns())));
            if (driven.compareTo(elapsed.add(CLOCK_SLACK)) > 0) throw KartRaceException.tooFast();
            if (driven.compareTo(elapsed.subtract(COUNTDOWN).subtract(LATE_SLACK)) < 0) throw KartRaceException.tooSlow();
        }
        db.sql("UPDATE road_race_tickets SET used_at=? WHERE race_id=?").params(now.atOffset(ZoneOffset.UTC), req.raceId()).update();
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
        useTicket(playerId, req, now); // 서버가 출발을 기록한 판만 (콘솔에서 지어낸 결과로 벨 받기 막기)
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

        // 하루 게임 보상 한도 안에서만 (players 행은 위에서 잠금). 응답 · 기록 · 원장 모두 실제로 준 금액
        long reward = rewardCap.clamp(playerId, RoadRaceRules.reward(RoadRaceCourses.get(req.courseId()), req.finished(), req.finishTime()), now);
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
        if (!owned) throw KartRaceException.invalid(List.of(new FieldError("vehicleModelCode", "가지고 있지 않은 성능 모델입니다.")));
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
