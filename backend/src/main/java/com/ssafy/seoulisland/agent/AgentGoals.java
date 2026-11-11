package com.ssafy.seoulisland.agent;

import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.mvp.ApiProblem;

import tools.jackson.databind.json.JsonMapper;

/**
 * 목표 관리자 (로드맵 6단계, docs/designs/agent-goals.md).
 *
 * <p>실행기가 목표 나무(long → mid → short)를 올리면 서버가 저장하고, 완료 · 포기 조건을 원장으로 판정한다.
 * 실행기는 목표를 "끝났다"고 신고할 수 없다. 실패는 원인 코드로 구조화해 남기고, 포기 조건을 넘으면 그 가지만 포기한다.
 */
@Service
public class AgentGoals {

    static final Pattern KEY = Pattern.compile("[a-z][a-z0-9_.:-]{0,79}");
    static final Pattern KIND = Pattern.compile("[a-z][a-z0-9_]{0,31}");
    static final Set<String> LEVELS = Set.of("long", "mid", "short");
    /** 서버가 원장으로 판정할 수 있는 조건만 받는다 */
    static final Set<String> DONE_KEYS = Set.of("coinsAtLeast", "homesAtLeast", "vehiclesAtLeast", "furnitureAtLeast",
            "questsClaimedAtLeast", "storyActAtLeast", "loansAtMost", "friendsAtLeast", "minigamePlaysAtLeast", "fishSpeciesAtLeast", "outfitsAtLeast");
    static final Set<String> ABANDON_KEYS = Set.of("failuresAtLeast", "deadlineAt");
    static final List<String> ACTS = List.of("PROLOGUE", "ACT1", "ACT2", "ACT3", "ACT4", "ACT5", "FINALE", "FREE_PLAY");
    static final int MAX_GOALS = 40;

    private final JdbcClient db;
    private final AgentAccounts accounts;
    private final AgentWorldState world;
    private final JsonMapper json;
    private Clock clock = Clock.systemUTC();

    public AgentGoals(JdbcClient db, AgentAccounts accounts, AgentWorldState world, JsonMapper json) {
        this.db = db;
        this.accounts = accounts;
        this.world = world;
        this.json = json;
    }

    void clock(Clock clock) {
        this.clock = clock;
    }

    public record GoalSpec(String key, String parentKey, String level, String kind, String title, Map<String, Object> params,
            Map<String, Object> doneWhen, Map<String, Object> abandonWhen, Integer priority) {
    }

    public record GoalTree(List<GoalSpec> goals) {
    }

    public record FailureRequest(String code, String detail, String action) {
    }

    // ---------- 올리기 (부분 재계획) ----------

    /**
     * 목표를 키로 넣거나 고친다. 이미 끝난(DONE · ABANDONED) 목표는 건드리지 않는다.
     * 부분 재계획: 실행기는 바뀐 가지만 보내면 되고, 보내지 않은 목표는 그대로 둔다.
     */
    @Transactional
    public Map<String, Object> upsert(UUID playerId, GoalTree req) {
        requireAgent(playerId);
        if (req == null || req.goals() == null || req.goals().isEmpty() || req.goals().size() > MAX_GOALS)
            throw new ApiProblem(400, "INVALID_GOALS", "목표는 1~40개입니다.");
        int inserted = 0, updated = 0, kept = 0;
        Timestamp now = Timestamp.from(clock.instant());
        for (GoalSpec g : req.goals()) {
            validate(g);
            String params = json.writeValueAsString(g.params() == null ? Map.of() : g.params());
            String done = json.writeValueAsString(g.doneWhen() == null ? Map.of() : g.doneWhen());
            String abandon = json.writeValueAsString(g.abandonWhen() == null ? Map.of() : g.abandonWhen());
            int priority = g.priority() == null ? 50 : g.priority();
            String before = db.sql("SELECT title FROM agent_goals WHERE player_id=? AND goal_key=?").params(playerId, g.key())
                    .query(String.class).optional().orElse(null);
            Integer changed = db.sql("""
                    INSERT INTO agent_goals(player_id,goal_key,parent_key,level,kind,title,params,done_when,abandon_when,priority,created_at,updated_at)
                    VALUES (?,?,?,?,?,?,CAST(? AS jsonb),CAST(? AS jsonb),CAST(? AS jsonb),?,?,?)
                    ON CONFLICT (player_id, goal_key) DO UPDATE SET
                      parent_key=EXCLUDED.parent_key, title=EXCLUDED.title, params=EXCLUDED.params, done_when=EXCLUDED.done_when,
                      abandon_when=EXCLUDED.abandon_when, priority=EXCLUDED.priority, updated_at=EXCLUDED.updated_at
                    WHERE agent_goals.status IN ('ACTIVE','BLOCKED')
                      AND (agent_goals.params, agent_goals.done_when, agent_goals.abandon_when, agent_goals.priority, agent_goals.title,
                           agent_goals.parent_key)
                          IS DISTINCT FROM (EXCLUDED.params, EXCLUDED.done_when, EXCLUDED.abandon_when, EXCLUDED.priority, EXCLUDED.title,
                           EXCLUDED.parent_key)
                    RETURNING (xmax = 0)::int
                    """).params(playerId, g.key(), g.parentKey(), g.level(), g.kind(), AgentMind.clip(g.title(), 80), params, done, abandon,
                    priority, now, now).query(Integer.class).optional().orElse(null);
            if (changed == null) kept++;
            else if (changed == 1) inserted++;
            else {
                updated++;
                // 목표 변경은 이전 목표와 이유를 보존한다 (부분 재계획)
                changed(playerId, g.key(), before, AgentMind.clip(g.title(), 80), "REPLANNED", now.toInstant());
            }
        }
        return Map.of("inserted", inserted, "updated", updated, "kept", kept);
    }

