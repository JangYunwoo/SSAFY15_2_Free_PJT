package com.ssafy.seoulisland.npc;

import java.util.Collection;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.springframework.stereotype.Component;

import com.ssafy.seoulisland.island.Island;

/** 섬 WebSocket 으로 NPC 행동을 알린다 ({@code { t:"npc", ... }}) */
@Component
class IslandNpcStage implements NpcStage {

    private final Island island;

    IslandNpcStage(Island island) {
        this.island = island;
    }

    @Override
    public void announce(Map<String, Object> msg) {
        island.announce(msg);
    }

    @Override
    public void tell(UUID playerId, Map<String, Object> msg) {
        island.tell(playerId, msg);
    }

    @Override
    public String residentIdOf(UUID playerId) {
        return island.residentIdOf(playerId);
    }

    @Override
    public String nameOf(UUID playerId) {
        return island.nameOf(playerId);
    }

    @Override
    public boolean ask(UUID playerId, String npcCode, String text, Collection<UUID> audience) {
        return island.npcAsk(playerId, npcCode, text, audience);
    }

    @Override
    public int population() {
        return island.joinedCount();
    }

    @Override
    public Set<UUID> companionsOf(UUID playerId, double radius) {
        return island.companionsOf(playerId, radius);
    }
}
