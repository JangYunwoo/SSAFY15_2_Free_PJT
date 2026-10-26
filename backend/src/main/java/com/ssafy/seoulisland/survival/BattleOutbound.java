package com.ssafy.seoulisland.survival;

import java.io.IOException;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.function.BiConsumer;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;

/** Per-connection ordered writes. A slow socket never performs network I/O on the battle tick. */
final class BattleOutbound implements AutoCloseable {
    private static final int MAX_MESSAGES = 8;
    // A full roster can include 8 players' three custom gun/scope drawings. Keep that valid while
    // also bounding retained strings; ordinary state packets hit the much smaller message limit.
    private static final int MAX_CHARACTERS = 16 * 1024 * 1024;
    private final ExecutorService writers = Executors.newVirtualThreadPerTaskExecutor();
    private final Map<String, Pending> sessions = new ConcurrentHashMap<>();
    private final BiConsumer<WebSocketSession, Throwable> onFailure;
    private final int maxMessages;
    private final int maxCharacters;
    private volatile boolean closed;

    private static final class Pending {
        final WebSocketSession socket;
        final ArrayDeque<String> messages = new ArrayDeque<>();
        long characters;
        boolean writing;
        boolean active = true;
        Pending(WebSocketSession socket) { this.socket = socket; }
    }

    BattleOutbound(BiConsumer<WebSocketSession, Throwable> onFailure) {
        this(onFailure, MAX_MESSAGES, MAX_CHARACTERS);
    }

    BattleOutbound(BiConsumer<WebSocketSession, Throwable> onFailure, int maxMessages, int maxCharacters) {
        if (maxMessages < 1 || maxCharacters < 1) throw new IllegalArgumentException("Invalid outbound bounds");
        this.onFailure = onFailure;
        this.maxMessages = maxMessages;
        this.maxCharacters = maxCharacters;
    }

    boolean register(WebSocketSession socket) {
        if (closed) return false;
        Pending pending = new Pending(socket);
        if (sessions.putIfAbsent(socket.getId(), pending) != null) return false;
        if (closed) { forget(socket.getId()); return false; }
        return true;
    }

    /** Includes the in-flight message in both bounds. Never coalesces state or drops its events. */
    boolean send(WebSocketSession socket, String text) {
        Pending pending = sessions.get(socket.getId());
        if (closed || pending == null || pending.socket != socket) return false;
        boolean start = false;
        boolean overflow;
        synchronized (pending) {
            if (!pending.active || closed) return false;
            overflow = pending.messages.size() >= maxMessages || pending.characters + text.length() > maxCharacters;
            if (!overflow) {
                pending.messages.addLast(text);
                pending.characters += text.length();
                if (!pending.writing) { pending.writing = true; start = true; }
            }
        }
        if (overflow) {
            fail(pending, new IOException("Battle client cannot keep up with ordered events"));
            return false;
        }
        if (start) {
            try { writers.execute(() -> drain(pending)); }
            catch (RejectedExecutionException ex) { fail(pending, ex); return false; }
        }
        return true;
    }

    private void drain(Pending pending) {
        while (true) {
            String text;
            synchronized (pending) {
                if (!pending.active) return;
                text = pending.messages.peekFirst();
                if (text == null) { pending.writing = false; return; }
            }
            try {
                if (!pending.socket.isOpen()) throw new IOException("Battle socket is closed");
                pending.socket.sendMessage(new TextMessage(text));
            } catch (Exception ex) { fail(pending, ex); return; }
            synchronized (pending) {
                if (!pending.active) return;
                pending.messages.removeFirst();
                pending.characters -= text.length();
            }
        }
    }

    void fail(WebSocketSession socket, Throwable failure) {
        Pending pending = sessions.get(socket.getId());
        if (pending != null && pending.socket == socket) fail(pending, failure);
    }

    private void fail(Pending pending, Throwable failure) {
        synchronized (pending) {
            if (!pending.active) return;
            pending.active = false;
            pending.messages.clear();
            pending.characters = 0;
        }
        sessions.remove(pending.socket.getId(), pending);
        // Failure handling may detach a player or close an unresponsive socket. It is also I/O,
        // so even overflow discovered by send() must run outside the tick/room-lock caller.
        try { writers.execute(() -> onFailure.accept(pending.socket, failure)); }
        catch (RejectedExecutionException ignored) { /* shutdown owns socket cleanup */ }
    }

    void forget(String socketId) {
        Pending pending = sessions.remove(socketId);
        if (pending != null) synchronized (pending) {
            pending.active = false;
            pending.messages.clear();
            pending.characters = 0;
        }
    }

    void closeConnection(WebSocketSession socket, int code, String reason) {
        forget(socket.getId());
        try { writers.execute(() -> closeSocket(socket, code, reason)); }
        catch (RejectedExecutionException ignored) { /* already closed by shutdown */ }
    }

    private static void closeSocket(WebSocketSession socket, int code, String reason) {
        try { socket.close(new CloseStatus(code, reason)); }
        catch (IOException ignored) { /* connection is already unusable */ }
    }

    @Override public void close() {
        closed = true;
        for (Pending pending : new ArrayList<>(sessions.values()))
            closeConnection(pending.socket, 1001, "서버가 종료되고 있어요");
        writers.shutdown();
    }
}
