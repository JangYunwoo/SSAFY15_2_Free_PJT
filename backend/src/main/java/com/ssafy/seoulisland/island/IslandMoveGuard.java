package com.ssafy.seoulisland.island;

import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 섬 move 의 위치 · 속도 판정 (14번 T4). 순수 함수 — 섬 잠금 안에서 부르고 DB · 소켓을 만지지 않는다.
 *
 * <p>값은 프론트 {@code movementSpeed.js} 와 같은 {@code shared/island-movement.json} 에서 읽는다.
 * 속도는 클라이언트가 보내지 않고 서버가 받은 두 자세의 거리 / 서버 시각 차이로 잰다.
 * 망 흔들림(늦게 온 move 뒤 바로 다음 move)을 덮으려고 시간에 {@code jitterSeconds} 를 더하고 한 tick(0.1초) 밑으로는 재지 않는다.
 *
 * <p>판정 결과는 통과 또는 이유(reason) 하나. 모드({@link Mode})에 따라 Island 가 지표만 올리거나(observe) 버린다(enforce).
 */
final class IslandMoveGuard {

    /** {@code app.island.move-guard}: off = 재지 않음 · observe(기본) = 받아들이고 지표 · enforce = 버리고 pose.fix */
    enum Mode {
        OFF, OBSERVE, ENFORCE;

        static Mode of(String v) {
            try {
                return valueOf(v == null ? "" : v.trim().toUpperCase(Locale.ROOT));
            } catch (IllegalArgumentException e) {
                return OBSERVE;
            }
        }
    }

    /** 걷기 속도 넘음 */
    static final String WALK = "walk_speed";
    /** 차 속도 넘음 */
    static final String CAR = "car_speed";
    /** 운전 중인데 차와 주민이 멂 */
    static final String CAR_FAR = "car_far";
    /** warp 를 3초 안에 또 보냄 */
    static final String WARP_SPAM = "warp_spam";
    /** 순번 q 가 직전보다 크지 않음 (재전송 · 순서 역전 · 중복) */
    static final String SEQ = "seq";

    /** 클라이언트가 알리는 정상 순간이동 */
    static final Set<String> WARPS = Set.of("taxi", "subway", "respawn", "interior", "rejoin"); // rejoin: AI 동행이 길이 막혀 부른 사람 곁으로 (제한된 복구)

    /** 판정할 자세: 주민 자리 + 차 (운전 중이면 driving) */
    record Pose(double x, double z, boolean carOn, boolean driving, double carX, double carZ) {
        static Pose of(Resident r) {
            return new Pose(r.x, r.z, r.carOn, r.carOn && r.carDriving, r.carX, r.carZ);
        }
    }

