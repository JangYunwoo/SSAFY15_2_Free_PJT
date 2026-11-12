package com.ssafy.seoulisland.agent;

import java.util.Map;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/**
 * AI 시민 Planner 로컬 Qwen 연결 (docs/agents/ai-citizen-local-qwen-connection.md). 허락한 시민 에이전트 세션만.
 *
 * <pre>
 * GET  /api/v1/agent/ai-citizen/planner-model/status   → { relayOnline, gateMode, model }   (질문 없이 연결 확인)
 * POST /api/v1/agent/ai-citizen/planner-model { model?, promptVersion?, messages:[{role,content}], format }
 *                                                       → 200 { content, model, latencyMs }
 *                                                       | 400 INVALID_PLANNER_REQUEST · MODEL_NOT_ALLOWED
 *                                                       | 403 NOT_AN_AGENT · AI_CITIZEN_NOT_TARGET
 *                                                       | 503 AI_CITIZEN_RELAY_OFF · MODEL_UNAVAILABLE · MODEL_TIMEOUT · MODEL_BUSY · MODEL_ERROR · MODEL_SKIPPED
 * </pre>
 * 게임 상태를 바꾸지 않는다. 판단 기록은 기존 POST /api/v1/agent/decide 로 따로 남긴다.
 */
@RestController
public class AgentAiCitizenPlannerController {

    private final AgentAiCitizenPlannerRelay relay;

    public AgentAiCitizenPlannerController(AgentAiCitizenPlannerRelay relay) {
        this.relay = relay;
    }

    @GetMapping("/api/v1/agent/ai-citizen/planner-model/status")
    public Map<String, Object> status(@CurrentPlayer PlayerPrincipal me) {
        return relay.status(me.playerId());
    }

    @PostMapping("/api/v1/agent/ai-citizen/planner-model")
    public Map<String, Object> ask(@CurrentPlayer PlayerPrincipal me, @RequestBody AgentAiCitizenPlannerRelay.PlanRequest req) {
        return relay.ask(me.playerId(), req);
    }
}
