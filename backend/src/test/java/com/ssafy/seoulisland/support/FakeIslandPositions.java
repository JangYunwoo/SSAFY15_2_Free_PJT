package com.ssafy.seoulisland.support;

import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;

import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.island.IslandPositions;

/**
 * 테스트가 회원의 섬 위치를 바로 정하는 IslandPositions (WebSocket 을 열지 않고 과일 · 도착 · 택시 요청을 보낼 수 있게).
 * 정해 둔 회원이 없으면 진짜 섬(WebSocket 으로 받은 위치)에 묻는다.
 */
public class FakeIslandPositions implements IslandPositions {
    private final Map<UUID, double[]> at = new ConcurrentHashMap<>();
    private final java.util.Set<UUID> driving = ConcurrentHashMap.newKeySet();
    private final Map<UUID, Long> walkingRevision = new ConcurrentHashMap<>();
    private final Map<UUID, String> places = new ConcurrentHashMap<>();
    private final Island island;

    public FakeIslandPositions(Island island) { this.island = island; }

    public void put(UUID playerId, double x, double z) { at.put(playerId, new double[] {x, z}); }
    public void putDriving(UUID playerId, boolean value) {
        if (value) { driving.add(playerId); walkingRevision.merge(playerId, 1L, Long::sum); }
        else driving.remove(playerId);
    }

    /** 섬에 알린 장소 (예: shop:realty) */
    public void putPlace(UUID playerId, String place) { places.put(playerId, place); }

    /** 이 회원은 다시 진짜 섬 위치 · 장소를 쓴다 (섬에 없으면 null). */
    public void clear(UUID playerId) { at.remove(playerId); places.remove(playerId); }

    @Override
    public double[] outdoorPositionOf(UUID playerId) {
        double[] p = at.get(playerId);
        return p != null ? p.clone() : island.outdoorPositionOf(playerId);
    }

    @Override public String placeOf(UUID playerId) { String p = places.get(playerId); return p != null ? p : island.placeOf(playerId); }
    @Override public boolean drivingOf(UUID playerId) { return driving.contains(playerId) || island.drivingOf(playerId); }
    @Override public long walkingRevisionOf(UUID playerId) { return walkingRevision.getOrDefault(playerId, island.walkingRevisionOf(playerId)); }

    @TestConfiguration
    public static class Config {
        @Bean @Primary FakeIslandPositions fakeIslandPositions(Island island) { return new FakeIslandPositions(island); }
    }
}
