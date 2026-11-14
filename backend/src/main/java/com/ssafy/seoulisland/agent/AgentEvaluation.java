package com.ssafy.seoulisland.agent;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeMap;
import java.util.UUID;
import java.util.regex.Pattern;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.mvp.ApiProblem;

import tools.jackson.databind.json.JsonMapper;

/**
 * AI 에이전트 평가기 (로드맵 1단계, 정의는 docs/designs/agent-evaluation.md).
 *
 * <ul>
 *   <li>{@code agent_action_runs}: 실행기가 행동 하나의 수명을 멱등 키로 보낸다. 상태는 앞으로만 간다.</li>
 *   <li>{@code agent_heartbeats}: 1분마다 상태 · 진행 카운터 · 실행기가 믿는 지갑/물고기 수. 서버가 원장 값과 함께 저장한다.</li>
 *   <li>{@code agent_ai_calls}: AI 호출 수 · 지연 · 실패.</li>
 * </ul>
 * 평가 결과는 같은 계산으로 스냅샷을 남겨 단계 변경 전후를 비교한다.
 */
@Service
public class AgentEvaluation {

    static final Set<String> STATUSES = Set.of("SELECTED", "STARTED", "RUNNING", "DONE", "FAILED", "CANCELLED");
    static final Set<String> TERMINAL = Set.of("DONE", "FAILED", "CANCELLED");
    static final Set<String> SOURCES = Set.of("rule", "ai", "plan", "admin", "goal", "quest", "together", "story", "social", "recovery");
    /** 고르기 전에 확인했어야 하는 조건 때문에 실패 = 잘못 고른 행동 */
    static final Set<String> PRECONDITION_FAILURES = Set.of("PRECONDITION_FAILED", "INSUFFICIENT_COIN", "CONTENT_LOCKED",
            "NOT_AVAILABLE", "INVALID_TARGET", "MISSING_ITEM");
    static final Pattern FAILURE = Pattern.compile("[A-Z][A-Z0-9_]{0,39}");
    static final Pattern DEDUPE = Pattern.compile("[A-Za-z0-9_:.\\-]{1,80}");
    static final Pattern STATE = Pattern.compile("[a-zA-Z][a-zA-Z0-9_]{0,19}");
    static final Duration STALL = Duration.ofMinutes(10);
    static final Duration HEARTBEAT_MIN_GAP = Duration.ofSeconds(20);
    static final Duration HEARTBEAT_KEEP = Duration.ofDays(14);
    /** 이동 관측 (작업지시 1번): 수단 · 단계 · 막힘 이유 */
    static final Set<String> TRAVEL_MODES = Set.of("walk", "run", "car", "subway");
    static final Pattern TRAVEL_ID = Pattern.compile("[a-z][a-z0-9_]{0,19}");
    static final double MAX_COORD = 100_000;
    static final Duration MAX_COUNTED_GAP = Duration.ofMinutes(3);
    static final int LOOP_REPEATS = 3;
    /** 멈춤이 아니라 정상적으로 가만히 있는 상태 */
    static final Set<String> RESTING = Set.of("idle", "away", "home", "free", "offline");

    private final JdbcClient db;
    private final AgentAccounts accounts;
    private final JsonMapper json;
    private final AgentLeases leases;
    private Clock clock = Clock.systemUTC();

    public AgentEvaluation(JdbcClient db, AgentAccounts accounts, JsonMapper json, AgentLeases leases) {
        this.db = db;
        this.accounts = accounts;
        this.json = json;
        this.leases = leases;
    }

    void clock(Clock clock) {
        this.clock = clock;
    }

    public record HeartbeatReport(String activity, String state, String place, Double x, Double z, Long progress,
            String waiting, Boolean forced, Long beliefCoins, Integer beliefFish,
            String travelMode, String travelPhase, String destPlace, Double destX, Double destZ, String stuckReason, Integer stuckSeconds,Long fencingToken) {
        public HeartbeatReport(String activity,String state,String place,Double x,Double z,Long progress,String waiting,Boolean forced,Long beliefCoins,Integer beliefFish,
                String travelMode,String travelPhase,String destPlace,Double destX,Double destZ,String stuckReason,Integer stuckSeconds){
            this(activity,state,place,x,z,progress,waiting,forced,beliefCoins,beliefFish,travelMode,travelPhase,destPlace,destX,destZ,stuckReason,stuckSeconds,null);
        }
        // 옛 실행기는 이동 칸(travel* · dest* · stuck*)을 보내지 않는다 → 모두 null 로 받아 그대로 저장
    }

    public record SnapshotRequest(String label, Integer hours, String reason) {
    }

    // ---------- 실행기 보고 ----------

    static int rank(String status) {
        return switch (status) {
            case "SELECTED" -> 0;
            case "STARTED" -> 1;
            case "RUNNING" -> 2;
            default -> 3;
        };
    }

    /**
     * 행동 보고 (공통 계약 docs/agents/core-contract.md "행동 상태 기계").
     * 새 필드는 모두 선택이다 (옛 실행기 호환). status 에 SUCCEEDED 를 보내려면 serverProof 와 worldProof 가 모두 있어야 하고 DONE 으로 저장된다.
     */
    public record ActionReport(UUID actionKey, String activity, String source, String status, Integer attempts,
            String failureCode, String dedupeKey, String detail, Integer coins, UUID correlationId, Long decisionId,
            Long worldStateVersion, Map<String, Object> serverProof, Map<String, Object> worldProof, UUID recoveredFrom,
            Long fencingToken) {
        public ActionReport(UUID actionKey, String activity, String source, String status, Integer attempts,
                String failureCode, String dedupeKey, String detail, Integer coins) {
            this(actionKey, activity, source, status, attempts, failureCode, dedupeKey, detail, coins, null, null, null, null, null,
                    null, null);
        }
    }

