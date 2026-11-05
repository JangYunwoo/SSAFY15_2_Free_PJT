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

import com.ssafy.seoulisland.economy.DailyActiveIncomeSoftCap;
import com.ssafy.seoulisland.farm.CropCatalog.Crop;
import com.ssafy.seoulisland.farm.FarmGrowth.Plot;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;
import com.ssafy.seoulisland.property.PropertyClock;
import com.ssafy.seoulisland.property.PropertyService;

/**
 * 텃밭: 내 농지 보기 · 심기 · 물주기 · 비료 · 수확 · 넓히기 · 씨앗 · 비료 사기 · 작물 팔기 (docs/designs/farming-mvp.md).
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
    private final PropertyService properties;
    private final double timeScale;
    /** 첫 작물(한 번도 수확 안 한 주민)이 첫 물 뒤 다 자라는 초. 0 이면 끔 (평소처럼 단계마다 물). */
    private final long firstCropSeconds;
    private final DailyCropSaleCap saleCap;
    private final DailyActiveIncomeSoftCap softCap;

    public FarmService(JdbcClient db, BusinessOperations operations, CropCatalog catalog, FarmInventory inventory, PropertyClock clock,
                       RandomGenerator farmRandom, ApplicationEventPublisher events, PropertyService properties,
                       @Value("${app.farm.time-scale:1}") double timeScale,
                       @Value("${app.farm.first-crop-seconds:30}") long firstCropSeconds,
                       DailyCropSaleCap saleCap, DailyActiveIncomeSoftCap softCap) {
        FarmGrowth.duration(1, timeScale); // 0 · 음수 · NaN 이면 서버가 뜨지 않는다
        this.db = db; this.operations = operations; this.catalog = catalog; this.inventory = inventory; this.clock = clock;
        this.random = farmRandom; this.events = events; this.properties = properties; this.timeScale = timeScale;
        this.firstCropSeconds = Math.max(0, firstCropSeconds);
        this.saleCap = saleCap; this.softCap = softCap;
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

    // --- 농장 빌딩 -------------------------------------------------------------

    /**
     * 텃밭 분양받기 (V68 farm_lots, 부동산 창의 [텃밭 분양받기]). 비어 있는 가장 아래 번호를 주고, 다 찼으면 다음 번호 · 새 FARM 필지를 만든다
     * (층당 lotsPerFloor 개 — 넘치면 위층이 생긴다). 결제 · 보유 한도 · 소유권은 부동산 분양 한 건(buyParcel)이 그대로 맡는다.
     * 번호 고르기 · 만들기는 전역 advisory lock 으로 한 줄로 세운다 (같은 번호를 두 사람이 만들지 않게).
     * 잠금 순서: players → advisory(farm_lots) → property_parcels.
     */
    @Transactional
    public BusinessOperations.Result claim(UUID account, String key) {
        UUID p = player(account, true);
        return operations.execute(p, "FARM_CLAIM", key, "claim", 201, op -> {
            db.sql("SELECT pg_advisory_xact_lock(hashtext('farm_lots'))").query((rs, i) -> 1).single();
            long farms = properties.heldFarms(p); // 한 사람당 하나 (빈 칸을 고르기 전에 — 새 층 필지를 만들지 않게)
            if (farms >= PropertyService.MAX_FARMS) throw PropertyService.farmLimit(farms);
            var rules = catalog.rules();
            // 주인이 없는 가장 아래 번호. 그 필지가 판매 중지(V58 섬 매물 · 운영자 중지)면 같은 번호에 새 필지를 끼운다
            var free = db.sql("""
                SELECT fl.lot_no, fl.parcel_id, pp.sale_status FROM farm_lots fl JOIN property_parcels pp ON pp.id = fl.parcel_id
                WHERE NOT EXISTS (SELECT 1 FROM property_instances pi WHERE pi.parcel_id = fl.parcel_id AND pi.released_at IS NULL)
                ORDER BY fl.lot_no LIMIT 1
                """).query((rs, i) -> new Object[] {rs.getInt(1), rs.getObject(2, UUID.class), rs.getString(3)}).optional();
            int lotNo;
            UUID parcelId;
            if (free.isPresent() && "AVAILABLE".equals(free.get()[2])) {
                lotNo = (int) free.get()[0];
                parcelId = (UUID) free.get()[1];
            } else if (free.isPresent()) {
                lotNo = (int) free.get()[0];
                parcelId = newLotParcel(lotNo);
                db.sql("UPDATE farm_lots SET parcel_id=? WHERE lot_no=?").params(parcelId, lotNo).update();
            } else {
                lotNo = db.sql("SELECT COALESCE(max(lot_no),0)+1 FROM farm_lots").query(Integer.class).single();
                parcelId = newLotParcel(lotNo);
                db.sql("INSERT INTO farm_lots(lot_no,parcel_id) VALUES(?,?)").params(lotNo, parcelId).update();
            }
            Map<String, Object> bought = properties.buyParcel(p, parcelId, op);
            Owned farm = owned(p, (UUID) bought.get("propertyId")).get(0);
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("farm", view(farm, clock.now())); // lotNo · floor 포함
            body.put("price", bought.get("price"));
            body.put("coinBalance", bought.get("coinBalance"));
            return body;
        });
    }

    /** 농장 빌딩 한 층: 층 수 · 이 층에서 주인 있는 텃밭(주인 이름 · 칸 상태). 아무것도 쓰지 않는다. */
    @Transactional(readOnly = true)
    public Map<String, Object> floor(UUID account, int floor) {
        UUID p = player(account, false);
        var rules = catalog.rules();
        int floors = floors();
        if (floor < 1 || floor > floors) throw new ApiProblem(404, "FARM_FLOOR_NOT_FOUND", "그런 층은 없어요.", Map.of("floors", floors));
        Instant now = clock.now();
        record Row(Owned farm, UUID owner, String nickname) {}
        List<Map<String, Object>> lots = new ArrayList<>();
        for (Row r : db.sql("""
                SELECT oa.id, pp.parcel_code, pp.name, fi.plot_count, fl.lot_no, oa.owner_player_id, pl.nickname
                FROM farm_lots fl
                JOIN property_parcels pp ON pp.id = fl.parcel_id
                JOIN property_instances pi ON pi.parcel_id = fl.parcel_id AND pi.released_at IS NULL
                JOIN owned_assets oa ON oa.id = pi.owned_asset_id AND oa.lifecycle_status = 'ACTIVE'
                JOIN players pl ON pl.id = oa.owner_player_id
                LEFT JOIN farm_instances fi ON fi.owned_asset_id = oa.id
                WHERE fl.lot_no BETWEEN ? AND ?
                ORDER BY fl.lot_no
                """).params((floor - 1) * rules.lotsPerFloor() + 1, floor * rules.lotsPerFloor())
                .query((rs, i) -> new Row(toOwned(rs), rs.getObject(6, UUID.class), rs.getString(7))).list()) {
            Map<String, Object> lot = new LinkedHashMap<>();
            lot.put("lotNo", r.farm().lotNo());
            lot.put("owner", r.nickname());
            lot.put("mine", p.equals(r.owner()));
            lot.put("farm", view(r.farm(), now));
            lots.add(lot);
        }
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("floor", floor);
        body.put("floors", floors);
        body.put("lotsPerFloor", rules.lotsPerFloor());
        body.put("lotPrice", rules.lotPrice());
        body.put("lots", lots);
        return body;
    }

    /** 텃밭 번호 하나에 쓸 새 FARM 필지 (분양가 farm.lotPrice, 부동산 목록에는 안 나오고 분양받기로만 산다). */
    private UUID newLotParcel(int lotNo) {
        UUID id = UUID.randomUUID();
        String code = "FARMTOWER-%04d".formatted(lotNo);
        int taken = db.sql("SELECT count(*) FROM property_parcels WHERE parcel_code LIKE ?").param(code + "%").query(Integer.class).single();
        db.sql("""
            INSERT INTO property_parcels(id,parcel_code,name,district,property_type,property_class,base_price,sort_order,
                                         development_stage,exterior_style,furniture_allowance)
            VALUES(?,?,?,'농장섬','STUDIO','FARM',?,?,'BUILT','FARM','{}'::jsonb)
            """).params(id, taken == 0 ? code : code + "-" + (taken + 1), lotName(lotNo), catalog.rules().lotPrice(), 20 + lotNo).update();
        return id;
    }

    /** 빌딩 층 수: 가장 큰 텃밭 번호가 있는 층 (텃밭이 하나도 없어도 1층). */
    private int floors() {
        int maxLot = db.sql("SELECT COALESCE(max(lot_no),1) FROM farm_lots").query(Integer.class).single();
        return catalog.rules().floorOf(maxLot);
    }

    private String lotName(int lotNo) {
        var rules = catalog.rules();
        return "농장 빌딩 " + rules.floorOf(lotNo) + "층 " + rules.indexOnFloor(lotNo) + "번 텃밭";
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
            Plot next = quickStart(p, farmId, slot, plot)
                    ? FarmGrowth.quickStart(plot, stagesOf(plot), firstCropSeconds, now)
                    : FarmGrowth.water(plot, stagesOf(plot), timeScale, now);
            save(farmId, slot, next, now);
            return Map.of("farm", view(farm, now));
        });
    }

    /** 비료 1개를 써서 심은 칸을 남은 시간과 상관없이 바로 다 자라게 한다. 빈 칸 · 다 자란 칸이면 409 (비료는 그대로). */
    @Transactional
    public BusinessOperations.Result fertilize(UUID account, UUID farmId, int slot, String key) {
        UUID p = player(account, true);
        return operations.execute(p, "FARM_FERTILIZE", key, "fertilize:" + farmId + ":" + slot, 200, op -> {
            Owned farm = lock(p, farmId);
            Instant now = clock.now();
            Plot plot = plot(farm, slot);
            Plot next = FarmGrowth.fertilize(plot, stagesOf(plot), now);
            inventory.consume(p, catalog.fertilizer().item(), 1, "FARM_FERTILIZE", farmId, op);
            save(farmId, slot, next, now);
            return Map.of("farm", view(farm, now), "inventory", inventory.quantities(p));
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
            Owned grown = new Owned(farm.id(), farm.parcelCode(), farm.name(), plots, farm.lotNo());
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
    public BusinessOperations.Result buyFertilizer(UUID account, int quantity, String key) {
        UUID p = player(account, true);
        return operations.execute(p, "FARM_FERTILIZER_BUY", key, "fertilizer:" + quantity, 200, op -> {
            var fertilizer = catalog.fertilizer();
            quantity(quantity);
            long price = fertilizer.price() * quantity;
            long balance = inventory.debit(p, price, "FARM_FERTILIZER_BUY", op, op);
            int held = inventory.grant(p, fertilizer.item(), quantity, "FARM_FERTILIZER_BUY", op, op);
            return Map.of("itemCode", fertilizer.item(), "quantity", held, "price", price, "coinBalance", balance);
        });
    }

    @Transactional
    public BusinessOperations.Result sellCrops(UUID account, String itemCode, int quantity, String key) {
        UUID p = player(account, true);
        return operations.execute(p, "FARM_CROP_SELL", key, "sell:" + itemCode + ":" + quantity, 200, op -> {
            long unit = catalog.sellPrice(itemCode);
            quantity(quantity);
            int left = inventory.consume(p, itemCode, quantity, "FARM_CROP_SELL", op, op);
            long amount = com.ssafy.seoulisland.economy.DevelopmentIncomeBonus.apply(db, p,
                    com.ssafy.seoulisland.economy.CoinReasonType.FARM_CROP_SELL, unit * quantity);
            // 13번 10장 #4: 작물 하루 한도(FARM_SALE_DAILY_CAP, 기본 꺼짐) → 하루 전체 활동 수입 소프트캡. 잠금 안에서 원장 합계로.
            Instant now = Instant.now();
            long paid = softCap.apply(p, saleCap.apply(p, amount, now), now);
            long balance = inventory.credit(p, amount, paid, "FARM_CROP_SELL", op, op);
            return Map.of("itemCode", itemCode, "quantity", left, "amount", amount, "paidCoins", paid, "coinBalance", balance);
        });
    }

    // --- 내부 -----------------------------------------------------------------

    /** 내 농지 한 필지. plotCount 는 텃밭 행이 아직 없으면 basePlots. lotNo 는 농장 빌딩 번호(빌딩 밖 FARM 필지면 null). */
    record Owned(UUID id, String parcelCode, String name, int plotCount, Integer lotNo) {}

    private List<Owned> owned(UUID p, UUID only) {
        return db.sql("""
            SELECT oa.id, pp.parcel_code, pp.name, fi.plot_count, fl.lot_no
            FROM owned_assets oa
            JOIN property_instances pi ON pi.owned_asset_id = oa.id AND pi.released_at IS NULL
            JOIN property_parcels pp ON pp.id = pi.parcel_id AND pp.property_class = 'FARM'
            LEFT JOIN farm_instances fi ON fi.owned_asset_id = oa.id
            LEFT JOIN farm_lots fl ON fl.parcel_id = pp.id
            WHERE oa.owner_player_id = :p AND oa.asset_type = 'PROPERTY' AND oa.lifecycle_status = 'ACTIVE'
              AND (CAST(:only AS uuid) IS NULL OR oa.id = :only)
            ORDER BY fl.lot_no NULLS LAST, pp.sort_order, pp.parcel_code
            """).param("p", p).param("only", only)
            .query((rs, i) -> toOwned(rs))
            .list();
    }

    /** id · parcel_code · name · plot_count · lot_no 순서의 행. */
    private Owned toOwned(java.sql.ResultSet rs) throws java.sql.SQLException {
        return new Owned(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3),
                rs.getObject(4) == null ? catalog.rules().basePlots() : rs.getInt(4), (Integer) rs.getObject(5));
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
        return new Owned(f.id(), f.parcelCode(), f.name(), plots, f.lotNo());
    }

    private Plot plot(Owned farm, int slot) {
        if (slot < 0 || slot >= farm.plotCount()) throw new ApiProblem(404, "FARM_PLOT_NOT_FOUND", "그런 칸은 없어요.");
        return db.sql("SELECT crop_code,stage,stage_ready_at FROM farm_plots WHERE property_asset_id=? AND slot_index=? FOR UPDATE")
                .params(farm.id(), slot).query((rs, i) -> toPlot(rs.getString(1), rs.getInt(2), rs.getObject(3, OffsetDateTime.class)))
                .optional().orElseThrow(() -> new ApiProblem(404, "FARM_PLOT_NOT_FOUND", "그런 칸은 없어요."));
    }

    /** 심기 · 물주기 · 비료: 작물 · 단계 · 다 자라는 시각을 저장한다. 심은 시각은 빈 칸에 처음 심을 때만 남긴다. */
    private void save(UUID farmId, int slot, Plot next, Instant now) {
        db.sql("""
            UPDATE farm_plots SET crop_code=?,stage=?,stage_ready_at=?,planted_at=COALESCE(planted_at,?),updated_at=now()
            WHERE property_asset_id=? AND slot_index=?
            """).params(next.cropCode(), next.stage(), ts(next.stageReadyAt()), ts(now), farmId, slot).update();
    }

    /**
     * 첫 작물 빨리 키우기 대상인가: 심고 아직 물을 안 준 칸 · 이 주민이 한 번도 수확한 적 없음 ·
     * 내 다른 칸 중 물을 줘서 자라는 칸이 없음 (빨리 자라는 칸은 첫 수확 전까지 하나만).
     */
    private boolean quickStart(UUID p, UUID farmId, int slot, Plot plot) {
        if (firstCropSeconds <= 0 || plot.empty() || plot.stage() != 0 || plot.stageReadyAt() != null) return false;
        return db.sql("""
            SELECT NOT EXISTS (SELECT 1 FROM item_transactions WHERE player_id=:p AND reason_type='FARM_HARVEST' AND quantity_delta>0)
               AND NOT EXISTS (SELECT 1 FROM farm_plots fp JOIN owned_assets oa ON oa.id=fp.property_asset_id
                               WHERE oa.owner_player_id=:p AND fp.crop_code IS NOT NULL AND (fp.stage>0 OR fp.stage_ready_at IS NOT NULL)
                                 AND NOT (fp.property_asset_id=:farm AND fp.slot_index=:slot))
            """).param("p", p).param("farm", farmId).param("slot", slot).query(Boolean.class).single();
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
        m.put("lotNo", farm.lotNo());
        m.put("floor", farm.lotNo() == null ? null : rules.floorOf(farm.lotNo()));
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
            m.put("needsWater", false); m.put("harvestable", false); m.put("readyAt", null); m.put("harvestAt", null);
            return m;
        }
        var v = FarmGrowth.view(plot, plot.empty() ? new int[] {1} : catalog.crop(plot.cropCode()).stages(), timeScale, now);
        m.put("cropCode", v.cropCode());
        m.put("stage", v.stage());
        m.put("stages", plot.empty() ? null : v.stages());
        m.put("needsWater", v.needsWater());
        m.put("harvestable", v.harvestable());
        m.put("readyAt", v.readyAt() == null ? null : v.readyAt().toString());
        m.put("harvestAt", v.harvestAt() == null ? null : v.harvestAt().toString());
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
