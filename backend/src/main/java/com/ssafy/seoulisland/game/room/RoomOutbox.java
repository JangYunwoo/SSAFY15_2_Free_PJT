package com.ssafy.seoulisland.game.room;

import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.Executor;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReferenceArray;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.WebSocketMessage;
import org.springframework.web.socket.WebSocketSession;

import com.ssafy.seoulisland.ops.RealtimeMeters;

/**
 * 게임방 접속 하나의 보낼 줄 (서버 다듬기 S7 — 섬의 {@code IslandOutbox}(S1) 와 같은 생각).
 *
 * <p>방 tick · 메시지 처리는 여기에 넣기만 하고 돌아온다. 실제 전송은 접속마다 한 번에 하나씩 도는 보내기 작업이 한다 —
 * 받기를 안 읽는 접속이 막혀도 그 접속만 막히고 tick 과 같은 방 다른 사람은 그대로 간다.
 *
 * <ul>
 *   <li>상태(state)는 칸마다 <b>가장 최신 하나만</b> (밀려 있으면 덮어씀). 칸은 게임이 정한다 — 보통 0 하나, 레이싱은 위치 묶음 · 방 보기 둘</li>
 *   <li>사건(welcome · denied · roster · snap …)은 순서대로 {@value #EVENT_CAP}개까지. 넘으면 이 접속만 4008 로 닫는다</li>
 *   <li>사건을 먼저, 그다음 칸 순서대로 최신 상태</li>
 * </ul>
 */
public final class RoomOutbox {

    private static final Logger log = LoggerFactory.getLogger(RoomOutbox.class);

    public static final int EVENT_CAP = 200;
    public static final int STATE_SLOTS = 2;
    static final CloseStatus TOO_SLOW = new CloseStatus(4008, "slow");

    private final WebSocketSession session;
    private final Executor sender;
    private final RealtimeMeters.Channel net;
    private final ConcurrentLinkedQueue<WebSocketMessage<?>> events = new ConcurrentLinkedQueue<>();
    private final AtomicInteger queued = new AtomicInteger();
    private final AtomicReferenceArray<WebSocketMessage<?>> states = new AtomicReferenceArray<>(STATE_SLOTS);
    private final AtomicBoolean draining = new AtomicBoolean();
    private volatile CloseStatus closeAfterFlush;
    private volatile boolean dead;

    RoomOutbox(WebSocketSession session, Executor sender, RealtimeMeters.Channel net) {
        this.session = session;
        this.sender = sender;
        this.net = net;
    }

    public WebSocketSession session() {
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

    /** 상태 칸 하나: 아직 못 보낸 이전 것은 버리고 이것으로. 버린 것이 있으면 true */
    boolean state(int slot, WebSocketMessage<?> message) {
        if (dead) {
            return false;
        }
        boolean replaced = states.getAndSet(slot, message) != null;
        schedule();
        return replaced;
    }

    /** 줄에 있는 것을 다 보낸 뒤 닫는다 (나가기 · 방 끝 = 1000) */
    void closeAfterFlush(CloseStatus status) {
        if (dead) {
            return;
        }
        closeAfterFlush = status;
        schedule();
    }

    /** 줄을 버리고 바로 닫는다 (다른 창 4009 · 정지 4403 · 느림 4008). 닫기도 보내기 실행기에서 */
    void closeNow(CloseStatus status) {
        if (dead) {
            return;
        }
        dead = true;
        events.clear();
        for (int i = 0; i < STATE_SLOTS; i++) {
            states.set(i, null);
        }
        try {
            sender.execute(() -> closeQuietly(status));
        } catch (RuntimeException e) { // 실행기가 닫힘 (종료 중)
            closeQuietly(status);
        }
    }

    int queued() {
        return queued.get();
    }

    private boolean pending() {
        if (!events.isEmpty() || closeAfterFlush != null) {
            return true;
        }
        for (int i = 0; i < STATE_SLOTS; i++) {
            if (states.get(i) != null) {
                return true;
            }
        }
        return false;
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
            outer:
            while (!dead) {
                WebSocketMessage<?> m = events.poll();
                if (m != null) {
                    queued.decrementAndGet();
                    send(m);
                    continue;
                }
                for (int i = 0; i < STATE_SLOTS; i++) {
                    WebSocketMessage<?> s = states.getAndSet(i, null);
                    if (s != null) {
                        send(s);
                        continue outer;
                    }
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
        if (!dead && pending()) {
            schedule();
        }
    }

    private void send(WebSocketMessage<?> m) {
        if (!session.isOpen()) {
            dead = true;
            return;
        }
        int bytes = m.getPayloadLength();
        try {
            session.sendMessage(m);
            net.sent(bytes);
        } catch (Exception e) {
            // 보내기 시간 제한을 넘었거나 소켓이 깨짐 → 이 접속만 닫는다 (방은 다시 붙기 시간으로 처리)
            net.sendFailed();
            log.debug("방 보내기 실패 ({}): {}", session.getId(), e.getMessage());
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
