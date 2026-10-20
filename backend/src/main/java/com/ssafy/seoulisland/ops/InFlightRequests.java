package com.ssafy.seoulisland.ops;

import java.io.IOException;
import java.util.concurrent.atomic.AtomicInteger;

import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

/**
 * 처리 중인 HTTP 요청 수. 종료할 때 "몇 건을 기다리고 있나"를 로그로 남기는 데 쓴다
 * ({@link GracefulShutdownReporter}). 요청을 기다리는 일 자체는 {@code server.shutdown=graceful} 이 한다.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 1)
public class InFlightRequests extends OncePerRequestFilter {

    private final AtomicInteger active = new AtomicInteger();

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        active.incrementAndGet();
        try {
            chain.doFilter(request, response);
        } finally {
            active.decrementAndGet();
        }
    }

    public int active() {
        return active.get();
    }
}
