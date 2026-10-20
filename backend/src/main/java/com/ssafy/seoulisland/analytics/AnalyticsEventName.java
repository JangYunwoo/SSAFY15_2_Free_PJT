package com.ssafy.seoulisland.analytics;

/**
 * 분석 이벤트 이름. {@code ck_analytics_event_name} 과 값이 같아야 한다.
 *
 * <p>DB·API 에는 소문자 이름({@link #wireName()})으로 남긴다. 분석 도구와 문서에서
 * 흔히 쓰는 모양이라 쿼리를 손으로 쓸 때 헷갈리지 않는다.
 */
public enum AnalyticsEventName {

    GENERATION_STARTED(AnalyticsStage.GENERATION, false),
    GENERATION_SUCCEEDED(AnalyticsStage.GENERATION, false),
    GENERATION_FAILED(AnalyticsStage.GENERATION, true),
    VEHICLE_SAVE_STARTED(AnalyticsStage.SAVE, false),
    VEHICLE_SAVED(AnalyticsStage.SAVE, false),
    VEHICLE_SAVE_FAILED(AnalyticsStage.SAVE, true),
    VEHICLE_DRIVE_STARTED(AnalyticsStage.DRIVE, false);

    private final AnalyticsStage stage;
    private final boolean failure;

    AnalyticsEventName(AnalyticsStage stage, boolean failure) {
        this.stage = stage;
        this.failure = failure;
    }

    public AnalyticsStage stage() {
        return stage;
    }

    /** 실패 이벤트는 실패 코드가 반드시 있고, 나머지는 없다 ({@code ck_analytics_event_failure_pair}). */
    public boolean isFailure() {
        return failure;
    }

    public String wireName() {
        return name().toLowerCase(java.util.Locale.ROOT);
    }

    /** 소문자 이름으로 찾는다. 모르는 이름이면 {@code null}. */
    public static AnalyticsEventName fromWire(String wire) {
        if (wire == null) {
            return null;
        }
        for (AnalyticsEventName name : values()) {
            if (name.wireName().equals(wire)) {
                return name;
            }
        }
        return null;
    }
}
