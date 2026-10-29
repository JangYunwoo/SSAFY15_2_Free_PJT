package com.ssafy.seoulisland.notice;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.farm.CropCatalog;
import com.ssafy.seoulisland.mvp.CustomizationCatalog;
import com.ssafy.seoulisland.shop.ItemCatalog;

/**
 * 🛍️ 상점 새 물건 공지. 상점 물건은 배포로 늘어난다 → 서버가 켜질 때 {@code shop_items_seen} 에 없는 물건을 모아 공지 하나로 올린다.
 *  옷가게 · 미용실 · 성형외과 (shared/customization.json) · 가구 (shared/items.json) · 농장 상점 씨앗 (shared/crops.json) ·
 *  부동산 매물 (property_parcels, 마이그레이션) · 자동차 (vehicle_models)
 *
 * <p>종류마다 처음 켤 때(아직 하나도 없을 때)는 지금 있는 물건을 조용히 채우기만 한다. 서버가 여럿 같이 켜져도
 * 물건마다 INSERT 를 먼저 한 쪽만 RETURNING 으로 받으니 공지는 한 번만 나간다.
 */
@Component
class NewShopItemsNotice {

    private static final Logger log = LoggerFactory.getLogger(NewShopItemsNotice.class);
    /** 공지 본문에 이름을 적을 물건 수 (나머지는 "외 N개") */
    static final int NAMES_MAX = 6;

    /** shop: 공지에 적을 가게 이름 (옷가게 · 미용실 …) */
    record Item(String source, String shop, String code, String name) {}

    private final JdbcClient db;
    private final ItemCatalog catalog;
    private final CustomizationCatalog outfits;
    private final CropCatalog crops;
    private final GameNoticeService notices;
    private final TransactionTemplate tx;

    NewShopItemsNotice(JdbcClient db, ItemCatalog catalog, CustomizationCatalog outfits, CropCatalog crops, GameNoticeService notices,
            PlatformTransactionManager txManager) {
        this.db = db; this.catalog = catalog; this.outfits = outfits; this.crops = crops; this.notices = notices; this.tx = new TransactionTemplate(txManager);
    }

    @EventListener(ApplicationReadyEvent.class)
    void onReady() {
        try {
            List<Item> added = tx.execute(s -> check());
            if (added != null && !added.isEmpty()) log.info("event=shop_new_items count={} codes={}", added.size(), added.stream().map(Item::code).toList());
        } catch (RuntimeException e) {
            log.warn("event=shop_new_items_failed error={}", e.getMessage(), e);
        }
    }

    /** 새로 본 물건을 기록하고, 있으면 공지 하나 → 새 물건 (트랜잭션 안에서) */
    List<Item> check() {
        List<Item> added = new ArrayList<>();
        // 옷가게 · 미용실 · 성형외과 (customization.json): 돈 주고 사는 것만 (보상은 빼고)
        added.addAll(fresh("outfit", outfits.all().stream().filter(i -> i.path("price").asLong(0) > 0 && !i.path("reward").asBoolean(false))
                .map(i -> new Item("outfit", outfitShop(i.path("kind").asText()), i.path("id").asText(), i.path("name").asText())).toList()));
        // items.json: 가구 · 옛 옷
        added.addAll(fresh("item", catalog.all().stream().filter(i -> !i.reward())
                .map(i -> new Item("item", "furniture".equals(i.kind()) ? "가구" : "옷가게", i.id(), i.name())).toList()));
        // 농장 상점 씨앗 (crops.json)
        added.addAll(fresh("seed", crops.all().stream().map(c -> new Item("seed", "농장 상점", c.code(), c.name() + " 씨앗")).toList()));
        // 부동산 매물: 매물 목록(PropertyEconomyService.parcels)과 같은 조건. 건물 단위로 본다
        //  (송파 아파트는 다 팔리면 서버가 위층 호실을 더 풀어서, 호실 단위면 그때마다 새 매물이 된다)
        added.addAll(fresh("property", db.sql("""
            SELECT COALESCE(building_code, parcel_code) AS code, min(regexp_replace(name, '\\s*[0-9]+호$', '')) AS name, min(sort_order) AS o
              FROM property_parcels
             WHERE sale_status <> 'DISABLED' AND property_class NOT IN ('SHOP','FARMLAND') AND parcel_code NOT LIKE 'FARMISLAND-F%'
               AND parcel_code NOT LIKE 'FARMTOWER-%' AND parcel_code NOT LIKE 'HOMESITE-%'
             GROUP BY 1 ORDER BY o, code
            """).query((rs, i) -> new Item("property", "부동산", rs.getString("code"), rs.getString("name"))).list()));
        added.addAll(fresh("vehicle", db.sql("SELECT model_code, display_name FROM vehicle_models WHERE status = 'ACTIVE' AND NOT starter ORDER BY sort_order")
                .query((rs, i) -> new Item("vehicle", "자동차 매장", rs.getString(1), rs.getString(2))).list()));
        if (added.isEmpty()) return added;

        List<Map<String, Object>> items = added.stream().map(i -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("source", i.source());
            m.put("shop", i.shop());
            m.put("code", i.code());
            m.put("name", i.name());
            return m;
        }).toList();
        notices.post(GameNoticeService.Kind.NEW_ITEM, title(added), body(added), Map.of("items", items), null);
        return added;
    }

    /** customization.json kind → 파는 가게 */
    static String outfitShop(String kind) {
        return switch (kind) {
            case "hair" -> "미용실";
            case "face" -> "성형외과";
            case "furniture" -> "가구";
            default -> "옷가게";
        };
    }

    /** 가게가 하나면 "옷가게에 새 물건이 들어왔어요" (부동산은 "새 매물이 나왔어요") · 여럿이면 "상점에 …" */
    static String title(List<Item> added) {
        List<String> shops = added.stream().map(Item::shop).distinct().toList();
        if (shops.size() > 1) return "상점에 새 물건이 들어왔어요";
        return "부동산".equals(shops.getFirst()) ? "부동산에 새 매물이 나왔어요" : shops.getFirst() + "에 새 물건이 들어왔어요";
    }

    /** "옷가게: 곰돌이 귀 후드, 라벤더 원피스 · 미용실: 긴 머리 외 3개" (이름은 모두 합쳐 NAMES_MAX 개까지) */
    static String body(List<Item> added) {
        Map<String, List<String>> byShop = new LinkedHashMap<>();
        for (Item i : added.subList(0, Math.min(NAMES_MAX, added.size()))) byShop.computeIfAbsent(i.shop(), k -> new ArrayList<>()).add(i.name());
        List<String> parts = new ArrayList<>();
        byShop.forEach((shop, names) -> parts.add(shop + ": " + String.join(", ", names)));
        return String.join(" · ", parts) + (added.size() > NAMES_MAX ? " 외 " + (added.size() - NAMES_MAX) + "개" : "");
    }

    /** 이 종류에서 처음 보는 물건만 (종류가 통째로 처음이면 채우기만 하고 빈 목록) */
    private List<Item> fresh(String source, List<Item> now) {
        boolean first = db.sql("SELECT NOT EXISTS (SELECT 1 FROM shop_items_seen WHERE source = ?)").param(source).query(Boolean.class).single();
        List<Item> added = new ArrayList<>();
        for (Item item : now) {
            boolean inserted = db.sql("INSERT INTO shop_items_seen (source, code) VALUES (?, ?) ON CONFLICT DO NOTHING RETURNING code")
                    .params(source, item.code()).query(String.class).optional().isPresent();
            if (inserted && !first) added.add(item);
        }
        return added;
    }
}
