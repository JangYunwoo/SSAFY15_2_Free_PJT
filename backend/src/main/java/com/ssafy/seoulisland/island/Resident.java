package com.ssafy.seoulisland.island;

import java.util.LinkedHashMap;
import java.util.Map;

import org.springframework.web.socket.WebSocketSession;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.voice.VoiceTokenService;

/** 섬에 접속한 주민 한 명 (WebSocket 접속 하나) */
final class Resident {

    /** 섬 안에서만 쓰는 id (접속할 때마다 새로) */
    final String id;
    final WebSocketSession session;

    /** hello 를 받은 뒤부터 섬에 있는 것으로 침 */
    boolean joined;
    /** 로그인 세션으로 들어온 회원 (WebSocket 을 열 때 세션에서 꺼냄, 보낸 값은 안 믿음). 손님이면 null */
    final PlayerPrincipal member;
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
    String checkedSpace = "";
    long spaceCheckedAt;
    boolean spaceAllowed;

    /** 서버가 확인한 내 AI 차. null 이면 기본 차 */
    IslandVehicles.Card vehicle;
    long lastVehicle;
    /** 서버 DB 의 소환 선택으로 확인한 그린 탈것. null 이면 없음 (있으면 보는 쪽은 AI 차 · 기본 차 대신 이것을 그림) */
    com.ssafy.seoulisland.drawnvehicle.DrawnVehicleService.Shared drawn;
    /** 섬에 세워 두었거나 타고 있는 차 자리. carOn=false 면 차가 안 보임 */
    boolean carOn;
    double carX;
    double carZ;
    double carHeading;
    boolean carDriving;

    /** 같이 타기: 내가 동승 중이면 그 운전자 (위치는 서버가 운전자 차 자리로 정함) */
    Resident seatOf;
    /** 같이 타기: 내 차 조수석에 탄 주민 */
    Resident rider;

    /** 위치가 바뀌어서 다음 틱에 다른 사람들에게 보내야 함 */
    volatile boolean dirty;
    volatile long lastSeen = System.currentTimeMillis();
    long lastChat;
    long lastEmote;
    /** 손님 브라우저가 처음 만든 무작위 키 (통계용 · IP 와 무관). 회원이면 null */
    java.util.UUID guestKey;
    /** 섬에서 나간 이유 (통계): CLOSE · TIMEOUT · KICK */
    String endReason = "CLOSE";

    Resident(String id, WebSocketSession session, PlayerPrincipal member) {
        this.id = id;
        this.session = session;
        this.member = member;
    }

    /** 다른 사람에게 보여 줄 모습 (들어올 때 · 새로 들어온 사람에게) */
    Map<String, Object> profile() {
        Map<String, Object> p = state();
        p.put("name", name);
        p.put("look", look);
        // 로그인 회원이면 전체 닉네임 (name 은 8자로 잘림) → 폰에서 친구 신청 · 친구 찾아가기. 손님이면 null
        p.put("m", member == null ? null : member.nickname());
        // 로그인 회원의 보이스 identity (LiveKit 토큰의 identity 와 같은 안정 id). 접속마다 바뀌는 id 와 다름. 손님이면 null
        p.put("vk", member == null ? null : VoiceTokenService.identityOf(member));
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
        p.put("car", carOn ? car() : null);
        p.put("on", seatOf == null ? null : seatOf.id); // 동승 중이면 운전자 id (보는 쪽은 그 차에 붙여 그림)
        return p;
    }

    private Map<String, Object> car() {
        Map<String, Object> c = new LinkedHashMap<>();
        c.put("x", round(carX));
        c.put("z", round(carZ));
        c.put("h", round(carHeading));
        c.put("d", carDriving);
        return c;
    }

    private static double round(double v) {
        return Math.round(v * 100) / 100.0;
    }
}
