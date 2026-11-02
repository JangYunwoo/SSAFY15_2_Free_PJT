package com.ssafy.seoulisland.racing.multi;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.config.annotation.EnableWebSocket;
import org.springframework.web.socket.config.annotation.WebSocketConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketHandlerRegistry;

import com.ssafy.seoulisland.game.room.RoomSocketHandler;

import tools.jackson.databind.json.JsonMapper;

/** /ws/kart-race/{roomId} — 로그인한 참가자만. 메시지: pos · ready · start · leave → 서버가 state(10Hz) · snap · denied · welcome. 공통 RoomSocketHandler (S7). */
@com.ssafy.seoulisland.ops.role.ConditionalOnAppRole(com.ssafy.seoulisland.ops.role.AppRole.RACING)
@Component
public class KartRoomSocket extends RoomSocketHandler {

    public KartRoomSocket(KartRoomService service, JsonMapper mapper) {
        super(service, mapper, 4096, "방에 다시 참가해 주세요");
    }
}

@com.ssafy.seoulisland.ops.role.ConditionalOnAppRole(com.ssafy.seoulisland.ops.role.AppRole.RACING)
@Configuration
@EnableWebSocket
class KartRoomSocketConfig implements WebSocketConfigurer {
    private final org.springframework.web.socket.WebSocketHandler handler;
    private final String[] origins;

    KartRoomSocketConfig(KartRoomSocket handler, org.springframework.beans.factory.ObjectProvider<com.ssafy.seoulisland.ops.RealtimeMeters> meters, @Value("${app.cors.allowed-origins}") String[] origins) {
        this.handler = com.ssafy.seoulisland.ops.RealtimeMeters.metered(meters, "kart", handler);
        this.origins = origins;
    }

    @Override
    public void registerWebSocketHandlers(WebSocketHandlerRegistry registry) {
        registry.addHandler(handler, RoomSocketHandler.paths("kart-race")).setAllowedOrigins(origins);
    }
}
