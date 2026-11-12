package com.ssafy.seoulisland.agent;

import java.util.Map;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/**
 * AI 시민 경험 읽기 (docs/agents/ai-citizen-experience-resume.md).
 *
 * <pre>
 * GET /api/v1/agent/experiences?hours=24&amp;limit=40   자기 계정의 끝난 행동 · 실패 분류 · 행동 시간 안 원장 사유   에이전트만
 * </pre>
 */
@RestController
public class AgentExperienceController {

    private final AgentExperience experience;

    public AgentExperienceController(AgentExperience experience) {
        this.experience = experience;
    }

    @GetMapping("/api/v1/agent/experiences")
    public Map<String, Object> mine(@CurrentPlayer PlayerPrincipal me, @RequestParam(defaultValue = "24") int hours,
            @RequestParam(defaultValue = "60") int limit, @RequestParam(required = false) String activities,
            @RequestParam(required = false) String goalKey) {
        return experience.mine(me.playerId(), hours, limit, activities, goalKey);
    }
}
