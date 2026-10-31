package com.ssafy.seoulisland.fishing;

import java.util.UUID;

import com.ssafy.seoulisland.game.xp.GameXpService.Award;
import com.ssafy.seoulisland.game.xp.GameXpService.Outcome;

/**
 * 바다 낚시 공통 숙련 경험치 (게임 id {@code fish} — 낚시 미니게임과 같은 숙련, 3번 작업 3단계).
 *
 * <p>서버가 던진 기록(cast)을 4초~5분 안에 낚은 판만 ({@code FishingMarketService.claim}). 한 마리 2,
 * 월척(1자 = {@value #WOLCHEOK_CM}cm 이상) +2, 희귀 어종(기본가 {@value #RARE_PRICE}냥 이상) +2.
 * 한 판이 짧아서 실제 시간 상한 대신 마리당 고정 값만 준다 (하루 소프트캡은 그대로).
 * 점수(best)는 미니게임 점수와 단위가 달라 남기지 않는다 (길이 기록은 sea_fish_catches).
 * 판매(냥)는 따로 {@code DailyFishSaleCap} 이 막는다 — 경험치는 판매와 상관없이 낚을 때 한 번.
 */
public final class FishingXp {
    public static final String SOURCE = "SEA_FISH";
    public static final String GAME = "fish";
    static final int WOLCHEOK_CM = 30;
    static final long RARE_PRICE = 60;

    private FishingXp() {
    }

    public static Award caught(UUID castId, UUID playerId, int lengthCm, long basePrice) {
        return caught(castId, playerId, lengthCm, basePrice >= RARE_PRICE);
    }

    /** v2: 희귀 = S · S+ 등급 (낚시 v2 확률표) */
    public static Award caught(UUID castId, UUID playerId, int lengthCm, boolean rare) {
        int xp = 2 + (lengthCm >= WOLCHEOK_CM ? 2 : 0) + (rare ? 2 : 0);
        return new Award(SOURCE, castId.toString(), playerId, GAME, Outcome.COMPLETE, xp, null, null, null);
    }
}
