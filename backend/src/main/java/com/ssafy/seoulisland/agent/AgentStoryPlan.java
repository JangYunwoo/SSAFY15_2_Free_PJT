package com.ssafy.seoulisland.agent;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.BiFunction;
import java.util.regex.Pattern;

import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.story.MainStoryCampaign;

import tools.jackson.databind.json.JsonMapper;

/**
 * 에이전트 메인스토리 실행 계약 (로드맵 7단계, docs/designs/agent-story.md).
 *
 * <p>2026-11-06 부터 {@code main_story_progress} 단계는 더 넘어가지 않는다. 에이전트 진행은 {@link MainStoryCampaign} 의
 * 막 · 단계를 기준으로 하고, 단계마다 이미 있는 서버 원장 증거로만 완료를 판정한다. 실행기는 완료를 신고할 수 없다
 * (자기 신고 API 없음). 행동 결과가 원장에 남으면 다음 조회에서 자동으로 다음 목표가 나온다.
 *
 * <p>실행기가 할 수 없는 단계(직접 그린 차 · 레이싱 물리 · 배틀로얄 등)는 {@code passedObjectives} 로 건너뛰고(완료 기록 없음),
 * 그 뒤의 할 수 있는 목표를 계속 내준다. 섬 콘텐츠는 스토리로 잠기지 않는다 (MainStoryService.ALL_CONTENT).
 */
@Service
public class AgentStoryPlan {

    /** 목표 종류 → 실행기가 쓸 수 있는 행동 허용 목록 */
    static final Map<String, List<String>> ACTIONS = Map.ofEntries(
            Map.entry("VISIT_PLACE", List.of("TRAVEL", "DISCOVER")),
            Map.entry("NPC_CHAT", List.of("TRAVEL", "NPC_MODE", "NPC_HOLD", "NPC_CHAT", "NPC_ACT")),
            Map.entry("NPC_REQUEST", List.of("TRAVEL", "NPC_CHAT", "NPC_REQUEST", "NPC_PLAY")),
            Map.entry("MINIGAME", List.of("TRAVEL", "GAME")),
            Map.entry("EARN_INCOME", List.of("QUEST", "FISHING", "FARMING", "MINIGAME", "SELL")),
            Map.entry("DRIVING_LICENSE", List.of("TRAVEL", "DRIVE", "LICENSE_TEST")),
            Map.entry("BUY_HOME", List.of("LOAN", "BUY_HOME")),
            Map.entry("REPAY_LOAN", List.of("REPAY")),
            Map.entry("DECORATE_HOME", List.of("BUY_FURNITURE", "PLACE_FURNITURE")),
            Map.entry("BUSINESS", List.of("BUSINESS_REGISTER", "BUSINESS_SETTLE")),
            Map.entry("ACTIVE_DAYS", List.of("PLAY")),
            Map.entry("CREATE_VEHICLE", List.of()),
            Map.entry("RACE", List.of()),
            Map.entry("BATTLE_ROYALE", List.of()),
            Map.entry("PASSPORT", List.of()),
            Map.entry("MASTERY", List.of()),
            Map.entry("RETURN_HOME", List.of()),
            Map.entry("PREMIUM_HOME", List.of()),
            Map.entry("FINALE", List.of()),
            Map.entry("CLIENT_ONLY", List.of()));

    /** 실행기가 지금 할 수 없는 종류 (막힘으로 보이고 뒤 목표를 계속한다) */
    // BATTLE_ROYALE: 배틀 상주(작업지시 3번)로 에이전트가 실제 정상 경기를 하므로 지원 (사람이 와야 판이 열려 느리게 쌓인다)
    static final Set<String> UNSUPPORTED = Set.of("PREMIUM_HOME", "CREATE_VEHICLE", "RACE", "PASSPORT", "MASTERY", "RETURN_HOME", "FINALE");
    static final Set<String> INCOME_REASONS = Set.of("QUEST_REWARD", "GAME_REWARD", "FISH_SALE", "FARM_CROP_SELL", "MARKET_SELL", "PROPERTY_INCOME");
    static final Pattern CODE = Pattern.compile("[A-Z][A-Z0-9_]{0,59}");
    static final Pattern TYPE = Pattern.compile("[a-z][a-z0-9_.]{0,39}");
    static final Set<String> EXEC_STATUS = Set.of("IDLE", "PLANNED", "RUNNING", "WAITING", "BLOCKED");

