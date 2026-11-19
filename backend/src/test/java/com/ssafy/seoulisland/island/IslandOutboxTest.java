package com.ssafy.seoulisland.island;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.PingMessage;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketMessage;
import org.springframework.web.socket.WebSocketSession;

import com.ssafy.seoulisland.ops.RealtimeMeters;

/** 접속마다의 보낼 줄 (S1, 설계 A-6 · B-5): 느린 접속 하나가 넣는 쪽 · 다른 접속을 막지 않는다 */
class IslandOutboxTest {

    final ExecutorService sender = Executors.newCachedThreadPool();

    @AfterEach
    void stop() {
        sender.shutdownNow();
    }

    /** 보낸 메시지를 모으는 세션. gate 가 있으면 보내기가 그 문이 열릴 때까지 막힌다 (받기를 안 읽는 브라우저 흉내) */
    static final class Fake {
        final List<WebSocketMessage<?>> sent = new CopyOnWriteArrayList<>();
        final AtomicReference<CloseStatus> closed = new AtomicReference<>();
        final WebSocketSession session = mock(WebSocketSession.class);

        Fake(CountDownLatch gate) throws Exception {
            when(session.isOpen()).thenAnswer(i -> closed.get() == null);
            when(session.getId()).thenReturn("s");
            doAnswer(i -> {
                if (gate != null) {
                    gate.await();
                }
                sent.add(i.getArgument(0));
                return null;
            }).when(session).sendMessage(any());
            doAnswer(i -> {
                closed.compareAndSet(null, i.getArgument(0));
                return null;
            }).when(session).close(any(CloseStatus.class));
        }

        List<String> texts() {
            return sent.stream().filter(m -> m instanceof TextMessage).map(m -> ((TextMessage) m).getPayload()).toList();
        }
    }

    static void waitFor(java.util.function.BooleanSupplier ok) throws InterruptedException {
        long until = System.currentTimeMillis() + 3_000;
        while (!ok.getAsBoolean() && System.currentTimeMillis() < until) {
            Thread.sleep(10);
        }
        assertThat(ok.getAsBoolean()).isTrue();
    }

    @Test
    @DisplayName("막힌 접속에 넣어도 넣는 쪽은 기다리지 않고, 다른 접속은 그대로 받는다")
    void 느린_접속_격리() throws Exception {
        CountDownLatch gate = new CountDownLatch(1);
        Fake slow = new Fake(gate);
        Fake fine = new Fake(null);
        IslandOutbox slowOut = new IslandOutbox(slow.session, sender, RealtimeMeters.Channel.NOOP);
        IslandOutbox fineOut = new IslandOutbox(fine.session, sender, RealtimeMeters.Channel.NOOP);

        long started = System.nanoTime();
        for (int tick = 0; tick < 100; tick++) { // 섬 tick 100번 (10초 분량)
            slowOut.state(new TextMessage("{\"t\":\"state\",\"n\":" + tick + "}"));
            fineOut.state(new TextMessage("{\"t\":\"state\",\"n\":" + tick + "}"));
        }
        long tookMs = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - started);
        assertThat(tookMs).as("tick 쪽은 소켓을 기다리지 않는다").isLessThan(500);
        waitFor(() -> fine.texts().contains("{\"t\":\"state\",\"n\":99}"));
        assertThat(slow.sent).isEmpty();
        gate.countDown();
    }

    @Test
    @DisplayName("막혀 있는 동안 쌓인 state 는 가장 최신 하나만 보낸다")
    void state_덮어쓰기() throws Exception {
        CountDownLatch gate = new CountDownLatch(1);
        Fake f = new Fake(gate);
        IslandOutbox out = new IslandOutbox(f.session, sender, RealtimeMeters.Channel.NOOP);
        out.state(new TextMessage("first"));
        Thread.sleep(100); // 보내기 작업이 first 에서 막힘
        for (int i = 0; i < 50; i++) {
            out.state(new TextMessage("s" + i));
        }
        gate.countDown();
        waitFor(() -> f.texts().contains("s49"));
        assertThat(f.texts()).containsExactly("first", "s49");
    }

    @Test
    @DisplayName("사건 메시지는 순서대로 보내고 state 보다 먼저, ping 도 보낸다")
    void 사건_순서() throws Exception {
        CountDownLatch gate = new CountDownLatch(1);
        Fake f = new Fake(gate);
        IslandOutbox out = new IslandOutbox(f.session, sender, RealtimeMeters.Channel.NOOP);
        out.state(new TextMessage("s0"));
        Thread.sleep(100);
        out.state(new TextMessage("s1"));
        out.event(new TextMessage("chat1"));
        out.event(new TextMessage("chat2"));
        out.ping();
        gate.countDown();
        waitFor(() -> f.sent.size() == 5);
        assertThat(f.texts()).containsExactly("s0", "chat1", "chat2", "s1");
        assertThat(f.sent.get(3)).isInstanceOf(PingMessage.class);
    }

    @Test
    @DisplayName("사건 메시지가 200개를 넘게 밀리면 그 접속만 닫는다")
    void 사건_줄_넘침() throws Exception {
        CountDownLatch gate = new CountDownLatch(1);
        Fake f = new Fake(gate);
        IslandOutbox out = new IslandOutbox(f.session, sender, RealtimeMeters.Channel.NOOP);
        out.event(new TextMessage("blocked"));
        Thread.sleep(100);
        for (int i = 0; i < IslandOutbox.EVENT_CAP; i++) {
            assertThat(out.event(new TextMessage("e" + i))).isTrue();
        }
        assertThat(out.event(new TextMessage("over"))).isFalse();
        waitFor(() -> f.closed.get() != null);
        assertThat(f.closed.get().getCode()).isEqualTo(4008);
        assertThat(out.open()).isFalse();
        gate.countDown();
    }

    @Test
    @DisplayName("closeAfterFlush 는 줄에 있던 bye 를 보낸 뒤 닫는다")
    void 보내고_닫기() throws Exception {
        Fake f = new Fake(null);
        IslandOutbox out = new IslandOutbox(f.session, sender, RealtimeMeters.Channel.NOOP);
        out.event(new TextMessage("bye"));
        out.closeAfterFlush(CloseStatus.NORMAL);
        waitFor(() -> f.closed.get() != null);
        assertThat(f.texts()).containsExactly("bye");
    }

    @Test
    @DisplayName("종료 중 실행기가 이미 닫혔어도 closeNow 는 예외 없이 그 자리에서 소켓을 닫는다 (배포 전환)")
    void 종료_중_닫기() throws Exception {
        Fake f = new Fake(null);
        IslandOutbox out = new IslandOutbox(f.session, sender, RealtimeMeters.Channel.NOOP);
        sender.shutdownNow();

        out.closeNow(CloseStatus.SESSION_NOT_RELIABLE);

        assertThat(f.closed.get()).isEqualTo(CloseStatus.SESSION_NOT_RELIABLE);
        assertThat(out.open()).isFalse();
    }
}
