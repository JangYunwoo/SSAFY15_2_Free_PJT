package com.ssafy.seoulisland.game.title;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.game.GameCatalog;
import com.ssafy.seoulisland.game.xp.GameMastery;

class GameTitlesTest {
    @Test
    void 설계_예시_문구를_쓴다() {
        assertThat(GameTitles.label("fish", 10)).isEqualTo("한강 낚시꾼");
        assertThat(GameTitles.label("fish", 50)).isEqualTo("낚시왕");
        assertThat(GameTitles.label("homerun", 50)).isEqualTo("잠실의 거포");
        assertThat(GameTitles.label("kart", 50)).isEqualTo("서킷 마스터");
        assertThat(GameTitles.code("fish", 25)).isEqualTo("game:fish:25");
    }

    @Test
    void 모든_게임에_세_단계_칭호가_있고_칭호_레벨이_아니면_없다() {
        for (String id : GameCatalog.all().keySet())
            for (int level : GameMastery.MILESTONES)
                assertThat(GameTitles.label(id, level)).isNotBlank().hasSizeLessThanOrEqualTo(20);
        assertThat(GameTitles.label("fish", 11)).isNull();
        assertThat(GameTitles.label("unknown", 25)).isEqualTo("unknown 숙련자");
    }
}