    record Objective(String act, String code, String title, String kind, String npcCode, String place, String game,
            BiFunction<JdbcClient, UUID, Boolean> evidence, String evidenceLabel) {
    }

    private static Objective o(String act, String code, String title, String kind, String npc, String place, String game, String label,
            BiFunction<JdbcClient, UUID, Boolean> evidence) {
        return new Objective(act, code, title, kind, npc, place, game, evidence, label);
    }

    private static boolean exists(JdbcClient db, String sql, Object... params) {
        return db.sql("SELECT EXISTS(" + sql + ")").params(params).query(Boolean.class).single();
    }

    private static long count(JdbcClient db, String sql, Object... params) {
        return db.sql(sql).params(params).query(Long.class).single();
    }

    private static boolean step(JdbcClient db, UUID p, String code) {
        return exists(db, "SELECT 1 FROM main_story_step_completions WHERE player_id=? AND step_code=?", p, code);
    }

    private static boolean visited(JdbcClient db, UUID p, String place) {
        return exists(db, "SELECT 1 FROM player_place_discoveries WHERE player_id=? AND place_code=?", p, place);
    }

    private static boolean met(JdbcClient db, UUID p, String npc) {
        return npc == null
                ? exists(db, "SELECT 1 FROM npc_bonds WHERE player_id=? AND met_count > 0", p)
                : exists(db, "SELECT 1 FROM npc_bonds WHERE player_id=? AND npc_code=? AND met_count > 0", p, npc);
    }

    private static boolean coinReason(JdbcClient db, UUID p, String reason) {
        return exists(db, "SELECT 1 FROM coin_transactions WHERE player_id=? AND reason_type=?", p, reason);
    }

