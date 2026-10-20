package com.ssafy.seoulisland.room;

/**
 * 게임방 상태. 화살표 밖으로는 움직이지 않는다.
 *
 * <pre>
 * WAITING ⇄ READY → PLAYING → FINISHED
 *    ↘        ↘        ↘
 *               CANCELLED
 * </pre>
 *
 * <ul>
 *   <li>WAITING: 사람을 모으는 중. 전원이 준비하고 최소 인원이 차면 서버가 READY 로 바꾼다.</li>
 *   <li>READY: 시작 카운트다운. 누가 준비를 풀거나 나가거나 새로 들어오면 WAITING 으로 돌아간다.</li>
 *   <li>PLAYING: 경기 중. 시간·점수는 서버가 센다. 끝나는 시각도 서버가 정한다.</li>
 *   <li>FINISHED: 순위·보상 확정. 결과를 잠시 보여 준 뒤 방을 치운다.</li>
 *   <li>CANCELLED: 모두 나갔거나 오래 방치됨. 보상 없음.</li>
 * </ul>
 */
public enum RoomStatus {
    WAITING, READY, PLAYING, FINISHED, CANCELLED;

    boolean open() {
        return this == WAITING || this == READY;
    }

    boolean active() {
        return this == WAITING || this == READY || this == PLAYING;
    }
}
