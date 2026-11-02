package com.ssafy.seoulisland.kart;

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
import java.util.regex.Pattern;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.economy.CoinLegType;
import com.ssafy.seoulisland.economy.CoinReasonType;
import com.ssafy.seoulisland.economy.DailyGameRewardCap;
import com.ssafy.seoulisland.economy.IncomeSource;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.kart.KartRaceDtos.KartRaceRequest;
import com.ssafy.seoulisland.kart.KartRaceDtos.KartRaceResponse;
import com.ssafy.seoulisland.kart.KartRaceDtos.Mode;
import com.ssafy.seoulisland.kart.KartRaceDtos.TrackRecord;
import com.ssafy.seoulisland.kart.KartRaceDtos.TrackRecords;
import com.ssafy.seoulisland.kart.KartRaceDtos.RaceResult;
import com.ssafy.seoulisland.kart.KartRaceDtos.StartRequest;
import com.ssafy.seoulisland.kart.KartRaceDtos.StartResponse;
import com.ssafy.seoulisland.kart.KartRaceDtos.FieldError;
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
    /** 서버·브라우저 시계와 출발 신호 사이 오차로 봐 주는 시간 (완주 시간이 지난 서버 시간보다 이만큼까지 길어도 됨) */
    static final BigDecimal CLOCK_SLACK = new BigDecimal("1.5");
    /**
     * 출발 카운트다운 (kartConfig.js RACE.countdown). 프런트는 출발(go) 때 start 를 부르고 그 뒤 3초를 세고서야 경기 시계가 돈다.
     * 그래서 정직한 판은 지난 서버 시간 ≈ 카운트다운 + 완주 시간 + 보내는 시간이다.
     */
    static final BigDecimal COUNTDOWN = new BigDecimal("3.0");
    /**
     * 완주 시간이 지난 서버 시간보다 이만큼 넘게 짧으면 거절 (늦게 낸 결과 · 다른 판 시간 끼워 넣기).
     * 넉넉히 잡은 이유: 결과 화면의 자동 재시도 · 느린 네트워크 · 프레임이 느려 경기 시계가 늦게 가는 경우(dt 0.05초 상한).
     */
    static final BigDecimal LATE_SLACK = new BigDecimal("20");
    /**
     * 시간 보너스 서버 하한의 여유: 보너스에 쓰는 시간 = max(화면 완주 시간, 지난 서버 시간 − 카운트다운 − 이 값).
     * 화면이 시간을 줄여 보내 얻을 수 있는 보너스는 이 초만큼(냥)뿐이다 (13번 7장).
     */
    static final BigDecimal SERVER_TIME_GRACE = new BigDecimal("3.0");
    /** 출발 티켓 유효 시간 (메뉴에서 오래 머물러도 됨 · 경기 최대 300초) */
    static final long TICKET_TTL_SECONDS = 30 * 60;
    private static final Pattern KEY = Pattern.compile("^[A-Za-z0-9_.:-]{1,100}$");

    private final JdbcClient db;
    private final JsonMapper json;
    private final TransactionTemplate tx;
    private final DailyGameRewardCap rewardCap;
    /** 공통 숙련 경험치 (없으면 건너뜀 — new 로 만든 테스트) */
    private com.ssafy.seoulisland.game.xp.GameXpService gameXp;

    /** 13번 10장 #9: 판 끝 차 마모 (플래그 VEHICLE_WEAR_ENABLED 기본 꺼짐, 결과 행을 쓰는 같은 트랜잭션에서) */
    private com.ssafy.seoulisland.vehicle.VehicleWear wear;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void vehicleWear(com.ssafy.seoulisland.vehicle.VehicleWear wear) {
        this.wear = wear;
    }

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void gameXpService(com.ssafy.seoulisland.game.xp.GameXpService gameXp) {
        this.gameXp = gameXp;
    }

    /** 혼자 그랑프리 순위 코인 (KART_SOLO_RANK_COINS, 기본 꺼짐 = 시간 보너스만 · 13번 정할 것 #10) */
    private final boolean soloRankCoins;

    public KartRaceService(JdbcClient db, JsonMapper json, PlatformTransactionManager txManager, DailyGameRewardCap rewardCap,
            @org.springframework.beans.factory.annotation.Value("${app.kart.solo-rank-coins:false}") boolean soloRankCoins) {
        this.soloRankCoins = soloRankCoins;
        this.db = db;
        this.json = json;
        this.tx = new TransactionTemplate(txManager);
        this.rewardCap = rewardCap;
    }

    public static void requireKey(String key) {
        if (key == null || !KEY.matcher(key).matches()) throw KartRaceException.invalidKey();
    }

    /**
     * 출발: 이 판(raceId)의 출발 시각을 서버가 기록한다. 결과는 이 티켓이 있는 판만 받는다.
     * 새로 출발하면 그 플레이어의 아직 안 쓴 티켓은 지운다 (여러 판을 열어 두고 결과만 찍어 보내지 못하게).
     * 같은 raceId 로 다시 부르면(재시도) 처음 출발 시각 그대로.
     */
    public StartResponse start(UUID playerId, StartRequest req) {
        List<FieldError> errors = new ArrayList<>();
        if (req == null || req.raceId() == null) errors.add(new FieldError("raceId", "필요합니다."));
        if (req == null || req.trackId() == null || KartTracks.get(req.trackId()) == null) errors.add(new FieldError("trackId", "없는 트랙입니다."));
        if (req == null || req.mode() == null) errors.add(new FieldError("mode", "필요합니다."));
        if (!errors.isEmpty()) throw KartRaceException.invalid(errors);
        return tx.execute(status -> {
            db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(playerId).query(UUID.class).optional()
                    .orElseThrow(() -> ApiV1Exception.of(ErrorCode.AUTH_REQUIRED));
            Optional<Ticket> mine = ticket(req.raceId(), false);
            if (mine.isPresent()) {
                Ticket t = mine.get();
                if (!t.player().equals(playerId) || !t.track().equals(req.trackId()) || !t.mode().equals(req.mode().name()))
                    throw KartRaceException.conflict();
                return new StartResponse(req.raceId(), t.startedAt().toInstant().toString());
            }
            db.sql("DELETE FROM kart_race_tickets WHERE player_id=? AND used_at IS NULL").param(playerId).update();
            OffsetDateTime at = Instant.now().truncatedTo(ChronoUnit.MICROS).atOffset(ZoneOffset.UTC);
            db.sql("INSERT INTO kart_race_tickets(race_id, player_id, track_id, mode, started_at) VALUES (?, ?, ?, ?, ?)")
                    .params(req.raceId(), playerId, req.trackId(), req.mode().name(), at).update();
            return new StartResponse(req.raceId(), at.toInstant().toString());
        });
    }

    private record Ticket(UUID player, String track, String mode, OffsetDateTime startedAt, OffsetDateTime usedAt) {
    }

    private Optional<Ticket> ticket(UUID raceId, boolean lock) {
        return db.sql("SELECT player_id, track_id, mode, started_at, used_at FROM kart_race_tickets WHERE race_id=?" + (lock ? " FOR UPDATE" : ""))
                .param(raceId).query((rs, i) -> new Ticket(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3),
                        rs.getObject(4, OffsetDateTime.class), rs.getObject(5, OffsetDateTime.class))).optional();
    }

    /**
     * 결과를 받아도 되는 판인지: 내 티켓 · 같은 트랙/모드 · 안 씀 · 유효 시간 안 ·
     * 지난 서버 시간 − 카운트다운 − 여유 ≤ 완주 시간 ≤ 지난 서버 시간 + 여유. 통과하면 티켓을 씀.
     * 같은 키·본문 재전송은 이보다 먼저 findExisting 이 저장된 응답으로 돌려주므로 늦은 재시도도 여기서 거절되지 않는다.
     */
    private BigDecimal useTicket(UUID playerId, KartRaceRequest req, Instant now) {
        Ticket t = ticket(req.raceId(), true).orElseThrow(KartRaceException::notStarted);
        if (!t.player().equals(playerId) || t.usedAt() != null || !t.track().equals(req.trackId()) || !t.mode().equals(req.mode().name()))
            throw KartRaceException.notStarted();
        BigDecimal elapsed = BigDecimal.valueOf(Duration.between(t.startedAt().toInstant(), now).toMillis()).movePointLeft(3);
        if (elapsed.compareTo(BigDecimal.valueOf(TICKET_TTL_SECONDS)) > 0) throw KartRaceException.expired();
        if (!req.dnf() && req.finishTime() != null) {
            if (req.finishTime().compareTo(elapsed.add(CLOCK_SLACK)) > 0) throw KartRaceException.tooFast();
            if (req.finishTime().compareTo(elapsed.subtract(COUNTDOWN).subtract(LATE_SLACK)) < 0) throw KartRaceException.tooSlow();
        }
        db.sql("UPDATE kart_race_tickets SET used_at=? WHERE race_id=?").params(now.atOffset(ZoneOffset.UTC), req.raceId()).update();
        return elapsed;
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
        BigDecimal elapsed = useTicket(playerId, req, now); // 서버가 출발을 기록한 판만 (콘솔에서 만든 결과로 냥 받기 막기)
        UUID operationId = UUID.randomUUID();
        UUID rowId = UUID.randomUUID();
        db.sql("""
                INSERT INTO business_operations(id, actor_player_id, operation_type, idempotency_key, request_hash, status, created_at)
                VALUES (?, ?, ?, ?, ?, 'STARTED', ?)
                """).params(operationId, playerId, OPERATION_TYPE, key, hash, at).update();

        // 최고 기록 (트랙·모드마다): (시간, 서버 시각, raceId) 가 가장 작은 판. 아직 넣지 않은 이 판보다 작거나 같은 판이 없으면 새 기록.
        String track = req.trackId(), mode = req.mode().name();
        boolean newBestFinish = !req.dnf() && !db.sql("""
                SELECT EXISTS (SELECT 1 FROM kart_races WHERE player_id=? AND track_id=? AND mode=? AND NOT dnf
                  AND (finish_time, created_at, race_id) <= (?, ?, ?))
                """).params(playerId, track, mode, req.finishTime(), at, req.raceId()).query(Boolean.class).single();
        boolean newBestLap = !req.dnf() && req.bestLapTime() != null && !db.sql("""
                SELECT EXISTS (SELECT 1 FROM kart_races WHERE player_id=? AND track_id=? AND mode=? AND NOT dnf
                  AND best_lap_time IS NOT NULL AND (best_lap_time, created_at, race_id) <= (?, ?, ?))
                """).params(playerId, track, mode, req.bestLapTime(), at, req.raceId()).query(Boolean.class).single();
        BigDecimal bestFinish = newBestFinish ? req.finishTime()
                : db.sql("SELECT MIN(finish_time) FROM kart_races WHERE player_id=? AND track_id=? AND mode=? AND NOT dnf")
                        .params(playerId, track, mode).query(BigDecimal.class).optional().orElse(null);
        BigDecimal bestLap = newBestLap ? req.bestLapTime()
                : db.sql("SELECT MIN(best_lap_time) FROM kart_races WHERE player_id=? AND track_id=? AND mode=? AND NOT dnf")
                        .params(playerId, track, mode).query(BigDecimal.class).optional().orElse(null);

        // 하루 게임 보상 한도 안에서만 (players 행은 위에서 잠금). 응답 · 기록 · 원장 모두 실제로 준 금액
        // 13번 정할 것 #10: 순위 코인 없음(플래그), 시간 보너스는 서버 시계 하한으로 묶음
        BigDecimal serverFloor = elapsed.subtract(COUNTDOWN).subtract(SERVER_TIME_GRACE);
        long reward = rewardCap.clamp(playerId, IncomeSource.KART,
                KartRaceRules.soloReward(req.mode(), req.dnf(), req.finishRank(), req.finishTime(), serverFloor, soloRankCoins), now);
        long total = balance;
        if (reward > 0) {
            total = db.sql("""
                    UPDATE players SET coin_balance = coin_balance + ?, row_version = row_version + 1, updated_at = now()
                    WHERE id = ? RETURNING coin_balance
                    """).params(reward, playerId).query(Long.class).single();
        }

        KartRaceResponse response = new KartRaceResponse(req.raceId(), false,
                new RaceResult(req.dnf(), req.finishRank(), dbl(req.finishTime()), dbl(req.bestLapTime()),
                        req.completedLaps(), req.checkpointCount(), track, req.mode()),
                new Reward(reward, total),
                new Records(dbl(bestFinish), dbl(bestLap), newBestFinish, newBestLap),
                now.toString());
        String body = json.writeValueAsString(response);

        db.sql("""
                INSERT INTO kart_races(id, player_id, race_id, business_operation_id, request_hash, vehicle_id,
                  difficulty, input_mode, dnf, finish_rank, finish_time, best_lap_time, completed_laps,
                  checkpoint_count, drift_count, boost_count, offroad_time, awarded_coins, response_json, created_at,
                  track_id, mode)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS jsonb), ?, ?, ?)
                """).params(rowId, playerId, req.raceId(), operationId, hash, req.vehicleId(),
                req.difficulty().name(), req.inputMode().name(), req.dnf(), req.finishRank(), req.finishTime(),
                req.bestLapTime(), req.completedLaps(), req.checkpointCount(), req.driftCount(), req.boostCount(),
                req.offroadTime(), reward, body, at, track, mode).update();
        if (reward > 0) {
            db.sql("""
                    INSERT INTO coin_transactions(id, player_id, amount, balance_after, reason_type, reason_id,
                      business_operation_id, leg_type, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """).params(UUID.randomUUID(), playerId, reward, total, CoinReasonType.GAME_REWARD.name(), rowId,
                    operationId, CoinLegType.PRIMARY.name(), at).update();
        }
        if (wear != null && !req.dnf()) wear.raceFinished(playerId, "kart:" + req.raceId());
        if (gameXp != null)
            gameXp.grant(KartXp.timeTrial(req.raceId(), playerId, req.dnf(), newBestFinish, req.finishTime() == null ? null : req.finishTime().doubleValue()));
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

    /** 내 트랙·모드별 최고 기록 (기록이 있는 조합만 · 트랙 정의 순서 → 모드 순서). */
    public TrackRecords records(UUID playerId) {
        List<TrackRecord> rows = db.sql("""
                SELECT track_id, mode, MIN(finish_time) FILTER (WHERE NOT dnf) AS best_finish,
                  MIN(best_lap_time) FILTER (WHERE NOT dnf) AS best_lap, COUNT(*) AS races, COUNT(*) FILTER (WHERE NOT dnf) AS finishes
                FROM kart_races WHERE player_id=? GROUP BY track_id, mode
                """).param(playerId).query((rs, i) -> new TrackRecord(rs.getString(1), Mode.valueOf(rs.getString(2)),
                dbl(rs.getBigDecimal(3)), dbl(rs.getBigDecimal(4)), rs.getInt(5), rs.getInt(6))).list();
        List<String> order = new ArrayList<>(KartTracks.all().keySet());
        return new TrackRecords(rows.stream()
                .sorted(Comparator.comparingInt((TrackRecord r) -> order.indexOf(r.trackId())).thenComparing(TrackRecord::mode))
                .toList());
    }

    private static Double dbl(BigDecimal d) {
        return d == null ? null : d.doubleValue();
    }
}
