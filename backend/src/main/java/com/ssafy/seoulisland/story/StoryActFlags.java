package com.ssafy.seoulisland.story;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * 막별 신규 진입 스위치 (2번작업 9단계). 끄면 그 막으로 새로 넘어가는 것만 막고, 이미 그 막에 있는 계정과 기록은 그대로 둔다.
 * 기존 스위치(app.story.finale.act5-enabled · enabled, app.story.business.enabled)와 함께 {@link StoryActGates} 가 한 곳에서 판정한다.
 */
@ConfigurationProperties("app.story.acts")
public record StoryActFlags(
        @DefaultValue("true") boolean prologue,
        @DefaultValue("true") boolean act1,
        @DefaultValue("true") boolean act2,
        @DefaultValue("true") boolean act3,
        @DefaultValue("true") boolean act4,
        @DefaultValue("true") boolean act5,
        @DefaultValue("true") boolean finale) {

    public static final StoryActFlags ALL_ON = new StoryActFlags(true, true, true, true, true, true, true);
}
