package com.ssafy.seoulisland.game.season;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.game.GameCatalog;
import com.ssafy.seoulisland.game.title.GameTitles;

class GameSeasonServiceTest {
    @Test
    void 상위_10퍼센트_인원은_올림이고_참가_하한_아래면_0() {
        assertThat(GameSeasonService.topCount(GameSeasonService.MIN_PARTICIPANTS - 1)).isZero();
        assertThat(GameSeasonService.topCount(5)).isEqualTo(1);
        assertThat(GameSeasonService.topCount(10)).isEqualTo(1);
        assertThat(GameSeasonService.topCount(11)).isEqualTo(2);
        assertThat(GameSeasonService.topCount(100)).isEqualTo(10);
    }

    @Test
    void 시즌_칭호_문구에_시즌_번호가_들어간다() {
        assertThat(GameTitles.seasonLabel("fish", 3, true)).isEqualTo("S3 이번 시즌 월척왕");
        assertThat(GameTitles.seasonLabel("homerun", 3, true)).isEqualTo("S3 시즌 홈런왕");
        assertThat(GameTitles.seasonLabel("garden", 2, true)).isEqualTo("S2 시즌 서울식물원 물 주기 챔피언");
        assertThat(GameTitles.seasonLabel("fish", 3, false)).isEqualTo("S3 낚시 상위 10%");
        assertThat(GameTitles.seasonLabel("soccer_match", 4, false)).isEqualTo("S4 3:3 축구 경기 상위 10%");
        assertThat(GameSeasonStandings.known("soccer_match")).isTrue();
        assertThat(GameSeasonStandings.known("nope")).isFalse();
        assertThat(GameTitles.seasonCode("fish", 3, true)).isEqualTo("season:fish:3:champion");
        for (String id : GameCatalog.all().keySet()) {
            assertThat(GameTitles.seasonLabel(id, 999, true).length()).isLessThanOrEqualTo(40);
            assertThat(GameTitles.seasonLabel(id, 999, false).length()).isLessThanOrEqualTo(40);
        }
    }
}
