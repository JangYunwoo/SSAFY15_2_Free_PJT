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
 * 멀티 레이스 서버 판정용 트랙 기하 (shared/kart-track-samples.json — 프런트 kartMulti.trackSamples 가 만든 중심선 점).
 * 프런트 kartTrack.js 의 투영 · gate 교차와 같은 규칙: 지난 위치 근처 샘플만 찾고(건너뛰기 방지),
 * gate 선분(중심선 ± 벽)을 진행 방향으로 지나야 하며, 추적 샘플이 gate 에서 30 샘플 안이어야 한다(순간이동 무효).
 */
final class KartRoomTrack implements RoomCourse {
    static final int WINDOW_BACK = 25, WINDOW_AHEAD = 40, GATE_WINDOW = 30;

    final String id;
    final int n, laps;
    final double wall;
    final double[] x, z, tx, tz;
    final int[] gates;

    private static final Map<String, KartRoomTrack> TRACKS = load();

    private KartRoomTrack(String id, JsonNode t) {
        this.id = id;
        n = t.path("n").asInt();
        laps = t.path("laps").asInt();
        wall = t.path("wall").asDouble();
        x = new double[n];
        z = new double[n];
        for (int i = 0; i < n; i++) {
            x[i] = t.path("pts").get(i).get(0).asDouble();
            z[i] = t.path("pts").get(i).get(1).asDouble();
        }
        tx = new double[n];
        tz = new double[n];
        for (int i = 0; i < n; i++) {
            int a = wrap(i + 1), b = wrap(i - 1);
            double dx = x[a] - x[b], dz = z[a] - z[b], d = Math.hypot(dx, dz);
            tx[i] = dx / d;
            tz[i] = dz / d;
        }
        JsonNode g = t.path("gates");
        gates = new int[g.size()];
        for (int i = 0; i < gates.length; i++) gates[i] = g.get(i).asInt();
    }

    private static Map<String, KartRoomTrack> load() {
        try (InputStream in = new ClassPathResource("kart-track-samples.json").getInputStream()) {
            JsonNode root = JsonMapper.builder().build().readTree(in).path("tracks");
            Map<String, KartRoomTrack> out = new LinkedHashMap<>();
            for (Map.Entry<String, JsonNode> e : root.properties()) out.put(e.getKey(), new KartRoomTrack(e.getKey(), e.getValue()));
            return Collections.unmodifiableMap(out);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    static KartRoomTrack get(String id) {
        return id == null ? null : TRACKS.get(id);
    }

    @Override public String id() { return id; }
    @Override public int n() { return n; }
    @Override public int laps() { return laps; }
    @Override public int[] gates() { return gates; }
    @Override public boolean loop() { return true; }
    @Override public double offTrack() { return wall + KartRoomMatch.WALL_MARGIN; }
    @Override public double speedCap() { return KartRoomMatch.SPEED_CAP; }
    @Override public long durationMs() { return KartRoomMatch.DURATION_MS; }

    int wrap(int i) {
        return ((i % n) + n) % n;
    }

    /** 가장 가까운 샘플(hint 주변) · 중심선까지 거리. */
    @Override
    public double[] project(double px, double pz, int hint) {
        int best = 0;
        double bd = Double.MAX_VALUE;
        if (hint < 0) {
            for (int j = 0; j < n; j++) { double d = sq(px - x[j]) + sq(pz - z[j]); if (d < bd) { bd = d; best = j; } }
        } else {
            for (int k = -WINDOW_BACK; k <= WINDOW_AHEAD; k++) { int j = wrap(hint + k); double d = sq(px - x[j]) + sq(pz - z[j]); if (d < bd) { bd = d; best = j; } }
        }
        double dist = Double.MAX_VALUE;
        for (int seg : new int[] {wrap(best - 1), best}) {
            int b = wrap(seg + 1);
            double ex = x[b] - x[seg], ez = z[b] - z[seg], l2 = ex * ex + ez * ez;
            double u = Math.max(0, Math.min(1, ((px - x[seg]) * ex + (pz - z[seg]) * ez) / l2));
            dist = Math.min(dist, Math.hypot(px - (x[seg] + ex * u), pz - (z[seg] + ez * u)));
        }
        return new double[] {best, dist};
    }

    /** gate(샘플 번호)를 prev→cur 이 진행 방향으로 지나면 1, 거꾸로면 -1, 아니면 0. */
    @Override
    public int crossing(int gateIndex, double px, double pz, double cx, double cz, int kartIndex) {
        double nx = -tz[gateIndex], nz = tx[gateIndex];
        double ax = x[gateIndex] - nx * wall, az = z[gateIndex] - nz * wall, bx = x[gateIndex] + nx * wall, bz = z[gateIndex] + nz * wall;
        double d1x = cx - px, d1z = cz - pz, d2x = bx - ax, d2z = bz - az, den = d1x * d2z - d1z * d2x;
        if (Math.abs(den) < 1e-12) return 0;
        double ox = ax - px, oz = az - pz, t = (ox * d2z - oz * d2x) / den, u = (ox * d1z - oz * d1x) / den;
        if (t < 0 || t > 1 || u < 0 || u > 1) return 0;
        int di = Math.abs(wrap(kartIndex - gateIndex + n / 2) - n / 2);
        if (di > GATE_WINDOW) return 0;
        double dir = d1x * tx[gateIndex] + d1z * tz[gateIndex];
        return dir > 0 ? 1 : dir < 0 ? -1 : 0;
    }

    /** 출발 격자 자리 (프런트 gridPoses 와 같은 줄: 출발선 뒤 3m · 3.2m 간격 2열, 옆 ±1.4m). 샘플 간격으로 근사. */
    @Override
    public double[] gridPose(int slot) {
        double back = 3 + Math.floor(slot / 2.0) * 3.2, side = (slot % 2 == 1 ? 1 : -1) * 1.4;
        double acc = 0;
        int i = 0;
        while (acc < back) { int j = wrap(i - 1); acc += Math.hypot(x[i] - x[j], z[i] - z[j]); i = j; }
        double nx = -tz[i], nz = tx[i];
        return new double[] {x[i] + nx * side, z[i] + nz * side, Math.atan2(tx[i], tz[i])};
    }

    private static double sq(double v) {
        return v * v;
    }
}