    static final int MAX_PROOF = 1000;

    static String evidenceLevel(boolean server, boolean world) {
        return server && world ? "both" : server ? "server" : world ? "world" : "none";
    }

    /** 같은 활동이 같은 실패 종류로 연달아 실패한 횟수 (이번 실패 포함). 성공 · 다른 종류 실패가 나오면 끊긴다. 취소는 건너뛴다. */
    int failureStreak(UUID playerId, String activity, String failureClass, long excludeId) {
        List<String[]> recent = db.sql("""
                SELECT status, failure_class FROM agent_action_runs
                WHERE player_id=? AND activity=? AND id<>? AND status IN ('DONE','FAILED')
                ORDER BY COALESCE(finished_at, updated_at) DESC, id DESC LIMIT 20
                """).params(playerId, activity, excludeId).query((rs, i) -> new String[] {rs.getString(1), rs.getString(2)}).list();
        int streak = 1;
        for (String[] r : recent) {
            if (!"FAILED".equals(r[0]) || !failureClass.equals(r[1])) break;
            streak++;
        }
        return streak;
    }

    /** 같은 키는 한 행. 상태는 앞으로만 가고, 끝난 행에 다시 온 보고는 replays 만 센다. */
    @Transactional
    public Map<String, Object> reportAction(UUID playerId, ActionReport req) {
        requireAgent(playerId);
        validate(req);
        if (leases != null) leases.check(playerId, req.fencingToken());
        boolean succeeded = "SUCCEEDED".equals(req.status());
        boolean hasServer = req.serverProof() != null && !req.serverProof().isEmpty();
        boolean hasWorld = req.worldProof() != null && !req.worldProof().isEmpty();
        if (succeeded && !(hasServer && hasWorld))
            throw new ApiProblem(400, "EVIDENCE_REQUIRED", "SUCCEEDED 는 서버 원장 증거와 월드 증거가 모두 있어야 합니다.");
        String status = succeeded ? "DONE" : req.status();
        String serverProof = proof(req.serverProof());
        String worldProof = proof(req.worldProof());
        Long decisionId = ownedDecision(playerId, req.decisionId());
        UUID recoveredFrom = ownedAction(playerId, req.recoveredFrom());
        int attempts = req.attempts() == null ? 1 : Math.max(1, Math.min(100, req.attempts()));
        Timestamp now = Timestamp.from(clock.instant());
        Long inserted = db.sql("""
                INSERT INTO agent_action_runs(player_id,action_key,activity,source,status,attempts,failure_code,dedupe_key,detail,coins,
                                              selected_at,started_at,finished_at,updated_at,correlation_id,decision_id,world_state_version,
                                              server_proof,world_proof,evidence_level,recovered_from,fencing_token)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,CAST(? AS jsonb),CAST(? AS jsonb),?,?,?)
                ON CONFLICT (action_key) DO NOTHING RETURNING id
                """).params(playerId, req.actionKey(), req.activity(), req.source(), status, attempts, req.failureCode(),
                req.dedupeKey(), AgentMind.clip(req.detail(), 300), req.coins(), now,
                rank(status) >= 1 ? now : null, TERMINAL.contains(status) ? now : null, now,
                req.correlationId() == null ? req.actionKey() : req.correlationId(), decisionId, req.worldStateVersion(),
                serverProof, worldProof, evidenceLevel(hasServer, hasWorld), recoveredFrom, req.fencingToken())
                .query(Long.class).optional().orElse(null);
        long id;
        if (inserted != null) {
            id = inserted;
        } else {
            Map<String, Object> row = db.sql("SELECT id, player_id, status FROM agent_action_runs WHERE action_key=? FOR UPDATE")
                    .param(req.actionKey()).query((rs, i) -> Map.<String, Object>of("id", rs.getLong(1),
                            "playerId", rs.getObject(2, UUID.class), "status", rs.getString(3))).single();
            if (!playerId.equals(row.get("playerId"))) throw new ApiProblem(409, "ACTION_KEY_CONFLICT", "다른 에이전트의 행동 키입니다.");
            String current = (String) row.get("status");
            id = (Long) row.get("id");
            boolean forward = rank(status) > rank(current) || ("RUNNING".equals(status) && "RUNNING".equals(current));
            if (TERMINAL.contains(current) || !forward) {
                // 재전송: 기존 실행을 그대로 돌려준다 (구매 · 보상 · 베팅을 다시 하지 않는다)
                db.sql("UPDATE agent_action_runs SET replays=replays+1 WHERE id=?").param(id).update();
                Map<String, Object> same = new LinkedHashMap<>();
                same.put("id", id);
                same.put("status", current);
                same.put("changed", false);
                return same;
            }
            db.sql("""
                    UPDATE agent_action_runs SET status=?, attempts=GREATEST(attempts, ?),
                      failure_code=COALESCE(?, failure_code), detail=COALESCE(?, detail), coins=COALESCE(?, coins),
                      dedupe_key=COALESCE(dedupe_key, ?),
                      started_at=COALESCE(started_at, ?), finished_at=?, updated_at=?,
                      decision_id=COALESCE(decision_id, ?), world_state_version=COALESCE(world_state_version, ?),
                      server_proof=COALESCE(CAST(? AS jsonb), server_proof), world_proof=COALESCE(CAST(? AS jsonb), world_proof),
                      recovered_from=COALESCE(recovered_from, ?), fencing_token=GREATEST(fencing_token, ?)
                    WHERE id=?
                    """).params(status, attempts, req.failureCode(), AgentMind.clip(req.detail(), 300), req.coins(), req.dedupeKey(),
                    rank(status) >= 1 ? now : null, TERMINAL.contains(status) ? now : null, now,
                    decisionId, req.worldStateVersion(), serverProof, worldProof, recoveredFrom, req.fencingToken(), id).update();
            db.sql("""
                    UPDATE agent_action_runs SET evidence_level = CASE
                      WHEN server_proof IS NOT NULL AND world_proof IS NOT NULL THEN 'both'
                      WHEN server_proof IS NOT NULL THEN 'server' WHEN world_proof IS NOT NULL THEN 'world' ELSE 'none' END
                    WHERE id=?
                    """).param(id).update();
        }
        if (decisionId != null) {
            db.sql("UPDATE agent_decisions SET action_key=? WHERE id=? AND player_id=? AND action_key IS NULL")
                    .params(req.actionKey(), decisionId, playerId).update();
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", id);
        out.put("status", status);
        out.put("changed", true);
        if ("FAILED".equals(status)) {
            AgentFailures.FailureClass cls = AgentFailures.classify(req.failureCode());
            int streak = failureStreak(playerId, req.activity(), cls.name(), id);
            AgentFailures.Recovery recovery = AgentFailures.recover(cls, streak);
            db.sql("UPDATE agent_action_runs SET failure_class=?, failure_version=?, recovery=? WHERE id=?")
                    .params(cls.name(), AgentFailures.VERSION, recovery.name(), id).update();
            out.put("failureClass", cls.name());
            out.put("failureVersion", AgentFailures.VERSION);
            out.put("recovery", recovery.name());
            out.put("streak", streak);
            out.put("attention", AgentFailures.needsAttention(streak));
        }
        return out;
    }

    private String proof(Map<String, Object> proof) {
        if (proof == null || proof.isEmpty()) return null;
        if (AgentWorldState.containsForbidden(proof)) throw new ApiProblem(400, "REASONING_NOT_STORED", "AI 추론 원문은 저장하지 않습니다.");
        String raw = json.writeValueAsString(proof);
        if (raw.length() > MAX_PROOF) throw new ApiProblem(400, "INVALID_ACTION", "증거가 너무 큽니다 (1000자 이하).");
        return raw;
    }

    /** 이 에이전트의 판단이면 그대로, 아니면 400 (다른 에이전트 판단에 행동을 붙이지 못하게) */
    private Long ownedDecision(UUID playerId, Long decisionId) {
        if (decisionId == null) return null;
        boolean mine = db.sql("SELECT count(*) FROM agent_decisions WHERE id=? AND player_id=?").params(decisionId, playerId)
                .query(Long.class).single() > 0;
        if (!mine) throw new ApiProblem(400, "INVALID_DECISION", "이 에이전트의 판단 기록이 아닙니다.");
        return decisionId;
    }

    /** 복구 연결은 이 에이전트의 끝난(실패 · 취소) 행동만. 아니면 연결하지 않는다 */
    private UUID ownedAction(UUID playerId, UUID actionKey) {
        if (actionKey == null) return null;
        long n = db.sql("SELECT count(*) FROM agent_action_runs WHERE action_key=? AND player_id=? AND status IN ('FAILED','CANCELLED')")
                .params(actionKey, playerId).query(Long.class).single();
        return n > 0 ? actionKey : null;
    }

    /** 마지막으로 남긴 장소와 다른가 (빈 값은 바뀐 것으로 보지 않는다) */
    /** 막힘이 생기거나 풀린 보고는 20초 안이어도 남긴다 (관리자 막힘 목록이 1분 늦지 않게) */
    static boolean stuckChanged(String lastStuck, String stuck) {
        return !java.util.Objects.equals(lastStuck, stuck);
    }

    static boolean validTravel(HeartbeatReport req) {
        if (req.travelMode() != null && !TRAVEL_MODES.contains(req.travelMode())) return false;
        if (req.travelPhase() != null && !TRAVEL_ID.matcher(req.travelPhase()).matches()) return false;
        if (req.stuckReason() != null && !TRAVEL_ID.matcher(req.stuckReason()).matches()) return false;
        if (req.stuckSeconds() != null && (req.stuckSeconds() < 0 || req.stuckSeconds() > 86_400)) return false;
        if ((req.destX() == null) != (req.destZ() == null)) return false;
        for (Double v : new Double[] { req.destX(), req.destZ() })
            if (v != null && (!Double.isFinite(v) || Math.abs(v) > MAX_COORD)) return false;
        return true;
    }

    static boolean placeChanged(String lastPlace, String place) {
        if (place == null || place.isBlank()) return false;
        return !AgentMind.clip(place, 80).equals(lastPlace);
    }

    static void validate(ActionReport req) {
        if (req == null || req.actionKey() == null || req.activity() == null || !AgentMind.ID.matcher(req.activity()).matches()
                || req.status() == null || !(STATUSES.contains(req.status()) || "SUCCEEDED".equals(req.status()))
                || req.source() == null || !SOURCES.contains(req.source())) {
            throw new ApiProblem(400, "INVALID_ACTION", "행동 보고 형식이 올바르지 않습니다.");
        }
        if (req.failureCode() != null && !FAILURE.matcher(req.failureCode()).matches())
            throw new ApiProblem(400, "INVALID_ACTION", "실패 코드는 대문자_밑줄 형식입니다.");
        if (req.dedupeKey() != null && !DEDUPE.matcher(req.dedupeKey()).matches())
            throw new ApiProblem(400, "INVALID_ACTION", "중복 키 형식이 올바르지 않습니다.");
        if (req.coins() != null && Math.abs((long) req.coins()) > 100_000_000L)
            throw new ApiProblem(400, "INVALID_ACTION", "냥 값이 너무 큽니다.");
        if (req.worldStateVersion() != null && req.worldStateVersion() < 0)
            throw new ApiProblem(400, "INVALID_ACTION", "세계 상태 버전이 올바르지 않습니다.");
    }

    /** 20초 안에 다시 오면 저장하지 않는다. 원장 값(지갑 · 들고 있는 물고기)을 같이 남겨 기억 오류를 잰다. */
    public Map<String, Object> heartbeat(UUID playerId, HeartbeatReport req) {
        requireAgent(playerId);
        if (req == null || req.activity() == null || !AgentMind.ID.matcher(req.activity()).matches()
                || req.state() == null || !STATE.matcher(req.state()).matches()
                || (req.waiting() != null && !AgentMind.ID.matcher(req.waiting()).matches()) || !validTravel(req)) {
            throw new ApiProblem(400, "INVALID_HEARTBEAT", "상태 보고 형식이 올바르지 않습니다.");
        }
        Instant now = clock.instant();
        // 장소가 바뀐 보고(가게 · 카지노 · 미니게임 입장/퇴장)는 20초 안이어도 남긴다: 짧은 실내 체류가 표본에서 빠지면
        // 최신 위치가 늘 world 로만 보인다 (2026-11-07 운영 결함). 같은 장소 반복은 그대로 20초 간격.
        if(req.fencingToken()!=null){
            var lease=leases.view(playerId);
            if(lease==null || !Boolean.TRUE.equals(lease.get("active")) || !java.util.Objects.equals(req.fencingToken(),lease.get("token")))
                throw new ApiProblem(409,"STALE_LEASE","다른 실행기에 인계된 상태 보고입니다.");
        }
        Map<String, Object> last = db.sql("SELECT at, place, stuck_reason, activity, state, fencing_token FROM agent_heartbeats WHERE player_id=? ORDER BY at DESC,id DESC LIMIT 1").param(playerId)
                .query((rs, i) -> {
                    Map<String, Object> m = new java.util.HashMap<>();
                    m.put("at", rs.getTimestamp(1));
                    m.put("place", rs.getString(2));
                    m.put("stuck", rs.getString(3));
                    m.put("activity",rs.getString(4));
                    m.put("state",rs.getString(5));
                    m.put("token",rs.getObject(6,Long.class));
                    return m;
                }).optional().orElse(null);
        if (last != null && last.get("at") instanceof Timestamp at && !placeChanged((String) last.get("place"), req.place())
                && !stuckChanged((String) last.get("stuck"), req.stuckReason())
                && java.util.Objects.equals(last.get("activity"),req.activity()) && java.util.Objects.equals(last.get("state"),req.state())
                && java.util.Objects.equals(last.get("token"),req.fencingToken())
                && Duration.between(at.toInstant(), now).compareTo(HEARTBEAT_MIN_GAP) < 0) {
            return Map.of("stored", false);
        }
        Long coins = db.sql("SELECT coin_balance FROM players WHERE id=?").param(playerId).query(Long.class).optional().orElse(null);
        Integer fish = db.sql("SELECT count(*)::int FROM sea_fish_catches WHERE player_id=? AND status='OWNED'").param(playerId)
                .query(Integer.class).single();
        db.sql("""
                INSERT INTO agent_heartbeats(player_id,at,activity,state,place,x,z,progress,waiting,forced,
                                             belief_coins,actual_coins,belief_fish,actual_fish,
                                             travel_mode,travel_phase,dest_place,dest_x,dest_z,stuck_reason,stuck_seconds,fencing_token)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                """).params(playerId, Timestamp.from(now), req.activity(), req.state(), AgentMind.clip(req.place(), 80),
                req.x() == null ? null : req.x().floatValue(), req.z() == null ? null : req.z().floatValue(),
                req.progress() == null ? 0L : req.progress(), req.waiting(), Boolean.TRUE.equals(req.forced()),
                req.beliefCoins(), coins, req.beliefFish(), fish,
                req.travelMode(), req.travelPhase(), AgentMind.clip(req.destPlace(), 80),
                req.destX() == null ? null : req.destX().floatValue(), req.destZ() == null ? null : req.destZ().floatValue(),
                req.stuckReason(), req.stuckReason() == null || req.stuckSeconds() == null ? 0 : req.stuckSeconds(),req.fencingToken()).update();
        db.sql("DELETE FROM agent_heartbeats WHERE player_id=? AND at < ?")
                .params(playerId, Timestamp.from(now.minus(HEARTBEAT_KEEP))).update();
        return Map.of("stored", true);
    }

    // ---------- 평가 ----------

    record Beat(Instant at, String activity, String state, Float x, Float z, long progress, String waiting, boolean forced,
            Long beliefCoins, Long actualCoins, Integer beliefFish, Integer actualFish) {
    }

    record Action(Instant at, String activity, String source, String status, int attempts, String failure, String dedupe,
            int replays, String failureClass, String evidence, Instant startedAt) {
        Action(Instant at, String activity, String source, String status, int attempts, String failure, String dedupe, int replays) {
            this(at, activity, source, status, attempts, failure, dedupe, replays, null, "none", null);
        }

        /** 옛 행(분류 열이 비어 있음)도 같은 표로 분류한다 */
        String failureKind() {
            return failureClass != null ? failureClass : AgentFailures.classify(failure).name();
        }
    }

    /** 계산식 버전. 지표 정의(docs/agents/metrics-contract.md)를 바꾸면 올린다 */
    public static final String FORMULA_VERSION = "eval-v2";
    static final Duration START_SLA = Duration.ofSeconds(30);

    public Map<String, Object> evaluate(int hours) {
        int window = Math.max(1, Math.min(24 * 30, hours));
        Instant until = clock.instant();
        Instant since = until.minus(Duration.ofHours(window));
        List<Map<String, Object>> rows = new ArrayList<>();
        for (Map<String, Object> agent : accounts.players()) {
            UUID id = (UUID) agent.get("playerId");
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("playerId", id);
            row.put("nickname", agent.get("nickname"));
            row.putAll(evaluateOne(id, since));
            rows.add(row);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("windowHours", window);
        out.put("generatedAt", until);
        out.put("formulaVersion", FORMULA_VERSION);
        out.put("failureVersion", AgentFailures.VERSION);
        out.put("agents", rows);
        out.put("totals", totals(rows));
        return out;
    }

    Map<String, Object> evaluateOne(UUID id, Instant since) {
        Timestamp from = Timestamp.from(since);
        List<Action> actions = db.sql("""
                SELECT selected_at, activity, source, status, attempts, failure_code, dedupe_key, replays, failure_class, evidence_level, started_at
                FROM agent_action_runs WHERE player_id=? AND selected_at>=? ORDER BY selected_at, id
                """).params(id, from).query((rs, i) -> new Action(rs.getTimestamp(1).toInstant(), rs.getString(2), rs.getString(3),
                rs.getString(4), rs.getInt(5), rs.getString(6), rs.getString(7), rs.getInt(8), rs.getString(9), rs.getString(10),
                rs.getTimestamp(11) == null ? null : rs.getTimestamp(11).toInstant())).list();
        List<Beat> beats = db.sql("""
                SELECT at, activity, state, x, z, progress, waiting, forced, belief_coins, actual_coins, belief_fish, actual_fish
                FROM agent_heartbeats WHERE player_id=? AND at>=? ORDER BY at, id
                """).params(id, from).query((rs, i) -> new Beat(rs.getTimestamp(1).toInstant(), rs.getString(2), rs.getString(3),
                floatOrNull(rs.getObject(4)), floatOrNull(rs.getObject(5)), rs.getLong(6), rs.getString(7), rs.getBoolean(8),
                longOrNull(rs.getObject(9)), longOrNull(rs.getObject(10)), intOrNull(rs.getObject(11)), intOrNull(rs.getObject(12))))
                .list();
        long planEntries = db.sql("SELECT count(*) FROM agent_journal WHERE player_id=? AND kind='plan' AND created_at>=?")
                .params(id, from).query(Long.class).single();
        long skippedDecisions = db.sql("""
                SELECT count(*) FROM agent_decisions WHERE player_id=? AND created_at>=? AND result LIKE '조건이 바뀌어%'
                """).params(id, from).query(Long.class).single();
        Map<String, Object> ai = db.sql("""
                SELECT count(*) AS n, count(*) FILTER (WHERE ok) AS ok_n,
                       coalesce(avg(latency_ms),0) AS avg_ms,
                       coalesce(percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms),0) AS p95_ms
                FROM agent_ai_calls WHERE player_id=? AND created_at>=?
                """).params(id, from).query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            long n = rs.getLong("n");
            m.put("calls", n);
            m.put("failureRate", n == 0 ? 0.0 : round(1.0 - (double) rs.getLong("ok_n") / n));
            m.put("avgLatencyMs", Math.round(rs.getDouble("avg_ms")));
            m.put("p95LatencyMs", Math.round(rs.getDouble("p95_ms")));
            return m;
        }).single();
        ai.put("byPurpose", db.sql("""
                SELECT purpose, count(*) AS n, count(*) FILTER (WHERE NOT ok) AS failed FROM agent_ai_calls
                WHERE player_id=? AND created_at>=? GROUP BY purpose ORDER BY purpose
                """).params(id, from).query((rs, i) -> Map.<String, Object>of("purpose", rs.getString(1), "calls", rs.getLong(2),
                "failed", rs.getLong(3))).list());

        Map<String, Object> out = new LinkedHashMap<>(actionMetrics(actions));
        out.put("startLag", startLag(actions, clock.instant()));
        List<Map<String, Object>> stalls = stalls(beats);
        out.put("stalls", stalls);
        out.put("loops", loops(actions));
        out.put("autonomousMinutes", autonomousMinutes(beats, stalls));
        out.put("memory", memoryErrors(beats));
        Map<String, Object> plan = new LinkedHashMap<>();
        plan.put("changes", planEntries + skippedDecisions
                + actions.stream().filter(a -> "CANCELLED".equals(a.status()) && "REPLANNED".equals(a.failure())).count());
        plan.put("successRate", successRate(actions.stream().filter(a -> Set.of("plan", "ai", "rule").contains(a.source())).toList()));
        out.put("plan", plan);
        out.put("ai", ai);
        return out;
    }

