package com.ssafy.seoulisland.island;

import java.util.LinkedHashMap;
import java.util.Map;

import org.springframework.web.socket.WebSocketSession;

/** 섬에 접속한 주민 한 명 (WebSocket 접속 하나) */
final class Resident {

    /** 섬 안에서만 쓰는 id (접속할 때마다 새로) */
    final String id;
    final WebSocketSession session;

    /** hello 를 받은 뒤부터 섬에 있는 것으로 침 */
    boolean joined;
    /** 서버에 저장된 주민이면 그 id, 오프라인 손님이면 null */
    Long playerId;
    String name = "";
    Map<String, Object> look = new LinkedHashMap<>();

    double x;
    double y;
    double z;
    double yaw;
    /** idle · walk · run · air · sit */
    String anim = "idle";
    /** world · boat · train · tour · shop:가게 · mini:게임 */
    String place = "world";

    /** 위치가 바뀌어서 다음 틱에 다른 사람들에게 보내야 함 */
    volatile boolean dirty;
    volatile long lastSeen = System.currentTimeMillis();
    long lastChat;
    long lastEmote;

    Resident(String id, WebSocketSession session) {
        this.id = id;
        this.session = session;
    }

    /** 다른 사람에게 보여 줄 모습 (들어올 때 · 새로 들어온 사람에게) */
    Map<String, Object> profile() {
        Map<String, Object> p = state();
        p.put("name", name);
        p.put("look", look);
        return p;
    }

    /** 위치만 (틱마다) */
    Map<String, Object> state() {
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("id", id);
        p.put("x", round(x));
        p.put("y", round(y));
        p.put("z", round(z));
        p.put("yaw", round(yaw));
        p.put("a", anim);
        p.put("pl", place);
        return p;
    }

    private static double round(double v) {
        return Math.round(v * 100) / 100.0;
    }
}
