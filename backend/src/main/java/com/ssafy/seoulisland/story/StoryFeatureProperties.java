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
        boolean treasureCollection,
        /** 콘텐츠 등급(C/B/A) 잠금을 서버 · 화면에서 실제로 막는다. 기본 꺼짐 — 꺼져 있으면 예전 해금 그대로. */
        boolean contentTierGates) {
}
