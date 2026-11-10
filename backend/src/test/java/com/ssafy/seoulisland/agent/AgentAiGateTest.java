package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.RETURNS_DEEP_STUBS;
import static org.mockito.Mockito.mock;

import java.time.Duration;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.simple.JdbcClient;

/** AI 관문 (DB 없이, 기록은 가짜): 우선순위별 건너뜀 · 동시 실행 상한 · 캐시 */
class AgentAiGateTest {

    private static AgentAiGate gate(int concurrent, int queue) {
        return new AgentAiGate(mock(JdbcClient.class, RETURNS_DEEP_STUBS), concurrent, queue);
    }

    private static void waitForQueue(AgentAiGate gate, int size) throws InterruptedException {
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5);
        while (gate.waiting() < size && System.nanoTime() < deadline) Thread.sleep(5);
        assertThat(gate.waiting()).isGreaterThanOrEqualTo(size);
    }

    @Test
    void perAgentAndGlobalBudgetsRejectCallsUntilTheNextMinute() {
        var g = new AgentAiGate(mock(JdbcClient.class, RETURNS_DEEP_STUBS), 2, 8, 2, 3);
        var now = java.time.Instant.parse("2026-11-09T00:00:00Z");
        g.clock(java.time.Clock.fixed(now, java.time.ZoneOffset.UTC));
        UUID player = UUID.randomUUID();
        AtomicInteger calls = new AtomicInteger();
        java.util.function.Supplier<Optional<String>> answer = () -> {
            calls.incrementAndGet();
            return Optional.of("ok");
        };
        for (int i = 0; i < 2; i++)
            assertThat(g.think(player, "chat", AgentAiGate.Priority.NORMAL, "s", "u", Duration.ZERO, answer)).contains("ok");
        assertThat(g.think(player, "chat", AgentAiGate.Priority.NORMAL, "s", "u", Duration.ZERO, answer)).isEmpty();
        assertThat(calls).hasValue(2);
        assertThat(g.think(UUID.randomUUID(), "chat", AgentAiGate.Priority.NORMAL, "s", "u", Duration.ZERO, answer)).contains("ok");
        assertThat(g.think(UUID.randomUUID(), "chat", AgentAiGate.Priority.NORMAL, "s", "u", Duration.ZERO, answer)).isEmpty();
        assertThat(calls).hasValue(3);
        g.clock(java.time.Clock.fixed(now.plusSeconds(60), java.time.ZoneOffset.UTC));
        assertThat(g.think(player, "chat", AgentAiGate.Priority.NORMAL, "s", "u", Duration.ZERO, answer)).contains("ok");
        assertThat(calls).hasValue(4);
    }

    @Test
    @DisplayName("줄 상태로 미리 건너뛰기: HIGH 는 절대 안 건너뛰고, NORMAL 은 줄이 차면, LOW 는 누가 기다리기만 해도")
    void 건너뛰기규칙() {
        assertThat(AgentAiGate.shed(AgentAiGate.Priority.HIGH, 100, 8)).isFalse();
        assertThat(AgentAiGate.shed(AgentAiGate.Priority.NORMAL, 7, 8)).isFalse();
        assertThat(AgentAiGate.shed(AgentAiGate.Priority.NORMAL, 8, 8)).isTrue();
        assertThat(AgentAiGate.shed(AgentAiGate.Priority.LOW, 0, 8)).isFalse();
        assertThat(AgentAiGate.shed(AgentAiGate.Priority.LOW, 1, 8)).isTrue();
        assertThat(AgentAiGate.waitFor(AgentAiGate.Priority.LOW)).isZero();
    }

    @Test
    @DisplayName("동시 실행 상한: 자리가 차 있으면 LOW 는 기다리지 않고 바로 건너뛴다 (규칙으로)")
    void 동시실행() throws Exception {
        AgentAiGate g = gate(1, 8);
        CountDownLatch inside = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        ExecutorService pool = Executors.newSingleThreadExecutor();
        try {
            Future<Optional<String>> slow = pool.submit(() -> g.think(UUID.randomUUID(), "decide", AgentAiGate.Priority.HIGH, "s", "u",
                    Duration.ZERO, () -> {
                        inside.countDown();
                        try {
                            release.await(5, TimeUnit.SECONDS);
                        } catch (InterruptedException e) {
                            Thread.currentThread().interrupt();
                        }
                        return Optional.of("slow");
                    }));
            assertThat(inside.await(5, TimeUnit.SECONDS)).isTrue();
            AtomicInteger called = new AtomicInteger();
            Optional<String> low = g.think(UUID.randomUUID(), "dialogue", AgentAiGate.Priority.LOW, "s", "u", Duration.ZERO,
                    () -> {
                        called.incrementAndGet();
                        return Optional.of("x");
                    });
            assertThat(low).isEmpty();
            assertThat(called).hasValue(0);
            release.countDown();
            assertThat(slow.get(5, TimeUnit.SECONDS)).contains("slow");
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    @DisplayName("같은 질문은 캐시 시간 안에서 AI 를 다시 부르지 않는다, 캐시 0 이면 매번 부른다")
    void 캐시() {
        AgentAiGate g = gate(2, 8);
        UUID p = UUID.randomUUID();
        AtomicInteger calls = new AtomicInteger();
        for (int i = 0; i < 3; i++) {
            assertThat(g.think(p, "decide", AgentAiGate.Priority.NORMAL, "s", "u", Duration.ofMinutes(5),
                    () -> Optional.of("a" + calls.incrementAndGet()))).contains("a1");
        }
        assertThat(calls).hasValue(1);
        g.think(p, "chat", AgentAiGate.Priority.NORMAL, "s", "u", Duration.ZERO, () -> Optional.of("b" + calls.incrementAndGet()));
        g.think(p, "chat", AgentAiGate.Priority.NORMAL, "s", "u", Duration.ZERO, () -> Optional.of("b" + calls.incrementAndGet()));
        assertThat(calls).hasValue(3);
        assertThat(AgentAiGate.key(p, "decide", "s", "u")).isNotEqualTo(AgentAiGate.key(UUID.randomUUID(), "decide", "s", "u"));
    }

    @Test
    @DisplayName("AI 호출이 예외를 던져도 자리를 돌려주고 빈 대답(규칙)으로 끝난다")
    void 예외() {
        AgentAiGate g = gate(1, 8);
        assertThat(g.think(UUID.randomUUID(), "decide", AgentAiGate.Priority.HIGH, "s", "u", Duration.ZERO,
                () -> { throw new IllegalStateException("x"); })).isEmpty();
        assertThat(g.think(UUID.randomUUID(), "decide", AgentAiGate.Priority.LOW, "s", "u", Duration.ZERO, () -> Optional.of("ok"))).contains("ok");
    }

    @Test
    @DisplayName("먼저 기다린 NORMAL 보다 나중에 온 HIGH 가 다음 AI 자리를 먼저 받는다")
    void 실제_우선순위_대기열() throws Exception {
        AgentAiGate g = gate(1, 8);
        CountDownLatch inside = new CountDownLatch(1), release = new CountDownLatch(1);
        List<String> order = Collections.synchronizedList(new ArrayList<>());
        ExecutorService pool = Executors.newFixedThreadPool(3);
        try {
            Future<Optional<String>> blocker = pool.submit(() -> g.think(UUID.randomUUID(), "block", AgentAiGate.Priority.HIGH,
                    "s", "u", Duration.ZERO, () -> {
                        inside.countDown();
                        try { release.await(5, TimeUnit.SECONDS); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
                        return Optional.of("block");
                    }));
            assertThat(inside.await(5, TimeUnit.SECONDS)).isTrue();
            Future<Optional<String>> normal = pool.submit(() -> g.think(UUID.randomUUID(), "normal", AgentAiGate.Priority.NORMAL,
                    "s", "u", Duration.ZERO, () -> { order.add("NORMAL"); return Optional.of("normal"); }));
            waitForQueue(g, 1);
            Future<Optional<String>> high = pool.submit(() -> g.think(UUID.randomUUID(), "high", AgentAiGate.Priority.HIGH,
                    "s", "u", Duration.ZERO, () -> { order.add("HIGH"); return Optional.of("high"); }));
            waitForQueue(g, 2);
            release.countDown();
            assertThat(blocker.get(5, TimeUnit.SECONDS)).contains("block");
            assertThat(high.get(5, TimeUnit.SECONDS)).contains("high");
            assertThat(normal.get(5, TimeUnit.SECONDS)).contains("normal");
            assertThat(order).containsExactly("HIGH", "NORMAL");
        } finally {
            release.countDown();
            pool.shutdownNow();
        }
    }

    @Test
    @DisplayName("NORMAL/HIGH 실패는 한 번 자동 재시도하고, 복구되지 않으면 빈 답으로 규칙 행동을 쓴다")
    void 재시도와_대체행동() {
        AgentAiGate g = new AgentAiGate(mock(JdbcClient.class, RETURNS_DEEP_STUBS), 1, 8, 0, 0, 2, Duration.ZERO);
        AtomicInteger recoveredCalls = new AtomicInteger();
        Optional<String> recovered = g.think(UUID.randomUUID(), "chat", AgentAiGate.Priority.NORMAL, "s", "u", Duration.ZERO,
                () -> recoveredCalls.incrementAndGet() == 1 ? Optional.empty() : Optional.of("ok"));
        assertThat(recovered).contains("ok");
        assertThat(recoveredCalls).hasValue(2);

        AtomicInteger failedCalls = new AtomicInteger();
        Optional<String> fallback = g.think(UUID.randomUUID(), "decide", AgentAiGate.Priority.HIGH, "s", "u", Duration.ZERO,
                () -> { failedCalls.incrementAndGet(); throw new IllegalStateException("503"); });
        assertThat(fallback).isEmpty();
        assertThat(failedCalls).hasValue(2);
        assertThat(g.status()).containsEntry("retries", 2L).containsEntry("recoveredByRetry", 1L).containsEntry("fallbacks", 1L)
                .containsEntry("active", 0);
        @SuppressWarnings("unchecked")
        Map<String, Integer> waiting = (Map<String, Integer>) g.status().get("waitingByPriority");
        assertThat(waiting).containsEntry("HIGH", 0).containsEntry("NORMAL", 0).containsEntry("LOW", 0);
    }
}
