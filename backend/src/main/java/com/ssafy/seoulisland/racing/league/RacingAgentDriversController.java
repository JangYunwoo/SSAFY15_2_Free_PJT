package com.ssafy.seoulisland.racing.league;

import java.util.List;
import java.util.Map;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/**
 * 레이싱 "AI로 채우기" 에이전트 (로그인 필요). 받은 에이전트는 잠시 이 회원에게 묶이고, 판을 만들 때 그 id 를 실어 보낸다.
 * <pre>GET /api/v1/racing/agent-drivers?count=N → { drivers: [{ id, name, look }] } (N ≤ 21, 쉬는 에이전트가 모자라면 그만큼만)</pre>
 */
@RestController
@RequestMapping("/api/v1/racing/agent-drivers")
public class RacingAgentDriversController {
    private final RacingAgentDrivers drivers;

    public RacingAgentDriversController(RacingAgentDrivers drivers) {
        this.drivers = drivers;
    }

    @GetMapping
    Map<String, List<RacingAgentDrivers.AgentDriver>> drivers(@CurrentPlayer PlayerPrincipal me, @RequestParam(defaultValue = "0") int count) {
        return Map.of("drivers", drivers.pick(me.playerId(), count));
    }
}
