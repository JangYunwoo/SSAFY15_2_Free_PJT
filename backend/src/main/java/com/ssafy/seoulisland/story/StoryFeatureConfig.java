package com.ssafy.seoulisland.story;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Configuration;

@Configuration
@EnableConfigurationProperties({StoryFeatureProperties.class, FinaleProperties.class, StoryActFlags.class})
class StoryFeatureConfig {
}
