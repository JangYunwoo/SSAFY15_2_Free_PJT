package com.ssafy.seoulisland.survival;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.config.annotation.*;
import com.ssafy.seoulisland.game.room.RoomSocketHandler;
import tools.jackson.databind.json.JsonMapper;

/** /ws/survival/{roomId} — 로그인한 방 참가자만 (공통 RoomSocketHandler, S7). */
@com.ssafy.seoulisland.ops.role.ConditionalOnAppRole(com.ssafy.seoulisland.ops.role.AppRole.ARENA)
@Component
public class SurvivalSocket extends RoomSocketHandler {
    public SurvivalSocket(SurvivalService service,JsonMapper mapper){super(service,mapper,8192,"게임방에 다시 참가해 주세요");}
}

@com.ssafy.seoulisland.ops.role.ConditionalOnAppRole(com.ssafy.seoulisland.ops.role.AppRole.ARENA)
@Configuration
@EnableWebSocket
class SurvivalSocketConfig implements WebSocketConfigurer {
    private final org.springframework.web.socket.WebSocketHandler handler;private final String[] origins;
    SurvivalSocketConfig(SurvivalSocket handler,org.springframework.beans.factory.ObjectProvider<com.ssafy.seoulisland.ops.RealtimeMeters> meters,@Value("${app.cors.allowed-origins}")String[] origins){this.handler=com.ssafy.seoulisland.ops.RealtimeMeters.metered(meters, "survival",handler);this.origins=origins;}
    @Override public void registerWebSocketHandlers(WebSocketHandlerRegistry registry){registry.addHandler(handler,RoomSocketHandler.paths("survival")).setAllowedOrigins(origins);}
}
