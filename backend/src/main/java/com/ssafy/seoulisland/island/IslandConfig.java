package com.ssafy.seoulisland.island;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.web.socket.config.annotation.EnableWebSocket;
import org.springframework.web.socket.config.annotation.WebSocketConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketHandlerRegistry;

/** 멀티플레이 WebSocket 주소 (/ws/island) · 0.1초 틱 */
@Configuration
@EnableWebSocket
@EnableScheduling
public class IslandConfig implements WebSocketConfigurer {

    private final org.springframework.web.socket.WebSocketHandler handler;
    private final String[] allowedOrigins;

    public IslandConfig(IslandSocketHandler handler, org.springframework.beans.factory.ObjectProvider<com.ssafy.seoulisland.ops.RealtimeMeters> meters, @Value("${app.cors.allowed-origins}") String[] allowedOrigins) {
        this.handler = com.ssafy.seoulisland.ops.RealtimeMeters.metered(meters, "island", handler);
        this.allowedOrigins = allowedOrigins;
    }

    @Override
    public void registerWebSocketHandlers(WebSocketHandlerRegistry registry) {
        registry.addHandler(handler, "/ws/island").setAllowedOrigins(allowedOrigins);
    }
}
