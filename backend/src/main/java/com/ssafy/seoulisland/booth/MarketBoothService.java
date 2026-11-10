package com.ssafy.seoulisland.booth;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.economy.DailyActiveIncomeSoftCap;
import com.ssafy.seoulisland.farm.CropCatalog;
import com.ssafy.seoulisland.farm.DailyCropSaleCap;
import com.ssafy.seoulisland.farm.FarmInventory;
import com.ssafy.seoulisland.fishing.DailyFishSaleCap;
import com.ssafy.seoulisland.fishing.FishPricing;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;

/**
 * 농부의마켓 부스 사기 · 팔기 (shared/marketBooths.json).
 *
 * <p>팔기: 부스가 사들이는 품목만 (청과 = 딸기 · 황금딸기, 채소 = 상추 · 토마토, 건어물 = 바다 생선).
 * 값은 서버가 정한다 — 작물은 crops.json 판매가(텃밭 상점과 같음), 생선은 노량진과 같은 판매가({@link FishPricing#salePrice}).
 * 사기: 꽃 부스의 꽃다발. 요청에는 품목 · 수량(생선은 내 생선 id)만 받고 가격 · 소유자는 받지 않는다.
 *
 * <p>생선은 노량진과 같은 하루 판매 한도({@link DailyFishSaleCap})를 나눠 쓴다. 한도가 차면 작물만 팔리고 생선은 가방에 남는다.
 *
 * <p>사고팔기는 광장 안에 서 있을 때만 ({@link Island#atGyeongdongMarket}). players 행을 잠그고
 * {@link BusinessOperations} 로 같은 요청이 두 번 처리되지 않게 한다. 냥 · 아이템 변경은 모두 원장에 남는다.
 */
@Service
public class MarketBoothService {
    static final int MAX_QUANTITY = 99;

    private final JdbcClient db;
    private final BusinessOperations operations;
    private final Island island;
    private final MarketBoothCatalog booths;
    private final CropCatalog crops;
    private final FarmInventory inventory;
    private final DailyFishSaleCap fishCap;
    private final DailyCropSaleCap cropCap;
    private final DailyActiveIncomeSoftCap softCap;

    public MarketBoothService(JdbcClient db, BusinessOperations operations, Island island, MarketBoothCatalog booths,
                              CropCatalog crops, FarmInventory inventory, DailyFishSaleCap fishCap, DailyCropSaleCap cropCap,
                              DailyActiveIncomeSoftCap softCap) {
        this.db = db; this.operations = operations; this.island = island; this.booths = booths; this.crops = crops; this.inventory = inventory;
        this.fishCap = fishCap; this.cropCap = cropCap; this.softCap = softCap;
    }

    public record CropLine(String itemCode, int quantity) {}
    /** crops: 팔 작물과 수량 · fishIds: 팔 내 생선 · all: 이 부스가 사는 것 전부 */
    public record SellRequest(List<CropLine> crops, List<UUID> fishIds, Boolean all) {
        boolean everything() { return Boolean.TRUE.equals(all); }
    }
    public record BuyRequest(String itemCode, int quantity) {}

    private record Fish(UUID id, String code, String name, int lengthCm, long price) {}