    private static Float floatOrNull(Object o) {
        return o instanceof Number n ? n.floatValue() : null;
    }

    private static Long longOrNull(Object o) {
        return o instanceof Number n ? n.longValue() : null;
    }

    private static Integer intOrNull(Object o) {
        return o instanceof Number n ? n.intValue() : null;
    }

    static Map<String, Object> actionMetrics(List<Action> actions) {
        Map<String, Object> m = new LinkedHashMap<>();
        long selected = actions.size();
        long done = actions.stream().filter(a -> "DONE".equals(a.status())).count();
        long failed = actions.stream().filter(a -> "FAILED".equals(a.status())).count();
        long cancelled = actions.stream().filter(a -> "CANCELLED".equals(a.status())).count();
        long wrong = actions.stream().filter(a -> "FAILED".equals(a.status()) && a.failure() != null
                && PRECONDITION_FAILURES.contains(a.failure())).count();
        long retries = actions.stream().mapToLong(a -> Math.max(0, a.attempts() - 1)).sum();
        long replays = actions.stream().mapToLong(Action::replays).sum();
        Map<String, Long> doneByKey = new TreeMap<>();
        actions.stream().filter(a -> a.dedupe() != null && "DONE".equals(a.status()))
                .forEach(a -> doneByKey.merge(a.dedupe(), 1L, Long::sum));
        long dedupeDone = doneByKey.values().stream().mapToLong(Long::longValue).sum();
        List<Map<String, Object>> duplicates = doneByKey.entrySet().stream().filter(e -> e.getValue() > 1)
                .map(e -> Map.<String, Object>of("key", e.getKey(), "times", e.getValue())).toList();
        long extra = duplicates.stream().mapToLong(d -> (Long) d.get("times") - 1).sum();
        Map<String, Object> counts = new LinkedHashMap<>();
        counts.put("selected", selected);
        counts.put("done", done);
        counts.put("failed", failed);
        counts.put("cancelled", cancelled);
        counts.put("retries", retries);
        counts.put("replayedReports", replays);
        // 성공 증거: 서버 원장 증거와 월드 증거가 모두 있는 끝만 "확인된 성공"
        counts.put("verifiedDone", actions.stream().filter(a -> "DONE".equals(a.status()) && "both".equals(a.evidence())).count());
        counts.put("unverifiedDone", actions.stream().filter(a -> "DONE".equals(a.status()) && !"both".equals(a.evidence())).count());
        m.put("actions", counts);
        Map<String, Long> classes = new TreeMap<>();
        actions.stream().filter(a -> "FAILED".equals(a.status())).forEach(a -> classes.merge(a.failureKind(), 1L, Long::sum));
        m.put("failureClasses", classes);
        Map<String, Long> cancels = new TreeMap<>();
        actions.stream().filter(a -> "CANCELLED".equals(a.status()))
                .forEach(a -> cancels.merge(a.failure() == null ? "CANCELLED" : a.failure(), 1L, Long::sum));
        m.put("cancelReasons", cancels);
        m.put("repeatedFailures", repeatedFailures(actions));
        m.put("goalSuccessRate", successRate(actions.stream().filter(a -> "goal".equals(a.source())).toList()));
        m.put("wrongChoiceRate", selected == 0 ? 0.0 : round((double) wrong / selected));
        m.put("duplicateRate", dedupeDone == 0 ? 0.0 : round((double) extra / dedupeDone));
        m.put("duplicates", duplicates);
        Map<String, Map<String, Object>> content = new TreeMap<>();
        for (Action a : actions) {
            Map<String, Object> c = content.computeIfAbsent(a.activity(), k -> {
                Map<String, Object> x = new LinkedHashMap<>();
                x.put("activity", k);
                x.put("attempts", 0L);
                x.put("done", 0L);
                x.put("failed", 0L);
                x.put("cancelled", 0L);
                return x;
            });
            c.merge("attempts", 1L, (x, y) -> (Long) x + (Long) y);
            switch (a.status()) {
                case "DONE" -> c.merge("done", 1L, (x, y) -> (Long) x + (Long) y);
                case "FAILED" -> c.merge("failed", 1L, (x, y) -> (Long) x + (Long) y);
                case "CANCELLED" -> c.merge("cancelled", 1L, (x, y) -> (Long) x + (Long) y);
                default -> { }
            }
        }
        content.values().forEach(c -> {
            long d = (Long) c.get("done"), f = (Long) c.get("failed");
            c.put("successRate", d + f == 0 ? null : round((double) d / (d + f)));
        });
        m.put("content", new ArrayList<>(content.values()));
        return m;
    }

