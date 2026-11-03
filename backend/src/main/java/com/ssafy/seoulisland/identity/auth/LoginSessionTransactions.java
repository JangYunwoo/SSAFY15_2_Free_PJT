package com.ssafy.seoulisland.identity.auth;

import java.util.ArrayList;
import java.util.List;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionCallback;
import org.springframework.transaction.support.TransactionOperations;
import org.springframework.transaction.support.TransactionTemplate;

@Configuration(proxyBeanMethods = false)
public class LoginSessionTransactions {

    private final ThreadLocal<LoginRequest> current = new ThreadLocal<>();

    LoginRequest open() {
        var request = new LoginRequest();
        current.set(request);
        return request;
    }

    void afterCommit(Runnable action) {
        var request = current.get();
        if (request == null) {
            action.run();
        } else {
            request.afterCommit.add(action);
        }
    }

    // Spring Session looks up this qualifier; other callers keep Boot's default TransactionTemplate.
    @Bean(name = "springSessionTransactionOperations", defaultCandidate = false)
    TransactionOperations sessionTransactions(PlatformTransactionManager manager) {
        var joined = new TransactionTemplate(manager);
        var independent = new TransactionTemplate(manager);
        independent.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        return new TransactionOperations() {
            @Override
            public <T> T execute(TransactionCallback<T> action) {
                return (current.get() == null ? independent : joined).execute(action);
            }
        };
    }

    final class LoginRequest implements AutoCloseable {
        private final List<Runnable> afterCommit = new ArrayList<>();

        void complete() {
            afterCommit.forEach(Runnable::run);
        }

        @Override
        public void close() {
            current.remove();
        }
    }
}
