package com.ssafy.seoulisland.npc;

import java.util.Collection;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * NPC 가 행동하는 무대 (섬 WebSocket). NPC 대사를 섬의 모두에게, 버튼 행동은 누른 사람에게만 알리고, 따라갈 플레이어를 찾는다.
 * 실제 구현은 {@link IslandNpcStage}, 테스트는 가짜를 넣는다.
 */
interface NpcStage {

    /** 섬에 들어와 있는 모두에게 보낸다 (대사 말풍선) */
    void announce(Map<String, Object> msg);

    /** 이 회원 화면에만 보낸다 (버튼 행동 · 같이 가기, D10). 섬에 없으면 버린다 */
    void tell(UUID playerId, Map<String, Object> msg);

    /** 이 회원의 섬 주민 id (브라우저가 다른 주민을 구분하는 id). 섬에 없으면 null */
    String residentIdOf(UUID playerId);

    /** 이 회원의 섬 이름 (동행 중 다른 사람에게 "지금 ○○랑 같이 가는 중이야"). 섬에 없으면 null */
    default String nameOf(UUID playerId) {
        return null;
    }

    /**
     * 플레이어가 주민에게 한 말을 말한 사람 머리 위 말풍선으로 (실시간 동기화 S5). 일반 채팅과 같은 검열 · 신고 기록을 거친다.
     * audience 가 null 이면 섬 모두, 아니면 그 회원들에게만. 막혔거나 섬에 없으면 보내지 않고 false
     */
    default boolean ask(UUID playerId, String npcCode, String text, Collection<UUID> audience) {
        return false;
    }

    /** 지금 섬에 들어와 있는 주민 수 (NPC 가 "광장이 북적이네" 처럼 느끼게) */
    int population();

    /**
     * 이 회원과 지금 같이 있는 회원들 (동행 일행, 설계 10-4): 같은 차(운전자 · 동승자) · 같은 놀이 방(race:방) ·
     * 섬 바깥에서 radius 안에 있는 사람. 자기는 빼고, 섬에 없으면 빈 집합. radius ≤ 0 이면 차 · 방만
     */
    default Set<UUID> companionsOf(UUID playerId, double radius) {
        return Set.of();
    }
}
