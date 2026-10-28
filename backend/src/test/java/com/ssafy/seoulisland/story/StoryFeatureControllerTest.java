package com.ssafy.seoulisland.story;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class StoryFeatureControllerTest {
    @Test
    void exposesEveryIndependentFeatureSwitch() {
        var properties = new StoryFeatureProperties(true, false, true, false, true, false, true);

        var result = new StoryFeatureController(properties).features();

        assertThat(result).containsExactlyInAnyOrderEntriesOf(java.util.Map.of(
                "mainStory", true,
                "kimssafyTutorial", false,
                "mapFog", true,
                "placeDiscovery", false,
                "firstVehicleReward", true,
                "treasureCollection", false,
                "contentTierGates", true));
    }
}
