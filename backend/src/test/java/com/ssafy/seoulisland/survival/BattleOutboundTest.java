package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import java.io.IOException;
import java.util.List;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.springframework.web.socket.*;

class BattleOutboundTest {
    WebSocketSession socket(String id) {
        var socket = mock(WebSocketSession.class);
        when(socket.getId()).thenReturn(id);
        when(socket.isOpen()).thenReturn(true);
        return socket;
    }

    @Test void blockedSocketDoesNotBlockEnqueueOrHealthyConnectionAndPreservesEveryEvent() throws Exception {
        var slow = socket("slow");
        var healthy = socket("healthy");
        var entered = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        var delivered = new CountDownLatch(4);
        var healthyDelivered = new CountDownLatch(1);
        var messages = new CopyOnWriteArrayList<String>();
        doAnswer(call -> {
            String text = ((TextMessage) call.getArgument(0)).getPayload();
            if (messages.isEmpty()) { entered.countDown(); assertThat(release.await(3, TimeUnit.SECONDS)).isTrue(); }
            messages.add(text); delivered.countDown(); return null;
        }).when(slow).sendMessage(any());
        doAnswer(call -> { healthyDelivered.countDown(); return null; }).when(healthy).sendMessage(any());
        try (var outbound = new BattleOutbound((s, ex) -> fail("Unexpected failure", ex));
             var callers = Executors.newSingleThreadExecutor()) {
            assertThat(outbound.register(slow)).isTrue();
            assertThat(outbound.register(healthy)).isTrue();
            assertThat(outbound.send(slow, "welcome+custom-rifle")).isTrue();
            assertThat(entered.await(3, TimeUnit.SECONDS)).isTrue();
            // Complete while the first write is deliberately held. No latency threshold is widened.
            var enqueued = callers.submit(() -> List.of(outbound.send(slow, "state+shot"),
                outbound.send(slow, "state+hit"), outbound.send(slow, "state+reload"), outbound.send(healthy, "healthy")));
            assertThat(enqueued.get(1, TimeUnit.SECONDS)).containsOnly(true);
            assertThat(healthyDelivered.await(1, TimeUnit.SECONDS)).isTrue();
            release.countDown();
            assertThat(delivered.await(3, TimeUnit.SECONDS)).isTrue();
            assertThat(messages).containsExactly("welcome+custom-rifle", "state+shot", "state+hit", "state+reload");
        } finally { release.countDown(); }
    }

    @Test void finiteQueueCountsTheInFlightMessageAndDisconnectsOnlyItsSlowConsumer() throws Exception {
        var slow = socket("slow");
        var healthy = socket("healthy");
        var entered = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        var failure = new CountDownLatch(1);
        var healthyDelivered = new CountDownLatch(1);
        var failures = new AtomicInteger();
        doAnswer(call -> { entered.countDown(); release.await(3, TimeUnit.SECONDS); return null; }).when(slow).sendMessage(any());
        doAnswer(call -> { healthyDelivered.countDown(); return null; }).when(healthy).sendMessage(any());
        try (var outbound = new BattleOutbound((s, ex) -> { assertThat(s).isSameAs(slow); failures.incrementAndGet(); failure.countDown(); }, 2, 100)) {
            outbound.register(slow); outbound.register(healthy);
            assertThat(outbound.send(slow, "first")).isTrue();
            assertThat(entered.await(3, TimeUnit.SECONDS)).isTrue();
            assertThat(outbound.send(slow, "second")).isTrue();
            assertThat(outbound.send(slow, "third")).isFalse();
            assertThat(outbound.send(slow, "fourth")).isFalse();
            assertThat(failure.await(3, TimeUnit.SECONDS)).isTrue();
            assertThat(failures).hasValue(1);
            assertThat(outbound.send(healthy, "unaffected")).isTrue();
            assertThat(healthyDelivered.await(3, TimeUnit.SECONDS)).isTrue();
            release.countDown();
            verify(slow, times(1)).sendMessage(any());
        } finally { release.countDown(); }
    }

    @Test void oversizedQueueHasAByteIndependentStringBoundAndValidLargeCustomRosterIsAccepted() throws Exception {
        var small = socket("small"); var large = socket("large");
        var failure = new CountDownLatch(1); var delivered = new CountDownLatch(1);
        try (var outbound = new BattleOutbound((s, ex) -> failure.countDown(), 8, 5)) {
            outbound.register(small);
            assertThat(outbound.send(small, "123456")).isFalse();
            assertThat(failure.await(3, TimeUnit.SECONDS)).isTrue();
            verify(small, never()).sendMessage(any());
        }
        doAnswer(call -> { delivered.countDown(); return null; }).when(large).sendMessage(any());
        try (var outbound = new BattleOutbound((s, ex) -> fail("Valid roster rejected", ex))) {
            outbound.register(large);
            assertThat(outbound.send(large, "custom pixels".repeat(100_000))).isTrue();
            assertThat(delivered.await(3, TimeUnit.SECONDS)).isTrue();
        }
    }

    @Test void detachDiscardsItsQueueCannotReregisterImplicitlyAndShutdownClosesSockets() throws Exception {
        var socket = socket("detached"); var shutdown = socket("shutdown");
        var entered = new CountDownLatch(1); var release = new CountDownLatch(1); var closed = new CountDownLatch(1);
        doAnswer(call -> { entered.countDown(); release.await(3, TimeUnit.SECONDS); return null; }).when(socket).sendMessage(any());
        doAnswer(call -> { closed.countDown(); return null; }).when(shutdown).close(any());
        var outbound = new BattleOutbound((s, ex) -> fail("Unexpected failure", ex));
        try {
            outbound.register(socket); outbound.register(shutdown);
            outbound.send(socket, "first"); assertThat(entered.await(3, TimeUnit.SECONDS)).isTrue();
            outbound.send(socket, "discarded-after-detach"); outbound.forget(socket.getId());
            assertThat(outbound.send(socket, "late")).isFalse();
            outbound.close();
            assertThat(closed.await(3, TimeUnit.SECONDS)).isTrue();
            assertThat(outbound.send(shutdown, "late")).isFalse();
            assertThat(outbound.register(socket)).isFalse();
            release.countDown(); verify(socket, times(1)).sendMessage(any());
        } finally { release.countDown(); outbound.close(); }
    }

    @Test void socketFailureNotifiesOnceOutsideCallerAndStopsAllFollowingMessages() throws Exception {
        var socket = socket("failed"); var failed = new CountDownLatch(1); var failures = new AtomicInteger();
        Thread caller = Thread.currentThread();
        doThrow(new IOException("network blocked")).when(socket).sendMessage(any());
        try (var outbound = new BattleOutbound((s, ex) -> {
            assertThat(Thread.currentThread()).isNotSameAs(caller); assertThat(ex).isInstanceOf(IOException.class);
            failures.incrementAndGet(); failed.countDown();
        })) {
            outbound.register(socket); outbound.send(socket, "first");
            assertThat(failed.await(3, TimeUnit.SECONDS)).isTrue();
            assertThat(outbound.send(socket, "late")).isFalse();
            assertThat(failures).hasValue(1); verify(socket, times(1)).sendMessage(any());
        }
    }
}
