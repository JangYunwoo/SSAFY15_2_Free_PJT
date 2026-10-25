package com.ssafy.seoulisland.island;

import org.springframework.stereotype.Component;
import org.springframework.web.socket.BinaryMessage;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.adapter.NativeWebSocketSession;
import org.springframework.web.socket.PongMessage;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.AbstractWebSocketHandler;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** /ws/island WebSocket: JSON 글자 메시지 · 바이너리 v2 move(S6)를 읽어서 섬(Island)에 넘김 */
@Component
public class IslandSocketHandler extends AbstractWebSocketHandler {

    /** 바이너리 v2 는 move(9 · 14B)뿐이다. 넘으면 Tomcat 이 1009 로 닫는다 */
    static final int BINARY_LIMIT = 64;

    static final String BLOCKING_SEND_TIMEOUT = "org.apache.tomcat.websocket.BLOCKING_SEND_TIMEOUT";
    static final long SEND_TIMEOUT_MS = 10_000L;

    private final Island island;
    private final JsonMapper mapper;

    public IslandSocketHandler(Island island, JsonMapper mapper) {
        this.island = island;
        this.mapper = mapper;
    }

    @Override
    public void afterConnectionEstablished(WebSocketSession session) {
        session.setTextMessageSizeLimit(8 * 1024);
        session.setBinaryMessageSizeLimit(BINARY_LIMIT);
        // 보내기 작업(IslandOutbox)이 막힌 소켓에 기다리는 최대 시간 (Tomcat 기본 20초). 넘으면 그 접속만 닫고 퇴장 유예로
        if (session instanceof NativeWebSocketSession nat) {
            jakarta.websocket.Session ws = nat.getNativeSession(jakarta.websocket.Session.class);
            if (ws != null) {
                ws.getUserProperties().put(BLOCKING_SEND_TIMEOUT, SEND_TIMEOUT_MS);
            }
        }
        island.connect(session);
    }

    /** WS pong: 브라우저가 서버 ping 에 자동으로 답함 → 살아 있음 (탭 타이머와 무관, 설계 A-1) */
    @Override
    protected void handlePongMessage(WebSocketSession session, PongMessage message) {
        island.pong(session.getId());
    }

    @Override
    protected void handleTextMessage(WebSocketSession session, TextMessage message) {
        JsonNode m;
        try {
            m = mapper.readTree(message.getPayload());
        } catch (JacksonException e) {
            return; // 잘못된 메시지는 무시
        }
        if (m != null && m.isObject()) {
            island.receive(session.getId(), m);
        }
    }

    /** 바이너리 v2 move (hello 에서 v:2 로 정한 접속만, 아니면 섬이 무시) */
    @Override
    protected void handleBinaryMessage(WebSocketSession session, BinaryMessage message) {
        island.receiveBinary(session.getId(), message.getPayload());
    }

    @Override
    public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
        island.disconnect(session.getId());
    }

    @Override
    public void handleTransportError(WebSocketSession session, Throwable exception) {
        island.disconnect(session.getId());
    }
}
