package com.ssafy.seoulisland.agent;

import java.util.Map;
import org.springframework.web.bind.annotation.*;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

@RestController
public class AgentDemoPeerChatController {
    private final AgentDemoPeerChat chat;
    public AgentDemoPeerChatController(AgentDemoPeerChat chat){this.chat=chat;}
    public record Request(String partner,String activity) {}
    @PostMapping("/api/v1/agent/dialogue/demo-script")
    public Map<String,Object> script(@CurrentPlayer PlayerPrincipal me,@RequestBody Request request){return chat.script(me.playerId(),request.partner(),request.activity());}
}
