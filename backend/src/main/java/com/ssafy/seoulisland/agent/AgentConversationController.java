package com.ssafy.seoulisland.agent;

import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.*;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

@RestController
@RequestMapping("/api/v1/agent-conversations")
public class AgentConversationController {
    private final AgentConversation conversations;
    public AgentConversationController(AgentConversation conversations){this.conversations=conversations;}
    @GetMapping("/nearby") public Map<String,Object> nearby(@CurrentPlayer PlayerPrincipal me){return Map.of("items",conversations.nearby(me.playerId()));}
    @PostMapping("/session") public Map<String,Object> open(@CurrentPlayer PlayerPrincipal me,@RequestBody AgentConversation.Open r){return conversations.open(me.playerId(),r);}
    @PostMapping("/address") public Map<String,Object> address(@CurrentPlayer PlayerPrincipal me,@RequestBody AgentConversation.Address r){return conversations.address(me.playerId(),r);}
    @PostMapping("/turn") public Map<String,Object> turn(@CurrentPlayer PlayerPrincipal me,@RequestBody AgentConversation.Turn r){return conversations.turn(me.playerId(),r);}
    @PostMapping("/keepalive") public Map<String,Object> keepalive(@CurrentPlayer PlayerPrincipal me,@RequestBody AgentConversation.Close r){return conversations.keepalive(me.playerId(),r);}
    @PostMapping("/close") public void close(@CurrentPlayer PlayerPrincipal me,@RequestBody AgentConversation.Close r){conversations.close(me.playerId(),r);}
}
