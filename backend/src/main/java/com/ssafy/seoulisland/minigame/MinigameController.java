package com.ssafy.seoulisland.minigame;

import java.util.UUID;

import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.minigame.MinigameDtos.Played;
import com.ssafy.seoulisland.minigame.MinigameDtos.Ranking;
import com.ssafy.seoulisland.minigame.MinigameDtos.StartRequest;
import com.ssafy.seoulisland.minigame.MinigameDtos.SubmitRequest;
import com.ssafy.seoulisland.minigame.MinigameDtos.SubmitResult;
import com.ssafy.seoulisland.minigame.MinigameDtos.Ticket;

/**
 * 섬 미니게임 판 티켓 · 결과 (회원, CSRF). 손님은 지금처럼 화면 메모리에만.
 *
 * <pre>
 * POST /api/v1/games/{id}/start { inputMode?, taste? } → 200 { ticketId, gameId, seed, startedAt, taste }
 *                                                       (taste: 잠긴 B · A급 하루 1판 맛보기 · 결과는 reason=taste · 냥 0 · 랭킹 없음)
 * POST /api/v1/games/{id}/results { ticketId, score } → 200 { accepted, reason, message, score, best, newBest, coins, capped, coinBalance }
 * GET  /api/v1/games/played                          → 200 { games: ["kpop", ...] } (끝까지 해 본 게임 · 메인 스토리 추천용)
 * GET  /api/v1/games/{id}/rankings?size=10&period=all → 200 { gameId, items: [{ rank, nickname, score }], me, period, season, seasonEndsAt }
 *                                                       (손님도 · me 는 로그인했을 때만 · period=season 이면 이번 시즌 순위)
 * </pre>
 * 코인은 서버가 점수로 계산한다 (GameCatalog.coinsFor). 검증에 걸린 판도 200 · accepted=false 로 답한다.
 */
@RestController
@RequestMapping("/api/v1/games")
public class MinigameController {
    private final MinigameService service;

    public MinigameController(MinigameService service) {
        this.service = service;
    }

    @PostMapping("/{id}/start")
    Ticket start(@CurrentPlayer PlayerPrincipal me, @PathVariable String id, @RequestBody(required = false) StartRequest body) {
        return service.start(me.playerId(), id, body == null ? null : body.inputMode(), body != null && Boolean.TRUE.equals(body.taste()));
    }

    @GetMapping("/played")
    Played played(@CurrentPlayer PlayerPrincipal me) {
        return new Played(service.played(me.playerId()));
    }

    @GetMapping("/{id}/rankings")
    Ranking ranking(@PathVariable String id, @RequestParam(defaultValue = "10") int size, @RequestParam(defaultValue = "all") String period,
            Authentication auth) {
        UUID me = auth != null && auth.getPrincipal() instanceof PlayerPrincipal p ? p.playerId() : null;
        return service.ranking(id, size, me, period);
    }

    @PostMapping("/{id}/results")
    SubmitResult submit(@CurrentPlayer PlayerPrincipal me, @PathVariable String id, @RequestBody(required = false) SubmitRequest body) {
        return service.submit(me.playerId(), id, body);
    }
}
