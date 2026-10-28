package com.ssafy.seoulisland.npc;

import java.util.UUID;

interface NpcAiTurnStore {
    NpcAiTurnStore NOOP = (playerId, npcCode, response) -> { };

    void record(UUID playerId, String npcCode, String response);
}