    /** 부스 화면: 내가 팔 수 있는 것(이 부스가 사는 품목만) · 살 수 있는 것 · 지금 잔액 */
    @Transactional(readOnly = true)
    public Map<String, Object> view(PlayerPrincipal me, String boothId) {
        var booth = booths.booth(boothId);
        UUID p = player(me, false);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("booth", Map.of("id", booth.id(), "name", booth.name(), "buys", booth.buysAnything(), "sells", !booth.sells().isEmpty()));
        List<Map<String, Object>> cropRows = new ArrayList<>();
        Map<String, Integer> held = quantities(p, booth.buysCrops());
        for (String code : booth.buysCrops()) {
            int n = held.getOrDefault(code, 0);
            if (n > 0) cropRows.add(Map.of("itemCode", code, "name", crops.itemDefinition(code).name(), "unitPrice", crops.sellPrice(code), "quantity", n));
        }
        out.put("crops", cropRows);
        out.put("fish", booth.buysFish() ? ownedFish(p, null, false).stream().map(f -> Map.<String, Object>of(
                "id", f.id(), "speciesCode", f.code(), "name", f.name(), "lengthCm", f.lengthCm(), "salePrice", f.price())).toList() : List.of());
        if (booth.buysFish()) {
            Instant now = Instant.now();
            out.put("fishSale", fishCap.view(fishCap.soldToday(p, now), now));
        }
        var bouquet = booths.bouquet();
        out.put("goods", booth.sells().stream().map(code -> Map.<String, Object>of(
                "itemCode", code, "name", bouquet.name(), "price", bouquet.price(), "owned", quantities(p, List.of(code)).getOrDefault(code, 0))).toList());
        out.put("coinBalance", db.sql("SELECT coin_balance FROM players WHERE id=?").param(p).query(Long.class).single());
        return out;
    }

