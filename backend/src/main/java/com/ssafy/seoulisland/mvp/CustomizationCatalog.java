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
    public CustomizationCatalog(JsonMapper json) throws IOException {
        try (var in = new ClassPathResource("customization.json").getInputStream()) {
            for (var item : json.readTree(in).path("items")) items.put(item.path("id").asText(), item);
        }
    }
    public JsonNode item(String id) {
        var item = items.get(id);
        if (item == null) throw new ApiProblem(400,"INVALID_ITEM","판매하지 않는 아이템입니다.");
        return item;
    }
    public Collection<JsonNode> all() { return items.values(); }
    /** 미용실에서 파는 머리 모양 (헤어 아이템 patch.hairStyle) · 옷장에서 무료로 고를 수 없다 */
    public boolean soldHairStyle(String style) {
        return items.values().stream().anyMatch(item -> "hairItem".equals(item.path("slot").asText()) && style.equals(item.path("patch").path("hairStyle").asText(null)));
    }
}
