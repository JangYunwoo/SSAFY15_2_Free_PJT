package com.ssafy.seoulisland.racing.league;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Pattern;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.racing.league.RacingLeagueData.Ref;
import com.ssafy.seoulisland.racing.league.RacingLeagueData.TierRule;
import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.CarBuild;
import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.CarBuilds;
import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.FieldError;
import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.Records;
import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.ResultRequest;
import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.ResultResponse;
import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.Split;
import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.StartRequest;
import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.StartResponse;

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * 레이싱 리그 4a 기록 서버: 출발 티켓 → 결과 검증 · 저장 (멱등), 차고 스탯 분배.
 *
 * <p>결과 검증 (설계 8장): 내 안 쓴 티켓 · 유효 시간 안 → 구간 순서(1랩 0~7, 2랩 0~7 …, 시간은 늘기만) →
 * 구간마다 ≥ 맵 기준 구간 × 티어 minSectorFactor, 랩마다 ≥ 기준 랩 × minLapFactor →
 * 마지막 구간 = finishTime · 경기 시간 ≤ 출발 뒤 지난 서버 시간 + 여유 → 순위 1..(AI+1).
 * 같은 Idempotency-Key · 같은 본문 재전송은 저장한 응답(replay=true), 본문이 다르면 409. RP · 보상은 4b.
 */
@Service
public class RacingLeagueService {
    /** 티켓 유효 시간 (메뉴 · 로딩 · 5랩 경기 넉넉히) */
    static final long TICKET_TTL_SECONDS = 45 * 60;
    /** 경기 시간이 출발 뒤 지난 서버 시간보다 이만큼까지 길어도 됨 (시계 · 네트워크 오차) */
    static final BigDecimal CLOCK_SLACK = new BigDecimal("2.0");
    /** finishTime 과 마지막 구간 시간 차 허용 */
    static final BigDecimal FINISH_MATCH = new BigDecimal("0.05");
    static final int MAX_LAPS = 10;
    static final int MAX_AI = 9;
    static final ZoneId KST = ZoneId.of("Asia/Seoul");
    private static final Pattern KEY = Pattern.compile("^[A-Za-z0-9_.:-]{1,100}$");
    private static final Pattern CAR_ID = Pattern.compile("^[a-z0-9-]{1,40}$");
    private static final Pattern CAR_KEY = Pattern.compile("^(default|drawn:[A-Za-z0-9-]{1,57})$");
    private static final TypeReference<LinkedHashMap<String, Integer>> STATS_TYPE = new TypeReference<>() {
    };

    private final JdbcClient db;
    private final JsonMapper json;
    private final TransactionTemplate tx;

    public RacingLeagueService(JdbcClient db, JsonMapper json, PlatformTransactionManager txManager) {
        this.db = db;
        this.json = json;
        this.tx = new TransactionTemplate(txManager);
    }

    static void requireKey(String key) {
        if (key == null || !KEY.matcher(key).matches()) throw RacingLeagueException.invalidKey();
    }

    // --- 출발 ---------------------------------------------------------------

