package com.ssafy.seoulisland.identity.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;

import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.zaxxer.hikari.HikariDataSource;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.session.Session;
import org.springframework.session.SessionRepository;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionOperations;
import org.springframework.transaction.support.TransactionTemplate;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "spring.datasource.hikari.maximum-pool-size=2",
        "spring.datasource.hikari.minimum-idle=0",
        "spring.datasource.hikari.connection-timeout=3000"
})
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class LoginSessionPoolTest {

    @Value("${local.server.port}") int port;
    @Autowired HikariDataSource dataSource;
    @MockitoSpyBean AuthService auth;
    @Autowired SessionRepository<? extends Session> repository;
    @Autowired TransactionTemplate applicationTransactions;
    @Autowired LoginSessionTransactionFilter loginFilter;
    @Autowired @Qualifier("springSessionTransactionOperations") TransactionOperations sessionTransactions;

    @Test
    void onlyLoginSessionPersistenceJoinsTheApplicationTransaction() throws Exception {
        assertThat(applicationTransactions).isNotSameAs(sessionTransactions);
        assertThat(applicationTransactions.getPropagationBehavior()).isEqualTo(TransactionDefinition.PROPAGATION_REQUIRED);
        assertPersistenceBoundaries(repository);
    }

    private <S extends Session> void assertPersistenceBoundaries(SessionRepository<S> repository) throws Exception {
        var independent = repository.createSession();
        independent.setAttribute("test", "independent");
        applicationTransactions.executeWithoutResult(status -> {
            repository.save(independent);
            status.setRollbackOnly();
        });
        assertThat(repository.findById(independent.getId())).isNotNull();
        repository.deleteById(independent.getId());

        var joined = repository.createSession();
        joined.setAttribute("test", "joined");
        var response = new MockHttpServletResponse();
        loginFilter.doFilter(new MockHttpServletRequest("POST", "/api/v1/auth/login"), response, (req, res) -> {
            repository.save(joined);
            response.setStatus(401);
        });
        assertThat(repository.findById(joined.getId())).isNull();
    }

    @Test
    void twoConcurrentLoginsSaveUsableSessionsWithOnlyTwoConnections() throws Exception {
        String firstId = signup(), secondId = signup();
        CountDownLatch authenticated = new CountDownLatch(2), resume = new CountDownLatch(1);
        doAnswer(invocation -> {
            var authentication = invocation.callRealMethod();
            authenticated.countDown();
            if (!resume.await(15, TimeUnit.SECONDS)) throw new AssertionError("Timed out waiting to persist login sessions");
            return authentication;
        }).when(auth).authenticationFor(any(PlayerPrincipal.class));

        try (var pool = Executors.newFixedThreadPool(2)) {
            var first = pool.submit(() -> login(firstId));
            var second = pool.submit(() -> login(secondId));
            try {
                assertThat(authenticated.await(15, TimeUnit.SECONDS)).isTrue();
                assertThat(dataSource.getHikariPoolMXBean().getActiveConnections()).isEqualTo(2);
                resume.countDown();
                var firstSession = first.get(10, TimeUnit.SECONDS);
                var secondSession = second.get(10, TimeUnit.SECONDS);
                assertThat(firstSession.status()).as(firstSession.body().toString()).isEqualTo(200);
                assertThat(secondSession.status()).as(secondSession.body().toString()).isEqualTo(200);
                assertThat(firstSession.cookie()).isNotNull();
                assertThat(secondSession.cookie()).isNotNull();
                assertThat(api().send("GET", "/api/v1/me", null, firstSession.cookie()).status()).isEqualTo(200);
                assertThat(api().send("GET", "/api/v1/me", null, secondSession.cookie()).status()).isEqualTo(200);
            } finally {
                resume.countDown();
            }
        }
    }

    private String signup() {
        String loginId = "pool" + UUID.randomUUID().toString().substring(0, 8);
        assertThat(api().send("POST", "/api/v1/auth/signup",
                Map.of("loginId", loginId, "password", "password123"), null).status()).isEqualTo(201);
        return loginId;
    }

    private ApiClient.Res login(String loginId) {
        return api().send("POST", "/api/v1/auth/login", Map.of("loginId", loginId, "password", "password123"), null);
    }

    private ApiClient api() {
        return new ApiClient(port);
    }
}
