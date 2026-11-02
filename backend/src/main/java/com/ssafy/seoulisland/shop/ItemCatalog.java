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
     * mount = 가구가 놓이는 층: floor(바닥) · wall(벽걸이) · ceiling(천장걸이) · rug(러그). 같은 층 가구끼리만 겹침을 본다 — 러그는 러그끼리도 겹쳐 깔 수 있다 (frontend furnitureMount.js clashes)
     */
    public record Item(String id, String kind, String name, int price, double width, double depth, boolean reward, String mount) {
        /** 벽걸이는 등이 벽에서 이만큼 안이어야 한다 (반 칸 격자라 딱 붙여 저장할 수 없음) */
        public static final double WALL_REACH = 0.6;

        public boolean furnitureKind() {
            return "furniture".equals(kind);
        }

        public boolean wallMount() {
            return "wall".equals(mount);
        }

        /** 이 가구와 other 가 같은 자리에 겹치면 안 되는지 (같은 층 · 러그끼리는 됨) */
        public boolean clashes(Item other) {
            return mount.equals(other.mount) && !"rug".equals(mount);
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
                    n.has("mount") ? n.get("mount").asString() : "floor");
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
