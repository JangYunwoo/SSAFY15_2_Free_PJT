package com.ssafy.seoulisland.story;
import java.util.*;
import org.springframework.web.bind.annotation.*;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

@RestController
public class AgentDrivingController {
    private final AgentDrivingService exams;
    public AgentDrivingController(AgentDrivingService exams){this.exams=exams;}
    @GetMapping("/api/v1/agent/driving/profile") public Map<String,Object> profile(@CurrentPlayer PlayerPrincipal me){return exams.profile(me.playerId());}
    @PostMapping("/api/v1/agent/driving/tests") public Map<String,Object> start(@CurrentPlayer PlayerPrincipal me){return exams.start(me.playerId());}
    @GetMapping("/api/v1/agent/driving/tests/{id}") public Map<String,Object> get(@CurrentPlayer PlayerPrincipal me,@PathVariable UUID id){return exams.get(me.playerId(),id);}
    @DeleteMapping("/api/v1/agent/driving/tests/{id}") public void cancel(@CurrentPlayer PlayerPrincipal me,@PathVariable UUID id){exams.cancel(me.playerId(),id);}
    @GetMapping("/api/v1/driving-exams/active") public Map<String,Object> active(){return Map.of("items",exams.active());}
}
