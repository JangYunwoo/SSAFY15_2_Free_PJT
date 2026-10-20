package com.ssafy.seoulisland.analytics;

/**
 * 누가 기록했나.
 *
 * <p>{@code CLIENT} 는 브라우저가 보낸 것이라 조작될 수 있다. 집계할 때 두 출처를 섞지
 * 않도록 구분해 남긴다. 성공·실패를 판정하는 핵심 이벤트는 모두 {@code SERVER} 다.
 */
public enum AnalyticsSource {
    SERVER,
    CLIENT
}
