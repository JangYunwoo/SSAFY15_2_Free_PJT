package com.ssafy.seoulisland.racing.league;

import java.util.List;
import java.util.UUID;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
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
    private final F1LapCheckService laps;

    public F1GrandPrixController(F1GrandPrixService service, F1LapCheckService laps) {
        this.service = service;
        this.laps = laps;
    }

    /** 판 시작 (멀티 방장 · 혼자): 랩 검증용 raceId (서버 시각이 출발 시각) */
    @PostMapping("/races")
    F1LapCheckService.Race createRace(@CurrentPlayer PlayerPrincipal me, @RequestBody(required = false) F1LapCheckService.NewRace body) {
        return laps.createRace(me.playerId(), body);
    }

    /** 랩 보고: 방장은 모든 사람 랩(HOST), 각자 자기 랩(SELF). 두 보고가 0.5초 안이면 검증됨, 방장 · 혼자 SELF 는 서버 시간으로. */
    @PostMapping("/races/{raceId}/laps")
    F1LapCheckService.LapResult reportLap(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID raceId,
            @RequestBody(required = false) F1LapCheckService.LapReport body) {
        return laps.report(me.playerId(), raceId, body);
    }

    /** 검증된 최고 랩 순위 (차 · 서킷 키) */
    @GetMapping("/rankings")
    List<F1LapCheckService.RankingEntry> ranking(@RequestParam String key, @RequestParam(defaultValue = "10") int size) {
        return laps.ranking(key, size);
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