    static void validate(GoalSpec g) {
        if (g == null || g.key() == null || !KEY.matcher(g.key()).matches() || g.level() == null || !LEVELS.contains(g.level())
                || g.kind() == null || !KIND.matcher(g.kind()).matches() || g.title() == null || g.title().isBlank()
                || (g.parentKey() != null && !KEY.matcher(g.parentKey()).matches()))
            throw new ApiProblem(400, "INVALID_GOAL", "목표 형식이 올바르지 않습니다.");
        if (g.priority() != null && (g.priority() < 0 || g.priority() > 100))
            throw new ApiProblem(400, "INVALID_GOAL", "우선순위는 0~100 입니다.");
        if (g.doneWhen() != null && !DONE_KEYS.containsAll(g.doneWhen().keySet()))
            throw new ApiProblem(400, "UNVERIFIABLE_CONDITION", "서버가 원장으로 판정할 수 없는 완료 조건입니다.");
        if (g.abandonWhen() != null && !ABANDON_KEYS.containsAll(g.abandonWhen().keySet()))
            throw new ApiProblem(400, "INVALID_GOAL", "포기 조건은 failuresAtLeast · deadlineAt 만 됩니다.");
        if (g.params() != null && AgentWorldState.containsForbidden(g.params()))
            throw new ApiProblem(400, "REASONING_NOT_STORED", "AI 추론 원문은 저장하지 않습니다.");
    }

    // ---------- 판정 ----------

    record Goal(UUID id, String key, String parentKey, String level, String kind, String title, Map<String, Object> params,
            Map<String, Object> doneWhen, Map<String, Object> abandonWhen, int priority, String status, double progress, int failures,
            Map<String, Object> blocker) {
    }

    /** 원장 요약으로 완료 조건이 모두 맞는지, 그리고 진행률(조건별 진척의 최솟값) */
    static double progress(Map<String, Object> doneWhen, Map<String, Object> facts) {
        if (doneWhen == null || doneWhen.isEmpty()) return 0;
        double min = 1;
        for (var e : doneWhen.entrySet()) {
            double p = switch (e.getKey()) {
                case "coinsAtLeast" -> ratio(facts.get("coins"), e.getValue());
                // 집 마련은 사는 집만 (텃밭 · 차고는 아님). 예전 사실(칸 없음)이면 homes
                case "homesAtLeast" -> ratio(facts.get("residentialHomes") != null ? facts.get("residentialHomes") : facts.get("homes"), e.getValue());
                case "vehiclesAtLeast" -> ratio(facts.get("vehicles"), e.getValue());
                case "furnitureAtLeast" -> ratio(facts.get("furniture"), e.getValue());
                case "questsClaimedAtLeast" -> ratio(facts.get("questsClaimed"), e.getValue());
                case "friendsAtLeast" -> ratio(facts.get("friends"), e.getValue());
                case "minigamePlaysAtLeast" -> ratio(facts.get("minigamePlays"), e.getValue());
                case "fishSpeciesAtLeast" -> ratio(facts.get("fishSpecies"), e.getValue());
                case "outfitsAtLeast" -> ratio(facts.get("outfits"), e.getValue());
                case "loansAtMost" -> num(facts.get("loans")) <= num(e.getValue()) ? 1 : 0;
                case "storyActAtLeast" -> actRatio(String.valueOf(facts.get("act")), String.valueOf(e.getValue()));
                default -> 0;
            };
            min = Math.min(min, p);
        }
        return Math.max(0, Math.min(1, min));
    }

