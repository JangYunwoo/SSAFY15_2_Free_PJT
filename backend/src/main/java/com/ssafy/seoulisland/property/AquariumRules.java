package com.ssafy.seoulisland.property;

import java.util.Collection;
import java.util.Map;

/**
 * 수족관 가구 (shared/items.json 의 aquarium_small · aquarium_medium · aquarium_large) 와 크기별 수용량.
 * 물고기는 집(space) 단위로 센다: 그 집 수용량 = 놓인 수족관 수용량의 합.
 */
public final class AquariumRules {
    private AquariumRules() {}

    public static final Map<String, Integer> CAPACITY = Map.of(
            "aquarium_small", 3,
            "aquarium_medium", 6,
            "aquarium_large", 10);

    public static boolean isAquarium(String itemId) { return itemId != null && CAPACITY.containsKey(itemId); }

    public static int capacityOf(String itemId) { return CAPACITY.getOrDefault(itemId, 0); }

    public static int capacity(Collection<String> placedItemIds) {
        int sum = 0;
        for (String id : placedItemIds) sum += capacityOf(id);
        return sum;
    }
}
