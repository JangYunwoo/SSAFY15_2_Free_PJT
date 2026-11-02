package com.ssafy.seoulisland.property;

import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 배치형 단독주택 규칙 (shared/home-sites.json) 과 "지을 수 있는 칸" 지도 (shared/home-buildable.json).
 * 둘 다 프론트와 같은 파일이다 (frontend/src/game/homeSites.js · scripts/export-home-buildable.mjs).
 *
 * <p>집 한 채는 로컬 사각형(문 = +z)을 90° 단위(rot 0~3)로 돌려 세우므로 차지 영역은 늘 축에 맞는 사각형이다.
 * 서버는 지형 · 도로를 모르므로 칸 지도로 빈 땅인지 다시 확인하고(조작한 화면이 차도 · 역 입구를 막지 못하게),
 * 다른 집과의 간격은 DB(home_placements)로 확인한다. 나무 · 벤치 같은 장식은 화면이 본다.
 */
@Component
public class HomeSiteRules {
    public record Rect(double x0, double z0, double x1, double z1) {
        boolean overlaps(Rect o) { return x0 < o.x1 && o.x0 < x1 && z0 < o.z1 && o.z0 < z1; }
    }
    public record Door(double x, double z, double retX, double retZ, double retYaw) {}
    /** 집 넓히기 단계 (shared/home-sites.json levels): price = 이 단계로 넓힐 때 내는 냥 · 방 반폭 · 층 수 · 집 전체 가구 수 */
    public record Level(int level, String name, long price, double halfX, double halfZ, int floors, int maxFurniture) {}
    /** 한 층의 가구 바닥: 가구 끝이 닿는 범위(edge) · 가구 가운데 범위 · 놓을 수 없는 칸 (옷장 · 문 앞 · 계단) */
    public record Room(double edgeX, double edgeZ, double centerX, double centerMinZ, double centerMaxZ, List<Rect> blocks) {}

    public final long price, moveFee, recolorFee;
    public final int maxPerPlayer;
    public final double grid, scale, gap, nearRadius;
    private final double fx0, fx1, fz0, fz1, doorZ, retZ;
    private final Set<String> roofs = new HashSet<>(), walls = new HashSet<>(), styles = new LinkedHashSet<>(); // styles: 집 모양 (첫째가 기본)
    private final int nx, nz;
    private final double originX, originZ;
    private final boolean[] buildable;
    private final List<Level> levels = new ArrayList<>(); // 1단계부터 차례로

    @Autowired
    public HomeSiteRules(JsonMapper mapper) throws IOException {
        this(read(mapper, "home-sites.json"), read(mapper, "home-buildable.json"));
    }

