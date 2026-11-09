package com.ssafy.seoulisland.agent;

import java.util.Map;
import java.util.UUID;

import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/**
 * 사회 약속 · 자리 예약 API (로드맵 14단계).
 *
 * <pre>
 * POST   /api/v1/agent/social-plans                  { correlationId, activity, place, game?, scheduledAt?, invitees[], expiresInMinutes? }
 * POST   /api/v1/agent/social-plans/{id}/respond     { response: ACCEPTED|DECLINED|LEFT }   겹치면 409 PLAN_CONFLICT
 * POST   /api/v1/agent/social-plans/{id}/status      { status }                             전이 규칙 밖이면 409 INVALID_TRANSITION
 * GET    /api/v1/agent/social-plans/mine            재시작 복원
 * POST   /api/v1/agent/spots/reserve                 { activity, place?, near, avoid[], correlationId, leaseSeconds?, exclude[]? }
 * POST   /api/v1/agent/spots/{spotId}/renew          lease 연장
 * DELETE /api/v1/agent/spots/{spotId}                반납
 * DELETE /api/v1/agent/spots                         내 예약 모두 반납 (실행기 재시작 · 퇴근)
 * renew 응답 { renewed:false, yield:true }            사람이 그 자리에 들어옴 → 다른 자리로
 * GET    /api/v1/admin/agents/social-metrics?hours=24   관리자
 * </pre>
 */
@RestController
public class AgentSocialPlansController {

    private final AgentSocialPlans plans;
    private final AdminGuard admins;

    public AgentSocialPlansController(AgentSocialPlans plans, AdminGuard admins) {
        this.plans = plans;
        this.admins = admins;
    }

    @PostMapping("/api/v1/agent/social-plans")
    public Map<String, Object> propose(@CurrentPlayer PlayerPrincipal me, @RequestBody AgentSocialPlans.ProposeRequest req) {
        return plans.propose(me.playerId(), req);
    }

    @PostMapping("/api/v1/agent/social-plans/{id}/respond")
    public Map<String, Object> respond(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id, @RequestBody AgentSocialPlans.RespondRequest req) {
        return plans.respond(me.playerId(), id, req);
    }

    @PostMapping("/api/v1/agent/social-plans/{id}/status")
    public Map<String, Object> status(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id, @RequestBody AgentSocialPlans.StatusRequest req) {
        return plans.status(me.playerId(), id, req);
    }

    @GetMapping("/api/v1/agent/social-plans/mine")
    public Map<String, Object> mine(@CurrentPlayer PlayerPrincipal me) {
        return plans.mine(me.playerId());
    }

    /** 줄에서 나가기 (자리를 포기하고 다른 일로) */
    @DeleteMapping("/api/v1/agent/spots/queue")
    public Map<String, Object> leaveQueue(@CurrentPlayer PlayerPrincipal me, @RequestParam String place,
            @RequestParam String activity) {
        return plans.leaveQueue(me.playerId(), place, activity);
    }

    @PostMapping("/api/v1/agent/spots/reserve")
    public Map<String, Object> reserve(@CurrentPlayer PlayerPrincipal me, @RequestBody AgentSocialPlans.ReserveRequest req) {
        return plans.reserve(me.playerId(), req);
    }

    @PostMapping("/api/v1/agent/spots/{spotId}/renew")
    public Map<String, Object> renew(@CurrentPlayer PlayerPrincipal me, @PathVariable String spotId, @RequestParam(required = false) Integer leaseSeconds) {
        return plans.renew(me.playerId(), spotId, leaseSeconds);
    }

    @DeleteMapping("/api/v1/agent/spots")
    public Map<String, Object> releaseAll(@CurrentPlayer PlayerPrincipal me) {
        return plans.releaseAll(me.playerId());
    }

    @DeleteMapping("/api/v1/agent/spots/{spotId}")
    public Map<String, Object> release(@CurrentPlayer PlayerPrincipal me, @PathVariable String spotId) {
        return plans.release(me.playerId(), spotId);
    }

    @GetMapping("/api/v1/admin/agents/social-metrics")
    public Map<String, Object> metrics(@CurrentPlayer PlayerPrincipal me, @RequestParam(defaultValue = "24") int hours) {
        admins.require(me.accountId());
        return plans.metrics(hours);
    }
}
