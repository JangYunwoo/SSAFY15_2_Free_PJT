package com.ssafy.seoulisland.island;

import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

import com.ssafy.seoulisland.agent.AgentAccounts;
import com.ssafy.seoulisland.agent.AgentAcquaintance;

/**
 * 두 회원이 같이 탈 수 있는 사이인지 — 같이 타기 요청에서 씀.
 * <ul>
 *   <li>사람끼리: 친구(ACCEPTED)</li>
 *   <li>사람과 AI 주민: 대화에서 함께 타기로 한 동행(agent_social_plans 의 ride_* 동행)이 열려 있을 때 — 친구가 아니어도 된다 (3묶음 7번).
 *       AI 는 그 동행이 아닌 사람의 요청에는 답하지 않는다</li>
 *   <li>AI 주민끼리: 친구 목록 대신 "아는 사이" (같이 논 기록, {@link AgentAcquaintance}) — AI끼리는 친구 신청을 하지 않는다 (13-a)</li>
 * </ul>
 * <p>SocialService 가 이미 Island 를 쓰므로, 섬은 SocialService 대신 이 작은 조회만 쓴다 (순환 의존 피하기).
 * 같은 두 사람 결과는 60초 기억한다 (사람과 AI 사이는 동행이 막 열렸을 수 있어 "아니요"를 기억하지 않는다).
 * 친구를 끊으면 {@link Island#friendRemoved} 가 바로 지운다.
 */
@Component
class FriendCheck {

    static final long TTL_MS = 60_000;

    private final JdbcClient db;
    private final AgentAccounts accounts;
    private final AgentAcquaintance acquaintance;
    private final Map<String, Cached> cache = new ConcurrentHashMap<>();

    private record Cached(boolean friends, long until) {}

    FriendCheck(JdbcClient db, AgentAccounts accounts, AgentAcquaintance acquaintance) {
        this.db = db;
        this.accounts = accounts;
        this.acquaintance = acquaintance;
    }

    boolean friends(UUID a, UUID b) {
        if (a.equals(b)) {
            return false;
        }
        long now = System.currentTimeMillis();
        Cached c = cache.get(key(a, b));
        if (c != null && c.until() > now) {
            return c.friends();
        }
        boolean agentA = accounts.isAgent(a), agentB = accounts.isAgent(b);
        boolean yes = allowed(agentA, agentB, () -> db.sql("""
                    SELECT count(*) FROM friendships
                    WHERE LEAST(requester_id, addressee_id) = LEAST(:a, :b) AND GREATEST(requester_id, addressee_id) = GREATEST(:a, :b)
                      AND status = 'ACCEPTED'
                    """).param("a", a).param("b", b).query(Integer.class).single() > 0,
                () -> acquaintance.known(a, b), () -> conversationRide(a, b));
        if (yes || agentA == agentB) {
            cache.put(key(a, b), new Cached(yes, now + TTL_MS));
        }
        return yes;
    }

    /** 친구가 아니어도 같이 탈 수 있는 사이인가 (아는 AI끼리 · AI 와 대화로 정한 동승) — 친구를 끊어도 동승을 끝내지 않을 때 */
    boolean ridesWithoutFriendship(UUID a, UUID b) {
        if (a.equals(b)) {
            return false;
        }
        return allowed(accounts.isAgent(a), accounts.isAgent(b), () -> false, () -> acquaintance.known(a, b), () -> conversationRide(a, b));
    }

    /** 같이 탈 수 있는가 (위 규칙): AI끼리는 아는 사이만 (친구 행은 보지 않음), 사람끼리는 친구만, 사람과 AI 는 친구이거나 대화로 정한 동승 중 */
    static boolean allowed(boolean agentA, boolean agentB, java.util.function.BooleanSupplier friendship,
            java.util.function.BooleanSupplier known, java.util.function.BooleanSupplier conversationRide) {
        if (agentA && agentB) {
            return known.getAsBoolean();
        }
        return friendship.getAsBoolean() || (agentA || agentB) && conversationRide.getAsBoolean();
    }

    /** 사람이 AI 와 대화로 정한 차 동행이 열려 있음 (사람이 만든 동행, AI 는 interaction.agentId) */
    private boolean conversationRide(UUID a, UUID b) {
        return db.sql("""
                SELECT EXISTS(SELECT 1 FROM agent_social_plans
                  WHERE status IN ('PROPOSED','ACCEPTED','MEETING','ACTIVE') AND interaction->>'mode' IN ('ride_agent_driver','ride_user_driver')
                    AND ((creator_player_id=:a AND interaction->>'agentId'=:bt) OR (creator_player_id=:b AND interaction->>'agentId'=:at)))
                """).param("a", a).param("b", b).param("at", a.toString()).param("bt", b.toString()).query(Boolean.class).single();
    }

    /** 캐시만 봄 (DB 안 감): 친구면 true · 아니면 false · 모르면(없거나 지남) null — 섬 잠금 안에서 씀 */
    Boolean cached(UUID a, UUID b) {
        if (a.equals(b)) {
            return false;
        }
        Cached c = cache.get(key(a, b));
        return c != null && c.until() > System.currentTimeMillis() ? c.friends() : null;
    }

    void forget(UUID a, UUID b) {
        cache.remove(key(a, b));
    }

    private static String key(UUID a, UUID b) {
        return a.compareTo(b) < 0 ? a + ":" + b : b + ":" + a;
    }
}
