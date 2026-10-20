package com.ssafy.seoulisland.room;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.socket.config.annotation.WebSocketConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketHandlerRegistry;

/** 게임방 WebSocket 주소 (/ws/v1/rooms/{roomId}). @EnableWebSocket 은 IslandConfig 에 있음 */
@Configuration
public class RoomSocketConfig implements WebSocketConfigurer {

    private final RoomSocketHandler handler;
    private final String[] allowedOrigins;

    public RoomSocketConfig(RoomSocketHandler handler, @Value("${app.cors.allowed-origins}") String[] allowedOrigins) {
        this.handler = handler;
        this.allowedOrigins = allowedOrigins;
    }

    @Override
    public void registerWebSocketHandlers(WebSocketHandlerRegistry registry) {
        registry.addHandler(handler, "/ws/v1/rooms/*").setAllowedOrigins(allowedOrigins);
    }
}
