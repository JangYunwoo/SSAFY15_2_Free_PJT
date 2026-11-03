package com.ssafy.seoulisland.identity.auth;

import java.io.IOException;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.core.annotation.Order;
import org.springframework.session.web.http.SessionRepositoryFilter;
import org.springframework.security.web.servlet.util.matcher.PathPatternRequestMatcher;
import org.springframework.security.web.util.matcher.RequestMatcher;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.util.ContentCachingResponseWrapper;

@Component
@Order(SessionRepositoryFilter.DEFAULT_ORDER - 1)
public class LoginSessionTransactionFilter extends OncePerRequestFilter {

    private static final RequestMatcher LOGIN_PATH = PathPatternRequestMatcher.withDefaults().matcher("/api/v1/auth/login");

    private final PlatformTransactionManager transactions;
    private final LoginSessionTransactions sessions;

    public LoginSessionTransactionFilter(PlatformTransactionManager transactions, LoginSessionTransactions sessions) {
        this.transactions = transactions;
        this.sessions = sessions;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !"POST".equals(request.getMethod())
                || !LOGIN_PATH.matches(request);
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        // Spring Session saves on response flush and filter exit, before the credential lock is released.
        var buffered = new ContentCachingResponseWrapper(response);
        var login = sessions.open();
        try (login) {
            var transaction = transactions.getTransaction(TransactionDefinition.withDefaults());
            try {
                chain.doFilter(request, buffered);
                if (buffered.getStatus() >= 400) {
                    transactions.rollback(transaction);
                } else {
                    transactions.commit(transaction);
                }
            } catch (IOException | ServletException | RuntimeException | Error failure) {
                if (!transaction.isCompleted()) transactions.rollback(transaction);
                throw failure;
            }
        }
        if (buffered.getStatus() < 400) login.complete();
        buffered.copyBodyToResponse();
    }
}
