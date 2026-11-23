package com.ssafy.seoulisland.racing.league;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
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
import com.ssafy.seoulisland.onboarding.OnboardingService;
import com.ssafy.seoulisland.racing.league.RacingLeagueData.Ref;
import com.ssafy.seoulisland.racing.league.RacingLeagueData.TierRule;
import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.CarBuild;
import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.CarBuilds;
import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.FieldError;
import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.RankChange;
import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.Records;
import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.ResultRequest;
import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.ResultResponse;
import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.Split;
import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.Standing;
import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.StartRequest;
import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.StartResponse;
import com.ssafy.seoulisland.racing.league.RacingRank.AiEntry;
import com.ssafy.seoulisland.racing.league.RacingRank.Profile;

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * 레이싱 리그 4a 기록 서버: 출발 티켓 → 결과 검증 · 저장 (멱등), 차고 스탯 분배.
 *
 * <p>결과 검증 (설계 8장): 내 안 쓴 티켓 · 유효 시간 안 → 구간 순서(1랩 0~7, 2랩 0~7 …, 시간은 늘기만) →
 * 구간마다 ≥ 맵 기준 구간 × 티어 minSectorFactor, 랩마다 ≥ 기준 랩 × minLapFactor →
 * 마지막 구간 = finishTime · 경기 시간 ≤ 출발 뒤 지난 서버 시간 + 여유 → 순위 1..(AI+1).
 * 같은 Idempotency-Key · 같은 본문 재전송은 저장한 응답(replay=true), 본문이 다르면 409.
 *
 * <p>랭크전(4b, mode=ranked): 티어 = 내 랭크 티어, 맵(실제 맵 · 시드 풀) · 3랩 · AI 7대는 서버가 정하고 스탯은 티켓에 잠긴다.
 * 순위는 클라이언트 값이 아니라 티켓의 서버 AI 기록(RacingRank.aiField)과 내 완주 시간으로 다시 계산하고, 같은 트랜잭션에서 RP 를 반영한다
 * (멱등 재전송은 저장한 응답이라 RP 가 두 번 움직이지 않음). 안 낸 랭크전 티켓은 다음 출발 때 미완주(꼴찌)로 처리 — 나쁜 판을 버리고 다시 뽑지 못하게.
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
    /** 아케이드(아이템 · 부스트) 판은 구간 · 랩 최소 시간을 이만큼 더 느슨하게 (기록 · 랭킹에는 안 씀). */
    static final BigDecimal ARCADE_FACTOR = new BigDecimal("0.85");
    private static final Pattern KEY = Pattern.compile("^[A-Za-z0-9_.:-]{1,100}$");
    static final Pattern CAR_ID = Pattern.compile("^[a-z0-9-]{1,40}$");
    static final Pattern CAR_KEY = Pattern.compile("^(default|drawn:[A-Za-z0-9-]{1,57}|asset:[0-9a-fA-F-]{36})$");
    private static final TypeReference<LinkedHashMap<String, Integer>> STATS_TYPE = new TypeReference<>() {
    };

    private final JdbcClient db;
    private final JsonMapper json;
    private final TransactionTemplate tx;
    private final RacingRankService rank;
    private final SecureRandom random = new SecureRandom();

    /** 레이싱 경험치 (결과와 같은 트랜잭션). 없으면(단위 테스트) 주지 않음. */
    private RacingXpService xp;
    private OnboardingService onboarding;

    /** 13번 10장 #9: 판 끝 차 마모 (플래그 VEHICLE_WEAR_ENABLED 기본 꺼짐, 결과 행을 쓰는 같은 트랜잭션에서) */
    private com.ssafy.seoulisland.vehicle.VehicleWear wear;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void vehicleWear(com.ssafy.seoulisland.vehicle.VehicleWear wear) {
        this.wear = wear;
    }

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void xpService(RacingXpService xp) {
        this.xp = xp;
    }

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void onboardingService(OnboardingService onboarding) {
        this.onboarding = onboarding;
    }

    /** AI 자리에 앉는 에이전트 · 그 결과 (없으면 예전 이름만 있는 서버 AI) */
    private RacingAgentDrivers agentDrivers;
    private RacingAgentResults agentResults;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void agents(RacingAgentDrivers agentDrivers, RacingAgentResults agentResults) {
        this.agentDrivers = agentDrivers;
        this.agentResults = agentResults;
    }

    /** 쉬는 에이전트를 이 판 동안(티켓 시간) 묶는다. */
    private List<RacingAgentDrivers.AgentDriver> seatAgents(UUID playerId, int count) {
        return agentDrivers == null || count <= 0 ? List.of() : agentDrivers.assign(playerId, count, Duration.ofSeconds(TICKET_TTL_SECONDS));
    }

    /** 서버 AI 기록의 앞 자리부터 에이전트 이름 · id 로 (기록 시간은 그대로). */
    static List<AiEntry> withAgents(List<AiEntry> ai, List<RacingAgentDrivers.AgentDriver> agents) {
        List<AiEntry> out = new ArrayList<>(ai);
        for (int i = 0; i < out.size() && i < agents.size(); i++)
            out.set(i, new AiEntry(agents.get(i).name(), out.get(i).time(), agents.get(i).id()));
        return out;
    }

    /** 저장된 서버 AI 기록의 에이전트 (같은 판 재요청 · 결과) */
    private List<RacingAgentDrivers.AgentDriver> agentsOf(List<AiEntry> ai) {
        if (agentDrivers == null || ai == null) return List.of();
        return ai.stream().filter(a -> a.agent() != null).map(a -> agentDrivers.driver(a.agent(), a.name())).toList();
    }

    /**
     * 에이전트 결과: 서버 AI 기록 시간 그대로 완주, 순위 = 더 빠른 AI 수 + (내가 더 빨리 들어왔으면 1) + 1.
     * 랭크전 에이전트는 기록 · 경험치만 (RP 없음). 끝나면 쉬는 시간.
     */
    private void settleAgents(UUID raceId, Ticket t, List<AiEntry> ai, BigDecimal finish) {
        if (agentResults == null || ai == null) return;
        List<UUID> seated = new ArrayList<>();
        for (AiEntry a : ai) {
            if (a.agent() == null) continue;
            int place = 1;
            for (AiEntry o : ai) if (o != a && o.time().compareTo(a.time()) < 0) place++;
            if (finish != null && finish.compareTo(a.time()) < 0) place++;
            agentResults.record(new RacingAgentResults.Entry(a.agent(), raceId, t.ranked() ? RacingAgentResults.RANKED : RacingAgentResults.SOLO,
                    t.tier(), t.mapId(), t.laps(), place, ai.size() + 1, true, a.time(), false));
            seated.add(a.agent());
        }
        agentDrivers.release(seated, agentDrivers.raceCooldown());
    }

    public RacingLeagueService(JdbcClient db, JsonMapper json, PlatformTransactionManager txManager, RacingRankService rank) {
        this.db = db;
        this.json = json;
        this.tx = new TransactionTemplate(txManager);
        this.rank = rank;
    }

    /** 티켓에 저장하는 랭크전 AI: 시드 + 서버 AI 기록. */
    record AiField(long seed, List<AiEntry> ai) {
    }

    static void requireKey(String key) {
        if (key == null || !KEY.matcher(key).matches()) throw RacingLeagueException.invalidKey();
    }

    // --- 출발 ---------------------------------------------------------------

    /**
     * 외형(carKey = drawn:&lt;id&gt; 또는 asset:&lt;id&gt;)이 내 디자인인지: 내 것 · 안 지움 · 운영자가 숨기지 않음. default 는 늘 통과.
     * 외형은 성능 · 충돌체에 들어가지 않지만, 남의 디자인 · 숨겨진 디자인을 랭크 · 방에서 쓰지 못하게 한다.
     */
    public boolean ownsDesign(UUID playerId, String carKey) {
        if ("default".equals(carKey)) return true;
        if (carKey == null || !CAR_KEY.matcher(carKey).matches()) return false;
        UUID id;
        try {
            id = UUID.fromString(carKey.substring(carKey.indexOf(':') + 1));
        } catch (IllegalArgumentException e) {
            return false;
        }
        if (carKey.startsWith("asset:")) {
            return db.sql("""
                    SELECT count(*) FROM owned_assets oa
                    JOIN vehicle_instances vi ON vi.owned_asset_id = oa.id
                    JOIN asset_files af ON af.asset_id = oa.id AND af.file_role = 'GLB'
                    LEFT JOIN generated_assets ga ON ga.owned_asset_id = oa.id
                    WHERE oa.id = ? AND oa.owner_player_id = ? AND oa.asset_type = 'VEHICLE'
                      AND oa.lifecycle_status = 'ACTIVE' AND vi.appearance_kind = 'GLB'
                      AND (ga.owned_asset_id IS NULL OR ga.disabled_at IS NULL)
                    """).params(id, playerId).query(Long.class).single() > 0;
        }
        return db.sql("SELECT count(*) FROM drawn_vehicles WHERE id = ? AND owner_player_id = ? AND deleted_at IS NULL AND hidden_at IS NULL AND vehicle_type = 'CAR'")
                .params(id, playerId).query(Long.class).single() > 0;
    }

    void requireOwnDesign(UUID playerId, String carKey) {
        if (!ownsDesign(playerId, carKey)) throw RacingLeagueException.invalid(List.of(new FieldError("carKey", "내 디자인이 아닙니다.")));
    }

    /** 클래스 · 성능 모델 · 주행 보조 조합: 차(carId)는 그 클래스 차, 보조 프로필은 그 클래스 것. 외형(carKey)은 성능에 안 들어간다. */
    static void classErrors(String tier, StartRequest req, List<FieldError> errors) {
        if (req.carId() != null && CAR_ID.matcher(req.carId()).matches() && !RacingLeagueData.carFitsTier(tier, req.carId()))
            errors.add(new FieldError("carId", RacingLeagueData.carPrefix(tier) + "… 클래스 차여야 합니다."));
        if (!RacingLeagueData.assistFitsTier(tier, req.assistProfile()))
            errors.add(new FieldError("assistProfile", "이 클래스의 주행 보조가 아닙니다."));
    }

    /** 그 클래스를 탈 레벨이 안 되면 403 (레벨 · 랭크로 오른 티어 · F1 성능 모델 보유는 통과, RacingXpService.unlocked). */
    public void requireUnlocked(UUID playerId, String tier) {
        if (xp != null && RacingLeagueData.tier(tier) != null && !xp.isUnlocked(playerId, tier))
            throw RacingLeagueException.vehicleLocked(tier, RacingLeagueData.unlockLevel(tier));
    }

    /**
     * 같은 raceId 재시도는 처음 티켓 그대로. 새로 출발하면 안 쓴 티켓은 지운다 (여러 판을 열어 두고 고르지 못하게).
     * mode: record(기본 레이스) · arcade(혼자 아케이드: 서버 AI 기록 없음 · 완주 경험치만) · ranked.
     */
    public StartResponse start(UUID playerId, StartRequest req) {
        List<FieldError> errors = new ArrayList<>();
        if (req == null) throw RacingLeagueException.invalid(List.of(new FieldError("body", "요청 본문이 필요합니다.")));
        if ("ranked".equals(req.mode())) return startRanked(playerId, req);
        if (req.mode() != null && !"record".equals(req.mode()) && !"arcade".equals(req.mode())) errors.add(new FieldError("mode", "record · arcade 또는 ranked 입니다."));
        String mode = "arcade".equals(req.mode()) ? "arcade" : "record";
        if (req.raceId() == null) errors.add(new FieldError("raceId", "필요합니다."));
        TierRule tier = RacingLeagueData.tier(req.tier());
        if (tier == null) errors.add(new FieldError("tier", "없는 티어입니다."));
        if (req.carId() == null || !CAR_ID.matcher(req.carId()).matches()) errors.add(new FieldError("carId", "올바르지 않습니다."));
        if (req.carKey() == null || !CAR_KEY.matcher(req.carKey()).matches()) errors.add(new FieldError("carKey", "default, drawn:<id> 또는 asset:<id> 입니다."));
        statErrors(req.stats(), errors);
        if (req.laps() == null || req.laps() < 1 || req.laps() > MAX_LAPS) errors.add(new FieldError("laps", "1~" + MAX_LAPS + " 랩입니다."));
        if (req.aiCount() == null || req.aiCount() < 0 || req.aiCount() > MAX_AI) errors.add(new FieldError("aiCount", "0~" + MAX_AI + " 대입니다."));
        if (req.mapId() == null || req.mapId().isBlank()) errors.add(new FieldError("mapId", "필요합니다."));
        if (tier != null) classErrors(tier.id(), req, errors);
        if (!errors.isEmpty()) throw RacingLeagueException.invalid(errors);
        Ref ref = RacingLeagueData.resolve(tier.id(), req.mapId(), LocalDate.now(KST));
        if (ref == null) throw RacingLeagueException.mapNotRecordable();
        requireOwnDesign(playerId, req.carKey());
        requireUnlocked(playerId, tier.id());
        String stats = json.writeValueAsString(canonicalStats(req.stats()));
        return tx.execute(status -> {
            lockPlayer(playerId);
            Optional<Ticket> mine = ticket(req.raceId(), false);
            if (mine.isPresent()) {
                Ticket t = mine.get();
                if (!t.player().equals(playerId) || !t.mode().equals(mode) || !t.tier().equals(tier.id()) || !t.mapId().equals(req.mapId()) || t.laps() != req.laps())
                    throw RacingLeagueException.conflict();
                return startResponse(t, req.raceId(), ref);
            }
            clearOpenTickets(playerId);
            OffsetDateTime at = Instant.now().truncatedTo(ChronoUnit.MICROS).atOffset(ZoneOffset.UTC);
            // AI 가 있는 판: 서버 AI 기록(랭크전과 같은 표, 클래스마다 실력)을 티켓에 → 순위 · 경험치는 서버가 이 기록과 내 완주 시간으로
            // 화면 속 AI 도 이 기록대로 들어오게 클라이언트에 내려 준다 (눈으로 본 순위 = 서버 순위)
            // 아케이드: 아이템으로 순위가 흔들려 서버 AI 기록을 두지 않는다 (순위 없음 → 완주 경험치)
            List<AiEntry> aiField = req.aiCount() > 0 && "record".equals(mode) ? RacingRank.aiField(tier.id(), ref.aiLap(), ref.aiStart(), req.laps(), req.aiCount(), random.nextLong()) : null;
            // AI 자리 = 쉬는 에이전트 (이름 · 섬 옷 · 기록). 아케이드는 서버 AI 기록이 없어 순위를 낼 수 없으니 예전 주민 AI 그대로
            List<RacingAgentDrivers.AgentDriver> agents = aiField != null ? seatAgents(playerId, aiField.size()) : List.of();
            if (aiField != null) aiField = withAgents(aiField, agents);
            String field = aiField != null ? json.writeValueAsString(new AiField(random.nextLong(), aiField)) : null;
            db.sql("""
                    INSERT INTO racing_race_tickets(race_id, player_id, tier, car_id, car_key, stats, map_id, laps, ai_count, started_at, mode, ai_field)
                    VALUES (?, ?, ?, ?, ?, CAST(? AS jsonb), ?, ?, ?, ?, ?, CAST(? AS jsonb))
                    """).params(req.raceId(), playerId, tier.id(), req.carId(), req.carKey(), stats, req.mapId(),
                    req.laps(), req.aiCount(), at, mode, field).update();
            return new StartResponse(req.raceId(), at.toInstant().toString(), ref.refLap(), mode, tier.id(), req.mapId(), req.laps(), req.aiCount(), aiField,
                    ref.aiLap(), ref.aiStart(), agents);
        });
    }

    /** 랭크전 출발: 내 랭크 티어 · 서버가 고른 맵 · 3랩 · AI 7대 · 서버 AI 기록. 같은 raceId 재시도는 처음 티켓 그대로. */
    private StartResponse startRanked(UUID playerId, StartRequest req) {
        List<FieldError> errors = new ArrayList<>();
        if (req.raceId() == null) errors.add(new FieldError("raceId", "필요합니다."));
        if (req.carId() == null || !CAR_ID.matcher(req.carId()).matches()) errors.add(new FieldError("carId", "올바르지 않습니다."));
        if (req.carKey() == null || !CAR_KEY.matcher(req.carKey()).matches()) errors.add(new FieldError("carKey", "default, drawn:<id> 또는 asset:<id> 입니다."));
        statErrors(req.stats(), errors);
        if (!errors.isEmpty()) throw RacingLeagueException.invalid(errors);
        requireOwnDesign(playerId, req.carKey());
        String stats = json.writeValueAsString(canonicalStats(req.stats()));
        return tx.execute(status -> {
            lockPlayer(playerId);
            Optional<Ticket> mine = ticket(req.raceId(), false);
            if (mine.isPresent()) {
                Ticket t = mine.get();
                if (!t.player().equals(playerId) || !t.ranked()) throw RacingLeagueException.conflict();
                return startResponse(t, req.raceId(), RacingLeagueData.resolve(t.tier(), t.mapId(), LocalDate.now(KST)));
            }
            clearOpenTickets(playerId);
            Profile p = rank.lock(playerId);
            // 데모: 다른 클래스 차도 받는다 (그 클래스 맵 · AI 로 달리고, RP 는 applyRanked 가 건너뜀)
            boolean otherClass = req.tier() != null && !req.tier().equals(p.tier());
            if (otherClass && (!rank.demoUnlock() || RacingLeagueData.tier(req.tier()) == null)) throw RacingLeagueException.rankedTier(p.tier());
            String tier = otherClass ? req.tier() : p.tier();
            // 내 랭크 티어는 늘 탈 수 있다 (RP 로 오름). 데모로 다른 클래스를 고르면 레벨 잠금을 지킨다
            if (otherClass) requireUnlocked(playerId, tier);
            List<FieldError> classErrors = new ArrayList<>();
            classErrors(tier, req, classErrors);
            // 랭크전 = 클래스 기본 보조만 (F1 = F1_RAW, 연습 보조로 랭크 순위를 바꾸지 못하게)
            if (req.assistProfile() != null && !req.assistProfile().equals(RacingLeagueData.defaultAssist(tier)))
                classErrors.add(new FieldError("assistProfile", "랭크전은 클래스 기본 보조(" + RacingLeagueData.defaultAssist(tier) + ")만 씁니다."));
            if (!classErrors.isEmpty()) throw RacingLeagueException.invalid(classErrors);
            // 맵 · 랩: 내가 고른 검증된 실제 맵 · 1~10 랩 (안 고르면 서버가 · 3랩). AI 는 클래스 실력 표
            String mapId = req.mapId() != null && RacingLeagueData.isRealMap(tier, req.mapId()) ? req.mapId() : pickRankedMap(tier);
            Ref ref = RacingLeagueData.resolve(tier, mapId, LocalDate.now(KST));
            int laps = req.laps() != null && req.laps() >= 1 && req.laps() <= MAX_LAPS ? req.laps() : RacingRank.RANKED_LAPS, ai = RacingRank.RANKED_AI;
            long seed = random.nextLong();
            AiField field = new AiField(seed, withAgents(RacingRank.aiField(tier, ref.aiLap(), ref.aiStart(), laps, ai, seed), seatAgents(playerId, ai)));
            OffsetDateTime at = Instant.now().truncatedTo(ChronoUnit.MICROS).atOffset(ZoneOffset.UTC);
            db.sql("""
                    INSERT INTO racing_race_tickets(race_id, player_id, tier, car_id, car_key, stats, map_id, laps, ai_count, started_at, mode, ai_field)
                    VALUES (?, ?, ?, ?, ?, CAST(? AS jsonb), ?, ?, ?, ?, 'ranked', CAST(? AS jsonb))
                    """).params(req.raceId(), playerId, tier, req.carId(), req.carKey(), stats, mapId, laps, ai, at,
                    json.writeValueAsString(field)).update();
            return new StartResponse(req.raceId(), at.toInstant().toString(), ref.refLap(), "ranked", tier, mapId, laps, ai, field.ai(), ref.aiLap(), ref.aiStart(),
                    agentsOf(field.ai()));
        });
    }

    /** 랭크전 맵: realMapShare 확률로 티어에 내놓는 맵(동글서울 지도 코스), 아니면 티어 시드 풀 (서버가 고름 · 클라이언트는 못 고름). */
    String pickRankedMap(String tier) {
        List<String> real = RacingLeagueData.offeredMaps(tier);
        if (!real.isEmpty() && random.nextDouble() < RacingRank.REAL_MAP_SHARE) return real.get(random.nextInt(real.size()));
        List<Long> pool = RacingLeagueData.poolSeeds(tier);
        return "random-" + tier + "-" + pool.get(random.nextInt(pool.size()));
    }

    private StartResponse startResponse(Ticket t, UUID raceId, Ref ref) {
        List<AiEntry> ai = t.aiField() != null ? aiField(t).ai() : null;
        return new StartResponse(raceId, t.startedAt().toInstant().toString(), ref == null ? null : ref.refLap(), t.mode(),
                t.tier(), t.mapId(), t.laps(), t.aiCount(), ai, ref == null ? null : ref.aiLap(), ref == null ? null : ref.aiStart(), agentsOf(ai));
    }

    private AiField aiField(Ticket t) {
        return json.readValue(t.aiField(), AiField.class);
    }

    /** 새로 출발하기 전에 안 쓴 티켓을 지운다. 안 낸 랭크전은 미완주(꼴찌)로 RP 를 반영하고 기록을 남긴다. */
    private void clearOpenTickets(UUID playerId) {
        List<UUID> open = db.sql("SELECT race_id FROM racing_race_tickets WHERE player_id=? AND used_at IS NULL AND mode='ranked'")
                .param(playerId).query(UUID.class).list();
        for (UUID raceId : open) forfeit(playerId, ticket(raceId, true).orElseThrow(), raceId);
        // 안 쓴 판의 에이전트는 기록 없이 풀어 준다
        if (agentDrivers != null) {
            List<UUID> seated = new ArrayList<>();
            for (String f : db.sql("SELECT ai_field::text FROM racing_race_tickets WHERE player_id=? AND used_at IS NULL AND ai_field IS NOT NULL")
                    .param(playerId).query(String.class).list())
                for (AiEntry a : json.readValue(f, AiField.class).ai()) if (a.agent() != null) seated.add(a.agent());
            agentDrivers.release(seated, Duration.ZERO);
        }
        db.sql("DELETE FROM racing_race_tickets WHERE player_id=? AND used_at IS NULL").param(playerId).update();
    }

    private void forfeit(UUID playerId, Ticket t, UUID raceId) {
        Instant now = Instant.now().truncatedTo(ChronoUnit.MICROS);
        Ranked r = applyRanked(playerId, t, null);
        settleAgents(raceId, t, aiField(t).ai(), null);
        ResultResponse response = new ResultResponse(raceId, false, t.tier(), t.mapId(), t.laps(), true, r.rank(), null, null, List.of(),
                new Records(null, null, false, false), now.toString(), "ranked", r.change(), r.standings(), null);
        db.sql("""
                INSERT INTO racing_results(id, player_id, race_id, idempotency_key, request_hash, tier, car_id, car_key, stats,
                  map_id, laps, ai_count, dnf, finish_rank, lap_times, response_json, created_at, mode, rank_change)
                VALUES (?, ?, ?, ?, 'forfeit', ?, ?, ?, CAST(? AS jsonb), ?, ?, ?, true, ?, '[]'::jsonb, CAST(? AS jsonb), ?, 'ranked', CAST(? AS jsonb))
                """).params(UUID.randomUUID(), playerId, raceId, "forfeit:" + raceId, t.tier(), t.carId(), t.carKey(), t.stats(), t.mapId(),
                t.laps(), t.aiCount(), r.rank(), json.writeValueAsString(response), now.atOffset(ZoneOffset.UTC),
                json.writeValueAsString(r.change())).update();
    }

    private record Ranked(int rank, RankChange change, List<Standing> standings) {
    }

    /** 서버 AI 기록으로 순위를 다시 계산하고 RP 반영. finish null = 미완주(꼴찌). */
    private Ranked applyRanked(UUID playerId, Ticket t, BigDecimal finish) {
        List<AiEntry> ai = aiField(t).ai();
        int place = RacingRank.rankAgainst(ai, finish);
        Profile p = rank.lock(playerId);
        // 데모로 내 클래스가 아닌 차로 달린 판: 순위만, RP · 승급전은 그대로
        RankChange change = t.tier().equals(p.tier()) ? rank.record(playerId, RacingRank.apply(p, place, ai.size() + 1)) : null;
        List<Standing> standings = new ArrayList<>();
        for (AiEntry a : ai) standings.add(new Standing(a.name(), a.time(), false));
        standings.add(place - 1, new Standing("나", finish, true));
        return new Ranked(place, change, standings);
    }

    private record Ticket(UUID player, String tier, String carId, String carKey, String stats, String mapId, int laps,
            int aiCount, OffsetDateTime startedAt, OffsetDateTime usedAt, String mode, String aiField) {
        boolean ranked() {
            return "ranked".equals(mode);
        }

        boolean arcade() {
            return "arcade".equals(mode);
        }
    }

    private Optional<Ticket> ticket(UUID raceId, boolean lock) {
        return db.sql("SELECT player_id, tier, car_id, car_key, stats::text, map_id, laps, ai_count, started_at, used_at, mode, ai_field::text FROM racing_race_tickets WHERE race_id=?"
                + (lock ? " FOR UPDATE" : ""))
                .param(raceId).query((rs, i) -> new Ticket(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4),
                        rs.getString(5), rs.getString(6), rs.getInt(7), rs.getInt(8), rs.getObject(9, OffsetDateTime.class),
                        rs.getObject(10, OffsetDateTime.class), rs.getString(11), rs.getString(12)))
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
        boolean arcade = t.arcade();
        // 아케이드: 아이템 부스트만큼 최소 시간을 느슨하게 (경험치 확인용, 기록 · 랭킹에는 안 씀)
        if (arcade) tier = new TierRule(tier.id(), tier.laps(), tier.minLapFactor().multiply(ARCADE_FACTOR), tier.minSectorFactor().multiply(ARCADE_FACTOR), tier.topSpeedKmh());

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
            finish = scale(last);
        }
        // 순위는 서버가 정한 것만 남긴다: 랭크전 = 서버 AI 기록으로 계산, 그 밖(AI 레이스 · 연습)은 AI 가 브라우저에서 달려
        // 서버가 확인할 수 없으므로 클라이언트가 보낸 finishRank 는 무시하고 비워 둔다 (기록 · 랭킹은 시간으로만).
        // 랭크전: 순위는 서버 AI 기록으로 (클라이언트 순위는 무시) · RP 반영
        Ranked ranked = t.ranked() ? applyRanked(playerId, t, finish) : null;
        if (ranked != null) rank = ranked.rank();
        // AI 레이스(기록하는 판): 순위도 서버 AI 기록으로 (RP 없음) → 경험치. 브라우저가 보낸 순위는 여전히 쓰지 않음
        else if (t.aiField() != null) rank = RacingRank.rankAgainst(aiField(t).ai(), finish);
        if (t.aiField() != null) settleAgents(req.raceId(), t, aiField(t).ai(), finish);
        BigDecimal bestLap = laps.stream().min(BigDecimal::compareTo).orElse(null);
        db.sql("UPDATE racing_race_tickets SET used_at=? WHERE race_id=?").params(now.atOffset(ZoneOffset.UTC), req.raceId()).update();

        // 이 티어 · 맵 내 최고 기록 (이 판을 넣기 전 기록과 비교)
        var prev = db.sql("""
                SELECT MIN(finish_time) FILTER (WHERE laps=?), MIN(best_lap_time) FROM racing_results
                WHERE player_id=? AND tier=? AND map_id=? AND NOT dnf AND mode <> 'arcade'
                """).params(t.laps(), playerId, t.tier(), t.mapId())
                .query((rs, i) -> new BigDecimal[] { rs.getBigDecimal(1), rs.getBigDecimal(2) }).single();
        boolean newFinish = !arcade && finish != null && (prev[0] == null || finish.compareTo(prev[0]) < 0);
        boolean newLap = !arcade && !dnf && bestLap != null && (prev[1] == null || bestLap.compareTo(prev[1]) < 0);
        Records records = new Records(newFinish ? finish : prev[0], newLap ? bestLap : prev[1], newFinish, newLap);

        // 경험치 (결과 행과 같은 트랜잭션): 랭크전 = 순위 점수 (1위 10점 · 한 순위마다 1점씩, 미완주 0).
        // 혼자 하기(기본 레이스 · 아케이드) = 서버 AI 기록 순위 점수, 순위가 없는 판(AI 0 · 아케이드)은 검증된 완주 점수 · 하루 상한 (RacingXpService)
        Double seconds = finish == null ? null : finish.doubleValue();
        RacingXpService.XpChange gained = xp == null ? null : t.ranked()
                ? xp.award(playerId, rank, !dnf && rank != null, req.raceId(), seconds)
                : xp.awardSolo(playerId, rank, !dnf && finish != null, req.raceId(), seconds, now);
        ResultResponse response = new ResultResponse(req.raceId(), false, t.tier(), t.mapId(), t.laps(), dnf, rank, finish,
                dnf ? null : bestLap, laps, records, now.toString(), t.mode(),
                ranked == null ? null : ranked.change(), ranked == null ? null : ranked.standings(), gained);
        db.sql("""
                INSERT INTO racing_results(id, player_id, race_id, idempotency_key, request_hash, tier, car_id, car_key, stats,
                  map_id, laps, ai_count, dnf, finish_rank, finish_time, best_lap_time, lap_times, response_json, created_at, mode, rank_change, xp_points)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS jsonb), ?, ?, ?, ?, ?, ?, ?, CAST(? AS jsonb), CAST(? AS jsonb), ?, ?, CAST(? AS jsonb), ?)
                """).params(UUID.randomUUID(), playerId, req.raceId(), key, hash, t.tier(), t.carId(), t.carKey(), t.stats(),
                // 아케이드 판은 맵 랭킹 · 오늘의 서킷(최고 랩 기준)에 안 들어가게 최고 랩을 비워 둔다 (랩타임 목록 · 응답에는 남음)
                t.mapId(), t.laps(), t.aiCount(), dnf, rank, finish, dnf || arcade ? null : bestLap, json.writeValueAsString(laps),
                json.writeValueAsString(response), now.atOffset(ZoneOffset.UTC), t.mode(),
                ranked == null ? null : json.writeValueAsString(ranked.change()), gained == null ? null : gained.points()).update();
        if (wear != null && !dnf) wear.raceFinished(playerId, "racing:" + req.raceId());
        if (onboarding != null && !dnf) onboarding.completeAfterValidatedRace(playerId, req.raceId(), now);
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

    /** 티어 × 차 분배 하나를 저장 (있으면 바꿈). 멀티 방은 참가할 때 분배를 복사해 잠그므로 여기서 바꿔도 그 판에는 안 들어감 (5단계). */
    public CarBuild saveBuild(UUID playerId, CarBuild body) {
        List<FieldError> errors = new ArrayList<>();
        if (body == null) throw RacingLeagueException.invalid(List.of(new FieldError("body", "요청 본문이 필요합니다.")));
        if (RacingLeagueData.tier(body.tier()) == null) errors.add(new FieldError("tier", "없는 티어입니다."));
        if (body.carKey() == null || !CAR_KEY.matcher(body.carKey()).matches()) errors.add(new FieldError("carKey", "default, drawn:<id> 또는 asset:<id> 입니다."));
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

    static Map<String, Integer> canonicalStats(Map<String, Integer> stats) {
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
