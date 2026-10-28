package com.ssafy.seoulisland.game.xp;

import java.util.List;
import java.util.Map;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/**
 * 내 게임별 경험치 · 숙련 레벨 (회원, 읽기 전용).
 *
 * <pre>
 * GET /api/v1/me/games/progress       → 200 { items: [{ gameId, title, xp, level, tier, tierLabel, levelXp, nextLevelXp, plays, wins, best,
 *                                                       nextMilestone: { level, xpRequired, xpRemaining, title } | null }], milestones: [10, 25, 50] }
 * GET /api/v1/me/games/{id}/progress  → 200 위 한 줄 (없는 게임 400)
 * </pre>
 */
@RestController
@RequestMapping("/api/v1/me/games")
public class GameProgressController {
    private final GameXpService service;

    public GameProgressController(GameXpService service) {
        this.service = service;
    }

    @GetMapping("/progress")
    Map<String, Object> all(@CurrentPlayer PlayerPrincipal me) {
        List<GameXpService.GameProgress> items = service.progress(me.playerId());
        return Map.of("items", items, "milestones", GameMastery.MILESTONES);
    }

    @GetMapping("/{id}/progress")
    GameXpService.GameProgress one(@CurrentPlayer PlayerPrincipal me, @PathVariable String id) {
        return service.progress(me.playerId(), id);
    }
}
