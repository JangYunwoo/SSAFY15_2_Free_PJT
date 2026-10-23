package com.ssafy.seoulisland.racing.multi;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;

import org.springframework.core.io.ClassPathResource;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 서울섬 도로 레이스 "같이 달리기" 방의 서버 판정용 코스 (shared/road-race-samples.json — 프런트 roadRoomSamples.js 가 지도 길찾기로 만든 중심선).
 *
 * <p>출발 → 결승 한 방향 꺾은선(1칸 간격). 체크포인트는 순서대로 그 자리의 코스 수직선(코스 폭 corridor)을 진행 방향으로 지나야 인정되고,
 * 마지막 체크포인트가 결승이다. 지난 위치 근처 샘플만 찾으므로 코스의 다른 부분으로 가로지르는 지름길은 진행으로 치지 않는다.
 * 코스 폭의 2배 넘게 벗어나면 받지 않고 마지막 자리로 되돌린다.
 */
final class RoadRoomCourse implements RoomCourse {
    static final int WINDOW_BACK = 12, WINDOW_AHEAD = 40, GATE_WINDOW = 20;
    static final double ROW = 1.8, SIDE = 0.45; // 섬 차 길이 1.3 · 폭 0.75 (월드 단위) → 2열 출발 칸
    static final long EXTRA_MS = 30_000;

    private final String id;
    final int n;
    final double[] x, z, tx, tz;
    final int[] checkpoints;
    final double startX, startZ, startH, corridor, maxSpeed;
    final int timeLimit;

    private static final Map<String, RoadRoomCourse> COURSES = load();

    private RoadRoomCourse(String id, JsonNode c, JsonNode rules) {
        this.id = id;
        n = c.path("n").asInt();
        x = new double[n];
        z = new double[n];
        for (int i = 0; i < n; i++) {
            x[i] = c.path("pts").get(i).get(0).asDouble();
            z[i] = c.path("pts").get(i).get(1).asDouble();
        }
        tx = new double[n];
        tz = new double[n];
        for (int i = 0; i < n; i++) {
            int a = Math.min(n - 1, i + 1), b = Math.max(0, i - 1);
            double dx = x[a] - x[b], dz = z[a] - z[b], d = Math.hypot(dx, dz);
            tx[i] = d == 0 ? 0 : dx / d;
            tz[i] = d == 0 ? 1 : dz / d;
        }
        JsonNode cp = c.path("checkpoints");
        checkpoints = new int[cp.size()];
        for (int i = 0; i < checkpoints.length; i++) checkpoints[i] = cp.get(i).asInt();
        startX = c.path("start").get(0).asDouble();
        startZ = c.path("start").get(1).asDouble();
        startH = c.path("start").get(2).asDouble();
        timeLimit = c.path("timeLimit").asInt();
        corridor = rules.path("corridor").asDouble();
        maxSpeed = rules.path("maxWorldSpeed").asDouble();
        if (n < 2 || checkpoints.length < 2 || checkpoints[checkpoints.length - 1] >= n || timeLimit <= 0)
            throw new IllegalStateException("road-race-samples.json: invalid course " + id);
    }

    private static Map<String, RoadRoomCourse> load() {
        try (InputStream in = new ClassPathResource("road-race-samples.json").getInputStream()) {
            JsonNode root = JsonMapper.builder().build().readTree(in);
            Map<String, RoadRoomCourse> out = new LinkedHashMap<>();
            for (Map.Entry<String, JsonNode> e : root.path("courses").properties())
                out.put(e.getKey(), new RoadRoomCourse(e.getKey(), e.getValue(), root.path("rules")));
            return Collections.unmodifiableMap(out);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    static RoadRoomCourse get(String id) {
        return id == null ? null : COURSES.get(id);
    }

    static Map<String, RoadRoomCourse> all() {
        return COURSES;
    }

    @Override public String id() { return id; }
    @Override public int n() { return n; }
    @Override public int laps() { return 1; }
    @Override public int[] gates() { return checkpoints; }
    @Override public boolean loop() { return false; }
    @Override public double offTrack() { return corridor * 2; }
    @Override public double speedCap() { return maxSpeed; }
    @Override public long durationMs() { return timeLimit * 1000L + EXTRA_MS; }

    @Override
    public double[] project(double px, double pz, int hint) {
        int lo = 0, hi = n - 2;
        if (hint >= 0) { lo = Math.max(0, hint - WINDOW_BACK); hi = Math.min(n - 2, hint + WINDOW_AHEAD); }
        int best = lo;
        double bd = Double.MAX_VALUE;
        for (int i = lo; i <= hi; i++) {
            double ex = x[i + 1] - x[i], ez = z[i + 1] - z[i], l2 = ex * ex + ez * ez;
            double u = l2 == 0 ? 0 : Math.max(0, Math.min(1, ((px - x[i]) * ex + (pz - z[i]) * ez) / l2));
            double d = Math.hypot(px - (x[i] + ex * u), pz - (z[i] + ez * u));
            if (d < bd) { bd = d; best = u > 0.5 ? i + 1 : i; }
        }
        return new double[] {best, bd};
    }

    @Override
    public int crossing(int gateIndex, double px, double pz, double cx, double cz, int index) {
        double nx = -tz[gateIndex], nz = tx[gateIndex], w = corridor;
        double ax = x[gateIndex] - nx * w, az = z[gateIndex] - nz * w, bx = x[gateIndex] + nx * w, bz = z[gateIndex] + nz * w;
        double d1x = cx - px, d1z = cz - pz, d2x = bx - ax, d2z = bz - az, den = d1x * d2z - d1z * d2x;
        if (Math.abs(den) < 1e-12) return 0;
        double ox = ax - px, oz = az - pz, t = (ox * d2z - oz * d2x) / den, u = (ox * d1z - oz * d1x) / den;
        if (t < 0 || t > 1 || u < 0 || u > 1) return 0;
        if (Math.abs(index - gateIndex) > GATE_WINDOW) return 0; // 진행 위치가 그 체크포인트 근처일 때만 (가로지르기 · 순간이동 무효)
        double dir = d1x * tx[gateIndex] + d1z * tz[gateIndex];
        return dir > 0 ? 1 : dir < 0 ? -1 : 0;
    }

    /** 출발점에서 진행 반대쪽으로 줄마다 ROW, 옆으로 ±SIDE (짝수 칸 왼쪽 · 홀수 칸 오른쪽) */
    @Override
    public double[] gridPose(int slot) {
        double back = Math.floor(slot / 2.0) * ROW, side = (slot % 2 == 1 ? 1 : -1) * SIDE;
        double fx = Math.sin(startH), fz = Math.cos(startH), rx = fz, rz = -fx;
        return new double[] {startX - fx * back + rx * side, startZ - fz * back + rz * side, startH};
    }
}
