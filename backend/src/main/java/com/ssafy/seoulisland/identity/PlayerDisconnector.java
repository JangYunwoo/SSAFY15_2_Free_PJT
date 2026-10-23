package com.ssafy.seoulisland.identity;

import java.util.UUID;

/**
 * 한 회원의 실시간 연결(섬 · 카트 방 · 축구 · 생존 · 음성)을 끊는다. 이용 정지 · 점검에서 모두 부른다.
 *
 * <p>소켓마다 연결 목록이 따로 있어서 기능마다 하나씩 구현한다. 새 실시간 기능을 만들면 이것도 구현해야
 * 정지된 사람이 남아 있지 않는다.
 */
public interface PlayerDisconnector {

    /** 끊은 연결 수. 실패해도 예외를 던지지 않는다 (다른 연결 끊기를 막지 않게) */
    int disconnect(UUID playerId, String reason, String message);
}
