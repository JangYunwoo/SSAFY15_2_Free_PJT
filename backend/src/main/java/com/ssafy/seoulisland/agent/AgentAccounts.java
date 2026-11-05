package com.ssafy.seoulisland.agent;

import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * 어떤 계정이 AI 에이전트 유저인가 (설계 docs/designs/ai-agent-users.md).
 *
 * <p>에이전트는 보통 회원으로 가입 · 로그인한다 (agents/runner.mjs). 서버는 로그인 아이디 목록
 * ({@code app.agents.login-ids}, 쉼표)으로만 알아본다 — 다른 유저에게는 아무 표시도 없다.
 */
@Component
public class AgentAccounts {

    private final JdbcClient db;
    private final List<String> loginIds;
    private final Map<UUID, Boolean> cache = new ConcurrentHashMap<>();

    public AgentAccounts(JdbcClient db,
            @Value("${app.agents.login-ids:daesan01,wakachika,wakanda4ever}") String loginIds) {
        this.db = db;
        this.loginIds = Arrays.stream(loginIds.split(",")).map(String::trim).filter(s -> !s.isEmpty()).toList();
    }

    /** 이 플레이어가 에이전트인가 (한 번 확인하면 기억 — 아이디는 바뀌지 않는다) */
    public boolean isAgent(UUID playerId) {
        if (playerId == null || loginIds.isEmpty()) {
            return false;
        }
        return cache.computeIfAbsent(playerId, id -> db.sql("""
                SELECT EXISTS(SELECT 1 FROM players p JOIN auth_identities ai ON ai.account_id = p.account_id
                WHERE p.id = :id AND ai.provider = 'LOCAL' AND ai.provider_subject IN (:ids))
                """).param("id", id).param("ids", loginIds).query(Boolean.class).single());
    }

    /** 에이전트 플레이어 (관리자 화면용): playerId · 닉네임 · 지갑 */
    public List<Map<String, Object>> players() {
        if (loginIds.isEmpty()) {
            return List.of();
        }
        return db.sql("""
                SELECT p.id, p.nickname, p.coin_balance FROM players p JOIN auth_identities ai ON ai.account_id = p.account_id
                WHERE ai.provider = 'LOCAL' AND ai.provider_subject IN (:ids) ORDER BY p.nickname
                """).param("ids", loginIds).query((rs, i) -> Map.<String, Object>of(
                "playerId", rs.getObject("id", UUID.class),
                "nickname", rs.getString("nickname"),
                "coins", rs.getLong("coin_balance"))).list();
    }
}