    /** MainStoryCampaign 단계 순서 그대로, 단계마다 목표 종류 · 장소 · 주민 · 원장 증거 */
    static final List<Objective> OBJECTIVES = List.of(
            o("PROLOGUE", "MEET_KIMSSAFY", "김싸피와 고정 대사로 재회", "CLIENT_ONLY", null, null, null, "main_story_step_completions",
                    (db, p) -> step(db, p, "MEET_KIMSSAFY")),
            o("PROLOGUE", "TOUR_GWANGHWAMUN", "경복궁 한 바퀴 걷기", "VISIT_PLACE", null, "gyeongbok", null, "player_place_discoveries:gyeongbok",
                    (db, p) -> step(db, p, "TOUR_GWANGHWAMUN") || visited(db, p, "gyeongbok")),
            o("PROLOGUE", "OPEN_MAP", "큰 지도 열기", "CLIENT_ONLY", null, null, null, "client_ui_event",
                    (db, p) -> step(db, p, "OPEN_MAP")),
            o("PROLOGUE", "WALK_TO_HONGDAE", "걸어서 홍대 가기", "VISIT_PLACE", null, "hongdaepark", null, "player_place_discoveries:hongdaepark",
                    (db, p) -> step(db, p, "WALK_TO_HONGDAE") || visited(db, p, "hongdaepark")),
            o("PROLOGUE", "TALK_TO_LOCAL", "첫 주민과 대화", "NPC_CHAT", null, null, null, "npc_bonds:met",
                    (db, p) -> step(db, p, "TALK_TO_LOCAL") || met(db, p, null)),
            o("ACT1", "GET_DRIVING_LICENSE", "운전면허 시험 합격", "DRIVING_LICENSE", null, "license", null, "driving_license_tests:PASSED",
                    (db, p) -> exists(db, "SELECT 1 FROM driving_license_tests WHERE player_id=? AND status='PASSED'", p)),
            o("ACT1", "CREATE_STARTER_VEHICLE", "정면 · 측면으로 첫 자동차 제작", "CREATE_VEHICLE", null, null, null, "drawn_vehicles",
                    (db, p) -> exists(db, "SELECT 1 FROM drawn_vehicles WHERE owner_player_id=? AND side_source_file_id IS NOT NULL", p)),
            o("ACT1", "COMPLETE_FIRST_RACE", "일반전 한 판 완주", "RACE", null, null, null, "racing_results:NOT_DNF",
                    (db, p) -> exists(db, "SELECT 1 FROM racing_results WHERE player_id=? AND NOT dnf", p)),
            o("ACT2", "RIDE_TO_BORI", "보리에게 가기", "NPC_CHAT", "bori", "noryangjin", null, "npc_bonds:bori",
                    (db, p) -> step(db, p, "RIDE_TO_BORI") || met(db, p, "bori")),
            o("ACT2", "TRY_DELIVERY", "의뢰 급여 받기", "EARN_INCOME", null, null, null, "coin_transactions:QUEST_REWARD",
                    (db, p) -> coinReason(db, p, "QUEST_REWARD")),
            o("ACT2", "TRY_MINIGAME", "미니게임 보상", "MINIGAME", null, null, null, "coin_transactions:GAME_REWARD+minigame_runs",
                    (db, p) -> coinReason(db, p, "GAME_REWARD")
                            && exists(db, "SELECT 1 FROM minigame_runs WHERE player_id=? AND status='ACCEPTED'", p)),
            o("ACT2", "EARN_ACT1_INCOME", "수입 원장 2종", "EARN_INCOME", null, null, null, "coin_transactions:IncomeSource",
                    (db, p) -> count(db, "SELECT count(DISTINCT reason_type) FROM coin_transactions WHERE player_id=? AND amount > 0 AND reason_type = ANY(?)",
                            p, INCOME_REASONS.toArray(String[]::new)) >= 2),
            o("ACT2", "CONSULT_REALTOR", "부동산 상담 (몽실)", "NPC_CHAT", "mongsil", null, null, "npc_bonds:mongsil",
                    (db, p) -> step(db, p, "CONSULT_REALTOR") || met(db, p, "mongsil")),
            o("ACT2", "BUY_FIRST_HOME", "대출 끼고 첫 집 구매", "BUY_HOME", null, null, null, "coin_transactions:PROPERTY_BUY",
                    (db, p) -> coinReason(db, p, "PROPERTY_BUY")),
            o("ACT2", "REPAY_STORY_LOAN", "대출 한 번 상환", "REPAY_LOAN", null, null, null, "coin_transactions:LOAN_REPAY",
                    (db, p) -> coinReason(db, p, "LOAN_REPAY")),
            o("ACT2", "DECORATE_FIRST_HOME", "집 꾸미기 아이템 하나", "DECORATE_HOME", null, null, null, "player_customization.house",
                    (db, p) -> exists(db, "SELECT 1 FROM player_customization WHERE player_id=? AND jsonb_typeof(house)='array' AND jsonb_array_length(house) > 0", p)),
            o("ACT3", "FULFILL_NPC_COMMISSION", "주민 부탁 끝내기", "NPC_REQUEST", null, null, null, "npc_requests:done",
                    (db, p) -> exists(db, "SELECT 1 FROM npc_requests WHERE player_id=? AND state='done'", p)),
            o("ACT3", "CLUE_JAMSIL", "석촌호수 러버덕 구경", "VISIT_PLACE", null, "seokchon", null, "player_place_discoveries:seokchon",
                    (db, p) -> step(db, p, "CLUE_JAMSIL") || visited(db, p, "seokchon")),
            o("ACT3", "PLAY_HOMERUN_DERBY", "잠실야구장 홈런 더비", "MINIGAME", null, "ballpark", "homerun", "minigame_runs:homerun",
                    (db, p) -> exists(db, "SELECT 1 FROM minigame_runs WHERE player_id=? AND game_id='homerun' AND status='ACCEPTED'", p)),
            o("ACT3", "RETURN_HOME", "내 집으로 돌아가기", "RETURN_HOME", null, "myhome", null, "player_space_presence:own_home",
                    (db, p) -> step(db, p, "RETURN_HOME")),
            o("ACT3", "CONTENT_PASSPORT", "콘텐츠 스탬프 완성", "PASSPORT", null, null, null, "player_passport_entries",
                    (db, p) -> count(db, "SELECT count(*) FROM content_passport_items i WHERE i.required AND NOT EXISTS("
                            + "SELECT 1 FROM player_passport_entries e WHERE e.player_id=? AND e.item_code=i.code)", p) == 0),
            o("ACT4", "REGISTER_BUSINESS", "업종 선택과 사업자 등록", "BUSINESS", null, null, null, "business_profiles",
                    (db, p) -> exists(db, "SELECT 1 FROM business_profiles WHERE player_id=?", p)),
            o("ACT4", "WEEKLY_SETTLEMENTS", "주간 정산 3회 · 흑자 2회", "BUSINESS", null, null, null, "business_settlements",
                    (db, p) -> count(db, "SELECT count(*) FROM business_settlements WHERE player_id=?", p) >= 3
                            && count(db, "SELECT count(*) FROM business_settlements WHERE player_id=? AND net_profit > 0", p) >= 2),
            o("ACT5", "PREMIUM_APARTMENT", "프리미엄 아파트 보유", "PREMIUM_HOME", null, null, null, "property_parcels:PENTHOUSE",
                    (db, p) -> exists(db, "SELECT 1 FROM owned_assets a JOIN property_instances pi ON pi.owned_asset_id=a.id "
                            + "WHERE a.owner_player_id=? AND a.lifecycle_status='ACTIVE' AND pi.property_type IN ('DELUXE','PENTHOUSE')", p)),
            o("ACT5", "RACING_MASTERY", "레이싱 숙련", "MASTERY", null, null, null, "player_game_xp:kart",
                    (db, p) -> exists(db, "SELECT 1 FROM player_game_xp WHERE player_id=? AND game_id='kart' AND xp >= 15000", p)),
            o("ACT5", "GAME_MASTERY", "모든 게임 숙련", "MASTERY", null, null, null, "player_game_xp", (db, p) -> false),
            o("ACT5", "BATTLE_ROYALE", "배틀로얄 정상 경기 5회", "BATTLE_ROYALE", null, null, null, "battle_results",
                    (db, p) -> count(db, "SELECT count(*) FROM battle_results WHERE player_id=?", p) >= 5),
            o("ACT5", "ACTIVE_DAYS", "서로 다른 활동일 14일", "ACTIVE_DAYS", null, null, null, "player_activity_days",
                    (db, p) -> count(db, "SELECT count(*) FROM player_activity_days WHERE player_id=?", p) >= 14),
            o("FINALE", "CONFIRM_COMPLETION", "본편 완료 확정", "FINALE", null, null, null, "main_story_finale",
                    (db, p) -> exists(db, "SELECT 1 FROM main_story_finale WHERE player_id=?", p)));

