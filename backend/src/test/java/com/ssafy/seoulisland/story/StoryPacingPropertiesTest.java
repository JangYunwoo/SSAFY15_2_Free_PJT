package com.ssafy.seoulisland.story;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.context.annotation.Configuration;

/** 첫 집 · 장기 목표 속도 장치 설정 (11번 4-c). 기본값 = 예전 동작, 범위 밖이면 기동 실패. */
class StoryPacingPropertiesTest {
    @Configuration(proxyBeanMethods = false)
    @EnableConfigurationProperties(StoryPacingProperties.class)
    static class Config {}

    final ApplicationContextRunner runner = new ApplicationContextRunner().withUserConfiguration(Config.class);

    @Test void nothing_set_means_the_old_behaviour() {
        runner.run(ctx -> {
            assertThat(ctx).hasNotFailed();
            var p = ctx.getBean(StoryPacingProperties.class);
            assertThat(p).isEqualTo(StoryPacingProperties.defaults());
            assertThat(p.firstHomeRepayBps()).isZero();
            assertThat(p.firstHomeMinLoan()).isEqualTo(100);
            assertThat(p.premiumRequiresNoLoan()).isFalse();
        });
    }

    @Test void env_style_keys_bind_next_to_other_story_keys() {
        runner.withPropertyValues("app.story.first-home-repay-bps=5000", "app.story.first-home-min-loan=200",
                "app.story.premium-requires-no-loan=true", "app.story.upkeep-keep-balance=300", "app.story.finale.enabled=true").run(ctx -> {
            assertThat(ctx).hasNotFailed();
            assertThat(ctx.getBean(StoryPacingProperties.class)).isEqualTo(new StoryPacingProperties(5000, 200, true));
        });
    }

    @Test void out_of_range_values_fail_startup() {
        for (String bad : new String[] {"app.story.first-home-repay-bps=-1", "app.story.first-home-repay-bps=10001",
                "app.story.first-home-min-loan=0", "app.story.first-home-min-loan=-100", "app.story.premium-requires-no-loan=maybe"}) {
            runner.withPropertyValues(bad).run(ctx -> assertThat(ctx).as(bad).hasFailed());
        }
    }

    @Test void required_principal_rounds_up_and_full_means_everything() {
        assertThat(new StoryPacingProperties(0, 100, false).requiredPrincipal(1000)).isZero();
        assertThat(new StoryPacingProperties(5000, 100, false).requiredPrincipal(1000)).isEqualTo(500);
        assertThat(new StoryPacingProperties(5000, 100, false).requiredPrincipal(1001)).as("올림").isEqualTo(501);
        assertThat(new StoryPacingProperties(1, 100, false).requiredPrincipal(100)).as("아주 작은 비율도 1냥 이상").isEqualTo(1);
        assertThat(new StoryPacingProperties(10_000, 100, false).requiredPrincipal(3500)).isEqualTo(3500);
    }
}
