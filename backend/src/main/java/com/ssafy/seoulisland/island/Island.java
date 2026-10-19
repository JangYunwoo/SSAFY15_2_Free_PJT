package com.ssafy.seoulisland.island;

import java.io.IOException;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.atomic.AtomicLong;
import java.util.regex.Pattern;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.ConcurrentWebSocketSessionDecorator;

import com.ssafy.seoulisland.global.error.ApiException;
import com.ssafy.seoulisland.player.PlayerDtos.PlayerResponse;
import com.ssafy.seoulisland.player.PlayerService;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 모두가 같이 있는 서울섬 하나.
 * 주민들이 보낸 위치를 모아 두었다가 0.1초마다 바뀐 것만 모두에게 보내고,
 * 채팅 · 감정 표현 · 모습 바뀜 · 들어옴/나감을 알려 줌.
 * 메시지 모양은 README 의 "멀티플레이" 참고.
 */
@Component
public class Island {

    private static final Logger log = LoggerFactory.getLogger(Island.class);

    static final Set<String> ANIMS = Set.of("idle", "walk", "run", "air", "sit");
    static final Set<String> EMOTES = Set.of("wave", "heart", "laugh", "wow");
    private static final Pattern PLACE = Pattern.compile("^(world|boat|train|tour|shop:[a-z]{1,16}|mini:[a-zA-Z0-9_-]{1,24})$");
    private static final int CHAT_MAX = 80;
    private static final int CHAT_KEEP = 30;
    private static final long CHAT_GAP_MS = 500;
    private static final long EMOTE_GAP_MS = 800;
    /** 이 시간 동안 아무 메시지도 없으면 접속을 끊음 (브라우저는 2초마다 위치를 보냄) */
    static final long TIMEOUT_MS = 30_000;

    private final Map<String, Resident> residents = new LinkedHashMap<>(); // WebSocket 세션 id → 주민
    private final Deque<Map<String, Object>> recentChat = new ArrayDeque<>();
    private final AtomicLong seq = new AtomicLong();
    private final JsonMapper mapper;
    private final PlayerService players;
    private final int maxPlayers;

    public Island(JsonMapper mapper, PlayerService players, @Value("${app.island.max-players:50}") int maxPlayers) {
        this.mapper = mapper;
        this.players = players;
        this.maxPlayers = maxPlayers;
    }

    // ---------- 접속 ----------

    synchronized void connect(WebSocketSession raw) {
        // 여러 스레드(틱 · 다른 주민 메시지)에서 보내도 안전하게, 느린 접속은 버퍼가 차면 끊음
        WebSocketSession session = new ConcurrentWebSocketSessionDecorator(raw, 2_000, 256 * 1024);
        residents.put(raw.getId(), new Resident("r" + seq.incrementAndGet(), session));
    }

    synchronized void disconnect(String sessionId) {
        Resident r = residents.remove(sessionId);
        if (r != null && r.joined) {
            broadcast(Map.of("t", "leave", "id", r.id), null);
        }
    }

    synchronized void receive(String sessionId, JsonNode m) {
        Resident r = residents.get(sessionId);
        if (r == null) {
            return;
        }
        r.lastSeen = System.currentTimeMillis();
        String type = text(m, "t");
        if ("hello".equals(type)) {
            hello(r, m);
            return;
        }
        if (!r.joined) {
            return;
        }
        switch (type) {
            case "move" -> move(r, m);
            case "chat" -> chat(r, m);
            case "emote" -> emote(r, m);
            case "look" -> look(r, m);
            default -> { } // ping 등은 lastSeen 만
        }
    }

    // ---------- 메시지 ----------

