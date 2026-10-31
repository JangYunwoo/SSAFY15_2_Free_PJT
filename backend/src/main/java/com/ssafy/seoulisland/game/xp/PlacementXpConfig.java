package com.ssafy.seoulisland.game.xp;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/** 순위 경험치 배율을 설정에서 읽어 {@link GameMastery} 에 넣는다 (경험치 계산이 정적 함수라). */
@Component
class PlacementXpConfig {
    PlacementXpConfig(@Value("${app.mastery.placement-xp-multiplier:" + GameMastery.DEFAULT_PLACEMENT_MULTIPLIER + "}") int multiplier) {
        GameMastery.placementMultiplier(multiplier);
    }
}
