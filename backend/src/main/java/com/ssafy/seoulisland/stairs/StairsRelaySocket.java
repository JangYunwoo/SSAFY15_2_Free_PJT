package com.ssafy.seoulisland.stairs;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.config.annotation.*;
import com.ssafy.seoulisland.game.room.RoomSocketHandler;
import tools.jackson.databind.json.JsonMapper;

/** /ws/stairs/{roomId} — 로그인한 방 참가자만. 메시지는 작게 (한 칸 · 출발 · 팀). 공통 RoomSocketHandler. */
@com.ssafy.seoulisland.ops.role.ConditionalOnAppRole(com.ssafy.seoulisland.ops.role.AppRole.MAIN)
@Component
public class StairsRelaySocket extends RoomSocketHandler {
    public StairsRelaySocket(StairsRelayService service,JsonMapper mapper){super(service,mapper,1024,"계단 이어달리기 방에 다시 참가해 주세요");}
}

@com.ssafy.seoulisland.ops.role.ConditionalOnAppRole(com.ssafy.seoulisland.ops.role.AppRole.MAIN)
@Configuration @EnableWebSocket
class StairsRelaySocketConfig implements WebSocketConfigurer {
    private final org.springframework.web.socket.WebSocketHandler socket;private final String[] origins;
    StairsRelaySocketConfig(StairsRelaySocket socket,org.springframework.beans.factory.ObjectProvider<com.ssafy.seoulisland.ops.RealtimeMeters> meters,@Value("${app.cors.allowed-origins}")String[] origins){this.socket=com.ssafy.seoulisland.ops.RealtimeMeters.metered(meters,"stairs",socket);this.origins=origins;}
    @Override public void registerWebSocketHandlers(WebSocketHandlerRegistry registry){registry.addHandler(socket,RoomSocketHandler.paths("stairs")).setAllowedOrigins(origins);}
}