    /** 섬에 들어오기: { t:hello, playerId?, name, look, x?, z?, place? } */
    private void hello(Resident r, JsonNode m) {
        if (r.joined) {
            return;
        }
        Long playerId = m.path("playerId").isNumber() ? m.path("playerId").asLong() : null;
        if (playerId != null) {
            // 서버에 저장된 주민이면 이름·모습은 DB 기준 (보낸 값은 안 믿음)
            try {
                PlayerResponse p = players.get(playerId);
                r.playerId = playerId;
                r.name = p.nickname();
                r.look = p.look();
            } catch (ApiException e) {
                playerId = null;
            }
        }
        if (playerId == null) {
            r.name = clean(text(m, "name"), 8);
            if (r.name.isEmpty()) {
                r.name = "손님";
            }
            r.look = guestLook(m.path("look"));
        }
        if (joinedCount() >= maxPlayers) {
            kick(r, "full", "서울섬이 꽉 찼어요 (최대 " + maxPlayers + "명). 잠시 후 다시 들어와 주세요");
            return;
        }
        // 같은 주민이 다른 창에서 또 들어오면 예전 창을 내보냄
        if (r.playerId != null) {
            for (Resident o : List.copyOf(residents.values())) {
                if (o != r && o.joined && r.playerId.equals(o.playerId)) {
                    kick(o, "duplicate", "다른 창에서 같은 주민으로 들어와서 여기는 연결을 끊었어요");
                }
            }
        }
        readPose(r, m);
        r.joined = true;
        r.dirty = false;

        List<Map<String, Object>> others = new ArrayList<>();
        for (Resident o : residents.values()) {
            if (o != r && o.joined) {
                others.add(o.profile());
            }
        }
        Map<String, Object> welcome = new LinkedHashMap<>();
        welcome.put("t", "welcome");
        welcome.put("you", r.id);
        welcome.put("name", r.name);
        welcome.put("now", System.currentTimeMillis());
        welcome.put("max", maxPlayers);
        welcome.put("players", others);
        welcome.put("chat", List.copyOf(recentChat));
        send(r, welcome);
        broadcast(Map.of("t", "join", "p", r.profile()), r);
        log.info("섬에 들어옴: {} ({}명)", r.name, joinedCount());
    }

    /** 위치: { t:move, x, y, z, yaw, a, pl } */
    private void move(Resident r, JsonNode m) {
        readPose(r, m);
        r.dirty = true;
    }

    private void readPose(Resident r, JsonNode m) {
        r.x = num(m, "x", r.x, 1000);
        r.y = num(m, "y", r.y, 200);
        r.z = num(m, "z", r.z, 1000);
        r.yaw = num(m, "yaw", r.yaw, 100);
        String a = text(m, "a");
        if (ANIMS.contains(a)) {
            r.anim = a;
        }
        String pl = text(m, "pl");
        if (PLACE.matcher(pl).matches()) {
            r.place = pl;
        }
    }

    /** 채팅: { t:chat, text } → 모두에게 (보낸 사람 포함) */
    private void chat(Resident r, JsonNode m) {
        long now = System.currentTimeMillis();
        String text = clean(text(m, "text"), CHAT_MAX);
        if (text.isEmpty() || now - r.lastChat < CHAT_GAP_MS) {
            return;
        }
        r.lastChat = now;
        Map<String, Object> msg = new LinkedHashMap<>();
        msg.put("t", "chat");
        msg.put("id", r.id);
        msg.put("name", r.name);
        msg.put("text", text);
        msg.put("at", now);
        recentChat.addLast(msg);
        while (recentChat.size() > CHAT_KEEP) {
            recentChat.removeFirst();
        }
        broadcast(msg, null);
    }

    /** 감정 표현: { t:emote, e: wave|heart|laugh|wow } */
    private void emote(Resident r, JsonNode m) {
        long now = System.currentTimeMillis();
        String e = text(m, "e");
        if (!EMOTES.contains(e) || now - r.lastEmote < EMOTE_GAP_MS) {
            return;
        }
        r.lastEmote = now;
        broadcast(Map.of("t", "emote", "id", r.id, "e", e), null);
    }

    /** 모습이 바뀜 (상점에서 옷·얼굴·머리): 저장된 주민은 DB 에서 다시 읽음 */
    private void look(Resident r, JsonNode m) {
        if (r.playerId != null) {
            try {
                r.look = players.get(r.playerId).look();
            } catch (ApiException e) {
                return;
            }
        } else {
            r.look = guestLook(m.path("look"));
        }
        broadcast(Map.of("t", "look", "id", r.id, "look", r.look), r);
    }