    /**
     * 선택 후 30초 안에 시작하지 않은 비율. 분모: 고른 지 30초가 지난 행동 (아직 30초 안 된 것은 판단 보류라 뺀다).
     * 시작 기록 없이 끝난 행동(시작 전 실패 · 취소)은 "시작 안 됨" 으로 센다.
     */
    static Map<String, Object> startLag(List<Action> actions, Instant now) {
        long eligible = 0, late = 0;
        for (Action a : actions) {
            if (Duration.between(a.at(), now).compareTo(START_SLA) < 0) continue;
            eligible++;
            if (a.startedAt() == null || Duration.between(a.at(), a.startedAt()).compareTo(START_SLA) > 0) late++;
        }
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("eligible", eligible);
        m.put("notStartedWithin30s", late);
        m.put("rate", eligible == 0 ? 0.0 : round((double) late / eligible));
        return m;
    }

    /** 같은 활동이 같은 실패 종류로 3번 이상 연달아 실패한 활동 (실패 사이 취소는 건너뜀) */
    static List<Map<String, Object>> repeatedFailures(List<Action> actions) {
        Map<String, int[]> streak = new LinkedHashMap<>();
        Map<String, String> cls = new LinkedHashMap<>();
        Map<String, Integer> worst = new TreeMap<>();
        Map<String, String> worstCls = new LinkedHashMap<>();
        for (Action a : actions) {
            if ("DONE".equals(a.status())) {
                streak.remove(a.activity());
            } else if ("FAILED".equals(a.status())) {
                String k = a.failureKind();
                int[] s = streak.computeIfAbsent(a.activity(), x -> new int[1]);
                if (!k.equals(cls.get(a.activity()))) s[0] = 0;
                cls.put(a.activity(), k);
                s[0]++;
                if (s[0] >= AgentFailures.REPLAN_STREAK && s[0] > worst.getOrDefault(a.activity(), 0)) {
                    worst.put(a.activity(), s[0]);
                    worstCls.put(a.activity(), k);
                }
            }
        }
        List<Map<String, Object>> out = new ArrayList<>();
        worst.forEach((activity, n) -> {
            Map<String, Object> r = new LinkedHashMap<>();
            r.put("activity", activity);
            r.put("failureClass", worstCls.get(activity));
            r.put("times", n);
            r.put("attention", AgentFailures.needsAttention(n));
            out.add(r);
        });
        return out;
    }

