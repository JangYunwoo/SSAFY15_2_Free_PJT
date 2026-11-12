package com.ssafy.seoulisland.fishing;

import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.agent.AgentAccounts;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 계정별 낚싯대. 모든 변경은 players 행 잠금을 공유해 포획·수리·동시 요청을 직렬화한다.
 * <p>AI 에이전트 계정({@link AgentAccounts#isAgent})의 낚싯대는 닳지 않는다 (2026-11-12 사용자 결정): 잡아도 내구도를 깎지 않고,
 * 예전에 닳았거나 수리 중 · 제한 중이던 낚싯대는 다음 사용 때 최대로 되돌린다. 사람 계정은 그대로 닳는다.
 */
@Service
public class FishingRodService {
    static final int MAX = 60;
    static final int COST = 2;
    static final int REPAIR_MS = 2000;
    private final JdbcClient db;
    private ObjectProvider<AgentAccounts> agents;

    public FishingRodService(JdbcClient db) { this.db = db; }

    @Autowired
    void agents(ObjectProvider<AgentAccounts> agents) { this.agents = agents; }

    /** AI 에이전트 계정인가 (에이전트 기능이 없으면 사람으로 본다) */
    boolean agent(UUID player) {
        AgentAccounts a = agents == null ? null : agents.getIfAvailable();
        return a != null && a.isAgent(player);
    }

    /** 에이전트 낚싯대를 최대로 (닳음 · 수리 중 · 고갈 경고 · 고갈 반복 제한을 지움). 바꿀 것이 없으면 아무것도 안 함 */
    static void restoreAgentRod(JdbcClient db, UUID player) {
        db.sql("""
                UPDATE player_fishing_rods SET durability=?,repair_id=NULL,repair_ready_at=NULL,depleted_warning_at=NULL,depleted_attempts=0,
                       restricted_until=NULL,restriction_level=0
                 WHERE player_id=? AND (durability<? OR repair_ready_at IS NOT NULL OR restricted_until IS NOT NULL OR depleted_attempts>0)
                """).params(MAX, player, MAX).update();
    }

    private UUID lock(PlayerPrincipal me) {
        UUID player = db.sql("SELECT id FROM players WHERE id=? AND account_id=? FOR UPDATE")
                .params(me.playerId(), me.accountId()).query(UUID.class).optional()
                .orElseThrow(() -> new ApiProblem(401, "AUTH_REQUIRED", "다시 로그인해 주세요."));
        ensure(player);
        return player;
    }

    private void ensure(UUID player) {
        db.sql("INSERT INTO player_fishing_rods(player_id) VALUES(?) ON CONFLICT DO NOTHING").param(player).update();
        // 배포 전환 중 이전 앱이 복구한 100점도 새 최대값으로 제한한다.
        db.sql("UPDATE player_fishing_rods SET durability=? WHERE player_id=? AND durability>?").params(MAX, player, MAX).update();
        if (agent(player)) restoreAgentRod(db, player);
    }

    /** 호출자는 players 잠금을 이미 가지고 있어야 한다. */
    Map<String, Object> view(UUID player) {
        ensure(player);
        return db.sql("""
                SELECT durability,repair_id,repair_ready_at,restriction_level,restricted_until,depleted_attempts,
                       CASE WHEN restricted_until IS NULL THEN 0 ELSE GREATEST(0,CEIL(EXTRACT(EPOCH FROM restricted_until-now())*1000))::bigint END restriction_ms,
                       CASE WHEN repair_ready_at IS NULL THEN 0
                            ELSE GREATEST(0, CEIL(EXTRACT(EPOCH FROM repair_ready_at - now()) * 1000))::bigint END remaining_ms
                FROM player_fishing_rods WHERE player_id=?
                """).param(player).query((rs, i) -> {
                    var out = new LinkedHashMap<String, Object>();
                    out.put("durability", rs.getInt("durability"));
                    out.put("restrictionLevel",rs.getInt("restriction_level"));
                    out.put("restrictionRemainingMs",rs.getLong("restriction_ms"));
                    out.put("depletedAttempts",rs.getInt("depleted_attempts"));
                    if (rs.getObject("restricted_until") != null) out.put("restrictedUntil",rs.getObject("restricted_until",OffsetDateTime.class).toString());
                    out.put("maxDurability", MAX);
                    out.put("repairDurationMs", REPAIR_MS);
                    out.put("repairCost", 0);
                    out.put("repairing", rs.getObject("repair_ready_at") != null);
                    out.put("remainingMs", rs.getLong("remaining_ms"));
                    if (rs.getObject("repair_id") != null) out.put("repairId", rs.getObject("repair_id").toString());
                    if (rs.getObject("repair_ready_at") != null) out.put("repairReadyAt", rs.getObject("repair_ready_at", OffsetDateTime.class).toString());
                    return (Map<String, Object>) out;
                }).single();
    }

    void requireUsable(UUID player) {
        var state = view(player);
        if ((long)state.get("restrictionRemainingMs") > 0)
            throw new ApiProblem(429,"FISH_ROD_RESTRICTED","낚시가 잠시 제한됐어요. 남은 시간을 확인해 주세요. 수리는 할 수 있어요.");
        if (Boolean.TRUE.equals(state.get("repairing")))
            throw new ApiProblem(409, "FISH_ROD_REPAIRING", "낚싯대를 수리하고 있어요. 잠깐 기다려 주세요.");
        if ((int) state.get("durability") < COST)
            throw new ApiProblem(409, "FISH_ROD_WORN", "낚싯대 내구도가 다 닳았어요. 무료 수리 후 다시 던져 주세요.");
    }

    /** CASTING → OWNED 성공 뒤 같은 트랜잭션에서만 차감한다. */
    Map<String, Object> caught(UUID player) {
        requireUsable(player);
        if (!agent(player)) db.sql("UPDATE player_fishing_rods SET durability=durability-? WHERE player_id=?").params(COST, player).update();
        return view(player);
    }

    @Transactional
    public Map<String, Object> state(PlayerPrincipal me) { return view(lock(me)); }

    @Transactional
    public Map<String, Object> startRepair(PlayerPrincipal me) {
        UUID player = lock(me);
        var state = view(player);
        // 재전송으로 2초 타이머가 초기화되지 않는다.
        if (Boolean.TRUE.equals(state.get("repairing")) || (int) state.get("durability") == MAX) return state;
        boolean casting = db.sql("SELECT EXISTS(SELECT 1 FROM sea_fish_catches WHERE player_id=? AND status='CASTING' AND cast_at>now()-interval '5 minutes')")
                .param(player).query(Boolean.class).single();
        if (casting) throw new ApiProblem(409, "FISH_ROD_CAST_ACTIVE", "찌를 거둔 뒤 수리해 주세요.");
        // 연결이 끊겨 남은 예전 찌로 수리 후 물고기를 받는 일을 막는다.
        db.sql("UPDATE sea_fish_catches SET status='VOID' WHERE player_id=? AND status='CASTING'").param(player).update();
        db.sql("UPDATE player_fishing_rods SET repair_id=?,repair_ready_at=now()+interval '2 seconds' WHERE player_id=?")
                .params(UUID.randomUUID(), player).update();
        return view(player);
    }

    @Transactional
    public Map<String, Object> finishRepair(PlayerPrincipal me, UUID repairId) {
        UUID player = lock(me);
        var state = view(player);
        if (repairId == null || !repairId.toString().equals(state.get("repairId")))
            throw new ApiProblem(409, "FISH_ROD_REPAIR_INVALID", "수리 상태를 다시 확인해 주세요.");
        // 이미 끝난 수리 재전송은 현재 내구도만 반환한다. 다시 최대로 채우지 않는다.
        if (!Boolean.TRUE.equals(state.get("repairing"))) return state;
        if ((long) state.get("remainingMs") > 0)
            throw new ApiProblem(409, "FISH_ROD_REPAIR_WAIT", "수리가 끝날 때까지 잠깐 기다려 주세요.");
        db.sql("UPDATE player_fishing_rods SET durability=?,repair_ready_at=NULL,depleted_warning_at=NULL,depleted_attempts=0 WHERE player_id=?").params(MAX, player).update();
        return view(player);
    }

    @Transactional
    public Map<String, Object> cancelCast(PlayerPrincipal me, UUID castId) {
        UUID player = lock(me);
        db.sql("UPDATE sea_fish_catches SET status='VOID' WHERE id=? AND player_id=? AND status='CASTING'")
                .params(castId, player).update();
        return view(player);
    }
}