    /** 같은 raceId 재시도는 처음 티켓 그대로. 새로 출발하면 안 쓴 티켓은 지운다 (여러 판을 열어 두고 고르지 못하게). */
    public StartResponse start(UUID playerId, StartRequest req) {
        List<FieldError> errors = new ArrayList<>();
        if (req == null) throw RacingLeagueException.invalid(List.of(new FieldError("body", "요청 본문이 필요합니다.")));
        if (req.raceId() == null) errors.add(new FieldError("raceId", "필요합니다."));
        TierRule tier = RacingLeagueData.tier(req.tier());
        if (tier == null) errors.add(new FieldError("tier", "없는 티어입니다."));
        if (req.carId() == null || !CAR_ID.matcher(req.carId()).matches()) errors.add(new FieldError("carId", "올바르지 않습니다."));
        if (req.carKey() == null || !CAR_KEY.matcher(req.carKey()).matches()) errors.add(new FieldError("carKey", "default 또는 drawn:<id> 입니다."));
        statErrors(req.stats(), errors);
        if (req.laps() == null || req.laps() < 1 || req.laps() > MAX_LAPS) errors.add(new FieldError("laps", "1~" + MAX_LAPS + " 랩입니다."));
        if (req.aiCount() == null || req.aiCount() < 0 || req.aiCount() > MAX_AI) errors.add(new FieldError("aiCount", "0~" + MAX_AI + " 대입니다."));
        if (req.mapId() == null || req.mapId().isBlank()) errors.add(new FieldError("mapId", "필요합니다."));
        if (!errors.isEmpty()) throw RacingLeagueException.invalid(errors);
        Ref ref = RacingLeagueData.resolve(tier.id(), req.mapId(), LocalDate.now(KST));
        if (ref == null) throw RacingLeagueException.mapNotRecordable();
        String stats = json.writeValueAsString(canonicalStats(req.stats()));
        return tx.execute(status -> {
            lockPlayer(playerId);
            Optional<Ticket> mine = ticket(req.raceId(), false);
            if (mine.isPresent()) {
                Ticket t = mine.get();
                if (!t.player().equals(playerId) || !t.tier().equals(tier.id()) || !t.mapId().equals(req.mapId()) || t.laps() != req.laps())
                    throw RacingLeagueException.conflict();
                return new StartResponse(req.raceId(), t.startedAt().toInstant().toString(), ref.refLap());
            }
            db.sql("DELETE FROM racing_race_tickets WHERE player_id=? AND used_at IS NULL").param(playerId).update();
            OffsetDateTime at = Instant.now().truncatedTo(ChronoUnit.MICROS).atOffset(ZoneOffset.UTC);
            db.sql("""
                    INSERT INTO racing_race_tickets(race_id, player_id, tier, car_id, car_key, stats, map_id, laps, ai_count, started_at)
                    VALUES (?, ?, ?, ?, ?, CAST(? AS jsonb), ?, ?, ?, ?)
                    """).params(req.raceId(), playerId, tier.id(), req.carId(), req.carKey(), stats, req.mapId(),
                    req.laps(), req.aiCount(), at).update();
            return new StartResponse(req.raceId(), at.toInstant().toString(), ref.refLap());
        });
    }

    private record Ticket(UUID player, String tier, String carId, String carKey, String stats, String mapId, int laps,
            int aiCount, OffsetDateTime startedAt, OffsetDateTime usedAt) {
    }

