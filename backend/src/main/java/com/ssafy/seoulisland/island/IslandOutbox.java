package com.ssafy.seoulisland.island;

import java.nio.ByteBuffer;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.Executor;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.web.socket.BinaryMessage;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.PingMessage;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketMessage;
import org.springframework.web.socket.WebSocketSession;

import com.ssafy.seoulisland.ops.RealtimeMeters;

/**
 * 접속 하나의 보낼 줄 (서버 다듬기 S1, 설계 A-6 · B-5).
 *
 * <p>섬 tick · 메시지 처리는 여기에 넣기만 하고 바로 돌아온다 — <b>소켓 I/O 를 기다리지 않는다</b>.
 * 실제 전송은 접속마다 한 번에 하나씩 도는 보내기 작업(실행기 스레드)이 한다. 그래서 받기를 안 읽는 접속 하나가
 * 막혀도 그 접속의 작업만 막히고 tick 과 다른 접속은 그대로 간다 (S0 측정 D: 느린 5명이 섬 전체를 95초 멈춤).
 *
 * <ul>
 *   <li>{@code state}(위치 묶음)는 <b>가장 최신 하나만</b> 남긴다 — 밀려 있는 동안 새 tick 이 오면 덮어쓴다 (위치는 최신만 의미 있음)</li>
 *   <li>그 밖의 사건 메시지(채팅 · 입장 · 알림 …)는 순서대로 {@value #EVENT_CAP}개까지. 넘으면 이 접속만 닫는다</li>
 *   <li>동승자 빠른 길 {@code rc}(운전자 차 자세)도 state 처럼 <b>가장 최신 하나만</b> — 사건 줄 한도에 안 걸리고 막혀도 쌓이지 않음</li>
 *   <li>사건을 먼저, 그다음 최신 rc, 최신 state 를 보낸다</li>
 * </ul>
 */
final class IslandOutbox {

    private static final Logger log = LoggerFactory.getLogger(IslandOutbox.class);

    static final int EVENT_CAP = 200;
    static final CloseStatus TOO_SLOW = new CloseStatus(4008, "slow");

    private final WebSocketSession session;
    private final Executor sender;
    private final RealtimeMeters.Channel net;
    private final ConcurrentLinkedQueue<WebSocketMessage<?>> events = new ConcurrentLinkedQueue<>();
    private final AtomicInteger queued = new AtomicInteger();
    private final AtomicReference<WebSocketMessage<?>> state = new AtomicReference<>();
    private final AtomicReference<WebSocketMessage<?>> rideCar = new AtomicReference<>();
    private final AtomicBoolean draining = new AtomicBoolean();
    private volatile boolean ping;
    private volatile CloseStatus closeAfterFlush;
    private volatile boolean dead;

    IslandOutbox(WebSocketSession session, Executor sender, RealtimeMeters.Channel net) {
        this.session = session;
        this.sender = sender;
        this.net = net;
    }

    WebSocketSession session() {
        return session;
    }

    boolean open() {
        return !dead && session.isOpen();
    }

    /** 사건 메시지. 줄이 넘치면 false (이 접속은 닫힘) */
    boolean event(WebSocketMessage<?> message) {
        if (dead) {
            return false;
        }
        if (queued.incrementAndGet() > EVENT_CAP) {
            queued.decrementAndGet();
            net.serverClosed("slow");
            closeNow(TOO_SLOW);
            return false;
        }
        events.add(message);
        schedule();
        return true;
    }

    /**
     * 위치 묶음 (JSON 또는 바이너리 v2): 아직 못 보낸 이전 state 는 버리고 이것으로.
     * 버린 것이 있으면 true (거리 거르기 · v2 는 다음 tick 에 전원을 모든 칸으로 다시 보냄)
     */
    boolean state(WebSocketMessage<?> message) {
        if (dead) {
            return false;
        }
        boolean replaced = state.getAndSet(message) != null;
        schedule();
        return replaced;
    }

