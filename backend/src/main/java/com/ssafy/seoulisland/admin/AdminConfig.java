package com.ssafy.seoulisland.admin;

import com.ssafy.seoulisland.admin.feedback.QaGitLabProperties;
import com.ssafy.seoulisland.admin.feedback.QaRewardProperties;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Configuration;

/** 애플리케이션에 {@code @ConfigurationPropertiesScan} 이 없어 설정 레코드를 직접 등록한다. */
@Configuration
@EnableConfigurationProperties({AdminProperties.class, GitLabProperties.class, QaRewardProperties.class, QaGitLabProperties.class,
        com.ssafy.seoulisland.admin.query.SqlConsoleProperties.class})
class AdminConfig {
}
