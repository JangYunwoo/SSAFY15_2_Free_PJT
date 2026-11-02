package com.ssafy.seoulisland.farm;

import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

import com.ssafy.seoulisland.mvp.ApiProblem;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 작물 목록과 텃밭 규칙 (shared/crops.json — 프론트와 같은 파일). 씨앗 · 작물 가격의 기준은 이 파일 하나다.
 *
 * <p>잘못된 값(빈 단계, 확률 범위 밖, 코드 중복, 음수 가격 …)이 있으면 서버가 뜨지 않는다.
 * 씨앗 · 작물 아이템은 따로 마이그레이션하지 않는다. 처음 지급할 때 {@link #itemDefinitions()}의 행을
 * {@code item_definitions}에 {@code ON CONFLICT(code) DO NOTHING}으로 넣는다 (가구 구매와 같은 방식).
 */
@Component
public class CropCatalog {

    /** 희귀 작물: 수확할 때 chanceBp/10000 확률로 1개 더 나온다. */
    public record Rare(String item, String name, int chanceBp, long sellPrice) {}

    public record Crop(String code, String name, String seedItem, String cropItem, long seedPrice, long sellPrice,
                       List<Integer> stageSeconds, Rare rare, String model) {
        /** FarmGrowth 에 넘길 단계 시간 (초). */
        public int[] stages() { return stageSeconds.stream().mapToInt(Integer::intValue).toArray(); }
    }

    /** 비료: 심은 칸에 주면 남은 시간과 상관없이 바로 다 자란다 (FarmGrowth.fertilize). 팔 수 없다. */
    public record Fertilizer(String item, String name, long price) {}

    /**
     * 확장 가격 = expandPriceUnit × (지금 칸 수 − basePlots + expandStep) — 4칸 기준 400 · 800 · 1200 · 1600 · 2000 · 2400.
     * lotPrice: 농장 빌딩 텃밭 분양가 · lotsPerFloor: 빌딩 한 층의 텃밭 수 (프론트 층 배치와 같은 값)
     */
    public record FarmRules(int basePlots, int maxPlots, int expandStep, long expandPriceUnit, long lotPrice, int lotsPerFloor) {
        /** 텃밭 번호(1부터) → 층(1부터) */
        public int floorOf(int lotNo) { return (lotNo - 1) / lotsPerFloor + 1; }
        /** 텃밭 번호 → 그 층에서 몇 번째(1부터) */
        public int indexOnFloor(int lotNo) { return (lotNo - 1) % lotsPerFloor + 1; }

        public boolean canExpand(int plots) { return plots + expandStep <= maxPlots; }

        public long expandPrice(int plots) {
            if (plots < basePlots || !canExpand(plots)) throw new IllegalArgumentException("cannot expand from " + plots);
            return expandPriceUnit * (plots - basePlots + expandStep);
        }
    }

    public enum ItemRole { SEED, CROP, RARE, FERTILIZER }

    /** item_definitions 에 넣을 행 (item_type RESOURCE). basePrice 는 참고용이고 실제 가격은 이 카탈로그가 정한다. */
    public record ItemDef(String code, String name, ItemRole role, long basePrice, String cropCode) {}

    static final int MAX_PLOTS_LIMIT = 16;                                   // farm_instances.plot_count CHECK
    private static final Pattern CROP_CODE = Pattern.compile("[A-Z][A-Z0-9_]{0,39}");   // farm_plots.crop_code VARCHAR(40)
    private static final Pattern ITEM_CODE = Pattern.compile("[A-Z][A-Z0-9_]{0,59}");   // item_definitions.code VARCHAR(60)

    private final FarmRules rules;
    private final Fertilizer fertilizer;
    private final Map<String, Crop> crops = new LinkedHashMap<>();
    private final Map<String, ItemDef> items = new LinkedHashMap<>();

    @Autowired
    public CropCatalog(JsonMapper mapper) throws IOException {
        this(read(mapper));
    }

    CropCatalog(JsonNode root) {
        JsonNode f = root.path("farm");
        rules = new FarmRules(f.path("basePlots").asInt(0), f.path("maxPlots").asInt(0), f.path("expandStep").asInt(0), f.path("expandPriceUnit").asLong(0),
                f.path("lotPrice").asLong(0), f.path("lotsPerFloor").asInt(0));
        check(rules.basePlots() >= 1, "farm.basePlots 는 1 이상이어야 해요");
        check(rules.maxPlots() >= rules.basePlots() && rules.maxPlots() <= MAX_PLOTS_LIMIT, "farm.maxPlots 는 basePlots ~ " + MAX_PLOTS_LIMIT + " 사이여야 해요");
        check(rules.expandStep() >= 1 && (rules.maxPlots() - rules.basePlots()) % rules.expandStep() == 0, "farm.expandStep 으로 maxPlots 에 딱 닿아야 해요");
        check(rules.expandPriceUnit() > 0, "farm.expandPriceUnit 은 0 보다 커야 해요");
        check(rules.lotPrice() > 0, "farm.lotPrice 는 0 보다 커야 해요");
        check(rules.lotsPerFloor() >= 1 && rules.lotsPerFloor() <= 16, "farm.lotsPerFloor 는 1 ~ 16 이어야 해요");

        check(root.path("crops").isArray() && !root.path("crops").isEmpty(), "crops 가 비어 있어요");
        for (JsonNode n : root.path("crops")) {
            Crop crop = crop(n);
            check(crops.putIfAbsent(crop.code(), crop) == null, "작물 코드가 겹쳐요: " + crop.code());
            item(new ItemDef(crop.seedItem(), crop.name() + " 씨앗", ItemRole.SEED, crop.seedPrice(), crop.code()));
            item(new ItemDef(crop.cropItem(), crop.name(), ItemRole.CROP, crop.sellPrice(), crop.code()));
            if (crop.rare() != null) item(new ItemDef(crop.rare().item(), crop.rare().name(), ItemRole.RARE, crop.rare().sellPrice(), crop.code()));
        }

        JsonNode fz = root.path("fertilizer");
        check(fz.isObject(), "fertilizer 가 없어요");
        fertilizer = new Fertilizer(itemCode(fz, "item"), text(fz, "name"), fz.path("price").asLong(-1));
        check(fertilizer.price() > 0, "fertilizer.price 는 0 보다 커야 해요");
        item(new ItemDef(fertilizer.item(), fertilizer.name(), ItemRole.FERTILIZER, fertilizer.price(), null));
    }

    public FarmRules rules() { return rules; }

    public Fertilizer fertilizer() { return fertilizer; }

    public List<Crop> all() { return new ArrayList<>(crops.values()); }

    public Crop crop(String code) {
        Crop crop = code == null ? null : crops.get(code);
        if (crop == null) throw new ApiProblem(400, "UNKNOWN_CROP", "없는 작물이에요.");
        return crop;
    }

    /** 팔 수 있는 아이템(작물 · 희귀 작물)의 판매가. 씨앗 · 비료와 그 밖의 코드는 팔 수 없다. */
    public long sellPrice(String itemCode) {
        ItemDef def = itemCode == null ? null : items.get(itemCode);
        if (def == null || (def.role() != ItemRole.CROP && def.role() != ItemRole.RARE))
            throw new ApiProblem(400, "FARM_ITEM_NOT_SELLABLE", "팔 수 없는 물건이에요.");
        return def.basePrice();
    }

    public List<ItemDef> itemDefinitions() { return new ArrayList<>(items.values()); }

    public boolean hasItem(String itemCode) { return itemCode != null && items.containsKey(itemCode); }

    public ItemDef itemDefinition(String itemCode) {
        ItemDef def = items.get(itemCode);
        if (def == null) throw new IllegalArgumentException("not a farm item: " + itemCode);
        return def;
    }

    private static Crop crop(JsonNode n) {
        String code = text(n, "code");
        check(CROP_CODE.matcher(code).matches(), "작물 코드 형식이 달라요: " + code);
        String name = text(n, "name");
        List<Integer> stages = new ArrayList<>();
        for (JsonNode s : n.path("stageSeconds")) {
            check(s.isInt() && s.asInt() > 0, code + ".stageSeconds 는 0 보다 큰 정수여야 해요");
            stages.add(s.asInt());
        }
        check(!stages.isEmpty(), code + ".stageSeconds 가 비어 있어요");
        long seedPrice = n.path("seedPrice").asLong(-1), sellPrice = n.path("sellPrice").asLong(-1);
        check(seedPrice > 0, code + ".seedPrice 는 0 보다 커야 해요");
        check(sellPrice >= 0, code + ".sellPrice 는 0 이상이어야 해요");
        Rare rare = null;
        JsonNode r = n.path("rare");
        if (r.isObject()) {
            int chance = r.path("chanceBp").asInt(-1);
            long rarePrice = r.path("sellPrice").asLong(-1);
            check(chance >= 0 && chance <= 10_000, code + ".rare.chanceBp 는 0 ~ 10000 이어야 해요");
            check(rarePrice >= 0, code + ".rare.sellPrice 는 0 이상이어야 해요");
            rare = new Rare(itemCode(r, "item"), text(r, "name"), chance, rarePrice);
        }
        return new Crop(code, name, itemCode(n, "seedItem"), itemCode(n, "cropItem"), seedPrice, sellPrice, List.copyOf(stages), rare, n.path("model").asString(""));
    }

    private void item(ItemDef def) {
        check(items.putIfAbsent(def.code(), def) == null, "아이템 코드가 겹쳐요: " + def.code());
    }

    private static String itemCode(JsonNode n, String field) {
        String code = text(n, field);
        check(ITEM_CODE.matcher(code).matches(), "아이템 코드 형식이 달라요: " + code);
        return code;
    }

    private static String text(JsonNode n, String field) {
        String v = n.path(field).asString("");
        check(!v.isBlank() && v.length() <= 80, "crops.json 의 " + field + " 값이 비었거나 너무 길어요");
        return v;
    }

    private static void check(boolean ok, String message) {
        if (!ok) throw new IllegalStateException("crops.json: " + message);
    }

    private static JsonNode read(JsonMapper mapper) throws IOException {
        try (InputStream in = new ClassPathResource("crops.json").getInputStream()) {
            return mapper.readTree(in);
        }
    }
}
