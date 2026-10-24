package com.ssafy.seoulisland.duckboat;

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

/** /ws/duckboat/{roomId} — 로그인한 방 참가자만. 메시지는 작게 (페달·방향뿐). */
@Component
public class DuckboatSocket extends TextWebSocketHandler {
    private final DuckboatService service;private final JsonMapper mapper;
    public DuckboatSocket(DuckboatService service,JsonMapper mapper){this.service=service;this.mapper=mapper;}
    @Override public void afterConnectionEstablished(WebSocketSession s){s.setTextMessageSizeLimit(1024);if(!(s.getPrincipal() instanceof Authentication auth)||!(auth.getPrincipal() instanceof PlayerPrincipal p)){DuckboatService.close(s,4401,"로그인이 필요해요");return;}try{String path=s.getUri().getPath();service.attach(UUID.fromString(path.substring(path.lastIndexOf('/')+1)),p,s);}catch(Exception e){DuckboatService.close(s,4403,"오리배 방에 다시 참가해 주세요");}}
    @Override protected void handleTextMessage(WebSocketSession s,TextMessage m){try{var n=mapper.readTree(m.getPayload());if(n!=null&&n.isObject())service.receive(s.getId(),n);}catch(Exception ignored){}}
    @Override public void afterConnectionClosed(WebSocketSession s,CloseStatus status){service.detach(s.getId());}
    @Override public void handleTransportError(WebSocketSession s,Throwable e){service.detach(s.getId());}
}

@Configuration @EnableWebSocket
class DuckboatSocketConfig implements WebSocketConfigurer {
    private final org.springframework.web.socket.WebSocketHandler socket;private final String[] origins;
    DuckboatSocketConfig(DuckboatSocket socket,org.springframework.beans.factory.ObjectProvider<com.ssafy.seoulisland.ops.RealtimeMeters> meters,@Value("${app.cors.allowed-origins}")String[] origins){this.socket=com.ssafy.seoulisland.ops.RealtimeMeters.metered(meters, "duckboat",socket);this.origins=origins;}
    @Override public void registerWebSocketHandlers(WebSocketHandlerRegistry registry){registry.addHandler(socket,"/ws/duckboat/*").setAllowedOrigins(origins);}
}
