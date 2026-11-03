package com.ssafy.seoulisland.identity.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.UUID;
import java.util.stream.Stream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionOperations;
import org.springframework.transaction.support.TransactionTemplate;

class LoginSessionTransactionFilterTest {

    private DataSourceTransactionManager manager;
    private JdbcTemplate db;
    private LoginSessionTransactionFilter filter;
    private LoginSessionTransactions sessions;
    private TransactionOperations sessionTransactions;

    @BeforeEach
    void database() {
        var source = new DriverManagerDataSource("jdbc:h2:mem:" + UUID.randomUUID() + ";DB_CLOSE_DELAY=-1", "sa", "");
        manager = new DataSourceTransactionManager(source);
        db = new JdbcTemplate(source);
        db.execute("CREATE TABLE logins(id INT PRIMARY KEY)");
        sessions = new LoginSessionTransactions();
        sessionTransactions = sessions.sessionTransactions(manager);
        filter = new LoginSessionTransactionFilter(manager, sessions);
    }

    @ParameterizedTest
    @ValueSource(strings = {"/game/api/v1/auth/login", "/game/api/v1/auth/log%69n"})
    void successfulLoginCommitsAfterTheFilterChainReturns(String path) throws Exception {
        var request = new MockHttpServletRequest("POST", path);
        request.setContextPath("/game");
        var response = new MockHttpServletResponse();
        filter.doFilter(request, response, (req, res) -> {
            assertThat(TransactionSynchronizationManager.isActualTransactionActive()).isTrue();
            db.update("INSERT INTO logins VALUES (1)");
            res.getWriter().write("logged in");
            res.flushBuffer();
            assertThat(response.isCommitted()).isFalse();
            sessions.afterCommit(() -> {
                assertThat(TransactionSynchronizationManager.isActualTransactionActive()).isFalse();
                assertThat(count()).isEqualTo(1);
                assertThat(response.isCommitted()).isFalse();
                db.update("INSERT INTO logins VALUES (2)");
            });
        });
        assertThat(response.getContentAsString()).isEqualTo("logged in");
        assertThat(count()).isEqualTo(2);
        assertThat(TransactionSynchronizationManager.isActualTransactionActive()).isFalse();
        assertNextSessionTransactionIsIndependent();
    }

    @Test
    void handledCredentialFailureRollsBackWithoutReplacingTheHttpError() throws Exception {
        var response = new MockHttpServletResponse();
        filter.doFilter(loginRequest(), response, (req, res) -> {
            try {
                new TransactionTemplate(manager).executeWithoutResult(status -> {
                    db.update("INSERT INTO logins VALUES (1)");
                    throw new IllegalArgumentException("invalid credentials");
                });
            } catch (IllegalArgumentException expected) {
                ((HttpServletResponse) res).setStatus(401);
                res.getWriter().write("AUTH_REQUIRED");
            }
        });
        assertThat(response.getStatus()).isEqualTo(401);
        assertThat(response.getContentAsString()).isEqualTo("AUTH_REQUIRED");
        assertThat(count()).isZero();
        assertNextSessionTransactionIsIndependent();
    }

    @Test
    void httpServerErrorRollsBackEvenWhenTheControllerHandledTheException() throws Exception {
        var response = new MockHttpServletResponse();
        filter.doFilter(loginRequest(), response, (req, res) -> {
            db.update("INSERT INTO logins VALUES (1)");
            response.setStatus(500);
        });
        assertThat(count()).isZero();
        assertNextSessionTransactionIsIndependent();
    }

    @ParameterizedTest
    @MethodSource("failures")
    void escapingFailureRollsBackAndPreservesTheOriginalException(Throwable failure) {
        assertThatThrownBy(() -> filter.doFilter(loginRequest(), new MockHttpServletResponse(), (req, res) -> {
            db.update("INSERT INTO logins VALUES (1)");
            if (failure instanceof IOException exception) throw exception;
            if (failure instanceof ServletException exception) throw exception;
            if (failure instanceof RuntimeException exception) throw exception;
            throw (Error) failure;
        })).isSameAs(failure);
        assertThat(count()).isZero();
        assertNextSessionTransactionIsIndependent();
    }

    static Stream<Throwable> failures() {
        return Stream.of(new IOException("disconnected"), new ServletException("servlet failed"),
                new IllegalStateException("application failed"), new AssertionError("fatal failure"));
    }

    @ParameterizedTest
    @CsvSource({"POST,/api/v1/auth/signup", "POST,/api/v1/auth/password-reset/confirm", "GET,/api/v1/auth/login"})
    void otherRequestsKeepTheirExistingTransactionBoundary(String method, String path) throws Exception {
        filter.doFilter(new MockHttpServletRequest(method, path), new MockHttpServletResponse(), (req, res) -> {
            assertThat(TransactionSynchronizationManager.isActualTransactionActive()).isFalse();
            db.update("INSERT INTO logins VALUES (1)");
        });
        assertThat(count()).isEqualTo(1);
    }

    @Test
    void sessionSaveJoinsLoginAndRollsBackWithIt() throws Exception {
        filter.doFilter(loginRequest(), new MockHttpServletResponse(), (req, res) -> {
            sessionTransactions.executeWithoutResult(status -> db.update("INSERT INTO logins VALUES (1)"));
            sessions.afterCommit(() -> { throw new AssertionError("Rolled back login must not run completion work"); });
            ((HttpServletResponse) res).setStatus(401);
        });
        assertThat(count()).isZero();
        assertNextSessionTransactionIsIndependent();
    }

    @Test
    void completionWithoutTheServletFilterRunsImmediately() {
        sessions.afterCommit(() -> db.update("INSERT INTO logins VALUES (1)"));
        assertThat(count()).isEqualTo(1);
    }

    private void assertNextSessionTransactionIsIndependent() {
        new TransactionTemplate(manager).executeWithoutResult(status -> {
            sessionTransactions.executeWithoutResult(session -> db.update("INSERT INTO logins VALUES (99)"));
            status.setRollbackOnly();
        });
        assertThat(db.queryForObject("SELECT count(*) FROM logins WHERE id = 99", Integer.class)).isEqualTo(1);
    }

    private MockHttpServletRequest loginRequest() {
        return new MockHttpServletRequest("POST", "/api/v1/auth/login");
    }

    private int count() {
        return db.queryForObject("SELECT count(*) FROM logins", Integer.class);
    }
}
