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
    public record ScriptedFollow(UUID targetId) {}
    /**
     * 더블클릭 동행. 시연 계정은 예전처럼 나현(대상 없음)도 된다. 그 밖의 유저는 app.agents.follow.enabled 일 때
     * 고른 주민과 말 없는 동행을 한다 (서버가 권한 · 상한을 다시 확인).
     */
    @PostMapping("/scripted-follow") public Map<String,Object> scriptedFollow(@CurrentPlayer PlayerPrincipal me,@RequestBody(required=false) ScriptedFollow request){
        boolean presenter=ScriptedCompanionPolicy.isPresenter(me.nickname());
        if(!presenter && !conversations.followEnabled()) throw new com.ssafy.seoulisland.mvp.ApiProblem(403,"SCRIPTED_COMPANION_FORBIDDEN","이 동행은 시연 계정에서만 시작할 수 있어요.");
        return conversations.startScriptedFollow(me.playerId(),request==null?null:request.targetId(),presenter);
    }
    private void requireFollower(PlayerPrincipal me){
        if(!ScriptedCompanionPolicy.isPresenter(me.nickname()) && !conversations.followEnabled()) throw new com.ssafy.seoulisland.mvp.ApiProblem(403,"SCRIPTED_COMPANION_FORBIDDEN","이 동행은 시연 계정에서만 시작할 수 있어요.");
    }
    @PostMapping("/scripted-ride") public Map<String,Object> scriptedRide(@CurrentPlayer PlayerPrincipal me){
        requireFollower(me);
        return conversations.startScriptedRide(me.playerId());
    }
    public record ScriptedHome(UUID spaceId) {}
    @PostMapping("/scripted-home") public Map<String,Object> scriptedHome(@CurrentPlayer PlayerPrincipal me,@RequestBody ScriptedHome request){
        requireFollower(me);
        return conversations.startScriptedHome(me.playerId(),request==null?null:request.spaceId());
    }
    @PostMapping("/scripted-stairs") public Map<String,Object> scriptedStairs(@CurrentPlayer PlayerPrincipal me){
        if(!ScriptedCompanionPolicy.isPresenter(me.nickname())) throw new com.ssafy.seoulisland.mvp.ApiProblem(403,"SCRIPTED_COMPANION_FORBIDDEN","이 동행은 시연 계정에서만 시작할 수 있어요.");
        return conversations.startScriptedStairs(me.playerId());
    }
    /** 현재 동행 중인 AI 주민은 누구나 63빌딩 이어달리기 방에 자동 주자로 함께 들어간다. */
    @PostMapping("/follow-stairs") public Map<String,Object> followStairs(@CurrentPlayer PlayerPrincipal me){
        return conversations.startFollowingStairs(me.playerId());
    }
    @PostMapping("/scripted-race") public Map<String,Object> scriptedRace(@CurrentPlayer PlayerPrincipal me){
        if(!ScriptedCompanionPolicy.isPresenter(me.nickname())) throw new com.ssafy.seoulisland.mvp.ApiProblem(403,"SCRIPTED_COMPANION_FORBIDDEN","이 동행은 시연 계정에서만 시작할 수 있어요.");
        return conversations.startScriptedRace(me.playerId());
    }
    /** 이름 부르기: 더블클릭 동행이 켜져 있으면 아무 일도 없다 (섬 채팅으로 그냥 나감). 시연 계정은 예전 그대로. */
    @PostMapping("/address") public Map<String,Object> address(@CurrentPlayer PlayerPrincipal me,@RequestBody AgentConversation.Address r){
        if(conversations.followEnabled() && !ScriptedCompanionPolicy.isPresenter(me.nickname()))return Map.of("handled",false);
        return conversations.address(me.playerId(),r);
    }
    @PostMapping("/turn") public Map<String,Object> turn(@CurrentPlayer PlayerPrincipal me,@RequestBody AgentConversation.Turn r){return conversations.turn(me.playerId(),r);}
    @PostMapping("/keepalive") public Map<String,Object> keepalive(@CurrentPlayer PlayerPrincipal me,@RequestBody AgentConversation.Close r){return conversations.keepalive(me.playerId(),r);}
    @PostMapping("/close") public void close(@CurrentPlayer PlayerPrincipal me,@RequestBody AgentConversation.Close r){conversations.close(me.playerId(),r);}
}
