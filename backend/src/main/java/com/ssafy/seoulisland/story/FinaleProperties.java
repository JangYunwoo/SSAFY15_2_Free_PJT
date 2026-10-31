package com.ssafy.seoulisland.story;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * 5막 최종 자격 · 피날레 설정 (2번작업 8단계). 목표 숫자는 여기 한 곳에서만 정한다 (운영 데이터 p50 을 보고 환경 변수로 조정).
 *
 * @param act5Enabled 4막 → 5막 신규 진입 (끄면 4막 목표를 채워도 4막에 머문다 · 이미 5막인 계정은 그대로)
 * @param enabled 본편 완료 확정 (끄면 자격 판정은 보이지만 완료 · 보상 · 엔딩은 막힌다)
 * @param netWorthTarget 순자산 목표 (냥, 대출 차감)
 * @param businessNetProfitTarget 지금 사업의 누적 순이익 목표 (냥)
 * @param activeDays 서로 다른 활동일 수 (한국시간)
 * @param rewardCoins 본편 완료 보상 (한 번만)
 */
@ConfigurationProperties("app.story.finale")
public record FinaleProperties(
        @DefaultValue("true") boolean act5Enabled,
        @DefaultValue("true") boolean enabled,
        @DefaultValue("30000") long netWorthTarget,
        @DefaultValue("3000") long businessNetProfitTarget,
        @DefaultValue("14") int activeDays,
        @DefaultValue("5000") long rewardCoins) {
}
