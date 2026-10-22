package com.ssafy.seoulisland.farm;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.random.RandomGenerator;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.farm.CropCatalog.Crop;
import com.ssafy.seoulisland.farm.FarmGrowth.Plot;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;
import com.ssafy.seoulisland.property.PropertyClock;

/**
 * 텃밭: 내 농지 보기 · 심기 · 물주기 · 수확 · 넓히기 · 씨앗 사기 · 작물 팔기 (docs/designs/farming-mvp.md).
 *
 * <p>농지는 경제 등급 FARM 인 내 부동산(살아 있는 자산, 끝나지 않은 소유)이다. 텃밭 행(farm_instances · farm_plots)은
 * 처음 바꿀 때 만들고, 그 전에는 빈 칸 basePlots 개로 보여 준다. 부동산 구매 · 판매 코드는 건드리지 않는다.
 * 판매 · 압류로 끝난 자산의 텃밭 행은 지우지 않고 조회에서 빠진다.
 *
 * <p>잠금 순서: players(BusinessOperations) → farm_instances → farm_plots → inventory_stacks.
 * 시각은 PropertyClock(DB CURRENT_TIMESTAMP) — 한 트랜잭션 안에서 같은 시각이다.
 */
@Service
public class FarmService {
    static final int MAX_QUANTITY = 99;

    private final JdbcClient db;
    private final BusinessOperations operations;
    private final CropCatalog catalog;
    private final FarmInventory inventory;
    private final PropertyClock clock;
    private final RandomGenerator random;
    private final ApplicationEventPublisher events;
    private final double timeScale;

    public FarmService(JdbcClient db, BusinessOperations operations, CropCatalog catalog, FarmInventory inventory, PropertyClock clock,
                       RandomGenerator farmRandom, ApplicationEventPublisher events, @Value("${app.farm.time-scale:1}") double timeScale) {
        FarmGrowth.duration(1, timeScale); // 0 · 음수 · NaN 이면 서버가 뜨지 않는다
        this.db = db; this.operations = operations; this.catalog = catalog; this.inventory = inventory; this.clock = clock;
        this.random = farmRandom; this.events = events; this.timeScale = timeScale;
    }

    // --- 보기 -----------------------------------------------------------------

    /** 내 농지 전부와 텃밭 아이템 수량. 아무것도 쓰지 않는다. */
    @Transactional(readOnly = true)
    public Map<String, Object> mine(UUID account) {
        UUID p = player(account, false);
        Instant now = clock.now();
        List<Map<String, Object>> farms = new ArrayList<>();
        for (Owned f : owned(p, null)) farms.add(view(f, now));
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("serverTime", now.toString());
        body.put("timeScale", timeScale);
        body.put("farms", farms);
        body.put("inventory", inventory.quantities(p));
        return body;
    }

    // --- 칸 ------------------------------------------------------------------

    @Transactional
    public BusinessOperations.Result plant(UUID account, UUID farmId, int slot, String cropCode, String key) {
        UUID p = player(account, true);
        return operations.execute(p, "FARM_PLANT", key, "plant:" + farmId + ":" + slot + ":" + cropCode, 200, op -> {
            Crop crop = catalog.crop(cropCode);
            Owned farm = lock(p, farmId);
            Instant now = clock.now();
            Plot next = FarmGrowth.plant(plot(farm, slot), crop.code());
            inventory.consume(p, crop.seedItem(), 1, "FARM_PLANT", farmId, op);
            save(farmId, slot, next, now);
            return Map.of("farm", view(farm, now), "inventory", inventory.quantities(p));
        });
    }

    @Transactional
    public BusinessOperations.Result water(UUID account, UUID farmId, int slot, String key) {
        UUID p = player(account, true);
        return operations.execute(p, "FARM_WATER", key, "water:" + farmId + ":" + slot, 200, op -> {
            Owned farm = lock(p, farmId);
            Instant now = clock.now();
            Plot plot = plot(farm, slot);
            Plot next = FarmGrowth.water(plot, stagesOf(plot), timeScale, now);
            save(farmId, slot, next, now);
            return Map.of("farm", view(farm, now));
        });
    }