    /** 팔기 → { soldCount, total, coinBalance, thanks }. 이 부스가 안 사는 품목이 섞이면 400 BOOTH_DOES_NOT_BUY */
    @Transactional
    public BusinessOperations.Result sell(PlayerPrincipal me, String boothId, SellRequest req, String key) {
        var booth = booths.booth(boothId);
        if (!booth.buysAnything()) throw new ApiProblem(400, "BOOTH_DOES_NOT_BUY", booth.name() + " 부스는 물건을 사들이지 않아요.");
        atMarket(me);
        UUID p = player(me, true);
        String fingerprint = fingerprint(boothId, req);
        return operations.execute(p, "MARKET_BOOTH_SELL", key, fingerprint, 200, op -> {
            Map<String, Integer> lines = new TreeMap<>();
            List<UUID> fishIds = new ArrayList<>();
            if (req != null && req.everything()) {
                quantities(p, booth.buysCrops()).forEach((code, n) -> { if (n > 0) lines.put(code, n); });
                if (booth.buysFish()) ownedFish(p, null, true).forEach(f -> fishIds.add(f.id()));
            } else {
                for (CropLine line : req == null || req.crops() == null ? List.<CropLine>of() : req.crops()) {
                    if (line == null || !booth.buysCrops().contains(line.itemCode()))
                        throw new ApiProblem(400, "BOOTH_DOES_NOT_BUY", booth.name() + " 부스에서는 팔 수 없는 물건이에요.");
                    if (line.quantity() < 1 || line.quantity() > MAX_QUANTITY)
                        throw new ApiProblem(400, "INVALID_QUANTITY", "수량은 1~" + MAX_QUANTITY + "개예요.");
                    lines.merge(line.itemCode(), line.quantity(), Integer::sum);
                }
                if (req != null && req.fishIds() != null && !req.fishIds().isEmpty()) {
                    if (!booth.buysFish()) throw new ApiProblem(400, "BOOTH_DOES_NOT_BUY", booth.name() + " 부스에서는 생선을 사지 않아요.");
                    fishIds.addAll(req.fishIds().stream().distinct().toList());
                }
            }
            if (lines.isEmpty() && fishIds.isEmpty()) throw new ApiProblem(409, "NOTHING_TO_SELL", "팔 물건이 없어요.");

            long total = 0;
            int count = 0;
            for (var e : lines.entrySet()) {
                inventory.consume(p, e.getKey(), e.getValue(), "MARKET_BOOTH_SELL", op, op);
                total = Math.addExact(total, Math.multiplyExact(crops.sellPrice(e.getKey()), e.getValue()));
                count += e.getValue();
            }
            long cropTotal = com.ssafy.seoulisland.economy.DevelopmentIncomeBonus.apply(db, p,
                    com.ssafy.seoulisland.economy.CoinReasonType.FARM_CROP_SELL, total);
            total = cropTotal;
            Instant now = Instant.now();
            // 13번 10장 #4: 작물은 텃밭 상점과 같은 하루 한도(기본 꺼짐) → 하루 전체 활동 수입 소프트캡 (잠금 안 원장 합계)
            long paid = cropTotal > 0 ? softCap.apply(p, cropCap.apply(p, cropTotal, now), now) : 0;
            if (cropTotal > 0) inventory.credit(p, cropTotal, paid, "FARM_CROP_SELL", op, op);
            long fishTotal = 0;
            long fishPaid = 0;
            int fishKept = 0;
            long fishSold = fishIds.isEmpty() ? 0 : fishCap.soldToday(p, now);
            if (!fishIds.isEmpty()) {
                int incomeBonus = com.ssafy.seoulisland.economy.DevelopmentIncomeBonus.percent(db, p);
                List<Fish> held = ownedFish(p, fishIds, true);
                if (held.size() != fishIds.size()) throw new ApiProblem(409, "FISH_NOT_OWNED", "팔 수 없는 생선이 있어요. 다시 확인해 주세요.");
                List<Fish> fish = fishCap.take(held, f -> com.ssafy.seoulisland.economy.DevelopmentIncomeBonus.amount(f.price(), incomeBonus), fishSold);
                fishKept = held.size() - fish.size();
                if (fish.isEmpty() && cropTotal == 0) throw fishCap.limitReached(fishSold, now);
                for (Fish f : fish) {
                    long fishPrice = com.ssafy.seoulisland.economy.DevelopmentIncomeBonus.amount(f.price(), incomeBonus);
                    int changed = db.sql("UPDATE sea_fish_catches SET status='SOLD',sold_at=now(),sold_price=? WHERE id=? AND player_id=? AND status='OWNED'")
                            .params(fishPrice, f.id(), p).update();
                    if (changed != 1) throw new ApiProblem(409, "FISH_NOT_OWNED", "팔 수 없는 생선이 있어요. 다시 확인해 주세요.");
                    fishTotal = Math.addExact(fishTotal, fishPrice);
                }
                fishPaid = softCap.apply(p, fishTotal, now);
                if (fishTotal > 0) inventory.credit(p, fishTotal, fishPaid, "FISH_SALE", op, op);
                paid = Math.addExact(paid, fishPaid);
                count += fish.size();
                total = Math.addExact(total, fishTotal);
            }
            long balance = db.sql("SELECT coin_balance FROM players WHERE id=?").param(p).query(Long.class).single();
            Map<String, Object> out = new LinkedHashMap<>(Map.of("soldCount", count, "total", total, "paidCoins", paid, "coinBalance", balance,
                    "thanks", booth.thanks()));
            if (!fishIds.isEmpty()) {
                out.put("fishKept", fishKept);
                out.put("fishSale", fishCap.view(fishSold + fishPaid, now));
            }
            return out;
        });
    }

    /** 사기 (꽃 부스 꽃다발) → { itemCode, quantity(가진 수), price, coinBalance, thanks }. 냥이 모자라면 422 INSUFFICIENT_COIN */
    @Transactional
    public BusinessOperations.Result buy(PlayerPrincipal me, String boothId, BuyRequest req, String key) {
        var booth = booths.booth(boothId);
        String code = req == null ? null : req.itemCode();
        if (code == null || !booth.sells().contains(code)) throw new ApiProblem(400, "BOOTH_DOES_NOT_SELL", booth.name() + " 부스에서는 팔지 않는 물건이에요.");
        int quantity = req.quantity();
        if (quantity < 1 || quantity > MAX_QUANTITY) throw new ApiProblem(400, "INVALID_QUANTITY", "수량은 1~" + MAX_QUANTITY + "개예요.");
        atMarket(me);
        UUID p = player(me, true);
        return operations.execute(p, "MARKET_BOOTH_BUY", key, "buy:v1:" + boothId + ":" + code + ":" + quantity, 200, op -> {
            long price = Math.multiplyExact(booths.bouquet().price(), quantity);
            long balance = inventory.debit(p, price, "SHOP_PURCHASE", op, op);
            int held = inventory.grant(p, code, quantity, "MARKET_BOOTH_BUY", op, op);
            return Map.of("itemCode", code, "quantity", held, "price", price, "coinBalance", balance, "thanks", booth.thanks());
        });
    }

