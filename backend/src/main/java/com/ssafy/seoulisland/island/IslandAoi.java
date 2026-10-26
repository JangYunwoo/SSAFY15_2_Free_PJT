package com.ssafy.seoulisland.island;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 거리로 거르기 — 관심 영역 (서버 다듬기 S5, 설계 B-1).
 *
 * <p>tick 마다 주민을 64m 격자 칸에 넣고, 받는 사람 주변 칸만 본다. 받는 사람마다 다른 주민의 등급:
 * <ul>
 *   <li>{@link Level#NEAR} 가까움(≤ near): 바뀔 때마다 (10Hz)</li>
 *   <li>{@link Level#MID} 중간(≤ far): 5 tick 에 한 번 (2Hz)</li>
 *   <li>{@link Level#GLANCE} 사람은 멀거나 실내지만 <b>세워 둔 차</b>가 far 안: 들어올 때 한 번만 (차 자리를 알게)</li>
 *   <li>없음 = 멂: 위치를 안 보낸다 (5초마다 roster 로 대강의 자리만)</li>
 * </ul>
 * 같은 실내 장소(가게 {@code shop:} · 집 {@code space:} · 레이스 방 {@code race:} · 미니게임 {@code mini:} · 열차)는 거리와 상관없이
 * <b>그 안 사람끼리만</b> NEAR. 바깥(world · boat · tour)은 바깥 사람끼리 거리로. 열차 안 사람은 바깥 사람을 본다 (창밖으로 섬이 보임).
 *
 * <p>한 tick 안에서만 쓰는 계산 도구다 (섬 잠금 안에서 {@link #rebuild} → {@link #around}).
 */
final class IslandAoi {

    enum Level { NEAR, MID, GLANCE }

    static final double CELL = 64;
    /** 바깥 섬 좌표를 쓰는 곳: 서로 거리로 본다 (others.js SEEN_ON_ISLAND 와 같음) */
    private static final Set<String> OUTDOOR = Set.of("world", "boat", "tour");

    private final double near2;
    private final double far2;
    private final int reach;
    private final Map<Long, List<Resident>> people = new HashMap<>();
    private final Map<Long, List<Resident>> cars = new HashMap<>();
    private final Map<String, List<Resident>> rooms = new HashMap<>();

    IslandAoi(double near, double far) {
        if (!(near > 0) || !(far >= near)) {
            throw new IllegalArgumentException("aoi-near > 0, aoi-far >= aoi-near 여야 해요: " + near + ", " + far);
        }
        this.near2 = near * near;
        this.far2 = far * far;
        this.reach = (int) Math.ceil(far / CELL);
    }

    /** 바깥에 서 있는 주민 (다른 바깥 사람에게 거리로 보임) */
    static boolean outdoor(String place) {
        return OUTDOOR.contains(place);
    }

    /** 바깥 사람을 보는 쪽 (바깥 + 열차 안) */
    static boolean seesOutdoor(String place) {
        return OUTDOOR.contains(place) || "train".equals(place);
    }

    /** 이 주민의 차가 섬에 보이는지 (레이스 방 안의 차는 그 방 사람만 봄, raceSpace.js) */
    private static boolean carShown(Resident r) {
        return r.carOn && !r.place.startsWith("race:");
    }

    static long cell(double x, double z) {
        long cx = (long) Math.floor(x / CELL);
        long cz = (long) Math.floor(z / CELL);
        return (cx << 32) ^ (cz & 0xffffffffL);
    }

    /** 이번 tick 의 격자를 다시 만든다 (섬에 들어와 있는 주민만 넘긴다) */
    void rebuild(Iterable<Resident> joined) {
        people.clear();
        cars.clear();
        rooms.clear();
        for (Resident r : joined) {
            if (outdoor(r.place)) {
                people.computeIfAbsent(cell(r.x, r.z), k -> new ArrayList<>()).add(r);
            } else {
                rooms.computeIfAbsent(r.place, k -> new ArrayList<>()).add(r);
            }
            if (carShown(r)) {
                cars.computeIfAbsent(cell(r.carX, r.carZ), k -> new ArrayList<>()).add(r);
            }
        }
    }

    /** to 가 받을 주민과 등급을 out 에 (멂은 넣지 않음, to 자신도 빼고) */
    void around(Resident to, Map<Resident, Level> out) {
        out.clear();
        if (!seesOutdoor(to.place)) {
            for (Resident o : rooms.getOrDefault(to.place, List.of())) {
                if (o != to) {
                    out.put(o, Level.NEAR);
                }
            }
            return;
        }
        if ("train".equals(to.place)) { // 열차 안끼리도
            for (Resident o : rooms.getOrDefault("train", List.of())) {
                if (o != to) {
                    out.put(o, Level.NEAR);
                }
            }
        }
        long cx = (long) Math.floor(to.x / CELL);
        long cz = (long) Math.floor(to.z / CELL);
        for (long dx = -reach; dx <= reach; dx++) {
            for (long dz = -reach; dz <= reach; dz++) {
                long key = ((cx + dx) << 32) ^ ((cz + dz) & 0xffffffffL);
                for (Resident o : people.getOrDefault(key, List.of())) {
                    if (o == to) {
                        continue;
                    }
                    double d2 = sq(o.x - to.x) + sq(o.z - to.z);
                    if (d2 <= near2) {
                        out.put(o, Level.NEAR);
                    } else if (d2 <= far2) {
                        out.put(o, Level.MID);
                    }
                }
                for (Resident o : cars.getOrDefault(key, List.of())) {
                    if (o != to && !out.containsKey(o) && sq(o.carX - to.x) + sq(o.carZ - to.z) <= far2) {
                        out.put(o, Level.GLANCE);
                    }
                }
            }
        }
    }

    /** 격자 없이 한 쌍만 따진 등급 (멂이면 null). {@link #around} 와 같은 규칙 — 테스트 기준 */
    Level level(Resident to, Resident o) {
        if (to == o) {
            return null;
        }
        if (!seesOutdoor(to.place) || ("train".equals(to.place) && "train".equals(o.place))) {
            return to.place.equals(o.place) ? Level.NEAR : null;
        }
        if (outdoor(o.place)) {
            double d2 = sq(o.x - to.x) + sq(o.z - to.z);
            if (d2 <= near2) {
                return Level.NEAR;
            }
            if (d2 <= far2) {
                return Level.MID;
            }
        }
        return carShown(o) && sq(o.carX - to.x) + sq(o.carZ - to.z) <= far2 ? Level.GLANCE : null;
    }

    private static double sq(double v) {
        return v * v;
    }
}
