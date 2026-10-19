package com.ssafy.seoulisland.island;

import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.TextWebSocketHandler;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** /ws/island WebSocket: JSON 글자 메시지를 읽어서 섬(Island)에 넘김 */
@Component
public class IslandSocketHandler extends TextWebSocketHandler {

    private final Island island;
    private final JsonMapper mapper;

    public IslandSocketHandler(Island island, JsonMapper mapper) {
        this.island = island;
        this.mapper = mapper;
    }

    @Override
    public void afterConnectionEstablished(WebSocketSession session) {
        session.setTextMessageSizeLimit(8 * 1024);
        island.connect(session);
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

    @Override
    public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
        island.disconnect(session.getId());
    }

    @Override
    public void handleTransportError(WebSocketSession session, Throwable exception) {
        island.disconnect(session.getId());
    }
}
