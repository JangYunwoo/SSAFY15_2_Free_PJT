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
 * GET /api/v1/games/seasons/current → 200 { season, startsAt, endsAt, minParticipants, topShare, cumulative: [gameId],
 *                                            mine: { gameId: { rank, total, score, plays } } }
 * GET /api/v1/games/seasons/current/{gameId}/rankings?limit=20 → 200 { season, gameId, endsAt, items: [{ rank, nickname, score, plays }], mine }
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
        standings.mine(s, me.playerId()).forEach((game, st) -> mine.put(game, Map.of("rank", st.rank(), "total", st.total(), "score", st.score(), "plays", st.plays())));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("season", s.id());
        out.put("startsAt", s.startsAt().toString());
        out.put("endsAt", s.endsAt().toString());
        out.put("minParticipants", GameSeasonService.MIN_PARTICIPANTS);
        out.put("topShare", GameSeasonService.TOP_SHARE);
        out.put("cumulative", GameSeasonStandings.CUMULATIVE);
        out.put("mine", mine);
        return out;
    }

    /** 한 게임 이번 시즌 순위 (누적형 게임 포함 — 미니게임 랭킹 API 가 없는 카트 · 배틀로얄 · 협동 건설 등). */
    @GetMapping("/current/{gameId}/rankings")
    Map<String, Object> rankings(@CurrentPlayer PlayerPrincipal me, @org.springframework.web.bind.annotation.PathVariable String gameId,
            @org.springframework.web.bind.annotation.RequestParam(defaultValue = "20") int limit) {
        if (com.ssafy.seoulisland.game.GameCatalog.all().get(gameId) == null)
            throw com.ssafy.seoulisland.global.error.ApiV1Exception.of(com.ssafy.seoulisland.global.error.ErrorCode.INVALID_REQUEST, "없는 게임이에요: " + gameId);
        GameSeasonStandings.Season s = standings.current();
        var items = standings.top(s, gameId, Math.clamp(limit, 1, 100)).stream()
                .map(st -> Map.<String, Object>of("rank", st.rank(), "nickname", st.nickname() == null ? "" : st.nickname(), "score", st.score(),
                        "plays", st.plays()))
                .toList();
        GameSeasonStandings.Standing my = standings.mine(s, me.playerId()).get(gameId);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("season", s.id());
        out.put("gameId", gameId);
        out.put("endsAt", s.endsAt().toString());
        out.put("items", items);
        out.put("mine", my == null ? null : Map.of("rank", my.rank(), "total", my.total(), "score", my.score(), "plays", my.plays()));
        return out;
    }
}
