package com.ssafy.seoulisland.racing.league;

import java.time.Instant;
import java.util.List;
import java.util.Map;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.CarBuild;
import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.CarBuilds;
import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.MapPage;
import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.ProfileView;
import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.RankingPage;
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
 *
 * 랭크 (4b)
 * POST /api/v1/racing/races/start  { mode: "ranked", raceId, carId, carKey, stats, tier? } → 맵 · 3랩 · AI 7 · ai[{name, time}] 은 서버가 정함
 *                                  tier 가 내 랭크 티어가 아니면 409 RACING_RANKED_TIER. 결과 응답에 rank(RP 변화) · standings
 * GET  /api/v1/racing/profile      { season, tier, rp, rpMax, series?, peakTier, rankedGames, rank? }
 * GET  /api/v1/racing/rankings     ?tier=&scope=all|friends|me&size= → 티어 RP 순위 (이번 시즌)
 * GET  /api/v1/racing/rankings/maps ?tier=&mapId=&scope=&size= → 맵 최고 랩
 *
 * 시즌 · 보상 (6a)
 * GET  /api/v1/racing/rewards              내 보상함 { season{id, startsAt, endsAt}, items[{code, kind, ref, label, season, coins, expiresAt, grantedAt}] }
 * GET  /api/v1/racing/public/titles        이름표 위 칭호 [{playerId, nickname, title, color, colorTarget, custom, expiresAt}] (손님도)
 * GET  /api/v1/racing/public/hall-of-fame  명예의 전당 동상 {season, playerId, nickname, rp} 또는 204 (손님도)
 * </pre>
 */
@RestController
@RequestMapping("/api/v1/racing")
public class RacingLeagueController {
    private final RacingLeagueService service;
    private final RacingRankService rank;
    private final RacingRewardService rewards;
    private final RacingSeasonService seasons;

    public RacingLeagueController(RacingLeagueService service, RacingRankService rank, RacingRewardService rewards, RacingSeasonService seasons) {
        this.service = service;
        this.rank = rank;
        this.rewards = rewards;
        this.seasons = seasons;
    }

    @GetMapping("/rewards")
    Map<String, Object> rewards(@CurrentPlayer PlayerPrincipal me) {
        var s = seasons.current();
        return Map.of("season", Map.of("id", s.id(), "startsAt", s.startsAt().toString(), "endsAt", s.endsAt().toString()),
                "items", rewards.list(me.playerId()));
    }

    @PostMapping("/rewards/seen")
    ResponseEntity<Void> rewardsSeen(@CurrentPlayer PlayerPrincipal me) {
        rewards.markSeen(me.playerId());
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/public/titles")
    List<RacingRewardService.TitleView> titles() {
        return rewards.titles(Instant.now());
    }

    @GetMapping("/public/hall-of-fame")
    ResponseEntity<RacingRewardService.HallOfFame> hallOfFame() {
        var h = rewards.hallOfFame();
        return h == null ? ResponseEntity.noContent().build() : ResponseEntity.ok(h);
    }

    @GetMapping("/profile")
    ProfileView profile(@CurrentPlayer PlayerPrincipal me) {
        return rank.view(me.playerId());
    }

    @GetMapping("/rankings")
    RankingPage rankings(@CurrentPlayer PlayerPrincipal me, @RequestParam(required = false) String tier,
            @RequestParam(required = false) String scope, @RequestParam(defaultValue = "20") int size) {
        return rank.rankings(me.playerId(), tier, scope, size);
    }

    @GetMapping("/rankings/maps")
    MapPage mapRankings(@CurrentPlayer PlayerPrincipal me, @RequestParam(required = false) String tier,
            @RequestParam(required = false) String mapId, @RequestParam(required = false) String scope,
            @RequestParam(defaultValue = "20") int size) {
        return rank.maps(me.playerId(), tier, mapId, scope, size);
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
