package com.ssafy.seoulisland.analytics;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 분석 이벤트 설정 (app.analytics.*).
 *
 * @param enabled     끄면 아무것도 기록하지 않는다. 기록이 문제를 일으킬 때 기능은 그대로 두고 끄는 스위치.
 * @param actorSecret 사용자 익명 식별자(HMAC) 비밀값. 환경 변수로만 넣고 Git 에 저장하지 않는다.
 */
@ConfigurationProperties(prefix = "app.analytics")
public record AnalyticsProperties(Boolean enabled, String actorSecret) {

    public AnalyticsProperties {
        enabled = enabled == null ? Boolean.TRUE : enabled;
    }
}
