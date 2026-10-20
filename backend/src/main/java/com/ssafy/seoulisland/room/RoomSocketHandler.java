package com.ssafy.seoulisland.room;

import java.security.Principal;
import java.util.Map;
import java.util.UUID;

import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.ConcurrentWebSocketSessionDecorator;
import org.springframework.web.socket.handler.TextWebSocketHandler;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * {@code /ws/v1/rooms/{roomId}}: 로그인 세션 쿠키로 들어온 방 참가자만 받는다.
 *
 * <p>받는 메시지: {@code {t:"whack", hole:0~8}} 하나뿐. 그 밖의 것(점수·끝내기 등)은 무시한다.
 * 보내는 메시지: welcome · room · start · bug · hit · miss · end · reward · cancelled · bye.
 */
@Component
public class RoomSocketHandler extends TextWebSocketHandler {

    private static final String PLAYER = "roomPlayer";
    private static final String ROOM = "roomId";
    private static final String SOCKET = "roomSocket";

    private final RoomService rooms;
    private final JsonMapper mapper;
    private final RoomSender sender;

    public RoomSocketHandler(RoomService rooms, JsonMapper mapper, RoomSender sender) {
        this.rooms = rooms;
        this.mapper = mapper;
        this.sender = sender;
    }

    @Override
    public void afterConnectionEstablished(WebSocketSession raw) {
        raw.setTextMessageSizeLimit(1024);
        WebSocketSession session = new ConcurrentWebSocketSessionDecorator(raw, 2_000, 128 * 1024);
        PlayerPrincipal me = principal(raw.getPrincipal());
        UUID roomId = roomId(raw);
        if (me == null) {
            reject(session, "AUTH_REQUIRED", "로그인한 뒤 들어올 수 있어요.");
            return;
        }
        if (roomId == null) {
            reject(session, "ROOM_NOT_FOUND", "방을 찾을 수 없어요.");
            return;
        }
        try {
            raw.getAttributes().put(PLAYER, me.playerId());
            raw.getAttributes().put(ROOM, roomId);
            raw.getAttributes().put(SOCKET, session);
            rooms.attach(roomId, me.playerId(), session);
        } catch (ApiProblem e) {
            raw.getAttributes().remove(PLAYER);
            reject(session, e.code(), e.getMessage());
        }
    }

    @Override
    protected void handleTextMessage(WebSocketSession raw, TextMessage message) {
        UUID player = (UUID) raw.getAttributes().get(PLAYER);
        UUID roomId = (UUID) raw.getAttributes().get(ROOM);
        if (player == null || roomId == null) {
            return;
        }
        JsonNode m;
        try {
            m = mapper.readTree(message.getPayload());
        } catch (JacksonException e) {
            return;
        }
        if (m != null && m.isObject() && "whack".equals(m.path("t").asString("")) && m.path("hole").isInt()) {
            rooms.whack(roomId, player, m.path("hole").asInt());
        }
    }

    @Override
    public void afterConnectionClosed(WebSocketSession raw, CloseStatus status) {
        gone(raw);
    }

    @Override
    public void handleTransportError(WebSocketSession raw, Throwable exception) {
        gone(raw);
    }

    private void gone(WebSocketSession raw) {
        UUID player = (UUID) raw.getAttributes().get(PLAYER);
        UUID roomId = (UUID) raw.getAttributes().get(ROOM);
        if (player != null && roomId != null && raw.getAttributes().get(SOCKET) instanceof WebSocketSession s) {
            rooms.detach(roomId, player, s);
        }
    }

    private void reject(WebSocketSession session, String code, String message) {
        sender.send(session, Map.of("t", "bye", "reason", code, "message", message));
        sender.close(session, new CloseStatus(4000, code));
    }

    private static PlayerPrincipal principal(Principal p) {
        return p instanceof Authentication a && a.getPrincipal() instanceof PlayerPrincipal me ? me : null;
    }

    private static UUID roomId(WebSocketSession s) {
        if (s.getUri() == null) {
            return null;
        }
        String path = s.getUri().getPath();
        try {
            return UUID.fromString(path.substring(path.lastIndexOf('/') + 1));
        } catch (IllegalArgumentException e) {
            return null;
        }
    }
}
