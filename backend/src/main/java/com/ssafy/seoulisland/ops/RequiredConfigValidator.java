package com.ssafy.seoulisland.ops;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Set;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.config.BeanFactoryPostProcessor;
import org.springframework.beans.factory.config.ConfigurableListableBeanFactory;
import org.springframework.context.EnvironmentAware;
import org.springframework.core.Ordered;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.stereotype.Component;

/**
 * 필수 환경 변수 시작 시 검증.
 *
 * <p>빈이 하나도 만들어지기 전에(DB 접속·Flyway 보다 먼저) 돈다. 값이 비어 있으면 지금은
 * 기동 한참 뒤 첫 업로드나 첫 worker 호출에서야 알 수 있고, 오류 메시지도 원인과 멀다.
 * 여기서 빠진 것을 <b>한 번에 모두</b> 환경 변수 이름으로 알려 준다.
 *
 * <ul>
 *   <li><b>엄격 모드</b> — {@code prod} 프로필이거나 {@code APP_OPS_STRICT_CONFIG=true} 이면
 *       하나라도 빠졌거나 예시값({@code change-me})이면 기동을 멈춘다.</li>
 *   <li><b>그 밖</b>(로컬·테스트) — 경고만 남기고 기동한다. 로컬은 기본값으로 돌 수 있어야 한다.</li>
 * </ul>
 *
 * <p><b>값은 절대 출력하지 않는다.</b> 메시지에는 환경 변수 이름과 "비어 있음/예시값" 사유만 싣는다.
 */
@Component
public class RequiredConfigValidator implements BeanFactoryPostProcessor, EnvironmentAware, Ordered {

    private static final Logger log = LoggerFactory.getLogger("ops.config");

    /** .env.example 에 적힌 자리표시자. 실제 배포에 그대로 들어가면 안 된다. */
    private static final Set<String> PLACEHOLDERS = Set.of("change-me", "change-me-too", "changeme");

    /** 설정 키와 운영자가 실제로 넣는 환경 변수 이름. */
    record Requirement(String property, String envName) {
    }

    static final List<Requirement> REQUIRED = List.of(
            new Requirement("spring.datasource.url", "DB_URL"),
            new Requirement("spring.datasource.username", "DB_USERNAME"),
            new Requirement("spring.datasource.password", "DB_PASSWORD"),
            new Requirement("app.storage.endpoint", "STORAGE_ENDPOINT"),
            new Requirement("app.storage.bucket", "STORAGE_BUCKET"),
            new Requirement("app.storage.access-key", "STORAGE_ACCESS_KEY"),
            new Requirement("app.storage.secret-key", "STORAGE_SECRET_KEY"),
            new Requirement("app.worker.credentials", "WORKER_CREDENTIALS"));

    static final Requirement ANALYTICS_SECRET = new Requirement("app.analytics.actor-secret", "ANALYTICS_ACTOR_SECRET");

    /** 근접 보이스를 켰을 때만 요구한다 (VOICE_ENABLED=true) */
    static final List<Requirement> VOICE = List.of(
            new Requirement("app.voice.url", "LIVEKIT_URL"),
            new Requirement("app.voice.api-key", "LIVEKIT_API_KEY"),
            new Requirement("app.voice.api-secret", "LIVEKIT_API_SECRET"));

    private Environment environment;

    @Override
    public void setEnvironment(Environment environment) {
        this.environment = environment;
    }

    @Override
    public int getOrder() {
        return Ordered.HIGHEST_PRECEDENCE;
    }

    @Override
    public void postProcessBeanFactory(ConfigurableListableBeanFactory beanFactory) {
        if (environment.getActiveProfiles().length == 0) {
            // application.yml 의 spring.profiles.default=local 로 떴다. 로컬 전용 경로(레거시 데모 API·dev 도구)가 열리므로
            // 배포에서 SPRING_PROFILES_ACTIVE 를 빠뜨렸다면 바로 알아채도록 남긴다.
            log.warn("event=default_profile profiles=[{}] (SPRING_PROFILES_ACTIVE 가 없어 기본 프로필로 기동합니다. 배포라면 prod 로 지정하세요)",
                    String.join(",", environment.getDefaultProfiles()));
        }
        validate(environment);
    }

    /** 문제 목록. 비어 있으면 통과. 엄격 모드면 예외로 기동을 멈춘다. */
    static List<String> validate(Environment env) {
        List<String> problems = problems(env);
        if (problems.isEmpty()) {
            return problems;
        }
        if (strict(env)) {
            throw new IllegalStateException("필수 환경 변수가 올바르지 않아 기동을 멈춥니다: "
                    + String.join(", ", problems)
                    + " (값을 채운 뒤 다시 시작하세요. 목록: .env.example, docs/ops/RUNBOOK.md)");
        }
        log.warn("event=config_incomplete problems=[{}] (로컬에서는 기동을 계속합니다. prod 에서는 기동이 멈춥니다)",
                String.join(", ", problems));
        return problems;
    }

    static boolean strict(Environment env) {
        return env.acceptsProfiles(Profiles.of("prod"))
                || env.getProperty("app.ops.strict-config", Boolean.class, false);
    }

    static List<String> problems(Environment env) {
        List<String> problems = new ArrayList<>();
        for (Requirement requirement : REQUIRED) {
            check(env, requirement, problems);
        }
        // 베타 분석 모듈이 있고 켜져 있을 때만 요구한다 (모듈이 app.analytics.enabled 를 선언한다)
        if (env.containsProperty("app.analytics.enabled")
                && env.getProperty("app.analytics.enabled", Boolean.class, true)) {
            check(env, ANALYTICS_SECRET, problems);
        }
        if (env.getProperty("app.voice.enabled", Boolean.class, false)) {
            for (Requirement requirement : VOICE) {
                check(env, requirement, problems);
            }
        }
        String credentials = env.getProperty("app.worker.credentials", "");
        if (!credentials.isBlank() && !hasValidWorkerCredential(credentials)) {
            problems.add("WORKER_CREDENTIALS(workerId:secret 형식이 아니거나 예시값)");
        }
        return problems;
    }

    private static void check(Environment env, Requirement requirement, List<String> problems) {
        String value = env.getProperty(requirement.property());
        if (value == null || value.isBlank()) {
            problems.add(requirement.envName() + "(비어 있음)");
        } else if (PLACEHOLDERS.contains(value.trim().toLowerCase(Locale.ROOT))) {
            problems.add(requirement.envName() + "(예시값)");
        }
    }

    /**
     * 항목이 <b>모두</b> {@code workerId:secret} 형식이고 예시값이 아니어야 통과.
     * 하나라도 예시값이면 그 workerId 로 누구나 worker 행세를 할 수 있으므로
     * {@code real:xxx,local-gpu:change-me} 같은 섞인 목록도 막는다. 빈 항목은 파서처럼 건너뛴다.
     */
    static boolean hasValidWorkerCredential(String raw) {
        List<String> entries = Arrays.stream(raw.split(","))
                .map(String::trim)
                .filter(entry -> !entry.isEmpty())
                .toList();
        return !entries.isEmpty() && entries.stream()
                .allMatch(entry -> {
                    int sep = entry.indexOf(':');
                    return sep > 0 && sep < entry.length() - 1
                            && !PLACEHOLDERS.contains(entry.substring(sep + 1).trim().toLowerCase(Locale.ROOT));
                });
    }
}
