package com.ssafy.seoulisland.coop;

import static org.assertj.core.api.Assertions.assertThat;
import org.junit.jupiter.api.Test;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.context.annotation.Configuration;

class CoopSettingsBindingTest {
    @Configuration(proxyBeanMethods=false)
    @EnableConfigurationProperties(CoopSettings.class)
    static class Config {}

    @Test void 타이밍_게임_설정을_실제_스프링_프로퍼티로_읽는다(){
        new ApplicationContextRunner().withUserConfiguration(Config.class)
                .withPropertyValues("app.coop.skill-game=true","app.coop.per-player-goal=3","app.coop.min-players=1")
                .run(context->{
                    assertThat(context).hasNotFailed();
                    CoopSettings settings=context.getBean(CoopSettings.class);
                    assertThat(settings.skillGame()).isTrue();assertThat(settings.perPlayerGoal()).isEqualTo(3);
                });
    }
}
