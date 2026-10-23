package com.ssafy.seoulisland.island;

import java.util.UUID;

/**
 * 섬 접속 · 장소 이동 · 퇴장을 통계용으로 알린다. 회원과 손님 모두 알린다 ({@link IslandListener} 는 회원만).
 *
 * <p><b>Island 를 잠근 채로 부른다.</b> 받는 쪽은 메모리 큐에 넣기만 하고 바로 돌아와야 한다.
 * 여기서 DB 를 쓰면 DB 가 느릴 때 섬 전체(0.1초 틱)가 멈춘다.
 *
 * @param connection WebSocket 세션 id (접속 하나마다 다름)
 */
public interface IslandActivity {

    /** hello 를 받아 섬에 들어옴. playerId · guestKey 중 하나만 있다 (둘 다 없을 수도: 옛 클라이언트 손님) */
    void started(String connection, UUID playerId, UUID guestKey, String place);

    /** 장소(world · shop:가게 · mini:게임 · space:… · race:…)가 바뀜 */
    void moved(String connection, String place);

    /** 섬에서 나감. reason: CLOSE · TIMEOUT · KICK */
    void ended(String connection, String reason);
}