    private static double ratio(Object have, Object need) {
        double n = num(need);
        if (n <= 0) return 1;
        return Math.max(0, Math.min(1, num(have) / n));
    }

    private static double num(Object o) {
        if (o instanceof Number n) return n.doubleValue();
        try {
            return o == null ? 0 : Double.parseDouble(String.valueOf(o));
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    static double actRatio(String have, String need) {
        int h = Math.max(0, ACTS.indexOf(have == null || "null".equals(have) ? "PROLOGUE" : have));
        int n = ACTS.indexOf(need);
        if (n <= 0) return 1;
        return Math.min(1, (double) h / n);
    }

    /** 포기 조건: 실패 횟수 · 마감 */
    static boolean abandoned(Map<String, Object> abandonWhen, int failures, Instant now) {
        if (abandonWhen == null) return false;
        if (abandonWhen.get("failuresAtLeast") != null && failures >= num(abandonWhen.get("failuresAtLeast"))) return true;
        Object deadline = abandonWhen.get("deadlineAt");
        if (deadline != null) {
            try {
                return now.isAfter(Instant.parse(String.valueOf(deadline)));
            } catch (DateTimeParseException e) {
                return false;
            }
        }
        return false;
    }

    /**
     * 목표 나무를 원장으로 다시 판정한다: 완료 · 포기 · 진행률. 바뀐 것은 서버 사실 이벤트로 남긴다.
     * 원장 섹션 하나가 실패해도 나머지를 읽도록 트랜잭션으로 묶지 않는다 (갱신은 같은 값으로 다시 써도 안전).
     */
    public Map<String, Object> goals(UUID playerId) {
        requireAgent(playerId);
        return evaluate(playerId, true);
    }

    public Map<String, Object> adminGoals(UUID playerId) {
        if (!accounts.isAgent(playerId)) throw new ApiProblem(404, "NOT_FOUND", "에이전트가 아닙니다.");
        return evaluate(playerId, false);
    }

    private long countOrZero(String sql, UUID playerId) {
        try {
            return db.sql(sql).param(playerId).query(Long.class).single();
        } catch (RuntimeException e) {
            return 0;
        }
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> evaluate(UUID playerId, boolean apply) {
        Instant now = clock.instant();
        Map<String, Object> ledger = world.ledger(playerId);
        Map<String, Object> facts = new LinkedHashMap<>(AgentWorldState.summary(ledger));
        Object story = ledger.get("story");
        if (story instanceof Map<?, ?> s) facts.put("act", s.get("act"));
        Object games = ledger.get("minigames");
        if (games instanceof Map<?, ?> m && m.get("games") instanceof List<?> list) {
            facts.put("minigamePlays", list.stream().mapToLong(g -> (long) num(((Map<String, Object>) g).get("plays"))).sum());
        }
        // 목표 종류(2026-11-07): 물고기 도감 · 코디 세트 수도 원장에서 센다
        facts.put("fishSpecies", countOrZero("SELECT count(DISTINCT species_code) FROM sea_fish_catches WHERE player_id=? AND caught_at IS NOT NULL", playerId));
        facts.put("outfits", countOrZero("SELECT count(*) FROM player_outfits WHERE player_id=?", playerId));
        List<Goal> goals = load(playerId);
        List<Map<String, Object>> out = new ArrayList<>();
        for (Goal g : goals) {
            String status = g.status();
            double progress = g.progress();
            if (Set.of("ACTIVE", "BLOCKED").contains(status)) {
                progress = progress(g.doneWhen(), facts);
                String next = !g.doneWhen().isEmpty() && progress >= 1 ? "DONE"
                        : abandoned(g.abandonWhen(), g.failures(), now) ? "ABANDONED" : status;
                if (apply) {
                    db.sql("""
                            UPDATE agent_goals SET status=?, progress=?, updated_at=?, finished_at=?
                            WHERE id=?
                            """).params(next, (float) progress, Timestamp.from(now),
                            // PostgreSQL 은 CASE 안의 ? 를 text 로 읽어 timestamptz 칸에 넣지 못한다. 값을 자바에서 정한다
                            Set.of("DONE", "ABANDONED").contains(next) ? Timestamp.from(now) : null, g.id()).update();
                    if (!next.equals(status)) {
                        fact(playerId, g, next, now);
                        if ("ABANDONED".equals(next)) abandonChildren(playerId, g.key(), now);
                    }
                }
                status = next;
            }
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("id", g.id());
            row.put("key", g.key());
            row.put("parentKey", g.parentKey());
            row.put("level", g.level());
            row.put("kind", g.kind());
            row.put("title", g.title());
            row.put("params", g.params());
            row.put("doneWhen", g.doneWhen());
            row.put("priority", g.priority());
            row.put("status", status);
            row.put("progress", AgentEvaluation.round(progress));
            row.put("failures", g.failures());
            row.put("blocker", g.blocker());
            out.add(row);
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("facts", facts);
        result.put("goals", out);
        return result;
    }

    @SuppressWarnings("unchecked")
    private List<Goal> load(UUID playerId) {
        return db.sql("""
                SELECT id,goal_key,parent_key,level,kind,title,params::text,done_when::text,abandon_when::text,priority,status,progress,failures,blocker::text
                FROM agent_goals WHERE player_id=? ORDER BY CASE level WHEN 'long' THEN 0 WHEN 'mid' THEN 1 ELSE 2 END, priority DESC, created_at
                """).param(playerId).query((rs, i) -> new Goal(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4),
                rs.getString(5), rs.getString(6), json.readValue(rs.getString(7), Map.class), json.readValue(rs.getString(8), Map.class),
                json.readValue(rs.getString(9), Map.class), rs.getInt(10), rs.getString(11), rs.getDouble(12), rs.getInt(13),
                rs.getString(14) == null ? null : json.readValue(rs.getString(14), Map.class))).list();
    }

    private void abandonChildren(UUID playerId, String parentKey, Instant now) {
        List<String> children = db.sql("SELECT goal_key FROM agent_goals WHERE player_id=? AND parent_key=? AND status IN ('ACTIVE','BLOCKED')")
                .params(playerId, parentKey).query(String.class).list();
        for (String child : children) {
            db.sql("UPDATE agent_goals SET status='ABANDONED', finished_at=?, updated_at=? WHERE player_id=? AND goal_key=?")
                    .params(Timestamp.from(now), Timestamp.from(now), playerId, child).update();
            abandonChildren(playerId, child, now);
        }
    }

    private void fact(UUID playerId, Goal g, String status, Instant now) {
        UUID id = UUID.nameUUIDFromBytes((playerId + "|goal|" + g.id() + "|" + status).getBytes(StandardCharsets.UTF_8));
        db.sql("""
                INSERT INTO agent_events(event_id,player_id,type,occurred_at,source,trust,payload)
                VALUES (?,?,?,?,'server','fact',CAST(? AS jsonb)) ON CONFLICT (event_id) DO NOTHING
                """).params(id, playerId, "DONE".equals(status) ? "goal.done" : "goal.abandoned", Timestamp.from(now),
                json.writeValueAsString(Map.of("goal", g.key(), "kind", g.kind(), "title", g.title()))).update();
    }

    /** 목표 상태 · 정의 변경을 서버 사실 이벤트로 남긴다 (이전 값 · 새 값 · 이유 코드) */
    private void changed(UUID playerId, String goalKey, String from, String to, String reason, Instant now) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("goal", goalKey);
        payload.put("from", from == null ? "" : from);
        payload.put("to", to == null ? "" : to);
        payload.put("reason", reason);
        db.sql("""
                INSERT INTO agent_events(event_id,player_id,type,occurred_at,source,trust,payload)
                VALUES (?,?,'goal.changed',?,'server','fact',CAST(? AS jsonb)) ON CONFLICT (event_id) DO NOTHING
                """).params(UUID.randomUUID(), playerId, Timestamp.from(now), json.writeValueAsString(payload)).update();
    }

    // ---------- 실패 기록 ----------

    /** 원인 코드로 실패를 남긴다. 포기 조건을 넘으면 그 가지만 포기한다. 돈 부족 · 잠김은 막힘(BLOCKED)으로 표시한다. */
    @Transactional
    public Map<String, Object> fail(UUID playerId, UUID goalId, FailureRequest req) {
        requireAgent(playerId);
        if (req == null || req.code() == null || !AgentEvaluation.FAILURE.matcher(req.code()).matches())
            throw new ApiProblem(400, "INVALID_FAILURE", "실패 코드는 대문자_밑줄 형식입니다.");
        Goal g = load(playerId).stream().filter(x -> x.id().equals(goalId)).findFirst()
                .orElseThrow(() -> new ApiProblem(404, "NOT_FOUND", "목표가 없습니다."));
        if (!Set.of("ACTIVE", "BLOCKED").contains(g.status())) return Map.of("status", g.status(), "failures", g.failures());
        Instant now = clock.instant();
        db.sql("INSERT INTO agent_goal_failures(goal_id,code,detail,action,created_at) VALUES (?,?,?,?,?)")
                .params(goalId, req.code(), AgentMind.clip(req.detail(), 200), AgentMind.clip(req.action(), 40), Timestamp.from(now)).update();
        int failures = g.failures() + 1;
        AgentFailures.FailureClass cls = AgentFailures.classify(req.code());
        boolean blocked = Set.of("INSUFFICIENT_COIN", "CONTENT_LOCKED", "PRECONDITION_FAILED", "MISSING_ITEM").contains(req.code())
                || cls == AgentFailures.FailureClass.INSUFFICIENT_FUNDS || cls == AgentFailures.FailureClass.CONTENT_LOCKED;
        String status = abandoned(g.abandonWhen(), failures, now) ? "ABANDONED" : blocked ? "BLOCKED" : "ACTIVE";
        Map<String, Object> blocker = Map.of("code", req.code(), "detail", String.valueOf(AgentMind.clip(req.detail(), 200)), "at", now.toString());
        db.sql("""
                UPDATE agent_goals SET failures=?, status=?, blocker=CAST(? AS jsonb), updated_at=?,
                  finished_at=? WHERE id=?
                """).params(failures, status, json.writeValueAsString(blocker), Timestamp.from(now),
                "ABANDONED".equals(status) ? Timestamp.from(now) : null, goalId).update();
        if ("ABANDONED".equals(status)) {
            fact(playerId, g, status, now);
            abandonChildren(playerId, g.key(), now);
        } else if (!status.equals(g.status())) {
            changed(playerId, g.key(), g.status(), status, req.code(), now);
        }
        // 막힌 단계의 다음 계획: 돈 부족은 수입 확보, 잠김은 해금 조건 달성 (상위 목표는 버리지 않는다)
        String replan = cls == AgentFailures.FailureClass.INSUFFICIENT_FUNDS ? "EARN_INCOME"
                : cls == AgentFailures.FailureClass.CONTENT_LOCKED ? "UNLOCK_REQUIREMENT" : null;
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("status", status);
        out.put("failures", failures);
        out.put("failureClass", cls.name());
        out.put("nextStep", replan);
        return out;
    }

    /** 막힘 풀기: 실행기가 원인을 해결하는 하위 목표를 세웠거나 조건이 바뀌었을 때 */
    public Map<String, Object> unblock(UUID playerId, UUID goalId) {
        requireAgent(playerId);
        String key = db.sql("SELECT goal_key FROM agent_goals WHERE id=? AND player_id=? AND status='BLOCKED'").params(goalId, playerId)
                .query(String.class).optional().orElse(null);
        int n = db.sql("UPDATE agent_goals SET status='ACTIVE', blocker=NULL, updated_at=? WHERE id=? AND player_id=? AND status='BLOCKED'")
                .params(Timestamp.from(clock.instant()), goalId, playerId).update();
        if (n == 1) changed(playerId, key, "BLOCKED", "ACTIVE", "UNBLOCKED", clock.instant());
        return Map.of("changed", n == 1);
    }

    public List<Map<String, Object>> failures(UUID playerId, int limit) {
        return db.sql("""
                SELECT g.goal_key, f.code, f.detail, f.action, f.created_at FROM agent_goal_failures f JOIN agent_goals g ON g.id=f.goal_id
                WHERE g.player_id=? ORDER BY f.created_at DESC LIMIT ?
                """).params(playerId, Math.max(1, Math.min(100, limit))).query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("goal", rs.getString(1));
            m.put("code", rs.getString(2));
            m.put("detail", rs.getString(3));
            m.put("action", rs.getString(4));
            m.put("at", rs.getTimestamp(5).toInstant());
            return m;
        }).list();
    }

    private void requireAgent(UUID playerId) {
        if (!accounts.isAgent(playerId)) throw new ApiProblem(403, "NOT_AN_AGENT", "에이전트 계정만 쓸 수 있습니다.");
    }
}