    HomeSiteRules(JsonNode r, JsonNode mask) {
        price = r.path("price").asLong(); moveFee = r.path("moveFee").asLong(); recolorFee = r.path("recolorFee").asLong();
        maxPerPlayer = r.path("maxPerPlayer").asInt(1);
        grid = r.path("grid").asDouble(); scale = r.path("scale").asDouble(1); gap = r.path("gap").asDouble(); nearRadius = r.path("nearRadius").asDouble();
        JsonNode f = r.path("footprint");
        fx0 = f.path("x0").asDouble(); fx1 = f.path("x1").asDouble(); fz0 = f.path("z0").asDouble(); fz1 = f.path("z1").asDouble();
        doorZ = r.path("door").path("z").asDouble(); retZ = r.path("door").path("retZ").asDouble();
        r.path("roofColors").forEach(c -> roofs.add(c.path("id").asString()));
        r.path("wallColors").forEach(c -> walls.add(c.path("id").asString()));
        r.path("styles").forEach(c -> styles.add(c.path("id").asString()));
        r.path("levels").forEach(l -> levels.add(new Level(l.path("level").asInt(), l.path("name").asString(), l.path("price").asLong(),
                l.path("halfX").asDouble(), l.path("halfZ").asDouble(), l.path("floors").asInt(1), l.path("maxFurniture").asInt())));
        for (int i = 0; i < levels.size(); i++) {
            Level l = levels.get(i);
            check(l.level() == i + 1 && l.price() >= 0 && l.halfX() >= 2 && l.halfZ() >= 2 && (l.floors() == 1 || l.floors() == 2) && l.maxFurniture() > 0, "home-sites.json levels[" + i + "] 가 올바르지 않아요");
            if (i > 0) check(l.price() > 0 && l.halfX() >= levels.get(i - 1).halfX() && l.halfZ() >= levels.get(i - 1).halfZ() && l.floors() >= levels.get(i - 1).floors(), "home-sites.json levels 는 단계마다 커져야 해요");
        }
        check(!levels.isEmpty() && levels.size() <= 5, "home-sites.json levels 는 1~5단계예요"); // DB ck_space_instance_home_level
        check(price > 0 && moveFee >= 0 && recolorFee >= 0 && grid > 0 && fx0 < fx1 && fz0 < fz1 && !roofs.isEmpty() && !walls.isEmpty() && !styles.isEmpty(), "home-sites.json 값이 올바르지 않아요");
        nx = mask.path("nx").asInt(); nz = mask.path("nz").asInt();
        originX = mask.path("originX").asDouble(); originZ = mask.path("originZ").asDouble();
        buildable = new boolean[nx * nz];
        JsonNode rows = mask.path("rows");
        check(nx > 0 && nz > 0 && rows.size() == nz, "home-buildable.json 크기가 맞지 않아요");
        for (int tz = 0; tz < nz; tz++) {
            int tx = 0; boolean v = false;
            for (String part : rows.get(tz).asString().split(",")) {
                int len = Integer.parseInt(part);
                if (v) for (int i = 0; i < len; i++) buildable[tz * nx + tx + i] = true;
                tx += len; v = !v;
            }
            check(tx == nx, "home-buildable.json 줄 길이가 맞지 않아요 (" + tz + ")");
        }
    }

    /** 지붕 · 벽 색: 정해 둔 색 id 이거나, 주인이 직접 고른 아무 색 ('#' + 소문자 16진수 6자리, 예: #3a7bd5) */
    public boolean validLook(String roof, String wall) { return roof != null && wall != null && (roofs.contains(roof) || customColor(roof)) && (walls.contains(wall) || customColor(wall)); }
    static boolean customColor(String c) { return c.matches("#[0-9a-f]{6}"); }
    public String defaultRoof() { return roofs.contains("pink") ? "pink" : roofs.iterator().next(); }
    public String defaultWall() { return walls.contains("cream") ? "cream" : walls.iterator().next(); }
    public boolean validStyle(String style) { return style != null && styles.contains(style); }
    public String defaultStyle() { return styles.iterator().next(); }

    // three.js Y 회전과 같은 식 (frontend homePoint)
    private static double[] point(double x, double z, int rot, double lx, double lz) {
        int c = new int[] {1, 0, -1, 0}[rot], s = new int[] {0, 1, 0, -1}[rot];
        return new double[] {x + lx * c + lz * s, z - lx * s + lz * c};
    }

