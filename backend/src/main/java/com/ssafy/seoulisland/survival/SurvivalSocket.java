package com.ssafy.seoulisland.survival;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.*;
import org.springframework.web.socket.config.annotation.*;
import org.springframework.web.socket.handler.TextWebSocketHandler;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import tools.jackson.databind.json.JsonMapper;
import java.util.UUID;

@Component
public class SurvivalSocket extends TextWebSocketHandler {
    private final SurvivalService service;private final JsonMapper mapper;
    public SurvivalSocket(SurvivalService service,JsonMapper mapper){this.service=service;this.mapper=mapper;}
    @Override public void afterConnectionEstablished(WebSocketSession socket){
        socket.setTextMessageSizeLimit(8192);
        if(!(socket.getPrincipal() instanceof Authentication auth)||!(auth.getPrincipal() instanceof PlayerPrincipal me)){SurvivalService.close(socket,4401,"로그인이 필요해요");return;}
        try{String path=socket.getUri().getPath();UUID room=UUID.fromString(path.substring(path.lastIndexOf('/')+1));service.attach(room,me,socket);}catch(Exception ex){SurvivalService.close(socket,4403,"게임방에 다시 참가해 주세요");}
    }
    @Override protected void handleTextMessage(WebSocketSession socket,TextMessage message){try{var m=mapper.readTree(message.getPayload());if(m!=null&&m.isObject())service.receive(socket.getId(),m);}catch(Exception ignored){}}
    @Override public void afterConnectionClosed(WebSocketSession socket,CloseStatus status){service.detach(socket.getId());}
    @Override public void handleTransportError(WebSocketSession socket,Throwable ex){service.detach(socket.getId());}
}

@Configuration
@EnableWebSocket
class SurvivalSocketConfig implements WebSocketConfigurer {
    private final org.springframework.web.socket.WebSocketHandler handler;private final String[] origins;
    SurvivalSocketConfig(SurvivalSocket handler,org.springframework.beans.factory.ObjectProvider<com.ssafy.seoulisland.ops.RealtimeMeters> meters,@Value("${app.cors.allowed-origins}")String[] origins){this.handler=com.ssafy.seoulisland.ops.RealtimeMeters.metered(meters, "survival",handler);this.origins=origins;}
    @Override public void registerWebSocketHandlers(WebSocketHandlerRegistry registry){registry.addHandler(handler,"/ws/survival/*").setAllowedOrigins(origins);}
}
