package com.ssafy.seoulisland.racing.league;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/**
 * 6번 작업 3장 "차보다 실력": 스탯 배율이 만드는 차 사이 차이의 상한을 지킨다.
 *
 * <p>스탯 하나는 min~max (20~60) 라 배율은 1 ± (20 × slope × weight). weight ≤ 1 이면 어느 스탯도 ±8% 를 넘지 않는다.
 * 실제 랩 차이는 이보다 훨씬 작다 (frontend scripts/racing-balance.mjs 측정: 같은 AI 운전으로 분배 10개 최고 · 최저 차이 ≈ 1.4~2.7%).
 * 숙련자(p90)와 보통(p50)의 랩 차이가 이보다 커야 "차보다 실력" — 그 분포는 운영 기록(racing_results)으로 잰다.
 * 누가 weight · slope 를 키워 이 상한을 넘기면 이 테스트가 먼저 알린다.
 */
class RacingStatSpreadTest {
    /** 스탯 하나가 만들 수 있는 배율 차이 상한 (±8%) */
    static final double MAX_DEVIATION = 0.08;

    @Test
    void 모든_티어_모든_스탯의_배율은_8퍼센트_안() {
        RacingLeagueData.StatRule rule = RacingLeagueData.stats();
        for (String tier : RacingLeagueData.TIERS) {
            for (String stat : rule.ids()) {
                double lo = rule.multiplier(tier, stat, rule.min()), hi = rule.multiplier(tier, stat, rule.max());
                assertThat(hi - 1).as(tier + " " + stat + " max").isBetween(0.0, MAX_DEVIATION + 1e-9);
                assertThat(1 - lo).as(tier + " " + stat + " min").isBetween(0.0, MAX_DEVIATION + 1e-9);
            }
        }
    }
}
