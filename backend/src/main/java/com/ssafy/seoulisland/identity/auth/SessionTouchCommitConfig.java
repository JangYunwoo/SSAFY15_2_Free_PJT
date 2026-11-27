package com.ssafy.seoulisland.identity.auth;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.session.config.SessionRepositoryCustomizer;
import org.springframework.session.jdbc.JdbcIndexedSessionRepository;

/**
 * 세션 "마지막 접속 시각" 갱신의 커밋이 디스크 확정을 기다리지 않게 한다.
 *
 * <p>Spring Session 은 요청마다 SPRING_SESSION 한 줄을 UPDATE 한다. 쓰기가 있는 트랜잭션은 커밋할 때 WAL 이
 * 디스크에 써질 때까지 기다리므로, 조회만 하는 요청도 모두 그 대기를 했다 (부하 측정:
 * performance/reports/commit-bottleneck.md — DB 시간의 72~86%).
 *
 * <p>그 UPDATE 가 도는 트랜잭션에만 {@code synchronous_commit=off} 를 건다 ({@code set_config(..., true)} 는
 * 그 트랜잭션이 끝나면 풀린다). 쓰기는 그대로 하고 응답만 디스크 확정보다 먼저 한다.
 *
 * <ul>
 *   <li>잃을 수 있는 것: DB 가 갑자기 죽으면 직전 1초쯤의 세션 갱신 (접속 시각 · 같은 트랜잭션의 속성 변경).
 *       데이터가 깨지지는 않는다.</li>
 *   <li>그대로인 것: 세션 만들기(로그인 INSERT) · 지우기(로그아웃 · 탈퇴 · 제재 DELETE) · 코인 거래 등
 *       다른 모든 커밋은 지금처럼 디스크 확정을 기다린다.</li>
 *   <li>끄기: {@code SESSION_TOUCH_ASYNC_COMMIT=false}</li>
 * </ul>
 */
@Configuration
public class SessionTouchCommitConfig {

    /** Spring Session 4.0 기본 UPDATE 문에 조건 하나를 덧붙인 것. 덧붙인 함수는 항상 참이고, 부수 효과로 설정만 건다. */
    static final String UPDATE_SESSION_QUERY = """
            UPDATE %TABLE_NAME%
            SET SESSION_ID = ?, LAST_ACCESS_TIME = ?, MAX_INACTIVE_INTERVAL = ?, EXPIRY_TIME = ?, PRINCIPAL_NAME = ?
            WHERE PRIMARY_ID = ?
            AND set_config('synchronous_commit', 'off', true) IS NOT NULL
            """;

    @Bean
    @ConditionalOnProperty(name = "app.auth.session-touch-async-commit", havingValue = "true", matchIfMissing = true)
    SessionRepositoryCustomizer<JdbcIndexedSessionRepository> sessionTouchAsyncCommit() {
        return repository -> repository.setUpdateSessionQuery(UPDATE_SESSION_QUERY);
    }
}