    @Transactional
    public BusinessOperations.Result harvest(UUID account, UUID farmId, int slot, String key) {
        UUID p = player(account, true);
        return operations.execute(p, "FARM_HARVEST", key, "harvest:" + farmId + ":" + slot, 200, op -> {
            Owned farm = lock(p, farmId);
            Instant now = clock.now();
            Plot plot = plot(farm, slot);
            Crop crop = plot.empty() ? null : catalog.crop(plot.cropCode());
            FarmGrowth.harvest(plot, crop == null ? new int[] {1} : crop.stages(), now); // 덜 자랐으면 409
            boolean rare = crop.rare() != null && random.nextInt(10_000) < crop.rare().chanceBp();
            List<Map<String, Object>> got = new ArrayList<>();
            inventory.grant(p, crop.cropItem(), 1, "FARM_HARVEST", farmId, op);
            got.add(Map.of("itemCode", crop.cropItem(), "quantity", 1));
            if (rare) {
                inventory.grant(p, crop.rare().item(), 1, "FARM_HARVEST", farmId, op);
                got.add(Map.of("itemCode", crop.rare().item(), "quantity", 1));
            }
            clear(farmId, slot);
            events.publishEvent(new FarmHarvested(p, farmId, crop.code(), 1, rare));
            return Map.of("farm", view(farm, now), "harvested", got, "rare", rare, "inventory", inventory.quantities(p));
        });
    }

    // --- 넓히기 ---------------------------------------------------------------

    @Transactional
    public BusinessOperations.Result expand(UUID account, UUID farmId, String key) {
        UUID p = player(account, true);
        return operations.execute(p, "FARM_EXPAND", key, "expand:" + farmId, 200, op -> {
            Owned farm = lock(p, farmId);
            var rules = catalog.rules();
            if (!rules.canExpand(farm.plotCount()))
                throw new ApiProblem(409, "FARM_MAX_PLOTS", "더 넓힐 수 없어요.", Map.of("plotCount", farm.plotCount(), "maxPlots", rules.maxPlots()));
            long price = rules.expandPrice(farm.plotCount());
            long balance = inventory.debit(p, price, "FARM_EXPAND", farmId, op);
            int plots = farm.plotCount() + rules.expandStep();
            db.sql("UPDATE farm_instances SET plot_count=?,row_version=row_version+1,updated_at=now() WHERE owned_asset_id=?").params(plots, farmId).update();
            for (int s = farm.plotCount(); s < plots; s++)
                db.sql("INSERT INTO farm_plots(property_asset_id,slot_index) VALUES(?,?)").params(farmId, s).update();
            Owned grown = new Owned(farm.id(), farm.parcelCode(), farm.name(), plots);
            return Map.of("farm", view(grown, clock.now()), "price", price, "coinBalance", balance);
        });
    }

    // --- 씨앗 · 작물 ----------------------------------------------------------

    @Transactional
    public BusinessOperations.Result buySeeds(UUID account, String cropCode, int quantity, String key) {
        UUID p = player(account, true);
        return operations.execute(p, "FARM_SEED_BUY", key, "seeds:" + cropCode + ":" + quantity, 200, op -> {
            Crop crop = catalog.crop(cropCode);
            quantity(quantity);
            long price = crop.seedPrice() * quantity;
            long balance = inventory.debit(p, price, "FARM_SEED_BUY", op, op);
            int held = inventory.grant(p, crop.seedItem(), quantity, "FARM_SEED_BUY", op, op);
            return Map.of("itemCode", crop.seedItem(), "quantity", held, "price", price, "coinBalance", balance);
        });
    }