    static Double successRate(List<Action> actions) {
        long done = actions.stream().filter(a -> "DONE".equals(a.status())).count();
        long failed = actions.stream().filter(a -> "FAILED".equals(a.status())).count();
        return done + failed == 0 ? null : round((double) done / (done + failed));
    }

    /**
     * 멈춤: 쉬는 상태가 아니고 기다리는 이유도 없는데 진행 카운터와 위치(1m)가 10분 이상 그대로.
     * 하트비트 사이가 3분 넘게 비면 끊긴 것으로 보고 구간을 나눈다.
     */
    static List<Map<String, Object>> stalls(List<Beat> beats) {
        List<Map<String, Object>> out = new ArrayList<>();
        Beat start = null, prev = null;
        for (Beat b : beats) {
            boolean candidate = !RESTING.contains(b.state()) && b.waiting() == null;
            boolean same = start != null && prev != null && candidate && b.progress() == start.progress()
                    && near(b, start) && Duration.between(prev.at(), b.at()).compareTo(MAX_COUNTED_GAP) <= 0;
            if (!same) {
                close(out, start, prev);
                start = candidate ? b : null;
            }
            prev = b;
        }
        close(out, start, prev);
        return out;
    }

    private static void close(List<Map<String, Object>> out, Beat start, Beat end) {
        if (start == null || end == null) return;
        Duration d = Duration.between(start.at(), end.at());
        if (d.compareTo(STALL) >= 0) {
            Map<String, Object> s = new LinkedHashMap<>();
            s.put("from", start.at());
            s.put("to", end.at());
            s.put("minutes", d.toMinutes());
            s.put("activity", start.activity());
            s.put("state", start.state());
            out.add(s);
        }
    }

