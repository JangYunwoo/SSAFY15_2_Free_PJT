package com.ssafy.seoulisland.story;

import java.util.Map;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** 프런트가 서버와 같은 스위치로 기존 흐름을 즉시 복원할 수 있게 한다. */
@RestController
@RequestMapping("/api/v1/story")
class StoryFeatureController {
    private final StoryFeatureProperties features;

    StoryFeatureController(StoryFeatureProperties features) {
        this.features = features;
    }

    @GetMapping("/features")
    Map<String, Boolean> features() {
        return Map.of(
                "mainStory", features.mainStory(),
                "kimssafyTutorial", features.kimssafyTutorial(),
                "mapFog", features.mapFog(),
                "placeDiscovery", features.placeDiscovery(),
                "firstVehicleReward", features.firstVehicleReward(),
                "treasureCollection", features.treasureCollection(),
                "contentTierGates", features.contentTierGates());
    }
}