    // ---------- 틱 ----------

    /** 0.1초마다: 움직인 주민 위치만 모아서 모두에게 */
    @Scheduled(fixedRate = 100)
    public synchronized void tick() {
        List<Map<String, Object>> moved = new ArrayList<>();
        for (Resident r : residents.values()) {
            if (r.joined && r.dirty) {
                r.dirty = false;
                moved.add(r.state());
            }
        }
        if (!moved.isEmpty()) {
            broadcast(Map.of("t", "state", "ps", moved), null);
        }
    }

    /** 오래 말이 없는 접속 정리 (탭을 닫지 않고 잠든 경우 등) */
    @Scheduled(fixedRate = 5_000)
    public synchronized void sweep() {
        long now = System.currentTimeMillis();
        for (Resident r : List.copyOf(residents.values())) {
            if (now - r.lastSeen > TIMEOUT_MS) {
                close(r, CloseStatus.SESSION_NOT_RELIABLE);
            }
        }
    }

    public synchronized int joinedCount() {
        return (int) residents.values().stream().filter(r -> r.joined).count();
    }

    public int maxPlayers() {
        return maxPlayers;
    }

    // ---------- 보내기 ----------

    private void kick(Resident r, String reason, String message) {
        send(r, Map.of("t", "bye", "reason", reason, "message", message));
        close(r, new CloseStatus(4000, reason));
    }

    private void close(Resident r, CloseStatus status) {
        try {
            r.session.close(status);
        } catch (IOException | RuntimeException e) {
            // 이미 닫힘
        }
        disconnect(r.session.getId());
    }

    private void broadcast(Map<String, Object> msg, Resident except) {
        TextMessage text = new TextMessage(mapper.writeValueAsString(msg));
        for (Resident r : List.copyOf(residents.values())) {
            if (r != except && r.joined) {
                send(r, text);
            }
        }
    }

    private void send(Resident r, Map<String, Object> msg) {
        send(r, new TextMessage(mapper.writeValueAsString(msg)));
    }

    private void send(Resident r, TextMessage text) {
        if (!r.session.isOpen()) {
            return;
        }
        try {
            r.session.sendMessage(text);
        } catch (IOException | RuntimeException e) {
            log.debug("보내기 실패 ({}): {}", r.name, e.getMessage());
        }
    }

    // ---------- 값 다듬기 ----------

    private static String text(JsonNode m, String key) {
        JsonNode v = m.path(key);
        return v.isString() ? v.stringValue() : "";
    }

    private static double num(JsonNode m, String key, double fallback, double limit) {
        JsonNode v = m.path(key);
        if (!v.isNumber()) {
            return fallback;
        }
        double d = v.asDouble();
        return Double.isFinite(d) ? Math.max(-limit, Math.min(limit, d)) : fallback;
    }

    /** 제어 문자 빼고, 공백 하나로, 앞뒤 공백 없이, 최대 글자 수까지 */
    static String clean(String s, int max) {
        String t = s.replaceAll("\\p{Cntrl}", " ").replaceAll("\\s+", " ").strip();
        return t.codePointCount(0, t.length()) > max ? t.substring(0, t.offsetByCodePoints(0, max)) : t;
    }

    /** 오프라인 손님의 모습: 짧은 글자 · 숫자 · 참거짓 값만 받음 */
    private static Map<String, Object> guestLook(JsonNode node) {
        Map<String, Object> look = new LinkedHashMap<>();
        if (!node.isObject()) {
            return look;
        }
        for (Map.Entry<String, JsonNode> e : node.properties()) {
            if (look.size() >= 30 || e.getKey().length() > 20) {
                break;
            }
            JsonNode v = e.getValue();
            if (v.isString() && v.stringValue().length() <= 30) {
                look.put(e.getKey(), v.stringValue());
            } else if (v.isNumber()) {
                look.put(e.getKey(), v.numberValue());
            } else if (v.isBoolean()) {
                look.put(e.getKey(), v.asBoolean());
            }
        }
        return look;
    }
}
