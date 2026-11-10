package com.ssafy.seoulisland.identity.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpSession;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpSession;

class SessionAuditTest {

    private final SessionAudit audit = new SessionAudit();

    @Test
    void expected_session_distinguishes_missing_cookie_missing_row_and_missing_authentication() {
        var noCookie = new MockHttpServletRequest();
        assertThat(SessionAudit.missingReason(noCookie, null)).isEqualTo(SessionAudit.MissingReason.COOKIE_MISSING);

        var missingRow = new MockHttpServletRequest();
        assertThat(SessionAudit.missingReason(missingRow, "cookie")).isEqualTo(SessionAudit.MissingReason.SESSION_NOT_FOUND);

        var missingAuthentication = new MockHttpServletRequest();
        missingAuthentication.setSession(new MockHttpSession());
        assertThat(SessionAudit.missingReason(missingAuthentication, "cookie"))
                .isEqualTo(SessionAudit.MissingReason.AUTHENTICATION_MISSING);
    }

    @Test
    void missing_session_log_correlates_cookie_without_exposing_credential() {
        String rawSessionId = "sensitive-session-id";
        String encoded = Base64.getEncoder().encodeToString(rawSessionId.getBytes(StandardCharsets.UTF_8));
        var request = new MockHttpServletRequest();
        request.setCookies(new Cookie("SEOULISLAND_SESSION", encoded));

        String message = capture(() -> audit.expectedSessionMissing(request));

        assertThat(message).contains("reason=SESSION_NOT_FOUND")
                .contains("sidFp=" + SessionAudit.fingerprint(rawSessionId))
                .doesNotContain(rawSessionId)
                .doesNotContain(encoded);
    }

    @Test
    void termination_logs_reason_after_success_and_failure_without_raw_id() {
        UUID player = UUID.randomUUID();
        HttpSession successful = mock(HttpSession.class);
        when(successful.getId()).thenReturn("successful-secret");
        String success = capture(() -> audit.terminate(successful, player, SessionAudit.Reason.USER_LOGOUT));
        verify(successful).invalidate();
        assertThat(success).contains("action=TERMINATED", "reason=USER_LOGOUT", "player=" + player)
                .doesNotContain("successful-secret");

        HttpSession failed = mock(HttpSession.class);
        when(failed.getId()).thenReturn("failed-secret");
        doThrow(new IllegalStateException("boom")).when(failed).invalidate();
        String failure = captureFailure(() -> assertThatThrownBy(
                () -> audit.terminate(failed, player, SessionAudit.Reason.GAME_BAN))
                .isInstanceOf(IllegalStateException.class));
        assertThat(failure).contains("action=TERMINATE_FAILED", "reason=GAME_BAN")
                .doesNotContain("failed-secret");
    }

    private static String capture(Runnable action) {
        return captureEvents(action).getLast().getFormattedMessage();
    }

    private static String captureFailure(Runnable action) {
        return capture(action);
    }

    private static java.util.List<ILoggingEvent> captureEvents(Runnable action) {
        Logger logger = (Logger) LoggerFactory.getLogger(SessionAudit.class);
        ListAppender<ILoggingEvent> appender = new ListAppender<>();
        appender.start();
        logger.addAppender(appender);
        try {
            action.run();
            return java.util.List.copyOf(appender.list);
        } finally {
            logger.detachAppender(appender);
            appender.stop();
        }
    }
}
