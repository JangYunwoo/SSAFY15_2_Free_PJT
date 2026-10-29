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

import com.ssafy.seoulisland.mvp.CustomizationCatalog;
import com.ssafy.seoulisland.shop.ItemCatalog;

/**
 * 🛍️ 상점 새 물건 공지. 상점 물건은 배포로 늘어난다 (shared/items.json · 옷가게 shared/customization.json · vehicle_models 마이그레이션) →
 * 서버가 켜질 때 {@code shop_items_seen} 에 없는 물건을 모아 공지 하나로 올린다.
 *
 * <p>종류마다 처음 켤 때(아직 하나도 없을 때)는 지금 있는 물건을 조용히 채우기만 한다. 서버가 여럿 같이 켜져도
 * 물건마다 INSERT 를 먼저 한 쪽만 RETURNING 으로 받으니 공지는 한 번만 나간다.
 */
@Component
class NewShopItemsNotice {

    private static final Logger log = LoggerFactory.getLogger(NewShopItemsNotice.class);
    /** 공지 본문에 이름을 적을 물건 수 (나머지는 "외 N개") */
    static final int NAMES_MAX = 6;

    record Item(String source, String code, String name) {}

    private final JdbcClient db;
    private final ItemCatalog catalog;
    private final CustomizationCatalog outfits;
    private final GameNoticeService notices;
    private final TransactionTemplate tx;

    NewShopItemsNotice(JdbcClient db, ItemCatalog catalog, CustomizationCatalog outfits, GameNoticeService notices, PlatformTransactionManager txManager) {
        this.db = db; this.catalog = catalog; this.outfits = outfits; this.notices = notices; this.tx = new TransactionTemplate(txManager);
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
        added.addAll(fresh("item", catalog.all().stream().filter(i -> !i.reward()).map(i -> new Item("item", i.id(), i.name())).toList()));
        // 옷가게 · 미용실 · 성형외과 · 가구 (customization.json): 돈 주고 사는 것만 (보상 · 기본 무료는 빼고)
        added.addAll(fresh("outfit", outfits.all().stream().filter(i -> i.path("price").asLong(0) > 0 && !i.path("reward").asBoolean(false))
                .map(i -> new Item("outfit", i.path("id").asText(), i.path("name").asText())).toList()));
        added.addAll(fresh("vehicle", db.sql("SELECT model_code, display_name FROM vehicle_models WHERE status = 'ACTIVE' AND NOT starter ORDER BY sort_order")
                .query((rs, i) -> new Item("vehicle", rs.getString(1), rs.getString(2))).list()));
        if (added.isEmpty()) return added;

        List<String> names = added.stream().map(Item::name).toList();
        String body = String.join(", ", names.subList(0, Math.min(NAMES_MAX, names.size())))
                + (names.size() > NAMES_MAX ? " 외 " + (names.size() - NAMES_MAX) + "개" : "")
                + " · 상점에서 만나 보세요!";
        List<Map<String, Object>> items = added.stream().map(i -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("source", i.source());
            m.put("code", i.code());
            m.put("name", i.name());
            return m;
        }).toList();
        notices.post(GameNoticeService.Kind.NEW_ITEM, "상점에 새 물건이 들어왔어요", body, Map.of("items", items), null);
        return added;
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
