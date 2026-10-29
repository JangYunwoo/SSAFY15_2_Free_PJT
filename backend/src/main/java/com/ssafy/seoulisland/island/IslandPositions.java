package com.ssafy.seoulisland.island;

import java.util.UUID;

/**
 * 섬 WebSocket 으로 받아 둔 회원의 지금 위치 (과일 줍기 · 장소 도착 · 택시 요금을 HTTP 본문 좌표 대신 이것으로 확인).
 *
 * <p>주의: 이 위치도 브라우저가 보낸 값이다 (이동 속도 · 순간 이동은 확인하지 않음 — 택시 · 지하철 · 내 공간이 실제로 순간 이동한다).
 * 그래도 요청마다 마음대로 고른 좌표가 아니라 그 회원이 섬에 알린 한 위치로 묶인다.
 */
public interface IslandPositions {
    /** 섬 지도 위(바깥) 위치 {x, z}. 섬에 접속해 있지 않거나 가게 · 집 · 미니게임 안이면 null */
    double[] outdoorPositionOf(UUID playerId);

    /** 섬에 알린 지금 장소 (world · shop:<가게> · space:<공간 id> · mini:<게임> …). 섬에 접속해 있지 않으면 null */
    String placeOf(UUID playerId);

    /** 현재 서버 동기화 상태에서 자동차를 직접 운전 중인지. */
    boolean drivingOf(UUID playerId);

    /** 자동차 이동이나 큰 순간이동이 감지될 때마다 증가하는 도보 검증 번호. */
    long walkingRevisionOf(UUID playerId);
}