    private final JdbcClient db;
    private final AgentAccounts accounts;
    private final JsonMapper json;
    private Clock clock = Clock.systemUTC();

    public AgentStoryPlan(JdbcClient db, AgentAccounts accounts, JsonMapper json) {
        this.db = db;
        this.accounts = accounts;
        this.json = json;
    }

    void clock(Clock clock) {
        this.clock = clock;
    }

    public record ExecutionRequest(String act, String objectiveCode, String taskKind, String status, Integer attempts,
            String blockerCode, Map<String, Object> blockerDetail, String nextRetryAt) {
    }

    public record StoryEvent(UUID correlationId, String act, String objectiveCode, String eventType, String npcCode, String result,
            Map<String, Object> detail) {
    }

    public record StoryEvents(List<StoryEvent> events) {
    }

    public record ControlRequest(String command, String reason) {
    }

    // ---------- 계획 ----------

    /** 증거 하나 판정. 표가 없거나 읽기 실패면 null (모름) */
    private Boolean evidence(Objective o, UUID playerId) {
        try {
            return o.evidence().apply(db, playerId);
        } catch (RuntimeException e) {
            return null;
        }
    }

    public Map<String, Object> plan(UUID playerId) {
        requireAgent(playerId);
        return build(playerId);
    }

    Map<String, Object> build(UUID playerId) {
        List<String> completed = new ArrayList<>(), skipped = new ArrayList<>();
        List<Map<String, Object>> blockers = new ArrayList<>(), open = new ArrayList<>(), passed = new ArrayList<>();
        Map<String, Object> exec = execution(playerId);
        String act = null;
        for (Objective o : OBJECTIVES) {
            Boolean done = evidence(o, playerId);
            if (Boolean.TRUE.equals(done)) {
                completed.add(o.code());
                continue;
            }
            if ("CLIENT_ONLY".equals(o.kind())) { // 화면에서만 하는 튜토리얼 단계: 에이전트는 건너뛴다
                skipped.add(o.code());
                continue;
            }
            // 실행기가 못 하는 단계 · 여러 번 실패해 쉬는 단계는 건너뛰고(패스) 뒤 단계를 계속한다. 완료 기록은 만들지 않는다.
            String pass = UNSUPPORTED.contains(o.kind()) ? "AGENT_UNSUPPORTED" : restingAfterFailures(exec, o.code()) ? "AGENT_FAILED_REPEATEDLY" : null;
            if (pass != null) {
                Map<String, Object> m = brief(o);
                m.put("code", pass);
                passed.add(m);
                continue;
            }
            if (done == null) {
                Map<String, Object> b = brief(o);
                b.put("code", "EVIDENCE_UNAVAILABLE");
                blockers.add(b);
                continue;
            }
            if (act == null) act = o.act();
            Map<String, Object> v = view(o);
            if ("NPC_REQUEST".equals(o.kind())) {
                try {
                    v.put("openRequest", openRequest(playerId));
                } catch (RuntimeException ignored) {
                    v.put("openRequest", null);
                }
            }
            open.add(v);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("act", act == null ? "FREE_PLAY" : act);
        out.put("status", !open.isEmpty() ? "ACTIVE" : blockers.isEmpty() ? "COMPLETED" : "BLOCKED");
        Map<String, Object> objective = open.isEmpty() ? null : new LinkedHashMap<>(open.get(0));
        if (objective != null) objective.put("retryAfterSeconds", retryAfter(exec, (String) objective.get("code")));
        out.put("objective", objective);
        out.put("alternatives", open.stream().skip(1).limit(2).toList());
        out.put("blockers", blockers);
        out.put("passedObjectives", passed);
        out.put("completedObjectives", completed);
        out.put("skippedObjectives", skipped);
        out.put("execution", exec);
        return out;
    }

    private static Map<String, Object> brief(Objective o) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("act", o.act());
        m.put("objective", o.code());
        m.put("title", o.title());
        m.put("kind", o.kind());
        return m;
    }

