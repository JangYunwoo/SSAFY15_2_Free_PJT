package com.ssafy.seoulisland.survival;

import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.*;
import org.springframework.web.socket.config.annotation.*;
import org.springframework.web.socket.handler.TextWebSocketHandler;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import tools.jackson.databind.json.JsonMapper;

@com.ssafy.seoulisland.ops.role.ConditionalOnAppRole(com.ssafy.seoulisland.ops.role.AppRole.ARENA)
@Component
public class BattleSocket extends TextWebSocketHandler {
    private final BattleService service;private final JsonMapper mapper;
    public BattleSocket(BattleService service,JsonMapper mapper){this.service=service;this.mapper=mapper;}
    @Override public void afterConnectionEstablished(WebSocketSession socket){
        socket.setTextMessageSizeLimit(2048);
        if(!(socket.getPrincipal() instanceof Authentication auth)||!(auth.getPrincipal() instanceof PlayerPrincipal me)){com.ssafy.seoulisland.game.room.RoomHub.close(socket,4401,"로그인이 필요해요");return;}
        try{String path=socket.getUri().getPath();service.attach(UUID.fromString(path.substring(path.lastIndexOf('/')+1)),me,socket);}
        catch(Exception ex){com.ssafy.seoulisland.game.room.RoomHub.close(socket,4403,"매칭에 다시 참가해 주세요");}
    }
    @Override protected void handleTextMessage(WebSocketSession socket,TextMessage message){try{var m=mapper.readTree(message.getPayload());if(m!=null&&m.isObject())service.receive(socket.getId(),m);}catch(Exception ignored){}}
    @Override public void afterConnectionClosed(WebSocketSession socket,CloseStatus status){service.detach(socket.getId());}
    @Override public void handleTransportError(WebSocketSession socket,Throwable ex){service.detach(socket.getId());}
}
@com.ssafy.seoulisland.ops.role.ConditionalOnAppRole(com.ssafy.seoulisland.ops.role.AppRole.ARENA)
@Configuration
@EnableWebSocket
class BattleSocketConfig implements WebSocketConfigurer {
    private final BattleSocket handler;private final String[] origins;
    BattleSocketConfig(BattleSocket handler,@Value("${app.cors.allowed-origins}")String[] origins){this.handler=handler;this.origins=origins;}
    @Override public void registerWebSocketHandlers(WebSocketHandlerRegistry registry){registry.addHandler(handler,com.ssafy.seoulisland.game.room.RoomSocketHandler.paths("battle")).setAllowedOrigins(origins);}
}
