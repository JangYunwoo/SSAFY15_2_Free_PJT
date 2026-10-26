package com.ssafy.seoulisland.support;

import org.springframework.context.ApplicationContextInitializer;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.core.env.MapPropertySource;
import org.testcontainers.postgresql.PostgreSQLContainer;

import java.time.Duration;
import java.util.Map;

/**
 * 테스트용 PostgreSQL 컨테이너를 한 번만 띄우고 접속 정보를 주입한다.
 *
 * <p>각 테스트 클래스의 {@code @ContextConfiguration(initializers = PostgresInitializer.class)}
 * 로 등록한다. (Spring Boot 4 의 {@code @SpringBootTest} 는 {@code context.initializer.classes}
 * 속성을 적용하지 않는다 — ERROR_LOG ERR-20261019-005.) 컨테이너는 JVM 당 하나를 공유한다.
 *
 * <p>로컬 개발 DB(compose 의 5432)를 쓰지 않는다. 테스트는 항상 빈 DB 에서 Flyway 를
 * 처음부터 적용해 "DB 를 처음부터 재구성 가능"을 실제로 검증한다.
 */
public class PostgresInitializer implements ApplicationContextInitializer<ConfigurableApplicationContext> {

    /** compose.yml 과 같은 이미지를 써서 개발 DB 와 테스트 DB 의 동작 차이를 없앤다. */
    private static final String IMAGE = "postgres:16";

    /**
     * 느린 Docker 호스트(측정값: initdb 포함 약 91초)에서도 기동을 기다린다.
     * Testcontainers 기본값 60초로는 부족했다.
     */
    private static final Duration STARTUP_TIMEOUT = Duration.ofMinutes(5);

    private static final PostgreSQLContainer POSTGRES = start();

    private static PostgreSQLContainer start() {
        PostgreSQLContainer container = new PostgreSQLContainer(IMAGE)
                .withDatabaseName("seoulisland")
                .withUsername("seoulisland")
                .withPassword("seoulisland-test")
                // 캐시된 테스트 컨텍스트 수십 개가 한 DB 를 같이 쓴다. 기본 100 이면 연결이 모자라
                // 나중 컨텍스트가 "too many clients already" 로 뜨지 못했다 (VoiceApiTest 등, 로컬 · CI)
                .withCommand("postgres", "-c", "max_connections=500");
        container.withStartupTimeout(STARTUP_TIMEOUT);
        container.start();
        return container;
    }

    public static PostgreSQLContainer container() {
        return POSTGRES;
    }

    @Override
    public void initialize(ConfigurableApplicationContext context) {
        context.getEnvironment().getPropertySources().addFirst(new MapPropertySource(
                "testcontainers-postgres",
                Map.of(
                        "spring.datasource.url", POSTGRES.getJdbcUrl(),
                        "spring.datasource.username", POSTGRES.getUsername(),
                        "spring.datasource.password", POSTGRES.getPassword(),
                        "spring.datasource.driver-class-name", "org.postgresql.Driver")));
    }
}
