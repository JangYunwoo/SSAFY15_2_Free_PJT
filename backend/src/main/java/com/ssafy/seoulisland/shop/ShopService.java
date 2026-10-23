package com.ssafy.seoulisland.shop;

import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.global.error.ApiException;
import com.ssafy.seoulisland.player.JsonText;
import com.ssafy.seoulisland.player.Player;
import com.ssafy.seoulisland.player.PlayerDtos.PlayerResponse;
import com.ssafy.seoulisland.player.PlayerService;
import com.ssafy.seoulisland.property.PlayerPropertyRepository;
import com.ssafy.seoulisland.shop.ItemCatalog.Item;
import com.ssafy.seoulisland.shop.ShopDtos.HouseItem;

/** 편집샵(옷) · 가구점 · 성형외과 · 미용실 · 내 집 */
@Service
@Transactional
public class ShopService {

    /** 내 집 방 크기 (가운데 기준 ±) — 프론트 interior.js 의 HOME_HALF 와 같게 */
    static final double HOME_HALF_X = 4.6;
    static final double HOME_HALF_Z = 3.6;

    private final PlayerService players;
    private final PlayerItemRepository inventory;
    private final ItemCatalog catalog;
    private final JsonText json;
    private final PlayerPropertyRepository properties;

    public ShopService(PlayerService players, PlayerItemRepository inventory, ItemCatalog catalog, JsonText json,
                       PlayerPropertyRepository properties) {
        this.players = players;
        this.inventory = inventory;
        this.catalog = catalog;
        this.json = json;
        this.properties = properties;
    }

    public PlayerResponse buy(Long playerId, String itemId, int count) {
        Item item = catalog.item(itemId);
        if (item.reward()) throw ApiException.badRequest("보상으로만 받는 물건이에요");
        Player player = players.findForUpdate(playerId);
        if (!player.spend((long) item.price() * count)) {
            throw ApiException.badRequest("벨이 모자라요");
        }
        PlayerItem owned = inventory.findByPlayerIdAndItemId(playerId, itemId)
                .orElseGet(() -> inventory.save(new PlayerItem(player, itemId)));
        owned.add(count);
        return players.toResponse(player);
    }

    public PlayerResponse sell(Long playerId, String itemId, int count) {
        Item item = catalog.item(itemId);
        Player player = players.find(playerId);
        PlayerItem owned = inventory.findByPlayerIdAndItemId(playerId, itemId).orElse(null);
        int have = owned == null ? 0 : owned.getCount();
        int inUse = inUse(player, item);
        if (have - inUse < count) {
            throw ApiException.badRequest(inUse > 0
                    ? (item.furnitureKind() ? "집에 놓인 가구는 팔 수 없어요. 먼저 치워 주세요" : "입고 있는 옷은 팔 수 없어요")
                    : "가진 물건이 모자라요");
        }
        owned.remove(count);
        player.earn((long) catalog.sellPrice(item) * count);
        return players.toResponse(player);
    }