    private Optional<Ticket> ticket(UUID raceId, boolean lock) {
        return db.sql("SELECT player_id, tier, car_id, car_key, stats::text, map_id, laps, ai_count, started_at, used_at FROM racing_race_tickets WHERE race_id=?"
                + (lock ? " FOR UPDATE" : ""))
                .param(raceId).query((rs, i) -> new Ticket(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4),
                        rs.getString(5), rs.getString(6), rs.getInt(7), rs.getInt(8), rs.getObject(9, OffsetDateTime.class),
                        rs.getObject(10, OffsetDateTime.class)))
                .optional();
    }

    // --- 결과 ---------------------------------------------------------------

    public ResultResponse submit(UUID playerId, String key, ResultRequest req) {
        requireKey(key);
        if (req == null || req.raceId() == null || req.splits() == null)
            throw RacingLeagueException.invalid(List.of(new FieldError("body", "raceId · splits 가 필요합니다.")));
        String hash = hash(req);
        try {
            return tx.execute(status -> submitInTx(playerId, key, req, hash));
        } catch (DataIntegrityViolationException e) {
            // 같은 키 · raceId 가 동시에 먼저 커밋됐다: 다시 읽어 replay 또는 409
            Optional<ResultResponse> existing = tx.execute(status -> findExisting(playerId, key, req.raceId(), hash));
            if (existing != null && existing.isPresent()) return existing.get();
            throw e;
        }
    }

    private ResultResponse submitInTx(UUID playerId, String key, ResultRequest req, String hash) {
        lockPlayer(playerId);
        Optional<ResultResponse> existing = findExisting(playerId, key, req.raceId(), hash);
        if (existing.isPresent()) return existing.get();

        Instant now = Instant.now().truncatedTo(ChronoUnit.MICROS);
        Ticket t = ticket(req.raceId(), true).orElseThrow(RacingLeagueException::notStarted);
        if (!t.player().equals(playerId) || t.usedAt() != null) throw RacingLeagueException.notStarted();
        BigDecimal elapsed = BigDecimal.valueOf(Duration.between(t.startedAt().toInstant(), now).toMillis()).movePointLeft(3);
        if (elapsed.compareTo(BigDecimal.valueOf(TICKET_TTL_SECONDS)) > 0) throw RacingLeagueException.expired();
        // 티켓 때 맵을 확인했다 · 그 사이 날짜가 바뀐 오늘의 서킷도 어제까지는 받는다
        Ref ref = RacingLeagueData.resolve(t.tier(), t.mapId(), LocalDate.now(KST));
        if (ref == null) throw RacingLeagueException.mapNotRecordable();
        TierRule tier = RacingLeagueData.tier(t.tier());

        boolean dnf = Boolean.TRUE.equals(req.dnf());
        List<BigDecimal> laps = checkSplits(req.splits(), ref, tier, t.laps(), dnf);
        BigDecimal finish = null;
        Integer rank = null;
        if (!dnf) {
            BigDecimal last = req.splits().get(req.splits().size() - 1).t();
            if (req.finishTime() == null || req.finishTime().subtract(last).abs().compareTo(FINISH_MATCH) > 0)
                throw RacingLeagueException.invalid(List.of(new FieldError("finishTime", "마지막 구간 시간과 같아야 합니다.")));
            if (last.compareTo(elapsed.add(CLOCK_SLACK)) > 0)
                throw RacingLeagueException.tooFast("경기 시간 " + last + "초가 출발 뒤 지난 서버 시간 " + elapsed + "초보다 깁니다.");
            if (req.finishRank() == null || req.finishRank() < 1 || req.finishRank() > t.aiCount() + 1)
                throw RacingLeagueException.invalid(List.of(new FieldError("finishRank", "1~" + (t.aiCount() + 1) + " 위입니다.")));
            finish = scale(last);
            rank = req.finishRank();
        }
        BigDecimal bestLap = laps.stream().min(BigDecimal::compareTo).orElse(null);
        db.sql("UPDATE racing_race_tickets SET used_at=? WHERE race_id=?").params(now.atOffset(ZoneOffset.UTC), req.raceId()).update();

        // 이 티어 · 맵 내 최고 기록 (이 판을 넣기 전 기록과 비교)
        var prev = db.sql("""
                SELECT MIN(finish_time) FILTER (WHERE laps=?), MIN(best_lap_time) FROM racing_results
                WHERE player_id=? AND tier=? AND map_id=? AND NOT dnf
                """).params(t.laps(), playerId, t.tier(), t.mapId())
                .query((rs, i) -> new BigDecimal[] { rs.getBigDecimal(1), rs.getBigDecimal(2) }).single();
        boolean newFinish = finish != null && (prev[0] == null || finish.compareTo(prev[0]) < 0);
        boolean newLap = !dnf && bestLap != null && (prev[1] == null || bestLap.compareTo(prev[1]) < 0);
        Records records = new Records(newFinish ? finish : prev[0], newLap ? bestLap : prev[1], newFinish, newLap);

        ResultResponse response = new ResultResponse(req.raceId(), false, t.tier(), t.mapId(), t.laps(), dnf, rank, finish,
                dnf ? null : bestLap, laps, records, now.toString());
        db.sql("""
                INSERT INTO racing_results(id, player_id, race_id, idempotency_key, request_hash, tier, car_id, car_key, stats,
                  map_id, laps, ai_count, dnf, finish_rank, finish_time, best_lap_time, lap_times, response_json, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS jsonb), ?, ?, ?, ?, ?, ?, ?, CAST(? AS jsonb), CAST(? AS jsonb), ?)
                """).params(UUID.randomUUID(), playerId, req.raceId(), key, hash, t.tier(), t.carId(), t.carKey(), t.stats(),
                t.mapId(), t.laps(), t.aiCount(), dnf, rank, finish, dnf ? null : bestLap, json.writeValueAsString(laps),
                json.writeValueAsString(response), now.atOffset(ZoneOffset.UTC)).update();
        return response;
    }

    /**
     * 구간 순서 · 구간 · 랩 최소 시간. 돌려주는 값은 다 돈 랩의 랩타임 (1랩은 초록불부터).
     * 완주면 정확히 laps × 구간 수, 기권이면 그보다 적게 (순서 · 시간 규칙은 같음).
     */
    static List<BigDecimal> checkSplits(List<Split> splits, Ref ref, TierRule tier, int laps, boolean dnf) {
        int sectors = ref.sectors();
        int total = laps * sectors;
        if (dnf ? splits.size() >= total : splits.size() != total)
            throw RacingLeagueException.checkpointOrder("구간 " + splits.size() + "개 (완주는 " + total + "개)");
        BigDecimal prev = BigDecimal.ZERO, lapStart = BigDecimal.ZERO;
        BigDecimal minLap = ref.refLap().multiply(tier.minLapFactor());
        List<BigDecimal> lapTimes = new ArrayList<>();
        for (int i = 0; i < splits.size(); i++) {
            Split s = splits.get(i);
            int lap = i / sectors + 1, sector = i % sectors;
            if (s == null || s.t() == null || s.lap() == null || s.sector() == null || s.lap() != lap || s.sector() != sector)
                throw RacingLeagueException.checkpointOrder(i + "번째는 " + lap + "랩 " + sector + "구간이어야 합니다.");
            if (s.t().compareTo(prev) <= 0) throw RacingLeagueException.checkpointOrder(lap + "랩 " + sector + "구간 시간이 앞 구간보다 이릅니다.");
            BigDecimal min = ref.sectorMin().get(sector).multiply(tier.minSectorFactor());
            if (s.t().subtract(prev).compareTo(min) < 0)
                throw RacingLeagueException.tooFast(lap + "랩 " + sector + "구간 " + s.t().subtract(prev) + "초 < 최소 " + scale(min) + "초");
            prev = s.t();
            if (sector == sectors - 1) {
                BigDecimal lapTime = s.t().subtract(lapStart);
                if (lapTime.compareTo(minLap) < 0) throw RacingLeagueException.tooFast(lap + "랩 " + lapTime + "초 < 최소 " + scale(minLap) + "초");
                lapTimes.add(scale(lapTime));
                lapStart = s.t();
            }
        }
        return lapTimes;
    }

    private Optional<ResultResponse> findExisting(UUID playerId, String key, UUID raceId, String hash) {
        record Stored(String hash, UUID raceId, String body) {
        }
        var byKey = db.sql("SELECT request_hash, race_id, response_json::text FROM racing_results WHERE player_id=? AND idempotency_key=?")
                .params(playerId, key).query((rs, i) -> new Stored(rs.getString(1), rs.getObject(2, UUID.class), rs.getString(3))).optional();
        var stored = byKey.isPresent() ? byKey
                : db.sql("SELECT request_hash, race_id, response_json::text FROM racing_results WHERE player_id=? AND race_id=?")
                        .params(playerId, raceId).query((rs, i) -> new Stored(rs.getString(1), rs.getObject(2, UUID.class), rs.getString(3))).optional();
        return stored.map(s -> {
            if (!s.hash().equals(hash) || !s.raceId().equals(raceId)) throw RacingLeagueException.conflict();
            return json.readValue(s.body(), ResultResponse.class).asReplay();
        });
    }

    private String hash(ResultRequest req) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(json.writeValueAsString(req).getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    // --- 차고 ---------------------------------------------------------------

    public CarBuilds builds(UUID playerId) {
        return new CarBuilds(db.sql("SELECT tier, car_key, stats::text, source, updated_at FROM racing_car_builds WHERE player_id=? ORDER BY tier, car_key")
                .param(playerId).query((rs, i) -> new CarBuild(rs.getString(1), rs.getString(2), json.readValue(rs.getString(3), STATS_TYPE),
                        rs.getString(4), rs.getObject(5, OffsetDateTime.class).toInstant().toString()))
                .list());
    }

    /** 티어 × 차 분배 하나를 저장 (있으면 바꿈). 랭크전 방 잠금은 5단계. */
    public CarBuild saveBuild(UUID playerId, CarBuild body) {
        List<FieldError> errors = new ArrayList<>();
        if (body == null) throw RacingLeagueException.invalid(List.of(new FieldError("body", "요청 본문이 필요합니다.")));
        if (RacingLeagueData.tier(body.tier()) == null) errors.add(new FieldError("tier", "없는 티어입니다."));
        if (body.carKey() == null || !CAR_KEY.matcher(body.carKey()).matches()) errors.add(new FieldError("carKey", "default 또는 drawn:<id> 입니다."));
        if (!"recommend".equals(body.source()) && !"manual".equals(body.source())) errors.add(new FieldError("source", "recommend 또는 manual 입니다."));
        statErrors(body.stats(), errors);
        if (!errors.isEmpty()) throw RacingLeagueException.invalid(errors);
        OffsetDateTime at = Instant.now().truncatedTo(ChronoUnit.MICROS).atOffset(ZoneOffset.UTC);
        db.sql("""
                INSERT INTO racing_car_builds(player_id, tier, car_key, stats, source, updated_at) VALUES (?, ?, ?, CAST(? AS jsonb), ?, ?)
                ON CONFLICT (player_id, tier, car_key) DO UPDATE SET stats=EXCLUDED.stats, source=EXCLUDED.source, updated_at=EXCLUDED.updated_at
                """).params(playerId, body.tier(), body.carKey(), json.writeValueAsString(canonicalStats(body.stats())), body.source(), at).update();
        return new CarBuild(body.tier(), body.carKey(), canonicalStats(body.stats()), body.source(), at.toInstant().toString());
    }

    // ------------------------------------------------------------------------

    /** 스탯 5개 정확히 · 한 스탯 min~max · 합계 total (racing-stats.json). */
    static void statErrors(Map<String, Integer> stats, List<FieldError> errors) {
        var rule = RacingLeagueData.stats();
        if (stats == null || stats.size() != rule.ids().size() || !stats.keySet().containsAll(rule.ids())) {
            errors.add(new FieldError("stats", "스탯 " + rule.ids() + " 가 모두 필요합니다."));
            return;
        }
        int sum = 0;
        for (String id : rule.ids()) {
            Integer v = stats.get(id);
            if (v == null || v < rule.min() || v > rule.max()) {
                errors.add(new FieldError("stats." + id, rule.min() + "~" + rule.max() + " 입니다."));
                return;
            }
            sum += v;
        }
        if (sum != rule.total()) errors.add(new FieldError("stats", "합계가 " + rule.total() + " 이어야 합니다 (지금 " + sum + ")."));
    }

    private static Map<String, Integer> canonicalStats(Map<String, Integer> stats) {
        Map<String, Integer> out = new LinkedHashMap<>();
        for (String id : RacingLeagueData.stats().ids()) out.put(id, stats.get(id));
        return out;
    }

    private void lockPlayer(UUID playerId) {
        db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(playerId).query(UUID.class).optional()
                .orElseThrow(() -> ApiV1Exception.of(ErrorCode.AUTH_REQUIRED));
    }

    private static BigDecimal scale(BigDecimal d) {
        return d.setScale(3, RoundingMode.HALF_UP);
    }
}
