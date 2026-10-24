package com.ssafy.seoulisland.admin.feedback;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 베타 테스터 QA 보상 (app.qa.reward.*). 0 이면 그 보상은 주지 않는다.
 *
 * @param base  받아들인 신고(TRIAGED · IN_PROGRESS · RESOLVED) 한 건에 주는 코인
 * @param bonus [👍 좋은 신고] 로 표시하면 더 주는 코인
 */
@ConfigurationProperties(prefix = "app.qa.reward")
public record QaRewardProperties(Integer base, Integer bonus) {

    public QaRewardProperties {
        base = base == null || base < 0 ? 10 : base;
        bonus = bonus == null || bonus < 0 ? 10 : bonus;
    }
}
