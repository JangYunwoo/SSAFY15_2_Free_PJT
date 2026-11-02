package com.ssafy.seoulisland.racing.events;

import java.util.Map;
import java.util.UUID;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.admin.AdminWrite;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.RequestHeader;
import com.ssafy.seoulisland.admin.AdminIdempotency;

/**
 * 19단계 대회 · 시즌 (회원).
 * <pre>
 * GET  /api/v1/race-cups                     열린 일일·주간 대회 + 지난 대회(보상 받기)
 * POST /api/v1/race-cups/{key}/claim         끝난 대회 보상 (한 번)
 * GET  /api/v1/race-seasons/current          켜진 시즌 · 상위 10 · 내 순위
 * GET  /api/v1/race-seasons/{id}/results     끝난 시즌 최종 순위 (보존)
 * GET  /api/v1/me/race-badges                내 시즌 배지
 * POST /api/v1/admin/race-seasons            시즌 만들기 (운영자, reason 2~500자)
 * POST /api/v1/admin/race-seasons/{id}/activate · /end  {reason}
 * </pre>
 */
@RestController
public class RaceEventController {
    private final RaceCupService cups;
    private final RaceSeasonService seasons;
    private final AdminGuard admins;

    private final AdminIdempotency once;

    public RaceEventController(RaceCupService cups, RaceSeasonService seasons, AdminGuard admins,
            AdminIdempotency once) {
        this.once = once;
        this.cups = cups;
        this.seasons = seasons;
        this.admins = admins;
    }

    @GetMapping("/api/v1/race-cups")
    Map<String, Object> cups(@CurrentPlayer PlayerPrincipal me) { return cups.current(me.playerId()); }

    @PostMapping("/api/v1/race-cups/{key}/claim")
    Map<String, Object> claim(@CurrentPlayer PlayerPrincipal me, @PathVariable String key) { return cups.claim(me.playerId(), key); }

    @GetMapping("/api/v1/race-seasons/current")
    Map<String, Object> current(@CurrentPlayer PlayerPrincipal me) { return seasons.current(me.playerId()); }

    @GetMapping("/api/v1/race-seasons/{id}/results")
    Map<String, Object> results(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id) { return seasons.results(me.playerId(), id); }

    @GetMapping("/api/v1/me/race-badges")
    Map<String, Object> badges(@CurrentPlayer PlayerPrincipal me) { return Map.of("badges", seasons.badges(me.playerId())); }

    @AdminWrite("RACE_SEASON_CREATE")
    @PostMapping("/api/v1/admin/race-seasons")
    ResponseEntity<?> create(@CurrentPlayer PlayerPrincipal me, @RequestBody RaceSeasonService.CreateSeason body,
                             @RequestHeader(value = "Idempotency-Key", required = false) String key) {
        admins.require(me.accountId());
        return once.once(me.playerId(), "ADMIN_RACE_SEASON_CREATE", key, AdminIdempotency.request(body), 200,
                () -> seasons.create(me.accountId(), body));
    }

    @AdminWrite("RACE_SEASON_ACTIVATE")
    @PostMapping("/api/v1/admin/race-seasons/{id}/activate")
    Map<String, Object> activate(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
                                 @RequestBody(required = false) RaceSeasonService.Reason body) {
        admins.require(me.accountId());
        return seasons.activate(me.accountId(), id, body);
    }

    @AdminWrite("RACE_SEASON_END")
    @PostMapping("/api/v1/admin/race-seasons/{id}/end")
    Map<String, Object> end(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
                            @RequestBody(required = false) RaceSeasonService.Reason body) {
        admins.require(me.accountId());
        return seasons.end(me.accountId(), id, body);
    }

}
