package com.ssafy.seoulisland.identity.auth;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.session.config.SessionRepositoryCustomizer;

/** 세션 갱신 커밋 설정이 켜짐(기본) · 꺼짐 양쪽에서 맞게 붙는지 */
class SessionTouchCommitConfigTest {

    private final ApplicationContextRunner runner = new ApplicationContextRunner()
            .withUserConfiguration(SessionTouchCommitConfig.class);

    @Test
    @DisplayName("기본값: 세션 UPDATE 문을 바꾸는 설정이 붙는다")
    void onByDefault() {
        runner.run(context -> assertThat(context).hasSingleBean(SessionRepositoryCustomizer.class));
    }

    @Test
    @DisplayName("SESSION_TOUCH_ASYNC_COMMIT=false: 아무것도 붙지 않는다 (예전 동작)")
    void offWhenDisabled() {
        runner.withPropertyValues("app.auth.session-touch-async-commit=false")
                .run(context -> assertThat(context).doesNotHaveBean(SessionRepositoryCustomizer.class));
    }

    @Test
    @DisplayName("바꾼 UPDATE 문은 기본 문장에 조건 한 줄만 덧붙인 것이다 (자리 표시자 6개 그대로)")
    void queryKeepsTheDefaultShape() {
        String sql = SessionTouchCommitConfig.UPDATE_SESSION_QUERY;
        assertThat(sql).startsWith("UPDATE %TABLE_NAME%\nSET SESSION_ID = ?, LAST_ACCESS_TIME = ?, MAX_INACTIVE_INTERVAL = ?,"
                + " EXPIRY_TIME = ?, PRINCIPAL_NAME = ?\nWHERE PRIMARY_ID = ?\n");
        assertThat(sql.chars().filter(c -> c == '?').count()).isEqualTo(6);
        assertThat(sql).contains("set_config('synchronous_commit', 'off', true)");
    }
}
