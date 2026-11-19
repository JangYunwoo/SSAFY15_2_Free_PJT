package com.ssafy.seoulisland.agent;

import java.util.Map;
import java.util.UUID;
import org.springframework.web.bind.annotation.*;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

@RestController
public class AgentInteractionsController {
    private final AgentInteractions interactions;
    public AgentInteractionsController(AgentInteractions interactions){this.interactions=interactions;}
    @GetMapping("/api/v1/agent-conversations/interactions/{id}")
    public Map<String,Object> status(@CurrentPlayer PlayerPrincipal me,@PathVariable UUID id){return interactions.status(me.playerId(),id);}
    @PostMapping("/api/v1/agent-conversations/interactions/{id}/cancel")
    public Map<String,Object> cancel(@CurrentPlayer PlayerPrincipal me,@PathVariable UUID id){return interactions.cancelOwned(me.playerId(),id);}
    @PostMapping("/api/v1/agent-conversations/follow-action/fishing")
    public Map<String,Object> followFishing(@CurrentPlayer PlayerPrincipal me,@RequestBody Map<String,Object> body){return Map.of("following",interactions.followFishing(me.playerId(),String.valueOf(body==null?"off":body.getOrDefault("phase","off"))));}
    @GetMapping("/api/v1/agent/interactions/{id}")
    public Map<String,Object> runner(@CurrentPlayer PlayerPrincipal me,@PathVariable UUID id,@RequestParam long fencingToken){return interactions.runner(me.playerId(),id,fencingToken);}
    @PostMapping("/api/v1/agent/interactions/{id}")
    public Map<String,Object> report(@CurrentPlayer PlayerPrincipal me,@PathVariable UUID id,@RequestBody AgentInteractions.Report request){return interactions.report(me.playerId(),id,request);}
}
