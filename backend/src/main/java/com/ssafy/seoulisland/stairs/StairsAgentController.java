package com.ssafy.seoulisland.stairs;

import java.util.*;
import org.springframework.web.bind.annotation.*;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

@RestController
@com.ssafy.seoulisland.ops.role.ConditionalOnAppRole(com.ssafy.seoulisland.ops.role.AppRole.MAIN)
public class StairsAgentController {
    final StairsAgentCohorts cohorts;
    public StairsAgentController(StairsAgentCohorts cohorts){this.cohorts=cohorts;}
    @GetMapping("/api/v1/stairs/rooms/{room}/agents") public Object eligible(@CurrentPlayer PlayerPrincipal p,@PathVariable UUID room){return Map.of("items",cohorts.eligible(p.playerId(),room));}
    @PostMapping("/api/v1/stairs/rooms/{room}/agents") public Object invite(@CurrentPlayer PlayerPrincipal p,@PathVariable UUID room,@RequestBody StairsAgentCohorts.Invite request){return cohorts.invite(p.playerId(),room,request);}
    @GetMapping("/api/v1/agent/stairs/invitations") public Object invitations(@CurrentPlayer PlayerPrincipal p,@RequestParam long fencingToken){return Map.of("items",cohorts.invitations(p.playerId(),fencingToken));}
    @PostMapping("/api/v1/agent/stairs/{room}/join") public Object join(@CurrentPlayer PlayerPrincipal p,@PathVariable UUID room,@RequestBody StairsAgentCohorts.Join request){return cohorts.join(p,room,request);}
    @PostMapping("/api/v1/agent/stairs/{room}/report") public Object report(@CurrentPlayer PlayerPrincipal p,@PathVariable UUID room,@RequestBody StairsAgentCohorts.Report request){return cohorts.report(p.playerId(),room,request);}
    @GetMapping("/api/v1/agent/stairs/state") public Object state(@CurrentPlayer PlayerPrincipal p,@RequestParam long fencingToken){return cohorts.state(p.playerId(),fencingToken);}
    @PostMapping("/api/v1/agent/stairs/{room}/leave") public Object leave(@CurrentPlayer PlayerPrincipal p,@PathVariable UUID room,@RequestBody StairsAgentCohorts.Join request){cohorts.leave(p.playerId(),room,request.fencingToken());return Map.of("ok",true);}
    @ExceptionHandler(com.ssafy.seoulisland.mvp.ApiProblem.class) public org.springframework.http.ResponseEntity<?> problem(com.ssafy.seoulisland.mvp.ApiProblem e){return org.springframework.http.ResponseEntity.status(e.status()).body(Map.of("code",e.code(),"message",e.getMessage()));}
    @ExceptionHandler(IllegalArgumentException.class) public org.springframework.http.ResponseEntity<?> invalid(IllegalArgumentException e){return org.springframework.http.ResponseEntity.badRequest().body(Map.of("code","STAIRS_INVALID_REQUEST","message",e.getMessage()));}
}
