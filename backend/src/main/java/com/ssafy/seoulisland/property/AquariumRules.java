package com.ssafy.seoulisland.property;

import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * 수족관 가구 (shared/items.json 의 aquarium_small · aquarium_medium · aquarium_large) 와 물고기 크기 규칙.
 * 클라이언트 frontend/src/game/aquariumSwim.js 와 같은 표 · 같은 나누기 순서를 쓴다 (frontend/tests/boatAquarium.test.js 가 확인).
 *
 * <ul>
 *   <li>수족관마다 칸 수 (작은 3 · 중간 6 · 큰 10) 와 넣을 수 있는 최대 물고기 길이 (작은 40cm · 중간 100cm · 큰 제한 없음).</li>
 *   <li>물고기는 실제 길이로 칸을 차지한다: 30cm 이하 1칸 · 80cm 이하 2칸 · 150cm 이하 4칸 · 그보다 크면 6칸.</li>
 *   <li>물고기는 집(space) 단위로 기억하고, 어느 수족관에 들어가는지는 {@link #pack} 으로 정한다
 *       (큰 물고기부터, 들어갈 수 있는 가장 작은 수족관 → 남는 칸이 적은 수족관 → 배치 순서). 다 못 넣으면 실패.</li>
 * </ul>
 */
public final class AquariumRules {
    private AquariumRules() {}

    /** 수족관 칸 수 */
    public static final Map<String, Integer> CAPACITY = Map.of(
            "aquarium_small", 3,
            "aquarium_medium", 6,
            "aquarium_large", 10);

    /** 넣을 수 있는 최대 물고기 길이 (cm). 큰 수족관은 제한 없음 */
    public static final Map<String, Integer> MAX_CM = Map.of(
            "aquarium_small", 40,
            "aquarium_medium", 100,
            "aquarium_large", Integer.MAX_VALUE);

    /** {길이 cm 이하, 칸 수}. 마지막보다 크면 BIGGEST_SLOTS */
    static final int[][] SLOT_STEPS = {{30, 1}, {80, 2}, {150, 4}};
    static final int BIGGEST_SLOTS = 6;

    public static boolean isAquarium(String itemId) { return itemId != null && CAPACITY.containsKey(itemId); }

    public static int capacityOf(String itemId) { return CAPACITY.getOrDefault(itemId, 0); }

    public static int maxCmOf(String itemId) { return MAX_CM.getOrDefault(itemId, 0); }

    public static int capacity(Collection<String> placedItemIds) {
        int sum = 0;
        for (String id : placedItemIds) sum += capacityOf(id);
        return sum;
    }

    /** 물고기 한 마리가 차지하는 칸 */
    public static int slots(double lengthCm) {
        for (int[] step : SLOT_STEPS) if (lengthCm <= step[0]) return step[1];
        return BIGGEST_SLOTS;
    }

    /** 이 길이 물고기가 들어갈 수 있는 가장 작은 수족관 종류 */
    public static String smallestTankFor(double lengthCm) {
        return MAX_CM.entrySet().stream().filter(e -> lengthCm <= e.getValue())
                .min(Map.Entry.comparingByValue()).map(Map.Entry::getKey).orElse("aquarium_large");
    }

    /** 놓인 수족관 중 가장 큰 물고기 길이 제한 (수족관이 없으면 0) */
    public static int maxCm(Collection<String> tanks) {
        int max = 0;
        for (String id : tanks) max = Math.max(max, maxCmOf(id));
        return max;
    }

    public record Fish(String id, double lengthCm) {}

    /**
     * 물고기를 수족관에 나눠 넣는다. tanks 는 배치 순서의 수족관 가구 id.
     * 성공하면 fish 와 같은 순서로 수족관 번호(tanks 의 index), 다 못 넣으면 빈 값.
     */
    public static Optional<int[]> pack(List<String> tanks, List<Fish> fish) {
        int[] room = new int[tanks.size()];
        for (int i = 0; i < room.length; i++) room[i] = capacityOf(tanks.get(i));
        List<Integer> order = new ArrayList<>();
        for (int i = 0; i < fish.size(); i++) order.add(i);
        order.sort(Comparator.<Integer>comparingDouble(i -> -fish.get(i).lengthCm()).thenComparing(i -> String.valueOf(fish.get(i).id())));
        int[] at = new int[fish.size()];
        for (int i : order) {
            Fish f = fish.get(i);
            int need = slots(f.lengthCm()), best = -1;
            for (int t = 0; t < room.length; t++) {
                if (f.lengthCm() > maxCmOf(tanks.get(t)) || room[t] < need) continue;
                if (best < 0) { best = t; continue; }
                int a = maxCmOf(tanks.get(t)), b = maxCmOf(tanks.get(best));
                if (a < b || (a == b && room[t] < room[best])) best = t;
            }
            if (best < 0) return Optional.empty();
            room[best] -= need;
            at[i] = best;
        }
        return Optional.of(at);
    }

    public static int usedSlots(Collection<Fish> fish) {
        int sum = 0;
        for (Fish f : fish) sum += slots(f.lengthCm());
        return sum;
    }
}
