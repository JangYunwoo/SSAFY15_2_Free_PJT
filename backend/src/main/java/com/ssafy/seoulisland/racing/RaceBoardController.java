package com.ssafy.seoulisland.racing;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.racing.RaceBoardDtos.Page;

/**
 * 레이스 랭킹 (회원).
 * <pre>
 * GET /api/v1/race-boards/kart?track=rookie&amp;mode=TIME_ATTACK&amp;scope=all|friends|me&amp;page=0&amp;size=20
 * GET /api/v1/race-boards/road?course=hongdae&amp;rule=STANDARD|OPEN&amp;scope=...&amp;page=0&amp;size=20
 * </pre>
 */
@RestController
@RequestMapping("/api/v1/race-boards")
public class RaceBoardController {
    private final RaceBoardService boards;

    public RaceBoardController(RaceBoardService boards) {
        this.boards = boards;
    }

    @GetMapping("/kart")
    Page kart(@CurrentPlayer PlayerPrincipal me, @RequestParam String track, @RequestParam(defaultValue = "TIME_ATTACK") String mode,
            @RequestParam(defaultValue = "all") String scope, @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        return boards.kart(me.playerId(), track, mode, scope, page, size);
    }

    @GetMapping("/road")
    Page road(@CurrentPlayer PlayerPrincipal me, @RequestParam String course, @RequestParam(defaultValue = "STANDARD") String rule,
            @RequestParam(defaultValue = "all") String scope, @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        return boards.road(me.playerId(), course, rule, scope, page, size);
    }
}
