package com.ssafy.seoulisland.island;

import java.util.UUID;

/**
 * 채팅을 막아야 하는지 (채팅 금지 제재). Island 를 잠근 채로 부르므로 메모리 값만 보고 바로 답해야 한다.
 */
public interface IslandChatGate {

    /** 막아야 하면 사용자에게 보여 줄 문장, 아니면 null */
    String chatRefusal(UUID playerId);
}
