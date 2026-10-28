package com.ssafy.seoulisland.game.season;

import java.util.LinkedHashMap;
import java.util.Map;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/**
 * 이번 게임 시즌 (회원, 읽기 전용).
 *
 * <pre>
 * GET /api/v1/games/seasons/current → 200 { season, startsAt, endsAt, minParticipants, topShare,
 *                                            mine: { gameId: { rank, total, score } } }
 * </pre>
 * 게임별 시즌 랭킹은 {@code GET /api/v1/games/{id}/rankings?period=season}, 서바이벌은 {@code GET /api/v1/survival/rankings?period=season}.
 */
@RestController
@RequestMapping("/api/v1/games/seasons")
public class GameSeasonController {
    private final GameSeasonStandings standings;

    public GameSeasonController(GameSeasonStandings standings) {
        this.standings = standings;
    }

    @GetMapping("/current")
    Map<String, Object> current(@CurrentPlayer PlayerPrincipal me) {
        GameSeasonStandings.Season s = standings.current();
        Map<String, Object> mine = new LinkedHashMap<>();
        standings.mine(s, me.playerId()).forEach((game, st) -> mine.put(game, Map.of("rank", st.rank(), "total", st.total(), "score", st.score())));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("season", s.id());
        out.put("startsAt", s.startsAt().toString());
        out.put("endsAt", s.endsAt().toString());
        out.put("minParticipants", GameSeasonService.MIN_PARTICIPANTS);
        out.put("topShare", GameSeasonService.TOP_SHARE);
        out.put("mine", mine);
        return out;
    }
}
