package com.ssafy.seoulisland.minigame;

import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.minigame.MinigameDtos.SubmitRequest;
import com.ssafy.seoulisland.minigame.MinigameDtos.SubmitResult;
import com.ssafy.seoulisland.minigame.MinigameDtos.Ticket;

/**
 * 섬 미니게임 판 티켓 · 결과 (회원, CSRF). 손님은 지금처럼 화면 메모리에만.
 *
 * <pre>
 * POST /api/v1/games/{id}/start                       → 200 { ticketId, gameId, seed, startedAt }
 * POST /api/v1/games/{id}/results { ticketId, score } → 200 { accepted, reason, message, score, best, newBest, coins, capped, coinBalance }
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
    Ticket start(@CurrentPlayer PlayerPrincipal me, @PathVariable String id) {
        return service.start(me.playerId(), id);
    }

    @PostMapping("/{id}/results")
    SubmitResult submit(@CurrentPlayer PlayerPrincipal me, @PathVariable String id, @RequestBody(required = false) SubmitRequest body) {
        return service.submit(me.playerId(), id, body);
    }
}
