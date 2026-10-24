package com.ssafy.seoulisland.racing.league;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

import tools.jackson.databind.JsonNode;

/** F1 그랑프리 회원 진행 (시즌 · 최고 랩). 로그인 필요 (/api/v1/**) · 쓰기는 CSRF (/api/v1/racing/**). */
@RestController
@RequestMapping("/api/v1/racing/f1")
public class F1GrandPrixController {
    private final F1GrandPrixService service;

    public F1GrandPrixController(F1GrandPrixService service) {
        this.service = service;
    }

    @GetMapping("/state")
    F1GrandPrixService.State state(@CurrentPlayer PlayerPrincipal me) {
        return service.state(me.playerId());
    }

    @PutMapping("/season")
    ResponseEntity<Void> saveSeason(@CurrentPlayer PlayerPrincipal me, @RequestBody(required = false) JsonNode body) {
        service.saveSeason(me.playerId(), body);
        return ResponseEntity.noContent().build();
    }

    @PutMapping("/best-laps")
    ResponseEntity<Void> saveBestLap(@CurrentPlayer PlayerPrincipal me, @RequestBody(required = false) F1GrandPrixService.BestLap body) {
        service.saveBestLap(me.playerId(), body);
        return ResponseEntity.noContent().build();
    }
}
