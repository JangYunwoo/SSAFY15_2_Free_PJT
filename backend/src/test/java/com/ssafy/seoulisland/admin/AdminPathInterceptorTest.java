package com.ssafy.seoulisland.admin;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.method.HandlerMethod;

/** 관리자 경로 안전망 단위 시험: 어느 주소에 걸리고, 관리자 · 회원 · 비로그인에 무엇을 하는지. */
class AdminPathInterceptorTest {

    final AdminGuard admins = mock(AdminGuard.class);
    final AdminPathInterceptor interceptor = new AdminPathInterceptor(admins);
    final PlayerPrincipal me = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "누구");
    final HandlerMethod handler = handler();

    @AfterEach
    void clear() {
        SecurityContextHolder.clearContext();
    }

    private static HandlerMethod handler() {
        try {
            return new HandlerMethod(new Object(), Object.class.getMethod("toString"));
        } catch (NoSuchMethodException e) {
            throw new IllegalStateException(e);
        }
    }

    private void login() {
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(me, null, List.of()));
    }

    private boolean pre(String method, String uri) throws Exception {
        return interceptor.preHandle(new MockHttpServletRequest(method, uri), new MockHttpServletResponse(), handler);
    }

    @Test
    @DisplayName("걸리는 주소: /api/v1/admin 과 그 아래 전부, 예외는 /api/v1/admin/auth/** 만")
    void 경로_범위() {
        assertThat(AdminPathInterceptor.covers("/api/v1/admin")).isTrue();
        assertThat(AdminPathInterceptor.covers("/api/v1/admin/players")).isTrue();
        assertThat(AdminPathInterceptor.covers("/api/v1/admin/battle/rooms/1")).isTrue();
        assertThat(AdminPathInterceptor.covers("/api/v1/admin/authors")).as("auth 로 시작만 하는 다른 경로").isTrue();
        assertThat(AdminPathInterceptor.covers("/api/v1/admin/auth/config")).isFalse();
        assertThat(AdminPathInterceptor.covers("/api/v1/admin/auth/gitlab/callback")).isFalse();
        assertThat(AdminPathInterceptor.covers("/api/v1/administrator")).as("비슷한 경로는 안 걸림").isFalse();
        assertThat(AdminPathInterceptor.covers("/api/v1/admins")).isFalse();
        assertThat(AdminPathInterceptor.covers("/api/v1/me")).isFalse();
        assertThat(AdminPathInterceptor.covers(null)).isFalse();
    }

    @Test
    @DisplayName("일반 회원은 403 NOT_OWNER, 관리자는 통과")
    void 회원_관리자() throws Exception {
        login();
        when(admins.isActiveAdmin(me.accountId())).thenReturn(false);
        assertThatThrownBy(() -> pre("POST", "/api/v1/admin/players/x/coin-adjustments"))
                .isInstanceOfSatisfying(ApiV1Exception.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.NOT_OWNER));
        when(admins.isActiveAdmin(me.accountId())).thenReturn(true);
        assertThat(pre("GET", "/api/v1/admin/players")).isTrue();
    }

    @Test
    @DisplayName("비로그인은 401 AUTH_REQUIRED (보안 설정이 먼저 막지만 한 번 더)")
    void 비로그인() {
        assertThatThrownBy(() -> pre("GET", "/api/v1/admin/players"))
                .isInstanceOfSatisfying(ApiV1Exception.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.AUTH_REQUIRED));
    }

    @Test
    @DisplayName("예외 경로 · 비슷한 경로 · 매핑 없는 주소는 DB 를 안 본다")
    void 검사_안_함() throws Exception {
        login();
        assertThat(pre("GET", "/api/v1/admin/auth/config")).isTrue();
        assertThat(pre("GET", "/api/v1/admin/auth/gitlab/start")).isTrue();
        assertThat(pre("GET", "/api/v1/administrator")).isTrue();
        assertThat(interceptor.preHandle(new MockHttpServletRequest("GET", "/api/v1/admin/nothing"), new MockHttpServletResponse(),
                new Object())).isTrue();
        verify(admins, never()).isActiveAdmin(any());
    }
}
