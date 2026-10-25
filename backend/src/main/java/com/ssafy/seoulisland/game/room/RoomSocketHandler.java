package com.ssafy.seoulisland.game.room;

import java.util.UUID;

import org.springframework.security.core.Authentication;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.adapter.NativeWebSocketSession;
import org.springframework.web.socket.handler.TextWebSocketHandler;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 게임방 WebSocket 공통 핸들러 (S7): {@code /ws/<게임>/{roomId}} · {@code /ws/<색>/<게임>/{roomId}} (S8) — 로그인한 방 참가자만.
 *
 * <ul>
 *   <li>로그인이 없으면 4401 "로그인이 필요해요"</li>
 *   <li>방이 없거나 · 소속이 아니거나 · 다시 붙기 시간이 지났으면 4403 (게임마다 문구)</li>
 *   <li>JSON 객체 메시지만 게임으로. 깨진 메시지는 버림</li>
 * </ul>
 */
public abstract class RoomSocketHandler extends TextWebSocketHandler {

    /** 게임 서비스가 구현: 붙기 · 메시지 · 떨어짐 */
    public interface Endpoint {
        void attach(UUID room, PlayerPrincipal me, WebSocketSession socket);

        void receive(String socket, JsonNode message);

        void detach(String socket);
    }

    /**
     * 소켓 주소 둘 (S8, 설계 D-2): 예전 {@code /ws/<게임>/{방}} 과 인스턴스 색이 박힌 {@code /ws/<색>/<게임>/{방}}.
     * nginx 가 {@code /ws/blue/} · {@code /ws/green/} 를 그 색 컨테이너로 보낸다. 방 번호는 늘 마지막 칸.
     */
    public static String[] paths(String game) {
        return new String[] {"/ws/" + game + "/*", "/ws/*/" + game + "/*"};
    }

    static final String BLOCKING_SEND_TIMEOUT = "org.apache.tomcat.websocket.BLOCKING_SEND_TIMEOUT";
    /** 보내기 작업이 막힌 소켓에 기다리는 최대 시간 (섬과 같음). 넘으면 그 접속만 닫혀 다시 붙기로 */
    static final long SEND_TIMEOUT_MS = 10_000L;

    private final Endpoint endpoint;
    private final JsonMapper mapper;
    private final int textLimit;
    private final String rejoin;

    protected RoomSocketHandler(Endpoint endpoint, JsonMapper mapper, int textLimit, String rejoin) {
        this.endpoint = endpoint;
        this.mapper = mapper;
        this.textLimit = textLimit;
        this.rejoin = rejoin;
    }

    @Override
    public void afterConnectionEstablished(WebSocketSession socket) {
        socket.setTextMessageSizeLimit(textLimit);
        if (socket instanceof NativeWebSocketSession nat) {
            jakarta.websocket.Session ws = nat.getNativeSession(jakarta.websocket.Session.class);
            if (ws != null) {
                ws.getUserProperties().put(BLOCKING_SEND_TIMEOUT, SEND_TIMEOUT_MS);
            }
        }
        if (!(socket.getPrincipal() instanceof Authentication auth) || !(auth.getPrincipal() instanceof PlayerPrincipal me)) {
            RoomHub.close(socket, 4401, "로그인이 필요해요");
            return;
        }
        try {
            String path = socket.getUri().getPath();
            endpoint.attach(UUID.fromString(path.substring(path.lastIndexOf('/') + 1)), me, socket);
        } catch (Exception e) {
            RoomHub.close(socket, 4403, rejoin);
        }
    }

    @Override
    protected void handleTextMessage(WebSocketSession socket, TextMessage message) {
        try {
            JsonNode m = mapper.readTree(message.getPayload());
            if (m != null && m.isObject()) {
                endpoint.receive(socket.getId(), m);
            }
        } catch (Exception ignored) {
            // 깨진 메시지는 버림
        }
    }

    @Override
    public void afterConnectionClosed(WebSocketSession socket, CloseStatus status) {
        endpoint.detach(socket.getId());
    }

    @Override
    public void handleTransportError(WebSocketSession socket, Throwable e) {
        endpoint.detach(socket.getId());
    }
}
