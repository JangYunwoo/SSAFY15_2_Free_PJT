package com.ssafy.seoulisland.island;

import java.util.UUID;

/**
 * 섬에 들어와도 되는지 (점검 모드 등). hello 처리 중 Island 를 잠근 채로 부르므로
 * DB 를 읽지 말고 메모리 값만 보고 바로 답해야 한다.
 */
public interface IslandEntryGate {

    /** 들어오면 안 되면 사용자에게 보여 줄 문장, 괜찮으면 null. playerId 는 손님이면 null */
    String refusal(UUID playerId);

    /** 내보낼 때 bye 의 reason (브라우저가 화면을 고름): maintenance · banned */
    default String reason() {
        return "maintenance";
    }
}
