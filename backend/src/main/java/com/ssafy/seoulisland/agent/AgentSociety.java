package com.ssafy.seoulisland.agent;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 다중 에이전트 사회와 경제 (로드맵 8단계, docs/designs/agent-society.md).
 *
 * <ul>
 *   <li>관계: 상호작용 기록에서 친구(게임 친구 수락) · 단골(14일 안 함께 3번 이상) · 라이벌(14일 안 경쟁 3번 이상) · 팀(14일 안 같이 놀기 5번 이상)</li>
 *   <li>경제 한도: 에이전트의 하루 · 주간 수입과 하루 지출 · 큰 구매 횟수. 실행기는 남은 한도 안에서만 돈을 벌고 쓴다</li>
 *   <li>유저 시장 독점 방지: 에이전트는 유저 장터(디자인 · 차량)에 팔거나 사지 않는다 ({@link AgentMarketGuard})</li>
 *   <li>랭킹 왜곡 방지: 에이전트는 공개 미니게임 랭킹에서 빠진다 (MinigameService)</li>
 * </ul>
 */
@Service
public class AgentSociety {

    static final Set<String> KINDS = Set.of("together", "chat", "compete", "gift", "promise");
    static final Set<String> OUTCOMES = Set.of("win", "lose", "draw", "accepted", "declined", "completed", "failed", "no_show", "repaired");
    static final Set<String> INCOME = AgentStoryPlan.INCOME_REASONS;
    static final Set<String> BIG_PURCHASES = Set.of("PROPERTY_BUY", "VEHICLE_SAVE", "VEHICLE_PURCHASE");
    static final Duration WINDOW = Duration.ofDays(14);
    static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");

    private final JdbcClient db;
    private final AgentAccounts accounts;
    private final long dailyEarnCap;
    private final long weeklyEarnCap;
    private final long dailySpendCap;
    private final int dailyBigPurchases;
    private Clock clock = Clock.systemUTC();

    public AgentSociety(JdbcClient db, AgentAccounts accounts,
            @Value("${app.agents.economy.daily-earn-cap:12000}") long dailyEarnCap,
            @Value("${app.agents.economy.weekly-earn-cap:50000}") long weeklyEarnCap,
            @Value("${app.agents.economy.daily-spend-cap:30000}") long dailySpendCap,
            @Value("${app.agents.economy.daily-big-purchases:1}") int dailyBigPurchases) {
        this.db = db;
        this.accounts = accounts;
        this.dailyEarnCap = dailyEarnCap;
        this.weeklyEarnCap = weeklyEarnCap;
        this.dailySpendCap = dailySpendCap;
        this.dailyBigPurchases = dailyBigPurchases;
    }

    void clock(Clock clock) {
        this.clock = clock;
    }

    public record Interaction(String otherName, String kind, String outcome) {
    }

    // ---------- 관계 ----------

    public Map<String, Object> interact(UUID agentId, Interaction req) {
        requireAgent(agentId);
        if (req == null || req.kind() == null || !KINDS.contains(req.kind()) || (req.outcome() != null && !OUTCOMES.contains(req.outcome()))
                || req.otherName() == null || req.otherName().isBlank() || req.otherName().length() > 30)
            throw new ApiProblem(400, "INVALID_INTERACTION", "상호작용 형식이 올바르지 않습니다.");
        UUID other = db.sql("SELECT id FROM players WHERE nickname=? LIMIT 1").param(req.otherName().strip()).query(UUID.class).optional()
                .orElseThrow(() -> new ApiProblem(404, "NOT_FOUND", "상대를 찾지 못했습니다."));
        if (other.equals(agentId)) throw new ApiProblem(400, "INVALID_INTERACTION", "자기 자신과는 기록하지 않습니다.");
        db.sql("INSERT INTO agent_interactions(agent_id,other_id,kind,outcome,created_at) VALUES (?,?,?,?,?)")
                .params(agentId, other, req.kind(), req.outcome(), Timestamp.from(clock.instant())).update();
        db.sql("DELETE FROM agent_interactions WHERE agent_id=? AND created_at < ?")
                .params(agentId, Timestamp.from(clock.instant().minus(Duration.ofDays(60)))).update();
        return relationWith(agentId, other);
    }

    /** 관계 판정 규칙 (단위 테스트용 정적 함수) */
    static List<String> kinds(boolean friend, long together, long chats, long competes) {
        List<String> out = new ArrayList<>();
        if (friend) out.add("friend");
        if (together + chats >= 3) out.add("regular");
        if (competes >= 3) out.add("rival");
        if (together >= 5) out.add("team");
        return out;
    }

    static long promiseTrust(Map<String, Long> outcomes) {
        return outcomes.getOrDefault("accepted", 0L)
                + outcomes.getOrDefault("completed", 0L) * 5
                + outcomes.getOrDefault("repaired", 0L) * 3
                - outcomes.getOrDefault("failed", 0L) * 4
                - outcomes.getOrDefault("no_show", 0L) * 7;
    }

