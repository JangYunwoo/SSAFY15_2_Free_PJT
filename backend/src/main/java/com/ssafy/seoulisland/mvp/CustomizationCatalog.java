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
}
