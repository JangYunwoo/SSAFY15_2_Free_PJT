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
 * 상점 목록 (shared/items.json — 프론트와 같은 파일)
 * 옷(top·bottom·hat·acc) · 가구(furniture) · 성형외과/미용실 요금 · 얼굴/머리 모양 목록
 */
@Component
public class ItemCatalog {

    public static final List<String> WEAR_SLOTS = List.of("top", "bottom", "hat", "acc");

    /** reward = 레이싱 리그 보상 같은 받기 전용 물건 (상점에서 팔지 않음) */
    public record Item(String id, String kind, String name, int price, double width, double depth, boolean reward) {
        public boolean furnitureKind() {
            return "furniture".equals(kind);
        }
    }

    private final Map<String, Item> items = new LinkedHashMap<>();
    private final Map<String, Integer> services = new LinkedHashMap<>();
    private final Map<String, String> defaults = new LinkedHashMap<>();
    private final Set<String> free = new HashSet<>();
    private final Map<String, Set<String>> faceParts = new LinkedHashMap<>();
    private final Set<String> hairStyles = new HashSet<>();
    private final double sellRate;

    public ItemCatalog(JsonMapper mapper) throws IOException {
        JsonNode root;
        try (InputStream in = new ClassPathResource("items.json").getInputStream()) {
            root = mapper.readTree(in);
        }
        sellRate = root.path("sellRate").asDouble(0.5);
        for (JsonNode n : root.path("items")) {
            JsonNode size = n.path("size");
            Item item = new Item(n.path("id").asString(), n.path("kind").asString(), n.path("name").asString(), n.path("price").asInt(),
                    size.isArray() && size.size() == 2 ? size.get(0).asDouble() : 0,
                    size.isArray() && size.size() == 2 ? size.get(1).asDouble() : 0, n.path("reward").asBoolean(false));
            items.put(item.id(), item);
        }
        root.path("services").properties().forEach(e -> services.put(e.getKey(), e.getValue().path("price").asInt()));
        root.path("defaults").properties().forEach(e -> defaults.put(e.getKey(), e.getValue().asString()));
        root.path("free").forEach(n -> free.add(n.asString()));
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

    public int sellPrice(Item item) {
        return (int) Math.floor(item.price() * sellRate);
    }

    public int servicePrice(String service) {
        Integer price = services.get(service);
        if (price == null) {
            throw ApiException.badRequest("없는 서비스예요: " + service);
        }
        return price;
    }

    /** 처음부터 가진 것 (기본 티셔츠·바지·맨머리·밀짚모자) */
    public boolean isFree(String id) {
        return free.contains(id);
    }

    public String defaultFor(String slot) {
        return defaults.getOrDefault(slot, "none");
    }

    public boolean validFace(String part, String id) {
        return faceParts.getOrDefault(part, Set.of()).contains(id);
    }

    public Set<String> faceParts() {
        return faceParts.keySet();
    }

    public boolean validHairStyle(String id) {
        return hairStyles.contains(id);
    }
}
