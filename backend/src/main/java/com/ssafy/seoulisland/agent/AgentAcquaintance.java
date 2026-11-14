package com.ssafy.seoulisland.agent;

import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * AI 주민끼리는 사람의 친구 목록(friendships)을 쓰지 않는다 (3묶음 13-a). 대신 같이 논 기록(agent_interactions:
 * together · compete · promise ...)이 최근 {@link #WINDOW} 안에 한 번이라도 있으면 "아는 사이"로 본다.
 * 차 동승 · 말투 · 관계 장부 · 친구 수 목표처럼 예전에 AI끼리 친구 여부를 읽던 곳은 모두 여기를 거친다.
 * 사람이 낀 관계는 지금처럼 친구 목록이 정본이다.
 */
@Component
public class AgentAcquaintance {

    /** agent_interactions 는 60일이 지나면 지워진다 (AgentSociety.interact) — 같은 기간만 본다 */
    public static final Duration WINDOW = Duration.ofDays(60);

    private final JdbcClient db;
    private final AgentAccounts accounts;

    public AgentAcquaintance(JdbcClient db, AgentAccounts accounts) {
        this.db = db;
        this.accounts = accounts;
    }

    /** 둘 다 켜진 AI 주민이면 true */
    public boolean agents(UUID a, UUID b) {
        return a != null && b != null && !a.equals(b) && accounts.isAgent(a) && accounts.isAgent(b);
    }

    /** since 이후 둘 사이에 (어느 쪽이 남겼든) 같이 논 기록이 있으면 아는 사이 */
    public boolean known(UUID a, UUID b, Instant since) {
        if (a == null || b == null || a.equals(b)) return false;
        return db.sql("""
                SELECT EXISTS(SELECT 1 FROM agent_interactions
                  WHERE ((agent_id=:a AND other_id=:b) OR (agent_id=:b AND other_id=:a)) AND created_at>=:since)
                """).param("a", a).param("b", b).param("since", Timestamp.from(since)).query(Boolean.class).single();
    }

    public boolean known(UUID a, UUID b) {
        return known(a, b, Instant.now().minus(WINDOW));
    }

    private boolean friendship(UUID a, UUID b) {
        return db.sql("""
                SELECT EXISTS(SELECT 1 FROM friendships WHERE status='ACCEPTED'
                  AND LEAST(requester_id,addressee_id)=LEAST(:a,:b) AND GREATEST(requester_id,addressee_id)=GREATEST(:a,:b))
                """).param("a", a).param("b", b).query(Boolean.class).single();
    }

    /**
     * 가까운 사이인가: AI끼리면 아는 사이(같이 논 기록), 사람이 끼면 친구 목록.
     * AI끼리 예전에 맺어 둔 친구 행은 보지 않는다 (지울 데이터, 3묶음 3-2).
     */
    public boolean close(UUID a, UUID b, Instant now) {
        if (a == null || b == null || a.equals(b)) return false;
        if (agents(a, b)) return known(a, b, now.minus(WINDOW));
        return friendship(a, b);
    }

    public boolean close(UUID a, UUID b) {
        return close(a, b, Instant.now());
    }

    /**
     * AI 의 "친구" 목록 (친구 수 목표 · 관리자 화면): 사람 친구 + 아는 AI. 사람 친구가 먼저(최근 순), 그다음 최근에 같이 논 AI.
     * 돌려주는 값: count · names(최대 limit)
     */
    public Map<String, Object> circle(UUID agent, Instant now, int limit) {
        List<UUID> friendIds = new ArrayList<>();
        Map<UUID, String> names = new LinkedHashMap<>();
        db.sql("""
                SELECT p.id, p.nickname FROM friendships f
                JOIN players p ON p.id = CASE WHEN f.requester_id=:me THEN f.addressee_id ELSE f.requester_id END
                WHERE f.status='ACCEPTED' AND (f.requester_id=:me OR f.addressee_id=:me)
                ORDER BY f.accepted_at DESC
                """).param("me", agent).query((rs, i) -> {
                    UUID id = rs.getObject(1, UUID.class);
                    friendIds.add(id);
                    names.put(id, rs.getString(2));
                    return id;
                }).list();
        Set<UUID> agentFriends = accounts.agentIdsAmong(friendIds);
        List<String> out = new ArrayList<>();
        for (UUID id : friendIds) if (!agentFriends.contains(id)) out.add(names.get(id));
        long humans = out.size();
        List<Map.Entry<UUID, String>> met = db.sql("""
                SELECT x.other, p.nickname FROM (
                  SELECT CASE WHEN agent_id=:me THEN other_id ELSE agent_id END AS other, max(created_at) AS last
                  FROM agent_interactions WHERE (agent_id=:me OR other_id=:me) AND created_at>=:since GROUP BY 1
                ) x JOIN players p ON p.id=x.other ORDER BY x.last DESC
                """).param("me", agent).param("since", Timestamp.from(now.minus(WINDOW)))
                .query((rs, i) -> Map.entry(rs.getObject(1, UUID.class), rs.getString(2))).list();
        Set<UUID> metAgents = accounts.agentIdsAmong(met.stream().map(Map.Entry::getKey).toList());
        long known = 0;
        for (var e : met) {
            if (!metAgents.contains(e.getKey()) || e.getKey().equals(agent)) continue;
            known++;
            out.add(e.getValue());
        }
        return Map.of("count", humans + known, "names", out.stream().limit(limit).toList());
    }
}
