package com.ssafy.seoulisland.game.title;

import java.util.Map;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/**
 * 내 게임 칭호 · 대표 칭호 · 게임별 숙련 요약 (회원, 마이페이지).
 *
 * <pre>
 * GET /api/v1/me/titles                  → 200 { representative: code | null,
 *                                                items: [{ code, gameId, gameTitle, kind: PERMANENT|SEASON, season, label, color, grantedAt }],
 *                                                games: [{ gameId, title, level, tier, tierLabel, xp, plays, wins, best, rank,
 *                                                          steps: [{ level, label, earned }] }] }
 * PUT /api/v1/me/titles/representative   { code: string | null } → 200 (위와 같은 모양). 받지 않은 칭호 400, null = 내림
 * </pre>
 */
@RestController
@RequestMapping("/api/v1/me/titles")
public class PlayerTitleController {
    private final PlayerTitleService service;

    public PlayerTitleController(PlayerTitleService service) {
        this.service = service;
    }

    @GetMapping
    PlayerTitleService.MyTitles mine(@CurrentPlayer PlayerPrincipal me) {
        return service.mine(me.playerId());
    }

    @PutMapping("/representative")
    PlayerTitleService.MyTitles choose(@CurrentPlayer PlayerPrincipal me, @RequestBody(required = false) Map<String, String> body) {
        return service.choose(me.playerId(), body == null ? null : body.get("code"));
    }
}
