package com.ssafy.seoulisland.fishing;

import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import org.springframework.stereotype.Component;

import com.ssafy.seoulisland.fishing.FishingRules.Access;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 낚시 구역 판정 데이터 ({@code fishing/zones.v1.json}, 설계 3장). 정적 파일이라 시작할 때 한 번 읽는다.
 *
 * <p>좌표(다각형 · 금지 구역)는 강다영 담당 월드맵과 협의 전이라 자리표시(null)다. 다각형이 없으면 물 종류
 * (바다 → 남해 연안, 한강 → 한강)로 정한다. 배낚시는 출항할 때 고른 목적지 구역을 쓴다.
 */
@Component
public class FishingZones {
    public record Zone(String code, String name, String water, Set<String> waterKinds, List<double[]> polygon, Set<Access> access,
            int priority) {
        public boolean allows(Access a) {
            return access.contains(a);
        }
    }

    public record Blocked(String reason) {}

    private final String version;
    private final List<Zone> zones;
    private final Map<String, String> fallback;
    private final List<JsonNode> noFishing;
    private final double maxCastDistance;
    private final double maxMooringSpeed;

    public FishingZones() {
        try (InputStream in = FishingZones.class.getResourceAsStream("/fishing/zones.v1.json")) {
            JsonNode root = JsonMapper.builder().build().readTree(in);
            version = root.path("version").asString();
            List<Zone> list = new ArrayList<>();
            for (JsonNode z : root.path("zones")) {
                Set<String> kinds = new LinkedHashSet<>();
                z.path("waterKinds").forEach(k -> kinds.add(k.asString()));
                Set<Access> access = new LinkedHashSet<>();
                z.path("access").forEach(a -> access.add(Access.valueOf(a.asString())));
                list.add(new Zone(z.path("code").asString(), z.path("name").asString(), z.path("water").asString(), kinds,
                        points(z.path("shape")), access, z.path("priority").asInt()));
            }
            list.sort(Comparator.comparingInt(Zone::priority).reversed());
            zones = List.copyOf(list);
            fallback = Map.of("SEA", root.path("fallback").path("SEA").asString(), "HAN", root.path("fallback").path("HAN").asString());
            List<JsonNode> blocks = new ArrayList<>();
            root.path("noFishing").forEach(blocks::add);
            noFishing = List.copyOf(blocks);
            maxCastDistance = root.path("maxCastDistance").asDouble(24);
            maxMooringSpeed = root.path("boatMooring").path("maxSpeed").asDouble(0.3);
        } catch (IOException e) {
            throw new IllegalStateException("fishing/zones.v1.json 을 읽지 못했어요", e);
        }
    }

    public String version() {
        return version;
    }

    public List<Zone> zones() {
        return zones;
    }

    public Optional<Zone> byCode(String code) {
        return zones.stream().filter(z -> z.code().equals(code)).findFirst();
    }

    public double maxCastDistance() {
        return maxCastDistance;
    }

    public double maxMooringSpeed() {
        return maxMooringSpeed;
    }

    /** 찌 위치가 금지 구역이면 그 이유, 아니면 null */
    public Blocked blocked(double x, double z) {
        for (JsonNode b : noFishing) {
            if ("circle".equals(b.path("type").asString())) {
                double cx = b.path("center").path(0).asDouble(), cz = b.path("center").path(1).asDouble();
                if (Math.hypot(x - cx, z - cz) < b.path("r").asDouble()) return new Blocked(b.path("reason").asString());
            } else if (inside(points(b), x, z)) {
                return new Blocked(b.path("reason").asString());
            }
        }
        return null;
    }

    /** 물가 낚시 구역: 물 종류(han · sea)에 맞는 다각형을 priority 큰 것부터, 없으면 fallback. 물 종류를 모르면 바다. */
    public Zone shoreZone(String water, Double x, Double z) {
        String kind = "han".equalsIgnoreCase(water) ? "HAN" : "OUT";
        if (x != null && z != null)
            for (Zone zone : zones)
                if (zone.waterKinds().contains(kind) && zone.polygon() != null && inside(zone.polygon(), x, z)) return zone;
        return byCode(fallback.get("HAN".equals(kind) ? "HAN" : "SEA")).orElseThrow();
    }

    private static List<double[]> points(JsonNode shape) {
        if (shape == null || shape.isNull() || shape.isMissingNode()) return null;
        List<double[]> pts = new ArrayList<>();
        shape.path("points").forEach(p -> pts.add(new double[] {p.path(0).asDouble(), p.path(1).asDouble()}));
        return pts.size() >= 3 ? List.copyOf(pts) : null;
    }

    static boolean inside(List<double[]> poly, double x, double z) {
        if (poly == null) return false;
        boolean in = false;
        for (int i = 0, j = poly.size() - 1; i < poly.size(); j = i++) {
            double[] a = poly.get(i), b = poly.get(j);
            if ((a[1] > z) != (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) in = !in;
        }
        return in;
    }
}