    /**
     * 모습 바꾸기
     *  wear  : 옷장/편집샵 — 가진 옷만 입을 수 있음 (무료)
     *  clinic: 성형외과 — 눈·입·눈썹·볼이 바뀌면 face 요금
     *  salon : 미용실 — 머리 모양이 바뀌면 hair 요금, 머리·털 색이 바뀌면 dye 요금
     */
    public PlayerResponse changeLook(Long playerId, Map<String, Object> next, String service) {
        Player player = players.find(playerId);
        Map<String, Object> look = json.read(player.getLookJson());
        int cost = 0;
        switch (service) {
            case "wear" -> {
                for (String slot : ItemCatalog.WEAR_SLOTS) {
                    if (!next.containsKey(slot)) {
                        continue;
                    }
                    String id = String.valueOf(next.get(slot));
                    if (!canWear(player, slot, id)) {
                        throw ApiException.badRequest("가지고 있지 않은 옷이에요");
                    }
                    look.put(slot, id);
                }
            }
            case "clinic" -> {
                boolean changed = false;
                for (String part : catalog.faceParts()) {
                    if (!next.containsKey(part)) {
                        continue;
                    }
                    String id = String.valueOf(next.get(part));
                    if (!catalog.validFace(part, id)) {
                        throw ApiException.badRequest("없는 얼굴 모양이에요");
                    }
                    changed |= !Objects.equals(look.get(part), id);
                    look.put(part, id);
                }
                cost = changed ? catalog.servicePrice("face") : 0;
            }
            case "salon" -> {
                boolean human = "human".equals(look.get("type"));
                if (human && next.containsKey("hairStyle")) {
                    String id = String.valueOf(next.get("hairStyle"));
                    if (!catalog.validHairStyle(id)) {
                        throw ApiException.badRequest("없는 머리 모양이에요");
                    }
                    if (!Objects.equals(look.getOrDefault("hairStyle", "short"), id)) {
                        cost += catalog.servicePrice("hair");
                    }
                    look.put("hairStyle", id);
                }
                String colorKey = human ? "hair" : "fur";
                if (next.get(colorKey) instanceof String color && color.matches("#[0-9a-fA-F]{6}")) {
                    if (!color.equalsIgnoreCase(String.valueOf(look.get(colorKey)))) {
                        cost += catalog.servicePrice("dye");
                    }
                    look.put(colorKey, color);
                }
            }
            default -> throw ApiException.badRequest("없는 가게예요: " + service);
        }
        if (cost > 0 && !player.spend(cost)) {
            throw ApiException.badRequest("벨이 모자라요");
        }
        player.setLookJson(json.write(look));
        return players.toResponse(player);
    }

    /** 내 집 가구 배치 저장: 가진 개수만큼만, 방 안에만 */
    public PlayerResponse saveHouse(Long playerId, List<HouseItem> items) {
        Player player = players.find(playerId);
        Map<String, Integer> placed = new HashMap<>();
        for (HouseItem h : items) {
            Item item = catalog.item(h.itemId());
            if (!item.furnitureKind()) {
                throw ApiException.badRequest("가구만 놓을 수 있어요");
            }
            if (Math.abs(h.x()) > HOME_HALF_X || Math.abs(h.z()) > HOME_HALF_Z) {
                throw ApiException.badRequest("방 밖에는 놓을 수 없어요");
            }
            placed.merge(h.itemId(), 1, Integer::sum);
        }
        for (Map.Entry<String, Integer> e : placed.entrySet()) {
            int have = inventory.findByPlayerIdAndItemId(playerId, e.getKey()).map(PlayerItem::getCount).orElse(0);
            if (e.getValue() > have) {
                throw ApiException.badRequest("가진 가구보다 많이 놓을 수 없어요");
            }
        }
        List<Map<String, Object>> layout = items.stream().map(h -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("itemId", h.itemId());
            m.put("x", Math.round(h.x() * 100) / 100.0);
            m.put("z", Math.round(h.z() * 100) / 100.0);
            m.put("rot", Math.floorMod(h.rot(), 4));
            return m;
        }).toList();
        player.setHouseJson(json.writeList(layout));
        return players.toResponse(player);
    }

    private boolean canWear(Player player, String slot, String id) {
        if (catalog.isFree(id)) {
            return "none".equals(id) ? !slot.equals("top") && !slot.equals("bottom") : slotOfFree(id).equals(slot);
        }
        Item item = catalog.item(id);
        return item.kind().equals(slot)
                && inventory.findByPlayerIdAndItemId(player.getId(), id).map(PlayerItem::getCount).orElse(0) > 0;
    }

    private String slotOfFree(String id) {
        return switch (id) {
            case "tee" -> "top";
            case "pants" -> "bottom";
            case "straw" -> "hat";
            default -> "";
        };
    }

    /** 입고 있는 옷 / 집에 놓인 가구 개수 */
    private int inUse(Player player, Item item) {
        if (item.furnitureKind()) {
            int used = (int) json.readList(player.getHouseJson()).stream()
                    .filter(m -> item.id().equals(m.get("itemId"))).count();
            for (var property : properties.findByPlayerId(player.getId())) {
                used += (int) json.readList(property.getLayoutJson()).stream()
                        .filter(m -> item.id().equals(m.get("itemId"))).count();
            }
            return used;
        }
        Map<String, Object> look = json.read(player.getLookJson());
        return item.id().equals(look.get(item.kind())) ? 1 : 0;
    }
}