    Map<String, Object> relationWith(UUID agentId, UUID other) {
        Timestamp since = Timestamp.from(clock.instant().minus(WINDOW));
        Map<String, Long> n = new LinkedHashMap<>();
        db.sql("SELECT kind, count(*) FROM agent_interactions WHERE agent_id=? AND other_id=? AND created_at>=? GROUP BY kind")
                .params(agentId, other, since).query((rs, i) -> n.put(rs.getString(1), rs.getLong(2))).list();
        Map<String, Long> promiseOutcomes = new LinkedHashMap<>();
        db.sql("""
                SELECT outcome, count(*) FROM agent_interactions
                WHERE agent_id=? AND other_id=? AND kind='promise' AND created_at>=? AND outcome IS NOT NULL GROUP BY outcome
                """).params(agentId, other, since).query((rs, i) -> promiseOutcomes.put(rs.getString(1), rs.getLong(2))).list();
        boolean friend = db.sql("""
                SELECT EXISTS(SELECT 1 FROM friendships WHERE status='ACCEPTED'
                  AND ((requester_id=? AND addressee_id=?) OR (requester_id=? AND addressee_id=?)))
                """).params(agentId, other, other, agentId).query(Boolean.class).single();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("otherId", other);
        out.put("nickname", db.sql("SELECT nickname FROM players WHERE id=?").param(other).query(String.class).optional().orElse(null));
        out.put("kinds", kinds(friend, n.getOrDefault("together", 0L), n.getOrDefault("chat", 0L), n.getOrDefault("compete", 0L)));
        out.put("counts", n);
        long promiseTrust = promiseTrust(promiseOutcomes);
        long socialCount = n.entrySet().stream().filter(e -> !"promise".equals(e.getKey())).mapToLong(Map.Entry::getValue).sum();
        out.put("promiseOutcomes", promiseOutcomes);
        out.put("trust", Math.max(0, Math.min(100, 50 + promiseTrust)));
        out.put("strength", Math.max(0, Math.min(100, socialCount * 5 + (friend ? 30 : 0) + promiseTrust)));
        return out;
    }

    public Map<String, Object> relations(UUID agentId) {
        if (!accounts.isAgent(agentId)) throw new ApiProblem(404, "NOT_FOUND", "에이전트가 아닙니다.");
        List<UUID> others = db.sql("SELECT DISTINCT other_id FROM agent_interactions WHERE agent_id=? AND created_at>=?")
                .params(agentId, Timestamp.from(clock.instant().minus(WINDOW))).query(UUID.class).list();
        List<Map<String, Object>> rows = new ArrayList<>(others.stream().map(o -> relationWith(agentId, o)).toList());
        rows.sort((a, b) -> Long.compare(((Number) b.get("strength")).longValue(), ((Number) a.get("strength")).longValue()));
        return Map.of("relations", rows);
    }

    public Map<String, Object> myRelations(UUID agentId) {
        requireAgent(agentId);
        return relations(agentId);
    }

    // ---------- 경제 한도 ----------

    /** 오늘(서울 날짜) · 이번 주(월요일부터) 수입 · 지출 · 큰 구매와 남은 한도 */
    public Map<String, Object> budget(UUID agentId) {
        requireAgent(agentId);
        Instant now = clock.instant();
        LocalDate today = now.atZone(SEOUL).toLocalDate();
        Instant dayStart = today.atStartOfDay(SEOUL).toInstant();
        Instant weekStart = today.minusDays(today.getDayOfWeek().getValue() - 1L).atStartOfDay(SEOUL).toInstant();
        String[] income = INCOME.toArray(String[]::new);
        long earnedToday = sum(agentId, dayStart, income, true);
        long earnedWeek = sum(agentId, weekStart, income, true);
        long spentToday = -db.sql("SELECT coalesce(sum(amount),0) FROM coin_transactions WHERE player_id=? AND created_at>=? AND amount<0")
                .params(agentId, Timestamp.from(dayStart)).query(Long.class).single();
        long bigToday = db.sql("SELECT count(*) FROM coin_transactions WHERE player_id=? AND created_at>=? AND reason_type = ANY(?)")
                .params(agentId, Timestamp.from(dayStart), BIG_PURCHASES.toArray(String[]::new)).query(Long.class).single();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("earnedToday", earnedToday);
        out.put("earnLeftToday", Math.max(0, Math.min(dailyEarnCap - earnedToday, weeklyEarnCap - earnedWeek)));
        out.put("earnedWeek", earnedWeek);
        out.put("earnLeftWeek", Math.max(0, weeklyEarnCap - earnedWeek));
        out.put("spentToday", spentToday);
        out.put("spendLeftToday", Math.max(0, dailySpendCap - spentToday));
        out.put("bigPurchasesToday", bigToday);
        out.put("bigPurchasesLeft", Math.max(0, dailyBigPurchases - bigToday));
        out.put("userMarket", false);
        out.put("caps", Map.of("dailyEarn", dailyEarnCap, "weeklyEarn", weeklyEarnCap, "dailySpend", dailySpendCap, "dailyBigPurchases", dailyBigPurchases));
        return out;
    }

    private long sum(UUID agentId, Instant from, String[] reasons, boolean positive) {
        return db.sql("SELECT coalesce(sum(amount),0) FROM coin_transactions WHERE player_id=? AND created_at>=? AND reason_type = ANY(?) AND amount "
                + (positive ? "> 0" : "< 0")).params(agentId, Timestamp.from(from), reasons).query(Long.class).single();
    }

    private void requireAgent(UUID playerId) {
        if (!accounts.isAgent(playerId)) throw new ApiProblem(403, "NOT_AN_AGENT", "에이전트 계정만 쓸 수 있습니다.");
    }
}
