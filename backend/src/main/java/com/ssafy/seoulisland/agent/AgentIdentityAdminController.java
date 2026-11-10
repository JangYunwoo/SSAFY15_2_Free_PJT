package com.ssafy.seoulisland.agent;

import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.admin.AdminAuditLog;
import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.admin.AdminWrite;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/**
 * 에이전트 정체성 관리 (작업지시 5번).
 * <ul>
 *   <li>GET  /api/v1/admin/agents/identity — 외국어권 수 · 비율 · 목표 30% (150명이면 45명) · 숫자 꼬리 닉네임 수</li>
 *   <li>GET  /api/v1/admin/agents/nicknames/digit-tail?seed= — 숫자 꼬리 닉네임 정리 미리보기 (바꾸지 않음)</li>
 *   <li>POST /api/v1/admin/agents/nicknames/digit-tail/apply { seed, playerIds? } — 같은 계산으로 적용 (id · 로그인 id 그대로) · 감사 기록</li>
 * </ul>
 */
@RestController
public class AgentIdentityAdminController {

    private final AgentNicknameCleanup cleanup;
    private final AdminGuard admins;
    private final AdminAuditLog audit;
    private final JdbcClient db;

    public AgentIdentityAdminController(AgentNicknameCleanup cleanup, AdminGuard admins, AdminAuditLog audit, JdbcClient db) {
        this.cleanup = cleanup;
        this.admins = admins;
        this.audit = audit;
        this.db = db;
    }

    public record Apply(Long seed, List<UUID> playerIds) {
    }

    @GetMapping("/api/v1/admin/agents/identity")
    public Map<String, Object> identity(@CurrentPlayer PlayerPrincipal me) {
        admins.require(me.accountId());
        long cards = db.sql("SELECT count(*) FROM agent_cards WHERE enabled").query(Long.class).single();
        long foreign = db.sql("SELECT count(*) FROM agent_cards WHERE enabled AND coalesce(card->>'locale','ko-KR') <> 'ko-KR'").query(Long.class).single();
        int target = db.sql("SELECT population_target FROM agent_workforce WHERE id=1").query(Integer.class).optional().orElse(150);
        double share = cards == 0 ? 0 : (double) foreign / cards;
        return Map.of("cards", cards, "foreign", foreign, "foreignShare", Math.round(share * 1000) / 1000.0, "foreignTarget", AgentIdentity.FOREIGN_TARGET,
                "foreignTargetCount", (int) Math.round(target * AgentIdentity.FOREIGN_TARGET), "nextForeignChance",
                Math.round(AgentIdentity.foreignChance(cards == 0 ? null : share) * 100) / 100.0, "digitTail", cleanup.digitTailed().size());
    }

    @GetMapping("/api/v1/admin/agents/nicknames/digit-tail")
    public Map<String, Object> preview(@CurrentPlayer PlayerPrincipal me, @RequestParam(defaultValue = "20261108") long seed) {
        admins.require(me.accountId());
        return cleanup.preview(seed);
    }

    @AdminWrite("AGENT_NICKNAME_CLEANUP")
    @PostMapping("/api/v1/admin/agents/nicknames/digit-tail/apply")
    public Map<String, Object> apply(@CurrentPlayer PlayerPrincipal me, @RequestBody(required = false) Apply body) {
        admins.require(me.accountId());
        long seed = body == null || body.seed() == null ? 20261108L : body.seed();
        Set<UUID> only = body == null || body.playerIds() == null ? Set.of() : new HashSet<>(body.playerIds());
        Map<String, Object> result = cleanup.apply(seed, only);
        audit.record(me.playerId(), "AGENT_NICKNAME_CLEANUP", "AGENT", null, "숫자 꼬리 닉네임 정리",
                Map.of("renamed", result.get("renamed"), "seed", seed));
        return result;
    }
}