    /** shared/island-movement.json 의 값 */
    record Rules(double walkLimit, double qaFastMultiplier, Set<UUID> qaFast, double carBase, double f1Top,
            Map<String, Double> grades, double jitter, double carNear, long warpGapMs, long warpWindowMs) {

        static Rules load(JsonMapper mapper) {
            try (InputStream in = IslandMoveGuard.class.getResourceAsStream("/island-movement.json")) {
                if (in == null) {
                    throw new IllegalStateException("island-movement.json 이 클래스패스에 없어요");
                }
                return of(mapper.readTree(in));
            } catch (IOException e) {
                throw new IllegalStateException("shared/island-movement.json 을 읽지 못했어요", e);
            }
        }

        static Rules of(JsonNode n) {
            JsonNode g = n.path("guard");
            double slack = g.path("slack").asDouble(1.5);
            double stride = n.path("carStride").asDouble(0.75);
            Set<UUID> qa = new HashSet<>();
            n.path("qaFastPlayerIds").forEach(id -> qa.add(UUID.fromString(id.asString())));
            Map<String, Double> grades = new HashMap<>();
            n.path("gradeSpeed").properties().forEach(e -> grades.put(e.getKey(), e.getValue().asDouble()));
            // 걷기: WALK_SPEED × (달리기 · 길 찾기 여유) 2 × 여유 1.5
            double walk = n.path("walkSpeed").asDouble() * n.path("worldScale").asDouble() * g.path("walkFactor").asDouble(2) * slack;
            // 차: 튜닝 최고 boostSpeed × 터보 × 고속도로 × 보폭 × 여유 (등급 배율은 차 카드마다)
            double car = n.path("maxBoostSpeed").asDouble() * n.path("carTurboMultiplier").asDouble()
                    * n.path("expressRoadMultiplier").asDouble() * stride * slack;
            // F1 자동 운전 (운영자 · F1 보상 차): 3000 km/h ÷ 9 = 333 단위/초
            double f1 = n.path("f1AutoTopSpeedKmh").asDouble() / n.path("speedometerKmhPerUnit").asDouble() * stride * slack;
            return new Rules(walk, n.path("qaFastMultiplier").asDouble(8), Set.copyOf(qa), car, f1, Map.copyOf(grades),
                    g.path("jitterSeconds").asDouble(0.3), g.path("carNear").asDouble(3),
                    g.path("warpGapMs").asLong(3000), g.path("warpWindowMs").asLong(3000));
        }

        /** 이 주민의 걷기 상한 (월드 m/s): QA 빠른 이동 계정은 그 배율 */
        double walkLimit(UUID playerId) {
            return walkLimit * (playerId != null && qaFast.contains(playerId) ? qaFastMultiplier : 1);
        }

        /** 이 차 카드의 최고속 상한 (월드 m/s). 카드가 없으면(기본 차 · 그린 탈것) COMMON. F1 실차는 자동 운전 최고속 */
        double carLimit(Map<String, Object> template) {
            if (template != null && "f1".equals(template.get("realModel"))) {
                return Math.max(f1Top, carBase);
            }
            Object grade = template == null ? null : template.get("grade");
            double k = grades.getOrDefault(grade == null ? "COMMON" : String.valueOf(grade).toUpperCase(Locale.ROOT), 1.0);
            return carBase * k;
        }
    }

    private IslandMoveGuard() {
    }

    /**
     * 이전 자세 → 새 자세 판정. 통과면 null, 아니면 이유.
     *
     * @param dtMs      서버가 이전 자세를 받아들인 뒤 지난 시간 (ms)
     * @param walkLimit 걷기 상한 (월드 m/s)
     * @param carLimit  차 상한 (월드 m/s)
     */
    static String check(Rules rules, Pose before, Pose after, long dtMs, double walkLimit, double carLimit) {
        double dt = Math.max(0.1, dtMs / 1000.0) + rules.jitter();
        if (after.driving()) {
            if (Math.hypot(after.x() - after.carX(), after.z() - after.carZ()) > rules.carNear()) {
                return CAR_FAR;
            }
            // 직전에도 차가 있었으면 차 자리로, 아니면(막 탐) 사람 자리에서 잼
            double fx = before.carOn() ? before.carX() : before.x(), fz = before.carOn() ? before.carZ() : before.z();
            return Math.hypot(after.carX() - fx, after.carZ() - fz) > carLimit * dt ? CAR : null;
        }
        // 걷기 (또는 막 내림): 직전에 운전 중이었으면 차 속도로 (내릴 때 차 옆으로 몇 m)
        double limit = before.driving() ? carLimit : walkLimit;
        return Math.hypot(after.x() - before.x(), after.z() - before.z()) > limit * dt ? (before.driving() ? CAR : WALK) : null;
    }

    /** u16 순번: q 가 last 보다 (감김 고려) 뒤면 true. last &lt; 0 (아직 없음) 이면 늘 true. 0 은 순번 없음 */
    static boolean newer(int q, int last) {
        if (last < 0) {
            return true;
        }
        int d = (q - last) & 0xFFFF;
        return d != 0 && d < 0x8000;
    }
}