    private static boolean near(Beat a, Beat b) {
        if (a.x() == null || a.z() == null || b.x() == null || b.z() == null) return true;
        return Math.hypot(a.x() - b.x(), a.z() - b.z()) <= 1.0;
    }

    /** 무한 반복: 같은 활동이 같은 이유로 연달아 3번 이상 실패 */
    static List<Map<String, Object>> loops(List<Action> actions) {
        List<Map<String, Object>> out = new ArrayList<>();
        int run = 0;
        Action first = null;
        for (int i = 0; i <= actions.size(); i++) {
            Action a = i < actions.size() ? actions.get(i) : null;
            boolean continues = a != null && first != null && "FAILED".equals(a.status())
                    && a.activity().equals(first.activity()) && Objects.equals(a.failure(), first.failure());
            if (continues) {
                run++;
                continue;
            }
            if (first != null && run >= LOOP_REPEATS) {
                Map<String, Object> l = new LinkedHashMap<>();
                l.put("activity", first.activity());
                l.put("failure", String.valueOf(first.failure()));
                l.put("times", run);
                l.put("from", first.at());
                out.add(l);
            }
            if (a != null && "FAILED".equals(a.status())) {
                first = a;
                run = 1;
            } else {
                first = null;
                run = 0;
            }
        }
        return out;
    }

