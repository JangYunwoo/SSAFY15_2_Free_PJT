package com.ssafy.seoulisland.racing.league;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.CarBuild;
import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.CarBuilds;
import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.ResultRequest;
import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.ResultResponse;
import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.StartRequest;
import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.StartResponse;

/**
 * 레이싱 리그 기록 (회원만, CSRF 검사 — SecurityConfig).
 *
 * <pre>
 * POST /api/v1/racing/races/start  { raceId, tier, carId, carKey, stats, mapId, laps, aiCount } → 200 { raceId, startedAt, refLap }
 *                                  기록하지 않는 맵(풀 밖 시드 등) 400 RACING_MAP_NOT_RECORDABLE
 * POST /api/v1/racing/races        Idempotency-Key 필수, { raceId, dnf, finishRank, finishTime, splits[{lap, sector, t}] }
 *                                  → 200 (재전송 replay=true) · 티켓 없음/남의 것 409 RACE_NOT_STARTED ·
 *                                  구간 순서 409 RACE_CHECKPOINT_ORDER · 너무 빠름 409 RACE_TOO_FAST
 * GET  /api/v1/racing/builds       내 티어 × 차 스탯 분배
 * PUT  /api/v1/racing/builds       { tier, carKey, stats, source } 하나 저장
 * </pre>
 */
@RestController
@RequestMapping("/api/v1/racing")
public class RacingLeagueController {
    private final RacingLeagueService service;

    public RacingLeagueController(RacingLeagueService service) {
        this.service = service;
    }

    @PostMapping("/races/start")
    StartResponse start(@CurrentPlayer PlayerPrincipal me, @RequestBody(required = false) StartRequest body) {
        return service.start(me.playerId(), body);
    }

    @PostMapping("/races")
    ResultResponse submit(@CurrentPlayer PlayerPrincipal me,
            @RequestHeader(value = "Idempotency-Key", required = false) String key,
            @RequestBody(required = false) ResultRequest body) {
        RacingLeagueService.requireKey(key);
        return service.submit(me.playerId(), key, body);
    }

    @GetMapping("/builds")
    CarBuilds builds(@CurrentPlayer PlayerPrincipal me) {
        return service.builds(me.playerId());
    }

    @PutMapping("/builds")
    CarBuild saveBuild(@CurrentPlayer PlayerPrincipal me, @RequestBody(required = false) CarBuild body) {
        return service.saveBuild(me.playerId(), body);
    }
}
