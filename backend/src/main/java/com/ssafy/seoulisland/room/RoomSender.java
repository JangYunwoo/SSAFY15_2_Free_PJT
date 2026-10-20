package com.ssafy.seoulisland.room;

import java.io.IOException;
import java.util.Map;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;

import tools.jackson.databind.json.JsonMapper;

/** 게임방 소켓에 JSON 보내기 · 닫기. 실패는 삼킴 (끊긴 소켓은 detach 가 정리) */
@Component
class RoomSender {

    private static final Logger log = LoggerFactory.getLogger(RoomSender.class);

    private final JsonMapper mapper;

    RoomSender(JsonMapper mapper) {
        this.mapper = mapper;
    }

    void send(WebSocketSession socket, Map<String, Object> msg) {
        if (socket == null || !socket.isOpen()) {
            return;
        }
        try {
            socket.sendMessage(new TextMessage(mapper.writeValueAsString(msg)));
        } catch (IOException | RuntimeException e) {
            log.debug("게임방 보내기 실패: {}", e.getMessage());
        }
    }

    void close(WebSocketSession socket) {
        close(socket, CloseStatus.NORMAL);
    }

    void close(WebSocketSession socket, CloseStatus status) {
        if (socket == null) {
            return;
        }
        try {
            socket.close(status);
        } catch (IOException | RuntimeException e) {
            // 이미 닫힘
        }
    }
}