    /** 사람 개입 없이 정상 활동한 분: 관리자 지시 중이 아니고 멈춤 구간 밖인 하트비트 사이 시간 (사이가 3분 넘으면 끊김) */
    static long autonomousMinutes(List<Beat> beats, List<Map<String, Object>> stalls) {
        long seconds = 0;
        for (int i = 1; i < beats.size(); i++) {
            Beat a = beats.get(i - 1), b = beats.get(i);
            Duration gap = Duration.between(a.at(), b.at());
            if (gap.compareTo(MAX_COUNTED_GAP) > 0 || a.forced() || "offline".equals(a.state())) continue;
            boolean stalled = stalls.stream().anyMatch(s -> !a.at().isBefore((Instant) s.get("from")) && a.at().isBefore((Instant) s.get("to")));
            if (!stalled) seconds += gap.toSeconds();
        }
        return seconds / 60;
    }

    /** 기억 사실 오류: 실행기가 믿는 지갑 · 물고기 수가 원장과 다른 비율 */
    static Map<String, Object> memoryErrors(List<Beat> beats) {
        long checks = 0, wrong = 0;
        for (Beat b : beats) {
            if (b.beliefCoins() != null && b.actualCoins() != null) {
                checks++;
                if (!b.beliefCoins().equals(b.actualCoins())) wrong++;
            }
            if (b.beliefFish() != null && b.actualFish() != null) {
                checks++;
                if (!b.beliefFish().equals(b.actualFish())) wrong++;
            }
        }
        return Map.of("checks", checks, "wrong", wrong, "errorRate", checks == 0 ? 0.0 : round((double) wrong / checks));
    }

    @SuppressWarnings("unchecked")
    static Map<String, Object> totals(List<Map<String, Object>> rows) {
        long selected = 0, done = 0, failed = 0, stalls = 0, loops = 0, autonomous = 0, verified = 0, cancelled = 0;
        long repeatAgents = 0, attention = 0;
        Map<String, Long> classes = new TreeMap<>();
        for (Map<String, Object> r : rows) {
            Map<String, Object> a = (Map<String, Object>) r.get("actions");
            selected += (Long) a.get("selected");
            done += (Long) a.get("done");
            failed += (Long) a.get("failed");
            cancelled += a.get("cancelled") instanceof Long c ? c : 0;
            verified += a.get("verifiedDone") instanceof Long v ? v : 0;
            if (r.get("failureClasses") instanceof Map<?, ?> fc) fc.forEach((k, v) -> classes.merge(String.valueOf(k), ((Number) v).longValue(), Long::sum));
            if (r.get("repeatedFailures") instanceof List<?> rf && !rf.isEmpty()) {
                repeatAgents++;
                if (rf.stream().anyMatch(x -> x instanceof Map<?, ?> mm && Boolean.TRUE.equals(mm.get("attention")))) attention++;
            }
            stalls += ((List<?>) r.get("stalls")).size();
            loops += ((List<?>) r.get("loops")).size();
            autonomous += (Long) r.get("autonomousMinutes");
        }
        Map<String, Object> t = new LinkedHashMap<>();
        t.put("agents", rows.size());
        t.put("selected", selected);
        t.put("done", done);
        t.put("failed", failed);
        t.put("cancelled", cancelled);
        t.put("verifiedDone", verified);
        t.put("successRate", done + failed == 0 ? null : round((double) done / (done + failed)));
        t.put("verifiedSuccessRate", done + failed == 0 ? null : round((double) verified / (done + failed)));
        t.put("failureClasses", classes);
        t.put("agentsWithRepeatedFailures", repeatAgents);
        t.put("agentsNeedingAttention", attention);
        t.put("stalls", stalls);
        t.put("loops", loops);
        t.put("autonomousMinutes", autonomous);
        return t;
    }

