package com.ssafy.seoulisland.kart;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Pattern;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.economy.CoinLegType;
import com.ssafy.seoulisland.economy.CoinReasonType;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.kart.KartRaceDtos.KartRaceRequest;
import com.ssafy.seoulisland.kart.KartRaceDtos.KartRaceResponse;
import com.ssafy.seoulisland.kart.KartRaceDtos.RaceResult;
import com.ssafy.seoulisland.kart.KartRaceDtos.Records;
import com.ssafy.seoulisland.kart.KartRaceDtos.Reward;

import tools.jackson.databind.json.JsonMapper;

/**
 * 카트 레이스 한 판 저장 + 보상 지급.
 *
 * <p>한 트랜잭션에서 players 행 잠금 → 기존 식별자 확인 → business_operations(KART_RACE) →
 * 최고 기록 계산 → 잔액 증가 → kart_races → coin_transactions(GAME_REWARD, PRIMARY) → 작업 COMMITTED.
 * 같은 플레이어의 요청은 players 행 잠금으로 한 줄로 서므로 최고 기록 비교와 중복 확인이 어긋나지 않는다.
 *
 * <p>식별자는 두 가지다. 같은 Idempotency-Key 또는 같은 raceId 가 이미 있으면 정본 요청 해시를 비교해
 * 같으면 저장된 응답에 replay=true 만 바꿔 돌려주고, 다르면 409 IDEMPOTENCY_CONFLICT 다.
 * 그래도 유일 제약에 걸리면(잠금 밖의 경합) 새 트랜잭션에서 다시 읽어 같은 규칙으로 수렴한다.
 */
@Service
public class KartRaceService {
    public static final String OPERATION_TYPE = "KART_RACE";
    private static final Pattern KEY = Pattern.compile("^[A-Za-z0-9_.:-]{1,100}$");

    private final JdbcClient db;
    private final JsonMapper json;
    private final TransactionTemplate tx;

    public KartRaceService(JdbcClient db, JsonMapper json, PlatformTransactionManager txManager) {
        this.db = db;
        this.json = json;
        this.tx = new TransactionTemplate(txManager);
    }

    public static void requireKey(String key) {
        if (key == null || !KEY.matcher(key).matches()) throw KartRaceException.invalidKey();
    }

    public KartRaceResponse submit(UUID playerId, String key, KartRaceRequest req) {
        requireKey(key);
        String hash = KartRaceRules.requestHash(req);
        try {
            return tx.execute(status -> submitInTx(playerId, key, req, hash));
        } catch (DataIntegrityViolationException e) {
            // 다른 요청이 같은 키/raceId 로 먼저 커밋했다. 커밋된 쪽을 다시 읽어 replay 또는 409 로 맞춘다.
            Optional<KartRaceResponse> existing = tx.execute(status -> findExisting(playerId, key, req.raceId(), hash));
            if (existing != null && existing.isPresent()) return existing.get();
            throw e;
        }
    }

