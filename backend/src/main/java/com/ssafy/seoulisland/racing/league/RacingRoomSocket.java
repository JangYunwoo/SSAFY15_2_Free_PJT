package com.ssafy.seoulisland.racing.league;

import java.util.UUID;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.config.annotation.EnableWebSocket;
import org.springframework.web.socket.config.annotation.WebSocketConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketHandlerRegistry;
import org.springframework.web.socket.handler.TextWebSocketHandler;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

import tools.jackson.databind.json.JsonMapper;

/**
 * /ws/racing/{roomId} — 방에 참가한 회원만. 보내는 것: pos(20Hz) · ready · start · loaded · leave.
 * 받는 것: welcome · room(방 상태) · s(위치 묶음 20Hz) · snap(받지 않은 위치 → 되돌림) · denied.
 */
@Component
public class RacingRoomSocket extends TextWebSocketHandler {
    private final RacingRoomService service;
    private final JsonMapper mapper;

    public RacingRoomSocket(RacingRoomService service, JsonMapper mapper) {
        this.service = service;
        this.mapper = mapper;
    }

    @Override
    public void afterConnectionEstablished(WebSocketSession socket) {
        socket.setTextMessageSizeLimit(4096);
        if (!(socket.getPrincipal() instanceof Authentication auth) || !(auth.getPrincipal() instanceof PlayerPrincipal me)) {
            RacingRoomService.close(socket, 4401, "로그인이 필요해요");
            return;
        }
        try {
            String path = socket.getUri().getPath();
            service.attach(UUID.fromString(path.substring(path.lastIndexOf('/') + 1)), me, socket);
        } catch (Exception ex) {
            RacingRoomService.close(socket, 4403, "방에 다시 참가해 주세요");
        }
    }

    @Override
    protected void handleTextMessage(WebSocketSession socket, TextMessage message) {
        try {
            var m = mapper.readTree(message.getPayload());
            if (m != null && m.isObject()) service.receive(socket.getId(), m);
        } catch (Exception ignored) {
            // 깨진 메시지는 버림
        }
    }

    @Override
    public void afterConnectionClosed(WebSocketSession socket, CloseStatus status) {
        service.detach(socket.getId());
    }

    @Override
    public void handleTransportError(WebSocketSession socket, Throwable ex) {
        service.detach(socket.getId());
    }
}

@Configuration
@EnableWebSocket
class RacingRoomSocketConfig implements WebSocketConfigurer {
    private final org.springframework.web.socket.WebSocketHandler handler;
    private final String[] origins;

    RacingRoomSocketConfig(RacingRoomSocket handler, org.springframework.beans.factory.ObjectProvider<com.ssafy.seoulisland.ops.RealtimeMeters> meters, @Value("${app.cors.allowed-origins}") String[] origins) {
        this.handler = com.ssafy.seoulisland.ops.RealtimeMeters.metered(meters, "racing", handler);
        this.origins = origins;
    }

    @Override
    public void registerWebSocketHandlers(WebSocketHandlerRegistry registry) {
        registry.addHandler(handler, "/ws/racing/*").setAllowedOrigins(origins);
    }
}
