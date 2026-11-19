package com.ssafy.seoulisland.agent;

import java.util.List;
import java.util.Map;
import java.util.UUID;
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
    /** 시연 계정만 나현을 말 없이 동행시킨다. 서버에서 다시 확인해 클라이언트 우회 호출은 막는다. */
    @PostMapping("/scripted-follow") public Map<String,Object> scriptedFollow(@CurrentPlayer PlayerPrincipal me){
        if(!ScriptedCompanionPolicy.isPresenter(me.nickname())) throw new com.ssafy.seoulisland.mvp.ApiProblem(403,"SCRIPTED_COMPANION_FORBIDDEN","이 동행은 시연 계정에서만 시작할 수 있어요.");
        return conversations.startScriptedFollow(me.playerId());
    }
    @PostMapping("/scripted-ride") public Map<String,Object> scriptedRide(@CurrentPlayer PlayerPrincipal me){
        if(!ScriptedCompanionPolicy.isPresenter(me.nickname())) throw new com.ssafy.seoulisland.mvp.ApiProblem(403,"SCRIPTED_COMPANION_FORBIDDEN","이 동행은 시연 계정에서만 시작할 수 있어요.");
        return conversations.startScriptedRide(me.playerId());
    }
    public record ScriptedHome(UUID spaceId) {}
    @PostMapping("/scripted-home") public Map<String,Object> scriptedHome(@CurrentPlayer PlayerPrincipal me,@RequestBody ScriptedHome request){
        if(!ScriptedCompanionPolicy.isPresenter(me.nickname())) throw new com.ssafy.seoulisland.mvp.ApiProblem(403,"SCRIPTED_COMPANION_FORBIDDEN","이 동행은 시연 계정에서만 시작할 수 있어요.");
        return conversations.startScriptedHome(me.playerId(),request==null?null:request.spaceId());
    }
    @PostMapping("/scripted-stairs") public Map<String,Object> scriptedStairs(@CurrentPlayer PlayerPrincipal me){
        if(!ScriptedCompanionPolicy.isPresenter(me.nickname())) throw new com.ssafy.seoulisland.mvp.ApiProblem(403,"SCRIPTED_COMPANION_FORBIDDEN","이 동행은 시연 계정에서만 시작할 수 있어요.");
        return conversations.startScriptedStairs(me.playerId());
    }
    @PostMapping("/scripted-race") public Map<String,Object> scriptedRace(@CurrentPlayer PlayerPrincipal me){
        if(!ScriptedCompanionPolicy.isPresenter(me.nickname())) throw new com.ssafy.seoulisland.mvp.ApiProblem(403,"SCRIPTED_COMPANION_FORBIDDEN","이 동행은 시연 계정에서만 시작할 수 있어요.");
        return conversations.startScriptedRace(me.playerId());
    }
    @PostMapping("/address") public Map<String,Object> address(@CurrentPlayer PlayerPrincipal me,@RequestBody AgentConversation.Address r){return conversations.address(me.playerId(),r);}
    @PostMapping("/turn") public Map<String,Object> turn(@CurrentPlayer PlayerPrincipal me,@RequestBody AgentConversation.Turn r){return conversations.turn(me.playerId(),r);}
    @PostMapping("/keepalive") public Map<String,Object> keepalive(@CurrentPlayer PlayerPrincipal me,@RequestBody AgentConversation.Close r){return conversations.keepalive(me.playerId(),r);}
    @PostMapping("/close") public void close(@CurrentPlayer PlayerPrincipal me,@RequestBody AgentConversation.Close r){conversations.close(me.playerId(),r);}
}
