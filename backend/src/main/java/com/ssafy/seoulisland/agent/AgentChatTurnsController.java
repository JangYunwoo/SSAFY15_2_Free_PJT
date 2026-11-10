package com.ssafy.seoulisland.agent;

import java.util.Map;

import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/**
 * POST /api/v1/agent/chat/claim { kind: reply|opener, messageId?, speaker?, text?, target? }
 *   → { granted, reason, relation, tone }  에이전트만. 말하기 전에 차례를 얻는다 (한 메시지 한 명 · 빈도 제한 · 관계)
 */
@RestController
public class AgentChatTurnsController {

    private final AgentChatTurns turns;

    public AgentChatTurnsController(AgentChatTurns turns) {
        this.turns = turns;
    }

    @PostMapping("/api/v1/agent/chat/claim")
    public Map<String, Object> claim(@CurrentPlayer PlayerPrincipal me, @RequestBody(required = false) AgentChatTurns.ClaimRequest req) {
        return turns.claim(me.playerId(), req == null ? new AgentChatTurns.ClaimRequest("reply", null, null, null, null) : req);
    }
}
