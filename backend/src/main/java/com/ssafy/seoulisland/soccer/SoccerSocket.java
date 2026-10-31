package com.ssafy.seoulisland.soccer;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.config.annotation.*;
import com.ssafy.seoulisland.game.room.RoomSocketHandler;
import tools.jackson.databind.json.JsonMapper;

/** /ws/soccer/{roomId} — 로그인한 방 참가자만 (공통 RoomSocketHandler, S7). */
@com.ssafy.seoulisland.ops.role.ConditionalOnAppRole(com.ssafy.seoulisland.ops.role.AppRole.ARENA)
@Component
public class SoccerSocket extends RoomSocketHandler {
    public SoccerSocket(SoccerService service,JsonMapper mapper){super(service,mapper,2048,"게임방에 다시 참가해 주세요");}
}

@com.ssafy.seoulisland.ops.role.ConditionalOnAppRole(com.ssafy.seoulisland.ops.role.AppRole.ARENA)
@Configuration @EnableWebSocket
class SoccerSocketConfig implements WebSocketConfigurer {
    private final org.springframework.web.socket.WebSocketHandler socket;private final String[] origins;
    SoccerSocketConfig(SoccerSocket socket,org.springframework.beans.factory.ObjectProvider<com.ssafy.seoulisland.ops.RealtimeMeters> meters,@Value("${app.cors.allowed-origins}")String[] origins){this.socket=com.ssafy.seoulisland.ops.RealtimeMeters.metered(meters, "soccer",socket);this.origins=origins;}
    @Override public void registerWebSocketHandlers(WebSocketHandlerRegistry registry){registry.addHandler(socket,RoomSocketHandler.paths("soccer")).setAllowedOrigins(origins);}
}