    private KartRaceResponse submitInTx(UUID playerId, String key, KartRaceRequest req, String hash) {
        Long balance = db.sql("SELECT coin_balance FROM players WHERE id=? FOR UPDATE").param(playerId)
                .query(Long.class).optional()
                .orElseThrow(() -> ApiV1Exception.of(ErrorCode.AUTH_REQUIRED));
        Optional<KartRaceResponse> existing = findExisting(playerId, key, req.raceId(), hash);
        if (existing.isPresent()) return existing.get();

        Instant now = Instant.now().truncatedTo(ChronoUnit.MICROS); // timestamptz 정밀도와 맞춘다
        OffsetDateTime at = now.atOffset(ZoneOffset.UTC);
        UUID operationId = UUID.randomUUID();
        UUID rowId = UUID.randomUUID();
        db.sql("""
                INSERT INTO business_operations(id, actor_player_id, operation_type, idempotency_key, request_hash, status, created_at)
                VALUES (?, ?, ?, ?, ?, 'STARTED', ?)
                """).params(operationId, playerId, OPERATION_TYPE, key, hash, at).update();

        // 최고 기록: (시간, 서버 시각, raceId) 가 가장 작은 판. 아직 넣지 않은 이 판보다 작거나 같은 판이 없으면 새 기록.
        boolean newBestFinish = !req.dnf() && !db.sql("""
                SELECT EXISTS (SELECT 1 FROM kart_races WHERE player_id=? AND NOT dnf
                  AND (finish_time, created_at, race_id) <= (?, ?, ?))
                """).params(playerId, req.finishTime(), at, req.raceId()).query(Boolean.class).single();
        boolean newBestLap = !req.dnf() && req.bestLapTime() != null && !db.sql("""
                SELECT EXISTS (SELECT 1 FROM kart_races WHERE player_id=? AND NOT dnf AND best_lap_time IS NOT NULL
                  AND (best_lap_time, created_at, race_id) <= (?, ?, ?))
                """).params(playerId, req.bestLapTime(), at, req.raceId()).query(Boolean.class).single();
        BigDecimal bestFinish = newBestFinish ? req.finishTime()
                : db.sql("SELECT MIN(finish_time) FROM kart_races WHERE player_id=? AND NOT dnf")
                        .param(playerId).query(BigDecimal.class).optional().orElse(null);
        BigDecimal bestLap = newBestLap ? req.bestLapTime()
                : db.sql("SELECT MIN(best_lap_time) FROM kart_races WHERE player_id=? AND NOT dnf")
                        .param(playerId).query(BigDecimal.class).optional().orElse(null);

        long reward = KartRaceRules.reward(req.dnf(), req.finishRank(), req.finishTime());
        long total = balance;
        if (reward > 0) {
            total = db.sql("""
                    UPDATE players SET coin_balance = coin_balance + ?, row_version = row_version + 1, updated_at = now()
                    WHERE id = ? RETURNING coin_balance
                    """).params(reward, playerId).query(Long.class).single();
        }

        KartRaceResponse response = new KartRaceResponse(req.raceId(), false,
                new RaceResult(req.dnf(), req.finishRank(), dbl(req.finishTime()), dbl(req.bestLapTime()),
                        req.completedLaps(), req.checkpointCount()),
                new Reward(reward, total),
                new Records(dbl(bestFinish), dbl(bestLap), newBestFinish, newBestLap),
                now.toString());
        String body = json.writeValueAsString(response);

        db.sql("""
                INSERT INTO kart_races(id, player_id, race_id, business_operation_id, request_hash, vehicle_id,
                  difficulty, input_mode, dnf, finish_rank, finish_time, best_lap_time, completed_laps,
                  checkpoint_count, drift_count, boost_count, offroad_time, awarded_coins, response_json, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS jsonb), ?)
                """).params(rowId, playerId, req.raceId(), operationId, hash, req.vehicleId(),
                req.difficulty().name(), req.inputMode().name(), req.dnf(), req.finishRank(), req.finishTime(),
                req.bestLapTime(), req.completedLaps(), req.checkpointCount(), req.driftCount(), req.boostCount(),
                req.offroadTime(), reward, body, at).update();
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

    /**
     * 이미 저장된 같은 식별자. 키가 먼저, 그다음 raceId 를 본다.
     * 해시가 같으면 저장된 정본 응답(replay=true), 다르면 409, 없으면 빈 값.
     */
    private Optional<KartRaceResponse> findExisting(UUID playerId, String key, UUID raceId, String hash) {
        var byKey = db.sql("""
                SELECT o.request_hash, r.race_id, r.response_json::text AS body
                FROM business_operations o LEFT JOIN kart_races r ON r.business_operation_id = o.id
                WHERE o.actor_player_id=? AND o.operation_type=? AND o.idempotency_key=?
                """).params(playerId, OPERATION_TYPE, key)
                .query((rs, i) -> new Stored(rs.getString(1), rs.getObject(2, UUID.class), rs.getString(3)))
                .optional();
        if (byKey.isPresent()) return Optional.of(replayOrConflict(byKey.get(), raceId, hash));
        var byRace = db.sql("SELECT request_hash, race_id, response_json::text FROM kart_races WHERE player_id=? AND race_id=?")
                .params(playerId, raceId)
                .query((rs, i) -> new Stored(rs.getString(1), rs.getObject(2, UUID.class), rs.getString(3)))
                .optional();
        return byRace.map(s -> replayOrConflict(s, raceId, hash));
    }

    private KartRaceResponse replayOrConflict(Stored s, UUID raceId, String hash) {
        if (!hash.equals(s.hash()) || s.body() == null || !raceId.equals(s.raceId())) throw KartRaceException.conflict();
        return json.readValue(s.body(), KartRaceResponse.class).asReplay();
    }

    private record Stored(String hash, UUID raceId, String body) {
    }

    private static Double dbl(BigDecimal d) {
        return d == null ? null : d.doubleValue();
    }
}
