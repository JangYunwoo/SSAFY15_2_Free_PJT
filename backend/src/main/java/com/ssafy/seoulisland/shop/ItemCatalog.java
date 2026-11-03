package com.ssafy.seoulisland.shop;

import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

import com.ssafy.seoulisland.global.error.ApiException;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 물건 목록 (shared/items.json — 프론트와 같은 파일)
 * 가구 크기(부동산 배치) · 얼굴/머리 모양 목록(꾸미기). 요금(services) · 기본 옷(defaults · free) 은 프론트만 읽는다.
 */
@Component
public class ItemCatalog {

    /**
     * reward = 레이싱 리그 보상 같은 받기 전용 물건 (상점에서 팔지 않음)
     * mount = 가구가 놓이는 층: floor(바닥) · wall(벽걸이) · ceiling(천장걸이) · rug(러그). 같은 층 가구끼리만 겹침을 본다 — 러그는 러그끼리도 겹쳐 깔 수 있다 (clashes · frontend furnitureMount.js)
     * surface = 소품을 올릴 수 있는 윗면 높이 (0 이면 받침이 아님) · tabletop = 받침 가구 위에 올릴 수 있는 소품
     * shelves = 윗면 말고 더 있는 위 선반 단 수 (선반장 items.json shelves 높이 목록의 길이)
     */
    public record Item(String id, String kind, String name, int price, double width, double depth, boolean reward, String mount,
                       double surface, boolean tabletop, int shelves) {
        /** 벽걸이는 등이 벽에서 이만큼 안이어야 한다 (반 칸 격자라 딱 붙여 저장할 수 없음) */
        public static final double WALL_REACH = 0.6;

        public boolean furnitureKind() {
            return "furniture".equals(kind);
        }

        public boolean wallMount() {
            return "wall".equals(mount);
        }

        /**
         * 벽걸이의 등 뒤 벽까지 남는 틈 (벽걸이가 아니면 0). 가운데 (x, z) · 회전 rot · 벽 안쪽 면 ±edgeX · ±edgeZ.
         * 등 쪽 두께는 돌려도 가구 깊이 — rot 0 등이 -z · 1 이 -x · 2 가 +z · 3 이 +x
         */
        public double wallGap(double x, double z, int rot, double edgeX, double edgeZ) {
            if (!wallMount()) return 0;
            double hd = depth / 2;
            double gap = switch (Math.floorMod(rot, 4)) {
                case 0 -> (z - hd) + edgeZ;
                case 1 -> (x - hd) + edgeX;
                case 2 -> edgeZ - (z + hd);
                default -> edgeX - (x + hd);
            };
            return Math.max(0, gap);
        }
    }

    /** 놓인 가구 하나 (층 판정용) · floor = 집 층 (2층집) · shelf = 받침의 몇 번째 단에 올렸는지 (0 = 윗면) */
    public record Placed(Item item, double x, double z, int rot, int floor, int shelf) {
        public Placed(Item item, double x, double z, int rot, int floor) { this(item, x, z, rot, floor, 0); }
        double hw() { return (rot % 2 == 0 ? item.width() : item.depth()) / 2; }
        double hd() { return (rot % 2 == 0 ? item.depth() : item.width()) / 2; }
    }

    /** 두 층(placedLayer)의 가구가 같은 자리에 겹치면 안 되는지: 같은 층끼리만 · 러그(rug)는 러그끼리도 겹쳐 깔 수 있다 (frontend furnitureMount.clashes) */
    public static boolean clashes(String a, String b) {
        return a.equals(b) && !"rug".equals(a);
    }

    /**
     * all 의 index 번째 가구가 놓인 층: 받침 위 소품이면 "top" (위 선반 단이면 "top1" · "top2"), 아니면 mount (floor · wall · ceiling).
     * 소품(tabletop)의 칸이 같은 집 층의 받침 가구(surface) 칸 안에 다 들어가면 받침 위 — 놓는 순서와 상관없음 (frontend furnitureMount.surfaceUnder)
     * 단은 받침에 있는 단까지로 줄임 (선반이 없는 받침이면 늘 윗면)
     * item 이 null 인 항목(모르는 가구)은 받침으로 보지 않는다.
     */
    public static String placedLayer(List<Placed> all, int index) {
        Placed p = all.get(index);
        if (p.item().tabletop()) {
            for (int j = 0; j < all.size(); j++) {
                Placed s = all.get(j);
                if (j == index || s.item() == null || s.item().surface() <= 0 || s.floor() != p.floor()) continue;
                if (p.x() - p.hw() >= s.x() - s.hw() - 1e-6 && p.x() + p.hw() <= s.x() + s.hw() + 1e-6
                        && p.z() - p.hd() >= s.z() - s.hd() - 1e-6 && p.z() + p.hd() <= s.z() + s.hd() + 1e-6) {
                    int shelf = Math.min(Math.max(p.shelf(), 0), s.item().shelves());
                    return shelf == 0 ? "top" : "top" + shelf;
                }
            }
        }
        return p.item().mount();
    }

    private final Map<String, Item> items = new LinkedHashMap<>();
    private final Map<String, Set<String>> faceParts = new LinkedHashMap<>();
    private final Set<String> hairStyles = new HashSet<>();

    public ItemCatalog(JsonMapper mapper) throws IOException {
        JsonNode root;
        try (InputStream in = new ClassPathResource("items.json").getInputStream()) {
            root = mapper.readTree(in);
        }
        for (JsonNode n : root.path("items")) {
            JsonNode size = n.path("size");
            Item item = new Item(n.path("id").asString(), n.path("kind").asString(), n.path("name").asString(), n.path("price").asInt(),
                    size.isArray() && size.size() == 2 ? size.get(0).asDouble() : 0,
                    size.isArray() && size.size() == 2 ? size.get(1).asDouble() : 0, n.path("reward").asBoolean(false),
                    n.has("mount") ? n.get("mount").asString() : "floor", n.path("surface").asDouble(0), n.path("tabletop").asBoolean(false),
                    n.path("shelves").size());
            items.put(item.id(), item);
        }
        root.path("faces").properties().forEach(e -> {
            Set<String> ids = new HashSet<>();
            e.getValue().forEach(n -> ids.add(n.path("id").asString()));
            faceParts.put(e.getKey(), ids);
        });
        root.path("hairStyles").forEach(n -> hairStyles.add(n.path("id").asString()));
    }

    public Item item(String id) {
        Item item = items.get(id);
        if (item == null) {
            throw ApiException.badRequest("없는 물건이에요: " + id);
        }
        return item;
    }

    public List<Item> all() {
        return new ArrayList<>(items.values());
    }

    public boolean validFace(String part, String id) {
        return faceParts.getOrDefault(part, Set.of()).contains(id);
    }

    public boolean validHairStyle(String id) {
        return hairStyles.contains(id);
    }
}
