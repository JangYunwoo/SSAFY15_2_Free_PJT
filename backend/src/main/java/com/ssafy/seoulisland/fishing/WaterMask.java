package com.ssafy.seoulisland.fishing;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 서버용 섬 물 지도 (shared/water-mask.json — 프론트 지도에서 구운 것: frontend/scripts/bake-water-mask.mjs).
 * 칸마다 s=바다 · h=한강 · r=지천 · b=다리 밑 · .=땅. 지도 밖은 땅으로 본다.
 *
 * <p>쓰는 곳: 보트 위 낚시 자리가 진짜 바다 · 한강인지, 보트를 꺼내고 내리는 선착장이 어디인지.
 */
@Component
public class WaterMask {
    /** 선착장: 서는 곳(데크 끝) · 배 대는 곳 · 뭍 (월드 좌표) */
    public record Pier(String id, String name, double[] stand, double[] boatAt, double[] land) {}

    private final int nx, nz;
    private final double hx, hz;
    private final byte[] tiles;
    private final Map<String, Pier> piers = new LinkedHashMap<>();

    public WaterMask() {
        try (InputStream in = new ClassPathResource("water-mask.json").getInputStream()) {
            JsonNode root = JsonMapper.builder().build().readTree(in);
            nx = root.path("nx").asInt();
            nz = root.path("nz").asInt();
            hx = root.path("hx").asDouble();
            hz = root.path("hz").asDouble();
            tiles = new byte[nx * nz];
            int tz = 0;
            for (JsonNode row : root.path("rows")) {
                String s = row.asString();
                int tx = 0, n = 0;
                for (int i = 0; i < s.length(); i++) {
                    char c = s.charAt(i);
                    if (c >= '0' && c <= '9') { n = n * 10 + (c - '0'); continue; }
                    for (int k = 0; k < n; k++) tiles[tz * nx + tx++] = (byte) c;
                    n = 0;
                }
                if (tx != nx) throw new IllegalStateException("water-mask row " + tz + " has " + tx + " tiles, expected " + nx);
                tz++;
            }
            if (tz != nz) throw new IllegalStateException("water-mask has " + tz + " rows, expected " + nz);
            for (JsonNode p : root.path("piers"))
                piers.put(p.path("id").asString(), new Pier(p.path("id").asString(), p.path("name").asString(),
                        point(p.path("stand")), point(p.path("boatAt")), point(p.path("land"))));
        } catch (IOException e) {
            throw new UncheckedIOException("shared/water-mask.json 을 읽지 못했어요", e);
        }
    }

    private static double[] point(JsonNode n) { return new double[] {n.path(0).asDouble(), n.path(1).asDouble()}; }

    /** 유한한 좌표가 공유 지도 경계 안에 있는지. */
    public boolean contains(double x, double z) {
        return Double.isFinite(x) && Double.isFinite(z) && x >= -hx && z >= -hz && x < nx-hx && z < nz-hz;
    }

    /** 월드 좌표 칸의 종류 문자 ('.' = 땅 · 지도 밖) */
    public char at(double x, double z) {
        int tx = (int) Math.floor(x + hx), tz = (int) Math.floor(z + hz);
        if (tx < 0 || tz < 0 || tx >= nx || tz >= nz || !Double.isFinite(x) || !Double.isFinite(z)) return '.';
        return (char) tiles[tz * nx + tx];
    }

    /** 배가 다닐 수 있는 물인지 (바다 · 한강 · 지천 · 다리 밑) */
    public boolean boatWater(double x, double z) { return at(x, z) != '.'; }

    /**
     * 낚시할 수 있는 물 종류: "sea" · "han" · 없음. 배 위 자리는 칸 경계에 걸칠 수 있어 둘레 한 칸까지 본다
     * (자기 칸이 낚는 물이면 그걸, 아니면 이웃 중 바다 · 한강).
     */
    public Optional<String> fishingWater(double x, double z) {
        String self = kind(at(x, z));
        if (self != null) return Optional.of(self);
        if (!boatWater(x, z)) {
            // 배 몸통이 물가에 살짝 걸친 경우만 봐준다 — 땅 한가운데는 안 됨
            int water = 0; String found = null;
            for (int dz = -1; dz <= 1; dz++) for (int dx = -1; dx <= 1; dx++) {
                String k = kind(at(x + dx, z + dz));
                if (k != null) { water++; found = k; }
            }
            return water >= 3 ? Optional.of(found) : Optional.empty();
        }
        for (int dz = -1; dz <= 1; dz++) for (int dx = -1; dx <= 1; dx++) {
            String k = kind(at(x + dx, z + dz));
            if (k != null) return Optional.of(k);
        }
        return Optional.empty();
    }

    private static String kind(char c) { return c == 's' ? "sea" : c == 'h' ? "han" : null; }

    public Optional<Pier> pier(String id) { return Optional.ofNullable(id == null ? null : piers.get(id)); }

    public List<Pier> piers() { return new ArrayList<>(piers.values()); }

    /** (x, z) 에서 r 안에 있는 가장 가까운 선착장 (서는 곳 · 배 대는 곳 · 뭍 중 가까운 점 기준) */
    public Optional<Pier> nearestPier(double x, double z, double r) {
        Pier best = null; double bestD = r;
        for (Pier p : piers.values()) {
            double d = Math.min(dist(p.stand(), x, z), Math.min(dist(p.boatAt(), x, z), dist(p.land(), x, z)));
            if (d <= bestD) { best = p; bestD = d; }
        }
        return Optional.ofNullable(best);
    }

    public static double dist(double[] p, double x, double z) { return Math.hypot(p[0] - x, p[1] - z); }
}