    // --- 내부 -----------------------------------------------------------------

    private void atMarket(PlayerPrincipal me) {
        if (!island.atGyeongdongMarket(me.accountId()))
            throw new ApiProblem(403, "NOT_AT_MARKET", "농부의마켓 광장 부스 앞에서 사고팔아 주세요.");
    }

    private UUID player(PlayerPrincipal me, boolean lock) {
        return db.sql("SELECT id FROM players WHERE id=? AND account_id=?" + (lock ? " FOR UPDATE" : ""))
                .params(me.playerId(), me.accountId()).query(UUID.class).optional()
                .orElseThrow(() -> new ApiProblem(401, "AUTH_REQUIRED", "플레이어를 찾을 수 없습니다."));
    }

    private Map<String, Integer> quantities(UUID p, List<String> codes) {
        Map<String, Integer> out = new LinkedHashMap<>();
        if (codes.isEmpty()) return out;
        db.sql("""
            SELECT d.code, s.quantity - s.reserved_quantity FROM inventory_stacks s JOIN item_definitions d ON d.id = s.item_definition_id
            WHERE s.player_id = :p AND d.code IN (:codes)
            """).param("p", p).param("codes", codes)
            .query((rs, i) -> Map.entry(rs.getString(1), rs.getInt(2))).list()
            .forEach(e -> out.put(e.getKey(), e.getValue()));
        return out;
    }

    /** 내가 가진(OWNED) 생선. only 가 있으면 그 id 만 · 값 비싼 것부터 */
    private List<Fish> ownedFish(UUID p, List<UUID> only, boolean lock) {
        if (only != null && only.isEmpty()) return List.of();
        String filter = only == null ? "" : " AND f.id IN (:ids)";
        var q = db.sql("""
            SELECT f.id, f.species_code, s.name, f.length_cm, f.sale_price, s.base_price, s.cm_divisor
            FROM sea_fish_catches f JOIN fish_species s ON s.code = f.species_code
            WHERE f.player_id = :p AND f.status = 'OWNED'""" + filter + (lock ? " FOR UPDATE OF f" : "")).param("p", p);
        if (only != null) q = q.param("ids", only);
        List<Fish> list = new ArrayList<>(q.query((rs, i) -> new Fish(rs.getObject("id", UUID.class), rs.getString("species_code"), rs.getString("name"),
                rs.getInt("length_cm"), FishPricing.salePrice(rs.getObject("sale_price", Long.class), rs.getLong("base_price"),
                        rs.getInt("length_cm"), rs.getObject("cm_divisor", BigDecimal.class)))).list());
        list.sort((a, b) -> Long.compare(b.price(), a.price()));
        return list;
    }

    private static String fingerprint(String boothId, SellRequest req) {
        if (req == null) return "sell:v1:" + boothId + ":none";
        if (req.everything()) return "sell:v1:" + boothId + ":all";
        StringBuilder s = new StringBuilder("sell:v1:").append(boothId);
        if (req.crops() != null) req.crops().stream().filter(java.util.Objects::nonNull)
                .sorted((a, b) -> String.valueOf(a.itemCode()).compareTo(String.valueOf(b.itemCode())))
                .forEach(c -> s.append(':').append(c.itemCode()).append('=').append(c.quantity()));
        if (req.fishIds() != null) req.fishIds().stream().map(String::valueOf).sorted().forEach(id -> s.append(":f=").append(id));
        return s.toString();
    }
}
