package com.ssafy.seoulisland.demo;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class DemoFeatureControllerTest {
    @Test
    void screensReadTheSameCompanionSwitchAsTheServer() {
        assertThat(new DemoFeatureController(CompanionDemo.of(true)).features()).containsEntry("companion", true);
        assertThat(new DemoFeatureController(CompanionDemo.of(false)).features()).containsEntry("companion", false);
    }
}
