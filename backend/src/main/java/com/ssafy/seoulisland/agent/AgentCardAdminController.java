package com.ssafy.seoulisland.agent;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.admin.AdminAuditLog;
import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.admin.AdminWrite;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 에이전트 카드 관리 API (2026-11-09).
 *
 * <pre>
 * GET    /api/v1/admin/agents/names                 { agents:[{ loginId, nickname, enabled, playerId? }] }  이름만 (빠름)
 * GET    /api/v1/admin/agents/cards/{loginId}       { loginId, nickname, enabled, playerId?, card }
 * PUT    /api/v1/admin/agents/cards/{loginId}       { card, reason }  카드 수정 (로그인 id 유지)
 * DELETE /api/v1/admin/agents/cards/{loginId}?reason=…   카드 삭제 + 가입한 계정 DELETED
 * POST   /api/v1/admin/agents/import               { cards:[…], reason }  JSON · SQL 에서 꺼낸 카드 여러 장 만들기
 * GET    /api/v1/admin/agents/{playerId}/row        상세 화면 머리 줄 (이 에이전트만 계산)
 * </pre>
 */
@RestController
public class AgentCardAdminController {

    private final AgentCardAdmin cards;
    private final AgentBoardPage pages;
    private final AgentAccounts accounts;
    private final JdbcClient db;
    private final AdminGuard admins;
    private final AdminAuditLog audit;

    public AgentCardAdminController(AgentCardAdmin cards, AgentBoardPage pages, AgentAccounts accounts, JdbcClient db, AdminGuard admins,
            AdminAuditLog audit) {
        this.cards = cards;
        this.pages = pages;
        this.accounts = accounts;
        this.db = db;
        this.admins = admins;
        this.audit = audit;
    }

    public record CardEdit(Map<String, Object> card, String reason) {
    }

    public record CardImport(List<Map<String, Object>> cards, String reason) {
    }

    @GetMapping("/api/v1/admin/agents/names")
    public Map<String, Object> names(@CurrentPlayer PlayerPrincipal me) {
        admins.require(me.accountId());
        return Map.of("agents", cards.names());
    }

    @GetMapping("/api/v1/admin/agents/cards/{loginId}")
    public Map<String, Object> card(@CurrentPlayer PlayerPrincipal me, @PathVariable String loginId) {
        admins.require(me.accountId());
        return cards.card(loginId);
    }

    @AdminWrite("AGENT_CARD_UPDATE")
    @PutMapping("/api/v1/admin/agents/cards/{loginId}")
    public Map<String, Object> update(@CurrentPlayer PlayerPrincipal me, @PathVariable String loginId, @RequestBody CardEdit req) {
        admins.require(me.accountId());
        String reason = reason(req == null ? null : req.reason());
        Map<String, Object> result = cards.update(loginId, req.card());
        audit.record(me.playerId(), "AGENT_CARD_UPDATE", "AGENT_CARD", loginId, reason, Map.of("nickname", result.get("nickname")));
        pages.invalidate();
        return result;
    }

    @AdminWrite("AGENT_CARD_DELETE")
    @DeleteMapping("/api/v1/admin/agents/cards/{loginId}")
    public Map<String, Object> delete(@CurrentPlayer PlayerPrincipal me, @PathVariable String loginId,
            @RequestParam(required = false) String reason) {
        admins.require(me.accountId());
        String why = reason(reason);
        Map<String, Object> result = cards.delete(loginId);
        audit.record(me.playerId(), "AGENT_CARD_DELETE", "AGENT_CARD", loginId, why, result);
        pages.invalidate();
        return result;
    }

    @AdminWrite("AGENT_CREATE")
    @PostMapping("/api/v1/admin/agents/import")
    public Map<String, Object> importCards(@CurrentPlayer PlayerPrincipal me, @RequestBody CardImport req) {
        admins.require(me.accountId());
        String reason = reason(req == null ? null : req.reason());
        Map<String, Object> result = cards.importCards(req.cards());
        audit.record(me.playerId(), "AGENT_CREATE", "AGENT_CARD", null, reason,
                Map.of("created", result.get("created"), "failed", result.get("failed")));
        pages.invalidate();
        return result;
    }

    @GetMapping("/api/v1/admin/agents/{playerId}/row")
    public Map<String, Object> row(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID playerId) {
        admins.require(me.accountId());
        if (!accounts.agentIdsAmong(List.of(playerId)).contains(playerId)) throw new ApiProblem(404, "AGENT_NOT_FOUND", "없는 에이전트입니다.");
        String nickname = db.sql("SELECT nickname FROM players WHERE id=?").param(playerId).query(String.class).single();
        return pages.one(playerId, nickname);
    }

    private static String reason(String value) {
        String reason = value == null ? "" : value.strip();
        if (reason.length() < 2 || reason.length() > 500) throw new ApiProblem(400, "INVALID_REASON", "사유는 2~500자입니다.");
        return reason;
    }
}