    /** 실행기가 5번 실패해 막힘(BLOCKED)으로 저장했고 다시 할 시각이 아직이면, 그동안은 건너뛴다 */
    private boolean restingAfterFailures(Map<String, Object> exec, String code) {
        return exec != null && "BLOCKED".equals(exec.get("status")) && code.equals(exec.get("objectiveCode"))
                && exec.get("nextRetryAt") instanceof Instant at && at.isAfter(clock.instant());
    }

    private Map<String, Object> view(Objective o) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("act", o.act());
        m.put("code", o.code());
        m.put("title", o.title());
        m.put("kind", o.kind());
        m.put("npcCode", o.npcCode());
        m.put("place", o.place());
        m.put("game", o.game());
        m.put("evidence", o.evidenceLabel());
        m.put("allowedActions", ACTIONS.getOrDefault(o.kind(), List.of()));
        if (o.place() != null) target(o.place()).ifPresent(t -> m.put("target", t));
        return m;
    }

    private java.util.Optional<Map<String, Object>> target(String place) {
        return db.sql("SELECT center_x, center_z, discovery_radius FROM story_discoverable_places WHERE place_code=?").param(place)
                .query((rs, i) -> Map.<String, Object>of("x", rs.getDouble(1), "z", rs.getDouble(2), "radius", rs.getDouble(3))).optional();
    }

    /** 주민 부탁 목표: 지금 열린 부탁의 종류 · 대상 (tell=전할 주민 · deliver=물건 · go=장소 · play=게임) */
    private Map<String, Object> openRequest(UUID playerId) {
        return db.sql("""
                SELECT npc_code, kind, goal, state FROM npc_requests WHERE player_id=? AND state IN ('open','ready')
                ORDER BY asked_at DESC LIMIT 1
                """).param(playerId).query((rs, i) -> {
            Map<String, Object> r = new LinkedHashMap<>();
            r.put("npcCode", rs.getString(1));
            r.put("kind", rs.getString(2));
            r.put("goal", rs.getString(3));
            r.put("state", rs.getString(4));
            if ("go".equals(rs.getString(2))) target(rs.getString(3)).ifPresent(t -> r.put("target", t));
            return r;
        }).optional().orElse(null);
    }

    private long retryAfter(Map<String, Object> exec, String code) {
        if (exec == null || !code.equals(exec.get("objectiveCode")) || exec.get("nextRetryAt") == null) return 0;
        long s = Duration.between(clock.instant(), (Instant) exec.get("nextRetryAt")).toSeconds();
        return Math.max(0, s);
    }

    // ---------- 실행 상태 ----------

    Map<String, Object> execution(UUID playerId) {
        return db.sql("""
                SELECT act,objective_code,task_kind,status,attempts,blocker_code,blocker_detail::text,next_retry_at,paused,last_action_at,
                       last_evidence_at,updated_at FROM agent_story_execution WHERE player_id=?
                """).param(playerId).query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("act", rs.getString(1));
            m.put("objectiveCode", rs.getString(2));
            m.put("taskKind", rs.getString(3));
            m.put("status", rs.getString(4));
            m.put("attempts", rs.getInt(5));
            m.put("blockerCode", rs.getString(6));
            m.put("blockerDetail", rs.getString(7) == null ? null : json.readTree(rs.getString(7)));
            Timestamp retry = rs.getTimestamp(8);
            m.put("nextRetryAt", retry == null ? null : retry.toInstant());
            m.put("paused", rs.getBoolean(9));
            m.put("lastActionAt", rs.getTimestamp(10).toInstant());
            Timestamp evidence = rs.getTimestamp(11);
            m.put("lastEvidenceAt", evidence == null ? null : evidence.toInstant());
            m.put("updatedAt", rs.getTimestamp(12).toInstant());
            return m;
        }).optional().orElse(null);
    }

    /** 실행기가 지금 하는 일을 저장한다 (재시작 뒤 이어서). 관리자가 일시 정지했으면 그대로 둔다 */
    public Map<String, Object> saveExecution(UUID playerId, ExecutionRequest req) {
        requireAgent(playerId);
        if (req == null || req.act() == null || req.objectiveCode() == null || !CODE.matcher(req.objectiveCode()).matches()
                || req.taskKind() == null || !CODE.matcher(req.taskKind()).matches() || req.status() == null || !EXEC_STATUS.contains(req.status())
                || (req.blockerCode() != null && !CODE.matcher(req.blockerCode()).matches()))
            throw new ApiProblem(400, "INVALID_EXECUTION", "실행 상태 형식이 올바르지 않습니다.");
        Instant retry = null;
        if (req.nextRetryAt() != null) {
            try {
                retry = Instant.parse(req.nextRetryAt());
            } catch (RuntimeException e) {
                throw new ApiProblem(400, "INVALID_EXECUTION", "nextRetryAt 은 ISO-8601 입니다.");
            }
        }
        Timestamp now = Timestamp.from(clock.instant());
        boolean evidenceNow = build(playerId).get("completedObjectives") instanceof List<?> l && l.contains(req.objectiveCode());
        db.sql("""
                INSERT INTO agent_story_execution(player_id,act,objective_code,task_kind,status,attempts,blocker_code,blocker_detail,next_retry_at,
                                                  last_action_at,last_evidence_at,updated_at)
                VALUES (?,?,?,?,?,?,?,CAST(? AS jsonb),?,?,?,?)
                ON CONFLICT (player_id) DO UPDATE SET act=EXCLUDED.act, objective_code=EXCLUDED.objective_code, task_kind=EXCLUDED.task_kind,
                  status=EXCLUDED.status, attempts=EXCLUDED.attempts, blocker_code=EXCLUDED.blocker_code, blocker_detail=EXCLUDED.blocker_detail,
                  next_retry_at=EXCLUDED.next_retry_at, last_action_at=EXCLUDED.last_action_at,
                  last_evidence_at=COALESCE(EXCLUDED.last_evidence_at, agent_story_execution.last_evidence_at), updated_at=EXCLUDED.updated_at
                """).params(playerId, AgentMind.clip(req.act(), 20), req.objectiveCode(), req.taskKind(), req.status(),
                req.attempts() == null ? 0 : Math.max(0, req.attempts()), req.blockerCode(),
                req.blockerDetail() == null ? null : json.writeValueAsString(req.blockerDetail()), retry == null ? null : Timestamp.from(retry),
                now, evidenceNow ? now : null, now).update();
        return execution(playerId);
    }

    /** 대화 → 행동 → 결과를 묶음으로 남긴다. 같은 묶음 · 같은 단계는 한 번만 (재전송 안전) */
    public Map<String, Object> recordEvents(UUID playerId, StoryEvents req) {
        requireAgent(playerId);
        if (req == null || req.events() == null || req.events().isEmpty() || req.events().size() > 20)
            throw new ApiProblem(400, "INVALID_STORY_EVENTS", "이벤트는 1~20개입니다.");
        int accepted = 0, duplicates = 0;
        for (StoryEvent e : req.events()) {
            if (e == null || e.correlationId() == null || e.eventType() == null || !TYPE.matcher(e.eventType()).matches()
                    || e.objectiveCode() == null || !CODE.matcher(e.objectiveCode()).matches() || e.result() == null || e.result().length() > 20)
                throw new ApiProblem(400, "INVALID_STORY_EVENT", "스토리 이벤트 형식이 올바르지 않습니다.");
            Map<String, Object> detail = e.detail() == null ? Map.of() : e.detail();
            if (AgentWorldState.containsForbidden(detail)) throw new ApiProblem(400, "REASONING_NOT_STORED", "AI 추론 원문은 저장하지 않습니다.");
            String raw = json.writeValueAsString(detail);
            if (raw.length() > 2000) throw new ApiProblem(400, "INVALID_STORY_EVENT", "detail 이 너무 큽니다.");
            try {
                db.sql("""
                        INSERT INTO agent_story_events(player_id,act,objective_code,event_type,npc_code,result,detail,correlation_id)
                        VALUES (?,?,?,?,?,?,CAST(? AS jsonb),?)
                        """).params(playerId, AgentMind.clip(e.act(), 20), e.objectiveCode(), e.eventType(), AgentMind.clip(e.npcCode(), 40),
                        e.result(), raw, e.correlationId()).update();
                accepted++;
            } catch (DuplicateKeyException dup) {
                duplicates++;
            }
        }
        return Map.of("accepted", accepted, "duplicates", duplicates);
    }

    // ---------- 관리자 ----------

    public Map<String, Object> adminView(UUID playerId) {
        if (!accounts.isAgent(playerId)) throw new ApiProblem(404, "NOT_FOUND", "에이전트가 아닙니다.");
        Map<String, Object> out = new LinkedHashMap<>(build(playerId));
        out.put("recentEvents", db.sql("""
                SELECT act,objective_code,event_type,npc_code,result,detail::text,correlation_id,created_at FROM agent_story_events
                WHERE player_id=? ORDER BY created_at DESC, id DESC LIMIT 30
                """).param(playerId).query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("act", rs.getString(1));
            m.put("objective", rs.getString(2));
            m.put("type", rs.getString(3));
            m.put("npc", rs.getString(4));
            m.put("result", rs.getString(5));
            m.put("detail", json.readTree(rs.getString(6)));
            m.put("correlationId", rs.getObject(7, UUID.class));
            m.put("at", rs.getTimestamp(8).toInstant());
            return m;
        }).list());
        return out;
    }

    /** 한 번 재시도 · 자동 진행 일시 정지 · 다시 켜기 · 원인 다시 계산. 스토리를 완료시키는 명령은 없다 */
    public Map<String, Object> control(UUID playerId, ControlRequest req) {
        if (!accounts.isAgent(playerId)) throw new ApiProblem(404, "NOT_FOUND", "에이전트가 아닙니다.");
        String command = req == null ? null : req.command();
        Timestamp now = Timestamp.from(clock.instant());
        switch (command == null ? "" : command) {
            case "retry_once" -> db.sql("UPDATE agent_story_execution SET next_retry_at=NULL, status='PLANNED', blocker_code=NULL, updated_at=? WHERE player_id=?")
                    .params(now, playerId).update();
            case "pause" -> upsertPaused(playerId, true, now);
            case "resume" -> upsertPaused(playerId, false, now);
            case "recompute" -> db.sql("UPDATE agent_story_execution SET blocker_code=NULL, blocker_detail=NULL, attempts=0, updated_at=? WHERE player_id=?")
                    .params(now, playerId).update();
            default -> throw new ApiProblem(400, "INVALID_COMMAND", "retry_once · pause · resume · recompute 중 하나입니다.");
        }
        return adminView(playerId);
    }

    private void upsertPaused(UUID playerId, boolean paused, Timestamp now) {
        db.sql("""
                INSERT INTO agent_story_execution(player_id,act,objective_code,task_kind,status,paused,updated_at)
                VALUES (?, 'PROLOGUE', 'NONE', 'NONE', 'IDLE', ?, ?)
                ON CONFLICT (player_id) DO UPDATE SET paused=EXCLUDED.paused, updated_at=EXCLUDED.updated_at
                """).params(playerId, paused, now).update();
    }

    private void requireAgent(UUID playerId) {
        if (!accounts.isAgent(playerId)) throw new ApiProblem(403, "NOT_AN_AGENT", "에이전트 계정만 쓸 수 있습니다.");
    }
}
