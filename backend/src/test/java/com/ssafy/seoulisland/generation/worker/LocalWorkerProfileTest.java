package com.ssafy.seoulisland.generation.worker;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.boot.bootstrap.DefaultBootstrapContext;
import org.springframework.boot.context.config.ConfigDataEnvironmentPostProcessor;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.core.env.StandardEnvironment;
import org.springframework.core.io.ClassPathResource;
import org.springframework.core.io.DefaultResourceLoader;
import org.springframework.core.io.Resource;
import org.springframework.core.io.ResourceLoader;

/**
 * 실제 application.yml(+ 테스트용 application-test.yml)을 읽어 프로필별로 GPU Worker 자동 실행 여부를 확인한다.
 * local 은 필수(끄는 스위치 없음), test 는 local 과 같이 켜도 꺼짐, prod 는 아예 없음.
 *
 * <p>개발자 PC 루트의 .env(application.yml 의 {@code optional:file:../.env} import)는 읽지 않는다.
 * .env 는 PC 마다 다르고(GPU 없는 Mac 은 {@code app.worker.autostart=false}), 이 테스트는 yml 이 정한 값을 본다.
 */
class LocalWorkerProfileTest {

    /** .env 를 없는 파일로 돌려주는 로더 → optional import 가 건너뛴다 */
    static final ResourceLoader WITHOUT_DOT_ENV = new DefaultResourceLoader() {
        @Override
        public Resource getResource(String location) {
            return location.endsWith(".env") ? new ClassPathResource("local-worker-profile-test/no.env") : super.getResource(location);
        }
    };

    static String autostart(String... profiles) {
        StandardEnvironment environment = new StandardEnvironment();
        ConfigDataEnvironmentPostProcessor.applyTo(environment, WITHOUT_DOT_ENV,
                new DefaultBootstrapContext(), profiles);
        return environment.getProperty("app.worker.autostart");
    }

    @Test
    void localProfileRequiresTheWorker() {
        assertThat(autostart("local")).isEqualTo("true");
        // 프로필을 안 주면 spring.profiles.default=local
        assertThat(autostart()).isEqualTo("true");
    }

    @Test
    void testProfileNeverStartsTheWorkerEvenTogetherWithLocal() {
        assertThat(autostart("test")).isEqualTo("false");
        assertThat(autostart("test", "local")).isEqualTo("false");
        assertThat(autostart("local", "test")).isEqualTo("false");
    }

    @Test
    void prodProfileDoesNotConfigureALocalWorker() {
        assertThat(autostart("prod")).isNull();
    }

    @Test
    void launcherBeanExistsOnlyWhenAutostartIsTrue() {
        var runner = new ApplicationContextRunner().withUserConfiguration(LocalWorkerLauncher.class);

        runner.run(context -> assertThat(context).doesNotHaveBean(LocalWorkerLauncher.class));
        runner.withPropertyValues("app.worker.autostart=false")
                .run(context -> assertThat(context).doesNotHaveBean(LocalWorkerLauncher.class));
    }
}
