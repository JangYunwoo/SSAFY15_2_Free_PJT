package com.ssafy.seoulisland.admin;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 관리자 코인 조정 한도 (app.admin.*). 2인 승인 대신 한도로 사고 크기를 묶는다 (docs/designs/admin-console.md §3).
 * 바꾸려면 설정값을 바꿔 다시 배포한다. 화면에서 바꾸는 기능은 일부러 없다.
 *
 * @param coinLimitSingle   한 번에 지급 · 회수할 수 있는 최대 냥 (절댓값)
 * @param coinLimitDaily    관리자 한 명이 하루(게임 하루, 오전 5시 기준)에 움직일 수 있는 냥 (절댓값 합)
 * @param dailyIssueBudget  서버 전체가 하루에 관리자 지급(+)으로 새로 만들 수 있는 냥 (캠페인 포함)
 */
@ConfigurationProperties(prefix = "app.admin")
public record AdminProperties(Long coinLimitSingle, Long coinLimitDaily, Long dailyIssueBudget) {

    public AdminProperties {
        coinLimitSingle = positiveOr(coinLimitSingle, 100_000L);
        coinLimitDaily = positiveOr(coinLimitDaily, 1_000_000L);
        dailyIssueBudget = positiveOr(dailyIssueBudget, 50_000_000L);
    }

    private static Long positiveOr(Long value, long fallback) {
        return value == null || value <= 0 ? fallback : value;
    }
}
