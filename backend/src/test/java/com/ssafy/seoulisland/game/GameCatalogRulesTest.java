package com.ssafy.seoulisland.game;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.api.Test;

/** S9: 섬 미니게임 22개 서버 코인 공식 · 검증 규칙 표 */
class GameCatalogRulesTest {

    /** 프런트 src/game/minigames/index.js GAMES (혼자 · 화면에서 도는 22개) */
    static final List<String> SOLO = List.of("fruit", "fish", "chicken", "bug", "runner", "soccer", "duckboat", "locks", "catchball",
            "feed", "karaoke", "guide", "parade", "flight", "fashion", "claw", "homerun", "conductor", "kpop", "factory", "garden", "stairs");

    @Test
    void 티켓_게임은_화면_목록_22개와_같다() {
        assertThat(GameCatalog.all().values().stream().filter(GameCatalog.Game::solo).map(GameCatalog.Game::id).toList())
                .containsExactlyInAnyOrderElementsOf(SOLO);
    }

    /** 화면 공식: coins = this.coins?.() ?? this.score (22개 모두 coins() 없음) → 서버 min(점수, 2000) */
    @ParameterizedTest(name = "{0}: 점수 {1} → {2}벨")
    @CsvSource({
            "fruit,0,0", "fruit,137,137", "fish,412,412", "chicken,130,130", "bug,95,95", "runner,880,880", "soccer,150,150",
            "duckboat,160,160", "locks,320,320", "catchball,600,600", "feed,900,900", "karaoke,999,999", "guide,700,700",
            "parade,500,500", "flight,330,330", "fashion,640,640", "claw,360,360", "homerun,750,750", "conductor,610,610",
            "kpop,1200,1200", "factory,1100,1100", "garden,1500,1500", "stairs,236,236", "stairs,5000,2000", "garden,2001,2000",
            "survival,500,0", "survivalcoop,500,0"})
    void 서버_코인_공식(String game, int score, int coins) {
        assertThat(GameCatalog.coinsFor(game, score)).isEqualTo(coins);
    }

    @Test
    void 모든_티켓_게임은_정상_최고점을_막지_않는다() {
        // 게임별 "이론상 최고"(설계 문서 S9 표)를 그 게임의 정상 길이(카운트다운 3초 포함) 안에 받을 수 있어야 한다
        Object[][] top = { {"homerun", 750, 40}, {"stairs", 236, 18}, {"claw", 360, 40}, {"locks", 320, 12}, {"chicken", 130, 10},
                {"flight", 300, 53}, {"duckboat", 160, 40}, {"fish", 600, 78}, {"fruit", 1100, 48}, {"soccer", 400, 93} };
        for (Object[] t : top) {
            GameCatalog.Game g = GameCatalog.get((String) t[0]);
            assertThat(g.maxScore((int) t[2])).as("%s", t[0]).isGreaterThanOrEqualTo((int) t[1]);
            assertThat(g.minSeconds()).as("%s", t[0]).isLessThanOrEqualTo((int) t[2]);
        }
    }

    @Test
    void 점수_상한은_덤_더하기_초당_점수() {
        GameCatalog.Game stairs = GameCatalog.get("stairs");
        assertThat(stairs.maxScore(0)).isEqualTo(240);
        assertThat(stairs.maxScore(10)).isEqualTo(340);
        assertThat(stairs.maxScore(-5)).isEqualTo(240);
    }
}