    /** 차지 영역. pad: 사방으로 넓힐 만큼 (다른 집과의 간격은 gap / 2 씩) */
    public Rect rect(double x, double z, int rot, double pad) {
        double minX = Double.POSITIVE_INFINITY, maxX = Double.NEGATIVE_INFINITY, minZ = Double.POSITIVE_INFINITY, maxZ = Double.NEGATIVE_INFINITY;
        for (double[] l : new double[][] {{fx0, fz0}, {fx1, fz0}, {fx1, fz1}, {fx0, fz1}}) {
            double[] p = point(x, z, rot, l[0] * scale, l[1] * scale);
            minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); minZ = Math.min(minZ, p[1]); maxZ = Math.max(maxZ, p[1]);
        }
        return new Rect(minX - pad, minZ - pad, maxX + pad, maxZ + pad);
    }
    public Rect spacedRect(double x, double z, int rot) { return rect(x, z, rot, gap / 2); }

    public Door door(double x, double z, int rot) {
        double[] e = point(x, z, rot, 0, doorZ * scale), r = point(x, z, rot, 0, retZ * scale);
        return new Door(e[0], e[1], r[0], r[1], rot * Math.PI / 2);
    }

    /** 칸 지도 · 격자로 본 자리 문제 (null 이면 지을 수 있음): INVALID | OUTSIDE | NOT_BUILDABLE — 다른 집과의 간격은 호출자가 DB 로 */
    public String spotError(double x, double z, int rot) {
        if (!Double.isFinite(x) || !Double.isFinite(z) || rot < 0 || rot > 3) return "INVALID";
        if (Math.abs(x / grid - Math.rint(x / grid)) > 1e-6 || Math.abs(z / grid - Math.rint(z / grid)) > 1e-6) return "INVALID";
        Rect r = rect(x, z, rot, 0);
        int tx0 = (int) Math.floor(r.x0() - originX), tx1 = (int) Math.ceil(r.x1() - originX) - 1;
        int tz0 = (int) Math.floor(r.z0() - originZ), tz1 = (int) Math.ceil(r.z1() - originZ) - 1;
        if (tx0 < 0 || tz0 < 0 || tx1 >= nx || tz1 >= nz) return "OUTSIDE";
        for (int tz = tz0; tz <= tz1; tz++) for (int tx = tx0; tx <= tx1; tx++) if (!buildable[tz * nx + tx]) return "NOT_BUILDABLE";
        return null;
    }

    // --- 집 넓히기 ---------------------------------------------------------------

    public int maxLevel() { return levels.size(); }
    /** 단계 정보 (1 ~ maxLevel). 범위 밖이면 가장 가까운 단계 — 다른 부동산은 늘 1단계 */
    public Level level(int level) { return levels.get(Math.max(1, Math.min(levels.size(), level)) - 1); }

    /**
     * 그 단계 · 층의 가구 바닥 (프론트 homeSites.homeRoom 과 같은 식).
     * 1층: 옷장(뒷벽 왼쪽) · 문 앞 통로 · 2층집이면 계단(뒷벽 오른쪽). 2층: 계단 구멍만.
     * 1단계 1층은 예전 고정 값 그대로 (가장자리 ±4.8 × ±3.8 · 가운데 |x| ≤ 4.1, -3.1 ≤ z ≤ 3.0).
     */
    public Room room(int level, int floor) {
        Level l = level(level);
        double hx = l.halfX(), hz = l.halfZ();
        List<Rect> blocks = new ArrayList<>();
        if (floor == 0) {
            blocks.add(cm(-hx + 0.35, -hz, -hx + 1.85, -hz + 0.9)); // 옷장
            blocks.add(cm(-0.8, hz - 1.3, 0.8, hz + 0.3));          // 문 앞 통로
        }
        if (l.floors() > 1) blocks.add(stairs(hx, hz));
        return new Room(cm(hx + 0.2), cm(hz + 0.2), cm(hx - 0.5), cm(-hz + 0.5), cm(hz - 0.6), List.copyOf(blocks));
    }
    /** 계단 (2층집 1층 뒷벽 오른쪽 · 2층은 같은 자리가 계단 구멍) */
    public static Rect stairs(double hx, double hz) { return cm(hx - 1.5, -hz, hx, -hz + 3.2); }
    // 가구 좌표는 cm 단위(소수 둘째 자리)로 저장되므로 방 경계도 cm 로 맞춤 (4.6 - 0.5 = 4.1000000000000005 같은 부동소수 오차 없이)
    private static double cm(double v) { return Math.round(v * 100) / 100.0; }
    private static Rect cm(double x0, double z0, double x1, double z1) { return new Rect(cm(x0), cm(z0), cm(x1), cm(z1)); }

    private static void check(boolean ok, String message) {
        if (!ok) throw new IllegalStateException(message);
    }

    private static JsonNode read(JsonMapper mapper, String file) throws IOException {
        try (InputStream in = new ClassPathResource(file).getInputStream()) {
            return mapper.readTree(in);
        }
    }
}
