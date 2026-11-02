package com.ssafy.seoulisland.admin;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;
import org.springframework.web.method.HandlerMethod;

/** 감사 누락 검출 (9번 2-b): @AdminWrite 핸들러가 2xx 인데 기록 0건 · noChange 없음이면 카운터가 오른다. */
class AdminAuditMissingTest {

    final SimpleMeterRegistry meters = new SimpleMeterRegistry();
    final AdminPathInterceptor interceptor = new AdminPathInterceptor(mock(AdminGuard.class), meters);

    static class Handlers {
        @AdminWrite("TEST_WRITE")
        public void write() {
        }

        @AdminWrite(value = "TEST_PREVIEW", audited = false)
        public void preview() {
        }

        public void plain() {
        }
    }

    @AfterEach
    void clear() {
        RequestContextHolder.resetRequestAttributes();
    }

    private static HandlerMethod handler(String name) throws Exception {
        return new HandlerMethod(new Handlers(), Handlers.class.getMethod(name));
    }

    private double missing() {
        var c = meters.find("admin.audit.missing").tag("action", "TEST_WRITE").counter();
        return c == null ? 0 : c.count();
    }

    private void complete(MockHttpServletRequest req, int status, String handler) throws Exception {
        MockHttpServletResponse res = new MockHttpServletResponse();
        res.setStatus(status);
        interceptor.afterCompletion(req, res, handler(handler), null);
    }

    @Test
    @DisplayName("2xx 인데 기록 0건이면 누락 (카운터 +1)")
    void 누락() throws Exception {
        complete(new MockHttpServletRequest("POST", "/api/v1/admin/x"), 200, "write");
        assertThat(missing()).isEqualTo(1);
    }

    @Test
    @DisplayName("AdminAuditLog 가 기록하면 count 가 올라 누락 아님")
    void 기록됨() throws Exception {
        MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/v1/admin/x");
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(req));
        // record 안의 카운트 올리기와 같은 경로 (DB 없이)
        req.setAttribute(AdminAuditLog.COUNT_ATTR, 1);
        complete(req, 200, "write");
        assertThat(missing()).isZero();
    }

    @Test
    @DisplayName("noChange() 표시 (changed:false · 재전송) 면 누락 아님")
    void 바뀐_것_없음() throws Exception {
        MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/v1/admin/x");
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(req));
        AdminAuditLog.noChange();
        assertThat(req.getAttribute(AdminAuditLog.NO_CHANGE_ATTR)).isEqualTo(Boolean.TRUE);
        complete(req, 200, "write");
        assertThat(missing()).isZero();
    }

    @Test
    @DisplayName("4xx · 예외 · 애너테이션 없음 · audited=false 는 검사하지 않는다")
    void 검사_안_함() throws Exception {
        complete(new MockHttpServletRequest("POST", "/api/v1/admin/x"), 400, "write");
        complete(new MockHttpServletRequest("POST", "/api/v1/admin/x"), 200, "plain");
        complete(new MockHttpServletRequest("POST", "/api/v1/admin/x"), 200, "preview");
        MockHttpServletResponse res = new MockHttpServletResponse();
        interceptor.afterCompletion(new MockHttpServletRequest("POST", "/api/v1/admin/x"), res, handler("write"),
                new IllegalStateException("boom"));
        assertThat(missing()).isZero();
        assertThat(meters.find("admin.audit.missing").counters()).isEmpty();
    }

    @Test
    @DisplayName("요청 밖에서 noChange() 는 아무 일도 안 한다")
    void 요청_밖() {
        RequestContextHolder.resetRequestAttributes();
        AdminAuditLog.noChange();
        assertThat(AdminAuditLog.requestId()).isNull();
        assertThat(AdminAuditLog.ip(null)).isNull();
        assertThat(AdminAuditLog.ip("10.1.2.3")).isEqualTo("10.1.2.3");
    }
}