    /** 동승자 빠른 길 rc (S2): 아직 못 보낸 이전 rc 는 버리고 이것으로. 잠금 없이 소켓 스레드에서 부름 */
    void rideCar(WebSocketMessage<?> message) {
        if (dead) {
            return;
        }
        rideCar.set(message);
        schedule();
    }

    /** WS ping 프레임 (브라우저 네트워크 층이 탭 타이머와 상관없이 pong 으로 답한다) */
    void ping() {
        if (dead) {
            return;
        }
        ping = true;
        schedule();
    }

    /** 줄에 있는 것(예: bye)을 다 보낸 뒤 닫는다 */
    void closeAfterFlush(CloseStatus status) {
        if (dead) {
            return;
        }
        closeAfterFlush = status;
        schedule();
    }

    /**
     * 줄을 버리고 바로 닫는다. 보내기 작업이 소켓에 막혀 있을 수 있으므로 닫기도 실행기에서 (부른 쪽은 기다리지 않음).
     * 종료 중이라 실행기가 이미 닫혔으면 (배포 전환: {@code Island.stopSender} 뒤 Tomcat 이 남은 소켓을 끊으며
     * disconnect → 여기) 부른 스레드에서 바로 닫는다 — 예외를 던지면 소켓 처리기가 ERROR 로 남긴다.
     */
    void closeNow(CloseStatus status) {
        if (dead) {
            return;
        }
        dead = true;
        events.clear();
        state.set(null);
        rideCar.set(null);
        try {
            sender.execute(() -> closeQuietly(status));
        } catch (RejectedExecutionException e) {
            closeQuietly(status);
        }
    }

    int queued() {
        return queued.get();
    }

    private void schedule() {
        if (draining.compareAndSet(false, true)) {
            try {
                sender.execute(this::drain);
            } catch (RuntimeException e) { // 실행기가 닫힘 (종료 중)
                draining.set(false);
            }
        }
    }

    private void drain() {
        try {
            while (!dead) {
                WebSocketMessage<?> m = events.poll();
                if (m != null) {
                    queued.decrementAndGet();
                    send(m);
                    continue;
                }
                if (ping) {
                    ping = false;
                    send(new PingMessage(ByteBuffer.allocate(0)));
                    continue;
                }
                WebSocketMessage<?> c = rideCar.getAndSet(null);
                if (c != null) {
                    send(c);
                    continue;
                }
                WebSocketMessage<?> s = state.getAndSet(null);
                if (s != null) {
                    send(s);
                    continue;
                }
                CloseStatus close = closeAfterFlush;
                if (close != null) {
                    dead = true;
                    closeQuietly(close);
                }
                break;
            }
        } finally {
            draining.set(false);
        }
        // 비운 직후 다른 스레드가 넣었으면 다시
        if (!dead && (!events.isEmpty() || state.get() != null || rideCar.get() != null || ping || closeAfterFlush != null)) {
            schedule();
        }
    }

    private void send(WebSocketMessage<?> m) {
        if (!session.isOpen()) {
            dead = true;
            return;
        }
        // 바이너리는 보내면서 ByteBuffer 를 읽어 버리므로 길이를 먼저 잰다
        int bytes = m instanceof TextMessage || m instanceof BinaryMessage ? m.getPayloadLength() : -1;
        try {
            session.sendMessage(m);
            if (bytes >= 0) {
                net.sent(bytes);
            }
        } catch (Exception e) {
            // 보내기가 시간 제한을 넘었거나 소켓이 깨짐 → 이 접속만 닫는다 (섬이 퇴장 유예로 처리)
            net.sendFailed();
            log.debug("보내기 실패 ({}): {}", session.getId(), e.getMessage());
            dead = true;
            closeQuietly(CloseStatus.SESSION_NOT_RELIABLE);
        }
    }

    private void closeQuietly(CloseStatus status) {
        try {
            session.close(status);
        } catch (Exception e) {
            // 이미 닫힘
        }
    }
}
