package com.ssafy.seoulisland.racing.league;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.config.annotation.EnableWebSocket;
import org.springframework.web.socket.config.annotation.WebSocketConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketHandlerRegistry;

import com.ssafy.seoulisland.game.room.RoomSocketHandler;

import tools.jackson.databind.json.JsonMapper;

/**
 * /ws/racing/{roomId} — 방에 참가한 회원만. 보내는 것: pos(20Hz) · ready · start · loaded · leave.
 * 받는 것: welcome · room(방 상태) · s(위치 묶음 20Hz) · snap(받지 않은 위치 → 되돌림) · denied. 공통 RoomSocketHandler (S7).
 */
@com.ssafy.seoulisland.ops.role.ConditionalOnAppRole(com.ssafy.seoulisland.ops.role.AppRole.RACING)
@Component
public class RacingRoomSocket extends RoomSocketHandler {

    public RacingRoomSocket(RacingRoomService service, JsonMapper mapper) {
        super(service, mapper, 4096, "방에 다시 참가해 주세요");
    }
}

@com.ssafy.seoulisland.ops.role.ConditionalOnAppRole(com.ssafy.seoulisland.ops.role.AppRole.RACING)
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
        registry.addHandler(handler, RoomSocketHandler.paths("racing")).setAllowedOrigins(origins);
    }
}
