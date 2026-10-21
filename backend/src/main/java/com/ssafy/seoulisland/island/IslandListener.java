package com.ssafy.seoulisland.island;

import java.util.UUID;

import tools.jackson.databind.JsonNode;

/**
 * 섬 소켓에서 생긴 일을 다른 기능(협동 퀘스트 등)에 알려 준다. 회원(로그인 세션)만 알린다.
 *
 * <p><b>Island 를 잠근 채로 부른다.</b> 받는 쪽은 자기 잠금을 쥔 채 Island 를 부르면 안 된다
 * (다른 스레드가 반대 순서로 잡으면 교착). 보낼 메시지는 자기 잠금을 놓은 뒤 {@link Island#tell} 로 보낸다.
 */
public interface IslandListener {

    /** 회원이 섬에 들어옴 (hello) */
    default void memberJoined(UUID playerId) {}

    /** 회원의 섬 접속이 끊김. 같은 회원의 다른 창이 아직 섬에 있으면 부르지 않는다 */
    default void memberLeft(UUID playerId) {}

    default void memberMoved(UUID playerId, double x, double z) {}

    /** {@code t} 가 {@code coop.} 으로 시작하는 메시지. x · z 는 그 회원의 지금 위치 */
    default void memberMessage(UUID playerId, double x, double z, String type, JsonNode m) {}
}
