package com.ssafy.seoulisland.game.room;

import java.util.Collection;
import java.util.UUID;

import tools.jackson.databind.JsonNode;

/**
 * 방 하나의 게임 규칙 (서버 다듬기 S7, 설계 D-1).
 *
 * <p>방 목록 · 소속 · 소켓 · 다른 창 접속(4009) · 다시 붙기 · 보내기 줄 · tick 돌리기 · 방 정리 · 지표는 {@link RoomHub} 가 한다.
 * 게임은 규칙만: {@link #onInput} · {@link #tick} · {@link #snapshot} · {@link #result} 와 참가자 상태를 묻는 몇 가지.
 *
 * <p>방 객체({@code R})의 잠금은 게임 쪽 그대로 — 허브는 소속 · 정리를 할 때 방에 {@code synchronized} 를 건다
 * (게임 방 클래스의 {@code synchronized} 메서드와 같은 잠금).
 */
public interface RoomGame<R> {

    /** 방 번호 */
    UUID id(R room);

    /** 아직 이 방 참가자인지 (나가지 않음) */
    boolean member(R room, UUID player);

    /** 방에 들어온 적 있는 모든 사람 (방을 닫을 때 소속을 지우는 데 씀) */
    Collection<UUID> players(R room);

    /** 소켓이 붙음. 이 사람이 이미 붙어 있던 소켓 번호(다른 창)를 돌려준다. 붙을 수 없으면 IllegalArgumentException */
    String attach(R room, UUID player, String session, long now);

    /** 소켓이 떨어짐 (그 소켓이 지금 소켓일 때만 게임이 반영) */
    void detach(R room, UUID player, String session, long now);

    /** 나가기 (REST · 소켓 leave) */
    void leave(R room, UUID player, long now);

    /** 다시 붙기 시간이 지남. 기본은 나가기 — 봇이 이어 달리거나 완주 못 함으로 처리하는 게임은 방 tick 이 이미 하므로 덮어써서 아무것도 안 함 */
    default void expired(R room, UUID player, long now) {
        leave(room, player, now);
    }

    /** 처음 붙었을 때 보낼 메시지 */
    Object welcome(R room, UUID player, long now);

    /** 소켓 메시지 하나. 보낸 사람은 소켓 주인({@code c.player})으로만 정한다. 규칙 위반은 IllegalArgumentException → denied */
    void onInput(RoomHub.Conn<R> c, JsonNode message, long now);

    /** 시간 진행 (방 잠금은 게임이) */
    void tick(R room, long now);

    /** 끝난 판 결과 저장 · 보상 (상태를 내려 보내기 전에, 한 판 한 번은 게임이 지킴) */
    default void result(R room) {
    }

    /**
     * {@link #result} 를 불러야 하는 판인가 (끝났고 아직 저장 전). tick 스레드에서 잠금 없이 싸게 본다.
     * true 일 때만 허브가 결과 실행기(DB 를 쓰는 별도 스레드)에서 {@link #result} 를 부른다 — tick 은 DB 를 기다리지 않는다 (1번 작업 4단계).
     */
    default boolean resultPending(R room) {
        return false;
    }

    /** 이 사람에게 보낼 최신 상태 (보내기 줄에서 덮어쓰기). null 이면 안 보냄 */
    Object snapshot(R room, UUID player, long now);

    /** tick 뒤 상태 보내기. 기본은 연결마다 {@link #snapshot} 을 state 칸 0 에 */
    default void publish(RoomHub<R> hub, R room, long now) {
        for (RoomHub.Conn<R> c : hub.conns(room)) {
            Object state = snapshot(room, c.player, now);
            if (state != null) {
                hub.state(c, 0, state);
            }
        }
    }

    /** 방을 닫을지: 닫으면 연결에 보낼 이유(1000), 아니면 null. 방 잠금 안에서 부른다 */
    String closeReason(R room, long now);

    /** 방이 닫힌 뒤 (게임이 방마다 들고 있던 것을 지움) */
    default void closed(R room) {
    }
}