    static double round(double v) {
        return Math.round(v * 1000.0) / 1000.0;
    }

    // ---------- 스냅샷 (변경 전후 비교) ----------

    public Map<String, Object> snapshot(UUID adminPlayerId, SnapshotRequest req) {
        String label = req == null || req.label() == null ? "" : req.label().strip();
        if (label.isEmpty() || label.length() > 80) throw new ApiProblem(400, "INVALID_LABEL", "이름은 1~80자입니다.");
        int hours = req.hours() == null ? 24 : req.hours();
        Map<String, Object> report = evaluate(hours);
        long id = db.sql("INSERT INTO agent_eval_snapshots(label,window_hours,report,created_by) VALUES (?,?,CAST(? AS jsonb),?) RETURNING id")
                .params(label, report.get("windowHours"), json.writeValueAsString(report), adminPlayerId).query(Long.class).single();
        return Map.of("id", id, "label", label, "windowHours", report.get("windowHours"));
    }

    public Map<String, Object> snapshots(int limit) {
        int n = Math.max(1, Math.min(100, limit));
        return Map.of("snapshots", db.sql("""
                SELECT id,label,window_hours,created_at,(report->'totals')::text AS totals FROM agent_eval_snapshots
                ORDER BY created_at DESC, id DESC LIMIT ?
                """).param(n).query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", rs.getLong("id"));
            m.put("label", rs.getString("label"));
            m.put("windowHours", rs.getInt("window_hours"));
            m.put("at", rs.getTimestamp("created_at").toInstant());
            m.put("totals", json.readTree(rs.getString("totals")));
            return m;
        }).list());
    }

    /** 두 스냅샷의 합계와 에이전트별 핵심 지표 차이 (to - from) */
    @SuppressWarnings("unchecked")
    public Map<String, Object> compare(long fromId, long toId) {
        Map<String, Object> from = load(fromId), to = load(toId);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("from", Map.of("id", fromId, "label", from.get("_label")));
        out.put("to", Map.of("id", toId, "label", to.get("_label")));
        out.put("totals", diff((Map<String, Object>) from.get("totals"), (Map<String, Object>) to.get("totals")));
        List<Map<String, Object>> agents = new ArrayList<>();
        Map<String, Map<String, Object>> before = new LinkedHashMap<>();
        for (Object o : (List<Object>) from.getOrDefault("agents", List.of())) {
            Map<String, Object> a = (Map<String, Object>) o;
            before.put(String.valueOf(a.get("playerId")), a);
        }
        for (Object o : (List<Object>) to.getOrDefault("agents", List.of())) {
            Map<String, Object> a = (Map<String, Object>) o;
            Map<String, Object> b = before.getOrDefault(String.valueOf(a.get("playerId")), Map.of());
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("playerId", a.get("playerId"));
            row.put("nickname", a.get("nickname"));
            row.put("delta", diff(flat(b), flat(a)));
            agents.add(row);
        }
        out.put("agents", agents);
        return out;
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> load(long id) {
        return db.sql("SELECT label, report::text FROM agent_eval_snapshots WHERE id=?").param(id).query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>(json.readValue(rs.getString(2), Map.class));
            m.put("_label", rs.getString(1));
            return m;
        }).optional().orElseThrow(() -> new ApiProblem(404, "NOT_FOUND", "평가 스냅샷이 없습니다."));
    }

    static Map<String, Object> flat(Map<String, Object> agent) {
        Map<String, Object> m = new LinkedHashMap<>();
        if (agent.isEmpty()) return m;
        m.put("goalSuccessRate", agent.get("goalSuccessRate"));
        m.put("wrongChoiceRate", agent.get("wrongChoiceRate"));
        m.put("duplicateRate", agent.get("duplicateRate"));
        m.put("autonomousMinutes", agent.get("autonomousMinutes"));
        m.put("stalls", agent.get("stalls") instanceof List<?> l ? l.size() : null);
        m.put("loops", agent.get("loops") instanceof List<?> l ? l.size() : null);
        if (agent.get("memory") instanceof Map<?, ?> mem) m.put("memoryErrorRate", mem.get("errorRate"));
        if (agent.get("ai") instanceof Map<?, ?> ai) m.put("aiFailureRate", ai.get("failureRate"));
        if (agent.get("actions") instanceof Map<?, ?> a) {
            m.put("done", a.get("done"));
            m.put("failed", a.get("failed"));
            m.put("retries", a.get("retries"));
        }
        return m;
    }

    static Map<String, Object> diff(Map<String, Object> before, Map<String, Object> after) {
        Map<String, Object> out = new LinkedHashMap<>();
        if (after == null) return out;
        for (var e : after.entrySet()) {
            Object b = before == null ? null : before.get(e.getKey());
            if (e.getValue() instanceof Number n) {
                out.put(e.getKey(), b instanceof Number p ? round(n.doubleValue() - p.doubleValue()) : null);
            }
        }
        return out;
    }

    private void requireAgent(UUID playerId) {
        if (!accounts.isAgent(playerId)) throw new ApiProblem(403, "NOT_AN_AGENT", "에이전트 계정만 쓸 수 있습니다.");
    }
}
