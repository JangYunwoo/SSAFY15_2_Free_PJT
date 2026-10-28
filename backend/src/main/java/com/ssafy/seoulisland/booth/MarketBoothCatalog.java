package com.ssafy.seoulisland.booth;

import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

import com.ssafy.seoulisland.farm.CropCatalog;
import com.ssafy.seoulisland.mvp.ApiProblem;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 농부의마켓 부스 규칙 (shared/marketBooths.json — 프론트와 같은 파일).
 * 부스가 사들이는 품목 · 파는 품목 · 꽃다발 값 · 베스트프렌드 점수의 기준은 이 파일 하나다.
 * 작물 판매가는 crops.json({@link CropCatalog}), 생선 판매가는 fish_species 를 그대로 쓴다.
 * 잘못된 값(없는 작물 코드, 음수 가격 …)이 있으면 서버가 뜨지 않는다.
 */
@Component
public class MarketBoothCatalog {
    public record Booth(String id, String name, List<String> buysCrops, boolean buysFish, List<String> sells, String thanks) {
        public boolean buysAnything() { return buysFish || !buysCrops.isEmpty(); }
    }
    public record Bouquet(String code, String name, long price) {}

    private final Map<String, Booth> booths = new LinkedHashMap<>();
    private final Bouquet bouquet;
    private final int bestFriendPoints;

    @Autowired
    public MarketBoothCatalog(JsonMapper mapper, CropCatalog crops) throws IOException {
        this(read(mapper), crops);
    }

    MarketBoothCatalog(JsonNode root, CropCatalog crops) {
        JsonNode b = root.path("bouquet");
        bouquet = new Bouquet(b.path("code").asText(""), b.path("name").asText(""), b.path("price").asLong(-1));
        check(!bouquet.code().isBlank() && !bouquet.name().isBlank() && bouquet.price() > 0, "bouquet 값이 잘못됐어요");
        bestFriendPoints = root.path("bestFriendPoints").asInt(0);
        check(bestFriendPoints >= 1, "bestFriendPoints 는 1 이상이어야 해요");
        for (JsonNode n : root.path("booths")) {
            List<String> buysCrops = new ArrayList<>();
            for (JsonNode c : n.path("buys").path("crops")) {
                String code = c.asText();
                check(isSellableCrop(crops, code), "작물 판매가가 없는 코드예요: " + code);
                buysCrops.add(code);
            }
            List<String> sells = new ArrayList<>();
            for (JsonNode s : n.path("sells")) {
                check(bouquet.code().equals(s.asText()), "부스에서 팔 수 있는 건 꽃다발뿐이에요: " + s.asText());
                sells.add(s.asText());
            }
            Booth booth = new Booth(n.path("id").asText(""), n.path("name").asText(""), List.copyOf(buysCrops),
                    n.path("buys").path("fish").asBoolean(false), List.copyOf(sells), n.path("thanks").asText(""));
            check(!booth.id().isBlank() && booths.putIfAbsent(booth.id(), booth) == null, "부스 id 가 비었거나 겹쳐요: " + booth.id());
        }
        check(!booths.isEmpty(), "booths 가 비어 있어요");
    }

    private static boolean isSellableCrop(CropCatalog crops, String code) {
        try { crops.sellPrice(code); return true; } catch (ApiProblem e) { return false; }
    }

    public Booth booth(String id) {
        Booth b = id == null ? null : booths.get(id);
        if (b == null) throw new ApiProblem(404, "BOOTH_NOT_FOUND", "없는 부스예요.");
        return b;
    }

    public List<Booth> all() { return List.copyOf(booths.values()); }
    public Bouquet bouquet() { return bouquet; }
    public int bestFriendPoints() { return bestFriendPoints; }

    private static void check(boolean ok, String message) {
        if (!ok) throw new IllegalStateException("marketBooths.json: " + message);
    }

    private static JsonNode read(JsonMapper mapper) throws IOException {
        try (InputStream in = new ClassPathResource("marketBooths.json").getInputStream()) {
            return mapper.readTree(in);
        }
    }
}
