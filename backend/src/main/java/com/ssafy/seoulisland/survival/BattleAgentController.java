package com.ssafy.seoulisland.survival;

import java.util.LinkedHashMap;
import java.util.Map;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.agent.AgentAccounts;
import com.ssafy.seoulisland.agent.AgentGameSkill;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 배틀 상주 에이전트 (작업지시 3번 "배틀그라운드 상시 매칭 인원"). 배틀이 도는 ARENA 노드에서만.
 * <ul>
 *   <li>POST /api/v1/survival/battle/agent/seat — 에이전트가 상주 방(공개 빠른 매칭 방)에 실제로 앉는다 (준비 완료)</li>
 *   <li>GET  /api/v1/survival/battle/agent/me — 내 상주 방 단계 (waiting · countdown · playing · finished) · 사람 · 에이전트 수 · 내 성적</li>
 *   <li>POST /api/v1/survival/battle/agent/leave — 나가기 (다른 콘텐츠로 순환)</li>
 *   <li>GET  /api/v1/survival/battle/agent/admin — 관리자: 상주 방들 + 배틀 숙련도 · 최근 성장 기록</li>
 * </ul>
 */
@com.ssafy.seoulisland.ops.role.ConditionalOnAppRole(com.ssafy.seoulisland.ops.role.AppRole.ARENA)
@RestController
@RequestMapping("/api/v1/survival/battle/agent")
public class BattleAgentController {

    private final BattleService battle;
    private final AgentAccounts accounts;
    private final AdminGuard admins;
    private final ObjectProvider<AgentGameSkill> skills;

    public BattleAgentController(BattleService battle, AgentAccounts accounts, AdminGuard admins, ObjectProvider<AgentGameSkill> skills) {
        this.battle = battle;
        this.accounts = accounts;
        this.admins = admins;
        this.skills = skills;
    }

    private void requireAgent(PlayerPrincipal me) {
        if (!accounts.isAgent(me.playerId())) throw new ApiProblem(403, "AGENT_ONLY", "에이전트 계정만 사용할 수 있습니다.");
    }

    @PostMapping("/seat")
    public Map<String, Object> seat(@CurrentPlayer PlayerPrincipal me) {
        requireAgent(me);
        return battle.seatResident(me.playerId(), me.nickname());
    }

    @GetMapping("/me")
    public ResponseEntity<Map<String, Object>> me(@CurrentPlayer PlayerPrincipal me) {
        requireAgent(me);
        Map<String, Object> state = battle.residentState(me.playerId());
        return state == null ? ResponseEntity.noContent().build() : ResponseEntity.ok(state);
    }

    @PostMapping("/leave")
    public Map<String, Object> leave(@CurrentPlayer PlayerPrincipal me) {
        requireAgent(me);
        Map<String, Object> state = battle.residentState(me.playerId());
        if (state != null) battle.leave(me.playerId(), (java.util.UUID) state.get("roomId"));
        return Map.of("left", state != null);
    }

    /**
     * 정상 참여 거절(상주 방 만석 · 교대 쉼 · 다른 방에 앉음 409 ARENA_FULL, 에이전트 아님 403 …)은 선언한 상태 그대로 { code, message[, details] }.
     * 화면용 BattleController 와 같은 모양. 처리 못 한 예외(진짜 장애)는 여기서 잡지 않으므로 공통 처리기가 그대로 5xx 로 낸다.
     */
    @ExceptionHandler(ApiProblem.class)
    ResponseEntity<Map<String, Object>> problem(ApiProblem error) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("code", error.code());
        body.put("message", error.getMessage());
        if (error.details() != null && !error.details().isEmpty()) body.put("details", error.details());
        return ResponseEntity.status(error.status()).body(body);
    }

    @GetMapping("/admin")
    public Map<String, Object> admin(@CurrentPlayer PlayerPrincipal me, @RequestParam(defaultValue = "50") int limit) {
        admins.require(me.accountId());
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("rooms", battle.residentRooms());
        AgentGameSkill s = skills.getIfAvailable();
        out.put("skill", s == null ? null : s.adminView("battle", limit));
        return out;
    }
}
