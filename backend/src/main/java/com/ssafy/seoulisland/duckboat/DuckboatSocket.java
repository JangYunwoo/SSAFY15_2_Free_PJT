package com.ssafy.seoulisland.duckboat;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.config.annotation.*;
import com.ssafy.seoulisland.game.room.RoomSocketHandler;
import tools.jackson.databind.json.JsonMapper;

/** /ws/duckboat/{roomId} — 로그인한 방 참가자만. 메시지는 작게 (페달·방향뿐). 공통 RoomSocketHandler (S7). */
@com.ssafy.seoulisland.ops.role.ConditionalOnAppRole(com.ssafy.seoulisland.ops.role.AppRole.ARENA)
@Component
public class DuckboatSocket extends RoomSocketHandler {
    public DuckboatSocket(DuckboatService service,JsonMapper mapper){super(service,mapper,1024,"오리배 방에 다시 참가해 주세요");}
}

@com.ssafy.seoulisland.ops.role.ConditionalOnAppRole(com.ssafy.seoulisland.ops.role.AppRole.ARENA)
@Configuration @EnableWebSocket
class DuckboatSocketConfig implements WebSocketConfigurer {
    private final org.springframework.web.socket.WebSocketHandler socket;private final String[] origins;
    DuckboatSocketConfig(DuckboatSocket socket,org.springframework.beans.factory.ObjectProvider<com.ssafy.seoulisland.ops.RealtimeMeters> meters,@Value("${app.cors.allowed-origins}")String[] origins){this.socket=com.ssafy.seoulisland.ops.RealtimeMeters.metered(meters, "duckboat",socket);this.origins=origins;}
    @Override public void registerWebSocketHandlers(WebSocketHandlerRegistry registry){registry.addHandler(socket,RoomSocketHandler.paths("duckboat")).setAllowedOrigins(origins);}
}
