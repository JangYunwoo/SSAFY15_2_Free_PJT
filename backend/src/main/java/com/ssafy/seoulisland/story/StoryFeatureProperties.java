package com.ssafy.seoulisland.story;

import org.springframework.boot.context.properties.ConfigurationProperties;

/** 서로 독립적으로 끌 수 있는 신규 메인 스토리 기능 스위치. */
@ConfigurationProperties("app.story.features")
public record StoryFeatureProperties(
        boolean mainStory,
        boolean kimssafyTutorial,
        boolean mapFog,
        boolean placeDiscovery,
        boolean firstVehicleReward,
        boolean treasureCollection) {
}