    @Transactional
    public BusinessOperations.Result sellCrops(UUID account, String itemCode, int quantity, String key) {
        UUID p = player(account, true);
        return operations.execute(p, "FARM_CROP_SELL", key, "sell:" + itemCode + ":" + quantity, 200, op -> {
            long unit = catalog.sellPrice(itemCode);
            quantity(quantity);
            int left = inventory.consume(p, itemCode, quantity, "FARM_CROP_SELL", op, op);
            long amount = unit * quantity;
            long balance = inventory.credit(p, amount, "FARM_CROP_SELL", op, op);
            return Map.of("itemCode", itemCode, "quantity", left, "amount", amount, "coinBalance", balance);
        });
    }

    // --- 내부 -----------------------------------------------------------------

    /** 내 농지 한 필지. plotCount 는 텃밭 행이 아직 없으면 basePlots. */
    record Owned(UUID id, String parcelCode, String name, int plotCount) {}

    private List<Owned> owned(UUID p, UUID only) {
        return db.sql("""
            SELECT oa.id, pp.parcel_code, pp.name, fi.plot_count
            FROM owned_assets oa
            JOIN property_instances pi ON pi.owned_asset_id = oa.id AND pi.released_at IS NULL
            JOIN property_parcels pp ON pp.id = pi.parcel_id AND pp.property_class = 'FARM'
            LEFT JOIN farm_instances fi ON fi.owned_asset_id = oa.id
            WHERE oa.owner_player_id = :p AND oa.asset_type = 'PROPERTY' AND oa.lifecycle_status = 'ACTIVE'
              AND (CAST(:only AS uuid) IS NULL OR oa.id = :only)
            ORDER BY pp.sort_order, pp.parcel_code
            """).param("p", p).param("only", only)
            .query((rs, i) -> new Owned(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3),
                    rs.getObject(4) == null ? catalog.rules().basePlots() : rs.getInt(4)))
            .list();
    }

    /** 내 농지를 잠근다. 텃밭 행이 없으면 basePlots 칸으로 만든다. 남의 것 · 없는 것은 존재 여부를 알리지 않고 404. */
    private Owned lock(UUID p, UUID farmId) {
        var found = owned(p, farmId);
        if (found.isEmpty()) throw new ApiProblem(404, "FARM_NOT_OWNED", "내 텃밭을 찾을 수 없어요.");
        int base = catalog.rules().basePlots();
        int created = db.sql("INSERT INTO farm_instances(owned_asset_id,plot_count) VALUES(?,?) ON CONFLICT(owned_asset_id) DO NOTHING")
                .params(farmId, base).update();
        if (created == 1)
            for (int s = 0; s < base; s++) db.sql("INSERT INTO farm_plots(property_asset_id,slot_index) VALUES(?,?)").params(farmId, s).update();
        int plots = db.sql("SELECT plot_count FROM farm_instances WHERE owned_asset_id=? FOR UPDATE").param(farmId).query(Integer.class).single();
        Owned f = found.get(0);
        return new Owned(f.id(), f.parcelCode(), f.name(), plots);
    }

    private Plot plot(Owned farm, int slot) {
        if (slot < 0 || slot >= farm.plotCount()) throw new ApiProblem(404, "FARM_PLOT_NOT_FOUND", "그런 칸은 없어요.");
        return db.sql("SELECT crop_code,stage,stage_ready_at FROM farm_plots WHERE property_asset_id=? AND slot_index=? FOR UPDATE")
                .params(farm.id(), slot).query((rs, i) -> toPlot(rs.getString(1), rs.getInt(2), rs.getObject(3, OffsetDateTime.class)))
                .optional().orElseThrow(() -> new ApiProblem(404, "FARM_PLOT_NOT_FOUND", "그런 칸은 없어요."));
    }

    /** 심기 · 물주기: 작물 · 단계 · 타이머를 저장한다. 심은 시각은 빈 칸에 처음 심을 때만 남긴다. */
    private void save(UUID farmId, int slot, Plot next, Instant now) {
        db.sql("""
            UPDATE farm_plots SET crop_code=?,stage=?,stage_ready_at=?,planted_at=COALESCE(planted_at,?),updated_at=now()
            WHERE property_asset_id=? AND slot_index=?
            """).params(next.cropCode(), next.stage(), ts(next.stageReadyAt()), ts(now), farmId, slot).update();
    }

    private void clear(UUID farmId, int slot) {
        db.sql("UPDATE farm_plots SET crop_code=NULL,stage=0,stage_ready_at=NULL,planted_at=NULL,updated_at=now() WHERE property_asset_id=? AND slot_index=?")
                .params(farmId, slot).update();
    }

    private Map<String, Object> view(Owned farm, Instant now) {
        Map<Integer, Plot> stored = new LinkedHashMap<>();
        db.sql("SELECT slot_index,crop_code,stage,stage_ready_at FROM farm_plots WHERE property_asset_id=? ORDER BY slot_index")
                .param(farm.id()).query((rs, i) -> Map.entry(rs.getInt(1), toPlot(rs.getString(2), rs.getInt(3), rs.getObject(4, OffsetDateTime.class))))
                .list().forEach(e -> stored.put(e.getKey(), e.getValue()));
        List<Map<String, Object>> plots = new ArrayList<>();
        for (int s = 0; s < farm.plotCount(); s++) plots.add(plotView(s, stored.getOrDefault(s, Plot.EMPTY), now));
        var rules = catalog.rules();
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("farmId", farm.id());
        m.put("parcelCode", farm.parcelCode());
        m.put("name", farm.name());
        m.put("plotCount", farm.plotCount());
        m.put("maxPlots", rules.maxPlots());
        m.put("expandPrice", rules.canExpand(farm.plotCount()) ? rules.expandPrice(farm.plotCount()) : null);
        m.put("plots", plots);
        return m;
    }

    private Map<String, Object> plotView(int slot, Plot plot, Instant now) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("slot", slot);
        if (!plot.empty() && !known(plot.cropCode())) {
            // crops.json 에서 빠진 작물: 상태만 보여 주고 손대지 못하게 한다
            m.put("cropCode", plot.cropCode()); m.put("stage", plot.stage()); m.put("stages", null);
            m.put("needsWater", false); m.put("harvestable", false); m.put("readyAt", null);
            return m;
        }
        var v = FarmGrowth.view(plot, plot.empty() ? new int[] {1} : catalog.crop(plot.cropCode()).stages(), now);
        m.put("cropCode", v.cropCode());
        m.put("stage", v.stage());
        m.put("stages", plot.empty() ? null : v.stages());
        m.put("needsWater", v.needsWater());
        m.put("harvestable", v.harvestable());
        m.put("readyAt", v.readyAt() == null ? null : v.readyAt().toString());
        return m;
    }

    private int[] stagesOf(Plot plot) {
        return plot.empty() ? new int[] {1} : catalog.crop(plot.cropCode()).stages();
    }

    private boolean known(String cropCode) {
        try { catalog.crop(cropCode); return true; } catch (ApiProblem e) { return false; }
    }

    private static Plot toPlot(String crop, int stage, OffsetDateTime readyAt) {
        return crop == null ? Plot.EMPTY : new Plot(crop, stage, readyAt == null ? null : readyAt.toInstant());
    }

    private static Timestamp ts(Instant t) { return t == null ? null : Timestamp.from(t); }

    private static void quantity(int quantity) {
        if (quantity < 1 || quantity > MAX_QUANTITY)
            throw new ApiProblem(400, "INVALID_QUANTITY", "수량은 1 ~ " + MAX_QUANTITY + "개예요.");
    }

    private UUID player(UUID account, boolean lock) {
        return db.sql("SELECT id FROM players WHERE account_id=?" + (lock ? " FOR UPDATE" : "")).param(account).query(UUID.class).optional()
                .orElseThrow(() -> new ApiProblem(401, "AUTH_REQUIRED", "플레이어를 찾을 수 없습니다."));
    }
}
