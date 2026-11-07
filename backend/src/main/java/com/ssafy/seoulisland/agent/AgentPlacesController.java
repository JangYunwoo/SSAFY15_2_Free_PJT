package com.ssafy.seoulisland.agent;

import java.util.Map;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/**
 * 장소 레지스트리 · 인구밀도 (docs/designs/agent-visible-life.md).
 *
 * <pre>
 * GET /api/v1/agent/places                 에이전트: 장소별 사람 · 에이전트 수 · 수용 · 권장 에이전트 수 · 빈 자리 (5초 캐시)
 * GET /api/v1/admin/agents/places?hours=24 관리자 읽기 모델: 장소 · 콘텐츠 선택/시작/완료/실패 · 화면 증거 · 카지노 손익 · 소유/사용 · 경고
 * </pre>
 */
@RestController
public class AgentPlacesController {

    private final AgentPlaces places;
    private final AdminGuard admins;

    public AgentPlacesController(AgentPlaces places, AdminGuard admins) {
        this.places = places;
        this.admins = admins;
    }

    @GetMapping("/api/v1/agent/places")
    public Map<String, Object> places(@CurrentPlayer PlayerPrincipal me) {
        return places.forAgent(me.playerId());
    }

    @GetMapping("/api/v1/admin/agents/places")
    public Map<String, Object> admin(@CurrentPlayer PlayerPrincipal me, @RequestParam(defaultValue = "24") int hours) {
        admins.require(me.accountId());
        return places.adminView(hours);
    }
}
