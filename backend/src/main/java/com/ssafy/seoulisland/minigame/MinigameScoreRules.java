package com.ssafy.seoulisland.minigame;

import java.util.stream.Collectors;

import com.ssafy.seoulisland.game.GameCatalog;

/** 신규 제출과 과거 기록 조회가 같은 게임별 절대 상한을 사용한다. */
public final class MinigameScoreRules {
    private MinigameScoreRules() {}

    public static boolean valid(GameCatalog.Game game, int score) {
        return game.solo() && score >= 0 && score <= game.scoreCap();
    }

    /** r = minigame_runs 별칭. 정적 서버 카탈로그만 SQL로 만들며 요청 값은 넣지 않는다. */
    public static final String VALID_RUN_SQL = "r.score BETWEEN 0 AND CASE r.game_id "
            + GameCatalog.all().values().stream().filter(GameCatalog.Game::solo)
                    .map(game -> "WHEN '" + game.id().replace("'", "''") + "' THEN " + game.scoreCap())
                    .collect(Collectors.joining(" "))
            + " ELSE -1 END";
}
