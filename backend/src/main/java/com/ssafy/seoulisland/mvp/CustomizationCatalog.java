package com.ssafy.seoulisland.mvp;

import java.io.IOException;
import java.util.*;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import com.ssafy.seoulisland.mvp.ApiProblem;

@Component
public class CustomizationCatalog {
    private final Map<String, JsonNode> items = new LinkedHashMap<>();
    private final Map<String, JsonNode> sets = new LinkedHashMap<>();
    public CustomizationCatalog(JsonMapper json) throws IOException {
        try (var in = new ClassPathResource("customization.json").getInputStream()) {
            var root = json.readTree(in);
            for (var item : root.path("items")) items.put(item.path("id").asText(), item);
            for (var set : root.path("sets")) sets.put(set.path("id").asText(), set);
        }
    }
    public JsonNode item(String id) {
        var item = items.get(id);
        if (item == null) throw new ApiProblem(400,"INVALID_ITEM","판매하지 않는 아이템입니다.");
        return item;
    }
    public Collection<JsonNode> all() { return items.values(); }
    /** 세트 (편집샵 묶음 할인): { id, name, price, items: [아이템 id] } */
    public JsonNode set(String id) {
        var set = sets.get(id);
        if (set == null) throw new ApiProblem(400,"INVALID_SET","판매하지 않는 세트입니다.");
        return set;
    }
}
