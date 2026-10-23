package com.ssafy.seoulisland.property;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;
import com.ssafy.seoulisland.vehicle.VehicleCapacityPolicy;

import tools.jackson.databind.json.JsonMapper;

/**
 * 부동산 경제: 매물·내 부동산 조회, 분당 순수익 수령, 시스템 매입 판매, 차량 주차 (docs/designs/property-economy-mvp.md).
 *
 * <p>잠금 순서 (경로마다 고정):
 * <ul>
 *   <li>수익 수령: players → 부동산 owned_assets · property_instances</li>
 *   <li>판매: players → 부동산 → 그 집이 담보인 ACTIVE loans (id 순)</li>
 *   <li>주차: players → 출발·도착 부동산 (UUID 순) → 차량</li>
 *   <li>중지·재개(운영): players → 부동산</li>
 * </ul>
 * 같은 플레이어의 부동산·차량을 바꾸는 모든 쓰기(구매·판매·수익·주차·차량 시장·압류)는 그 플레이어의 players 행을
 * 먼저 잡으므로, 판매와 주차·수익 수령의 경쟁도 여기서 줄을 선다.
 *
 * <p>시간은 {@link PropertyClock} 으로 한 작업에서 한 번 읽는다. 기기 시간은 쓰지 않는다.
 * 목록·내 부동산 응답은 부동산 수와 상관없이 고정된 몇 개의 쿼리로 만든다 (N+1 없음).
 */
@Service
public class PropertyEconomyService {
    private final JdbcClient db;
    private final BusinessOperations operations;
    private final PropertyService properties;
    private final VehicleCapacityPolicy capacity;
    private final PropertyClock clock;
    private final JsonMapper json;

    public PropertyEconomyService(JdbcClient db, BusinessOperations operations, PropertyService properties,
            VehicleCapacityPolicy capacity, PropertyClock clock, JsonMapper json) {
        this.db = db; this.operations = operations; this.properties = properties;
        this.capacity = capacity; this.clock = clock; this.json = json;
    }

    // --- 조회 ----------------------------------------------------------------

    private static final String PARCEL_SELECT = """
        SELECT pp.id, pp.parcel_code, pp.name, pp.district, pp.property_type, pp.property_class, pp.base_price, pp.sale_status, pp.development_stage, pp.exterior_style, pp.building_code, pp.unit_label, pp.description, pp.area_m2, pp.soil_type, pp.water_supply,
               pp.furniture_allowance::text AS allowance, pp.starter_layout::text AS starter, c.display_name, c.garage_slots, COALESCE(pp.income_per_minute,c.income_per_minute) AS income_per_minute, COALESCE(pp.maintenance_per_minute,c.maintenance_per_minute) AS maintenance_per_minute,
               c.sell_rate_bp, c.sell_fee_bp, c.offline_cap_minutes, oa.owner_player_id AS owner, owner_player.nickname AS owner_name
        FROM property_parcels pp
        JOIN property_class_configs c ON c.property_class = pp.property_class
        LEFT JOIN property_instances pi ON pi.parcel_id = pp.id AND pi.released_at IS NULL
        LEFT JOIN owned_assets oa ON oa.id = pi.owned_asset_id
        LEFT JOIN players owner_player ON owner_player.id = oa.owner_player_id
        """;

    /** 매물 목록. 필지·등급·보유자를 한 쿼리로, 내 잔액·보유 수를 한 쿼리로 읽는다. */
    @Transactional(readOnly = true)
    public Map<String, Object> parcels(UUID account) {
        UUID p = player(account, false);
        Buyer buyer = buyer(p);
        // 농장 빌딩 텃밭(FARMTOWER-*)은 한 칸씩 팔지 않고 [텃밭 분양받기](FarmService.claim)로만 준다
        var items = db.sql(PARCEL_SELECT + " WHERE pp.sale_status <> 'DISABLED' AND pp.property_class NOT IN ('SHOP','FARMLAND') AND pp.parcel_code NOT LIKE 'FARMISLAND-F%' AND pp.parcel_code NOT LIKE 'FARMTOWER-%' ORDER BY pp.sort_order, pp.parcel_code")
                .query((rs, i) -> parcelView(rs, p, buyer)).list();
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("maxProperties", PropertyService.MAX_HELD);
        body.put("heldProperties", buyer.held);
        body.put("items", items);
        return body;
    }

    /** 매물 상세. 구매 확인 직전에 서버 가격·조건을 다시 받는다. */
    @Transactional(readOnly = true)
    public Map<String, Object> parcel(UUID account, UUID parcelId) {
        UUID p = player(account, false);
        Buyer buyer = buyer(p);
        return db.sql(PARCEL_SELECT + " WHERE pp.id = ? AND pp.property_class NOT IN ('SHOP','FARMLAND') AND pp.parcel_code NOT LIKE 'FARMISLAND-F%'").param(parcelId).query((rs, i) -> parcelView(rs, p, buyer)).optional()
                .orElseThrow(() -> new ApiProblem(404, "PARCEL_NOT_FOUND", "없는 집입니다."));
    }

    private record Buyer(long held, long coins) {}

    /** Actual quote changes, including the starting quote. No backfilled market fluctuations. */
    @Transactional(readOnly = true, isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public Map<String, Object> market(UUID account, UUID parcelId) {
        var parcel = parcel(account, parcelId);
        var history = db.sql("""
            SELECT price, recorded_at FROM (
                SELECT id, price, recorded_at FROM property_price_history WHERE parcel_id = ?
                ORDER BY recorded_at DESC, id DESC LIMIT 120
            ) recent ORDER BY recorded_at, id
            """).param(parcelId).query((rs, i) -> Map.<String, Object>of(
                "price", rs.getLong("price"), "recordedAt", rs.getTimestamp("recorded_at").toInstant())).list();
        return Map.of("parcelId", parcelId, "currentPrice", parcel.get("price"),
                "pricingModel", "SYSTEM_QUOTE", "asOf", clock.now(), "history", history,
                "ownerName", parcel.get("ownerName"));
    }

    private Buyer buyer(UUID p) {
        return db.sql("""
            SELECT (SELECT count(*) FROM owned_assets oa JOIN property_instances pi ON pi.owned_asset_id = oa.id AND pi.released_at IS NULL JOIN property_parcels held_parcel ON held_parcel.id=pi.parcel_id AND held_parcel.property_class NOT IN ('SHOP','FARM')
                     WHERE oa.owner_player_id = pl.id AND oa.asset_type = 'PROPERTY' AND oa.lifecycle_status IN ('ACTIVE','SUSPENDED')) AS held,
                   pl.coin_balance
            FROM players pl WHERE pl.id = ?
            """).param(p).query((rs, i) -> new Buyer(rs.getLong("held"), rs.getLong("coin_balance"))).single();
    }

    private Map<String, Object> parcelView(ResultSet rs, UUID p, Buyer buyer) throws SQLException {
        Object owner = rs.getObject("owner");
        String status = owner == null ? ("AVAILABLE".equals(rs.getString("sale_status")) ? "AVAILABLE" : "UNAVAILABLE")
                : p.equals(owner) ? "MINE" : "SOLD";
        long price = rs.getLong("base_price");
        long income = rs.getLong("income_per_minute"), maintenance = rs.getLong("maintenance_per_minute");
        long net = PropertyIncome.net(income, maintenance);
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("parcelId", rs.getObject("id"));
        m.put("parcelCode", rs.getString("parcel_code"));
        m.put("name", rs.getString("name"));
        m.put("district", rs.getString("district"));
        m.put("propertyType", rs.getString("property_type"));
        m.put("propertyClass", rs.getString("property_class"));
        m.put("developmentStage",rs.getString("development_stage"));
        m.put("exteriorStyle",rs.getString("exterior_style"));
        m.put("buildingCode",rs.getString("building_code"));
        m.put("unitLabel",rs.getString("unit_label"));
        m.put("description",rs.getString("description"));
        m.put("areaM2",rs.getObject("area_m2"));
        m.put("soilType",rs.getString("soil_type"));
        m.put("waterSupply",rs.getString("water_supply"));
        m.put("classDisplayName", rs.getString("display_name"));
        m.put("price", price);
        m.put("garageSlots", rs.getInt("garage_slots"));
        m.put("incomePerMinute", income);
        m.put("maintenancePerMinute", maintenance);
        m.put("netIncomePerMinute", net);
        m.put("paybackMinutes", PropertyIncome.payback(price, net));
        m.put("offlineCapMinutes", rs.getInt("offline_cap_minutes"));
        m.put("status", status);
        m.put("ownerName", owner == null ? "서울섬 분양소" : rs.getString("owner_name"));
        List<String> blockers = new ArrayList<>();
        if ("AVAILABLE".equals(status)) {
            if (!"FARM".equals(rs.getString("property_class")) && buyer.held >= PropertyService.MAX_HELD) blockers.add("PROPERTY_LIMIT_REACHED");
            if (buyer.coins < price) blockers.add("INSUFFICIENT_COIN");
        }
        Map<String, Object> req = new LinkedHashMap<>();
        req.put("maxProperties", PropertyService.MAX_HELD);
        req.put("heldProperties", buyer.held);
        req.put("coinBalance", buyer.coins);
        req.put("blockers", blockers);
        m.put("requirements", req);
        m.put("furnitureAllowance", json.readTree(rs.getString("allowance")));
        String starter = rs.getString("starter"); // 기본 가구 (모델하우스 둘러보기 · 처음 구매하면 놓임)
        m.put("starterLayout", starter == null ? null : json.readTree(starter));
        return m;
    }

    /**
     * 내 부동산 관리 화면. 부동산 · 내 차 · 용량 · 시각을 고정된 쿼리 4개로 만든다.
     * 점유·주차 차량·미수령 수익·판매 견적·판매 차단 사유를 함께 준다.
     */
    @Transactional(readOnly = true)
    public Map<String, Object> mine(UUID account) {
        UUID p = player(account, false);
        Instant now = clock.now();
        var cap = capacity.of(p);
        var rows = db.sql("""
            SELECT oa.id AS property_id, oa.lifecycle_status, pp.id AS parcel_id, pp.parcel_code, pp.name, pp.district,
                   pi.property_type, pp.property_class, pp.base_price, pi.purchase_price, pi.created_at, pi.income_calculated_at, pp.development_stage, pp.exterior_style, pp.building_code, pp.unit_label, pp.description, pp.area_m2, pp.soil_type, pp.water_supply,
                   c.display_name, c.garage_slots, COALESCE(pp.income_per_minute,c.income_per_minute) AS income_per_minute, COALESCE(pp.maintenance_per_minute,c.maintenance_per_minute) AS maintenance_per_minute, c.sell_rate_bp, c.sell_fee_bp, c.offline_cap_minutes,
                   si.id AS space_id, si.layout_version,
                   COALESCE(l.active, 0) AS active_loans, COALESCE(l.overdue, 0) AS overdue_loans
            FROM owned_assets oa
            JOIN property_instances pi ON pi.owned_asset_id = oa.id AND pi.released_at IS NULL
            JOIN property_parcels pp ON pp.id = pi.parcel_id
            JOIN property_class_configs c ON c.property_class = pp.property_class
            JOIN space_instances si ON si.property_asset_id = oa.id
            LEFT JOIN (SELECT collateral_asset_id, count(*) AS active, count(*) FILTER (WHERE due_at < now()) AS overdue
                       FROM loans WHERE player_id = ? AND status = 'ACTIVE' GROUP BY collateral_asset_id) l
                   ON l.collateral_asset_id = oa.id
            WHERE pp.property_class NOT IN ('SHOP','FARMLAND') AND pp.parcel_code NOT LIKE 'FARMISLAND-F%' AND oa.owner_player_id = ? AND oa.asset_type = 'PROPERTY' AND oa.lifecycle_status IN ('ACTIVE','SUSPENDED')
            ORDER BY pi.created_at, oa.id
            """).params(p, p).query((rs, i) -> {
                Map<String, Object> m = new LinkedHashMap<>();
                boolean active = "ACTIVE".equals(rs.getString("lifecycle_status"));
                long income = rs.getLong("income_per_minute"), maintenance = rs.getLong("maintenance_per_minute");
                long price = rs.getLong("base_price");
                Instant cursor = rs.getObject("income_calculated_at", OffsetDateTime.class).toInstant();
                int slots = rs.getInt("garage_slots");
                m.put("propertyId", rs.getObject("property_id"));
                m.put("parcelId", rs.getObject("parcel_id"));
                m.put("parcelCode", rs.getString("parcel_code"));
                m.put("name", rs.getString("name"));
                m.put("district", rs.getString("district"));
                m.put("propertyType", rs.getString("property_type"));
                m.put("propertyClass", rs.getString("property_class"));
                m.put("developmentStage",rs.getString("development_stage"));
                m.put("exteriorStyle",rs.getString("exterior_style"));
        m.put("buildingCode",rs.getString("building_code"));
        m.put("unitLabel",rs.getString("unit_label"));
        m.put("description",rs.getString("description"));
        m.put("areaM2",rs.getObject("area_m2"));
        m.put("soilType",rs.getString("soil_type"));
        m.put("waterSupply",rs.getString("water_supply"));
                m.put("classDisplayName", rs.getString("display_name"));
                m.put("status", rs.getString("lifecycle_status"));
                m.put("purchasePrice", rs.getLong("purchase_price"));
                m.put("purchasedAt", rs.getObject("created_at", OffsetDateTime.class).toString());
                m.put("spaceId", rs.getObject("space_id"));
                m.put("layoutVersion", rs.getLong("layout_version"));
                m.put("garageSlots", slots);
                m.put("effectiveGarageSlots", active ? slots : 0);
                m.put("incomePerMinute", income);
                m.put("maintenancePerMinute", maintenance);
                m.put("netIncomePerMinute", PropertyIncome.net(income, maintenance));
                m.put("offlineCapMinutes", rs.getInt("offline_cap_minutes"));
                m.put("incomeCalculatedAt", cursor.toString());
                m.put("claimableIncome", PropertyIncome.claimable(cursor, now, income, maintenance, rs.getInt("offline_cap_minutes"), active));
                var q = PropertyIncome.quote(price, rs.getInt("sell_rate_bp"), rs.getInt("sell_fee_bp"), PropertyIncome.net(income, maintenance));
                Map<String, Object> quote = new LinkedHashMap<>();
                quote.put("currentPrice", q.currentPrice());
                quote.put("gross", q.gross());
                quote.put("fee", q.fee());
                quote.put("payout", q.payout());
                quote.put("paybackMinutes", q.paybackMinutes());
                m.put("sellQuote", quote);
                m.put("_activeLoans", rs.getLong("active_loans"));
                m.put("_overdueLoans", rs.getLong("overdue_loans"));
                return m;
            }).list();

        var vehicles = vehicles(p);
        Map<Object, List<Map<String, Object>>> parked = new LinkedHashMap<>();
        for (var v : vehicles) if (v.get("parkedPropertyId") != null) parked.computeIfAbsent(v.get("parkedPropertyId"), k -> new ArrayList<>()).add(v);
        for (var m : rows) {
            var here = parked.getOrDefault(m.get("propertyId"), List.of());
            m.put("occupancy", here.size());
            m.put("parkedVehicles", here.stream().map(v -> v.get("vehicleAssetId")).toList());
            long activeLoans = (long) m.remove("_activeLoans"), overdueLoans = (long) m.remove("_overdueLoans");
            List<Map<String, Object>> blockers = new ArrayList<>();
            if (!here.isEmpty()) blockers.add(blocker("PROPERTY_HAS_VEHICLES", "차고에 세워 둔 차를 먼저 빼 주세요.", Map.of("parkedVehicles", here.size())));
            if (activeLoans > 0) blockers.add(blocker("PROPERTY_COLLATERALIZED",
                    overdueLoans > 0 ? "연체 중인 대출의 담보예요. 먼저 갚아 주세요." : "대출 담보로 잡힌 집이에요. 먼저 갚아 주세요.",
                    Map.of("loanStatus", overdueLoans > 0 ? "OVERDUE" : "ACTIVE", "activeLoans", activeLoans)));
            long after = cap.provided() - (long) (int) m.get("effectiveGarageSlots");
            if (after < cap.used()) blockers.add(blocker("VEHICLE_CAPACITY_EXCEEDED", "팔면 차 둘 자리가 모자라요.",
                    Map.of("usedSlots", cap.used(), "providedAfterSale", after)));
            m.put("canSell", blockers.isEmpty());
            m.put("sellBlockers", blockers);
        }
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("serverTime", now.toString());
        body.put("maxProperties", PropertyService.MAX_HELD);
        body.put("heldProperties", rows.stream().filter(row -> !"FARM".equals(row.get("propertyClass"))).count());
        body.put("capacity", capacityView(cap));
        body.put("items", rows);
        body.put("vehicles", vehicles);
        return body;
    }

    private static Map<String, Object> blocker(String code, String message, Map<String, Object> details) {
        Map<String, Object> b = new LinkedHashMap<>();
        b.put("code", code);
        b.put("message", message);
        b.put("details", details);
        return b;
    }

    static Map<String, Object> capacityView(VehicleCapacityPolicy.Capacity cap) {
        Map<String, Object> c = new LinkedHashMap<>();
        c.put("usedSlots", cap.used());
        c.put("providedSlots", cap.provided());
        c.put("freeSlots", cap.free());
        return c;
    }

    /** 내 차 (BURNED 제외) 와 주차 위치 · 버전. 한 쿼리. */
    private List<Map<String, Object>> vehicles(UUID p) {
        return db.sql("""
            SELECT oa.id, oa.lifecycle_status, vi.parked_property_asset_id, vi.row_version, vt.code AS template_code
            FROM owned_assets oa
            JOIN vehicle_instances vi ON vi.owned_asset_id = oa.id
            LEFT JOIN vehicle_templates vt ON vt.id = vi.vehicle_template_id
            WHERE oa.owner_player_id = ? AND oa.asset_type = 'VEHICLE' AND oa.lifecycle_status <> 'BURNED'
            ORDER BY oa.created_at DESC, oa.id DESC
            """).param(p).query((rs, i) -> {
                Map<String, Object> v = new LinkedHashMap<>();
                v.put("vehicleAssetId", rs.getObject("id"));
                v.put("status", rs.getString("lifecycle_status"));
                v.put("parkedPropertyId", rs.getObject("parked_property_asset_id"));
                v.put("rowVersion", rs.getLong("row_version"));
                v.put("templateCode", rs.getString("template_code"));
                return v;
            }).list();
    }

    /** 내 부동산 소유권 이력 (구매 CREATE · 시스템 매입 SALE). 받는 사람이 없는 SALE 도 빠뜨리지 않는다. */
    @Transactional(readOnly = true)
    public Map<String, Object> history(UUID account) {
        UUID p = player(account, false);
        var items = db.sql("""
            SELECT t.id, t.asset_id, t.transfer_type, t.from_player_id, t.to_player_id, t.business_operation_id, t.created_at,
                   fp.nickname AS from_nickname, tp.nickname AS to_nickname, pp.name AS property_name
            FROM asset_transfers t
            JOIN owned_assets oa ON oa.id = t.asset_id AND oa.asset_type = 'PROPERTY'
            LEFT JOIN players fp ON fp.id = t.from_player_id
            LEFT JOIN players tp ON tp.id = t.to_player_id
            LEFT JOIN property_instances pi ON pi.owned_asset_id = t.asset_id
            LEFT JOIN property_parcels pp ON pp.id = pi.parcel_id
            WHERE t.from_player_id = ? OR t.to_player_id = ?
            ORDER BY t.created_at DESC, t.id DESC LIMIT 50
            """).params(p, p).query((rs, i) -> {
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("transferId", rs.getObject("id"));
                m.put("propertyId", rs.getObject("asset_id"));
                m.put("propertyName", rs.getString("property_name"));
                m.put("transferType", rs.getString("transfer_type"));
                m.put("fromPlayerId", rs.getObject("from_player_id"));
                m.put("toPlayerId", rs.getObject("to_player_id"));
                m.put("counterparty", counterparty(rs, p));
                m.put("operationId", rs.getObject("business_operation_id"));
                m.put("createdAt", rs.getObject("created_at", OffsetDateTime.class).toString());
                return m;
            }).list();
        return Map.of("items", items);
    }

    private static String counterparty(ResultSet rs, UUID p) throws SQLException {
        return switch (rs.getString("transfer_type")) {
            case "SALE" -> "시스템 매입";
            case "CREATE" -> "분양";
            default -> {
                String other = p.equals(rs.getObject("from_player_id")) ? rs.getString("to_nickname") : rs.getString("from_nickname");
                yield other == null ? "시스템" : other;
            }
        };
    }

    // --- 수익 수령 -----------------------------------------------------------

    /** 완전한 시간만큼 순수익 받기. 같은 키는 같은 응답, 다른 키의 동시 요청은 player 잠금에서 줄 서서 한 번만 지급된다. */
    @Transactional
    public BusinessOperations.Result claim(UUID account, UUID propertyId, String key) {
        UUID p = player(account, true);
        return operations.execute(p, "PROPERTY_INCOME", key, "income:" + propertyId, 200, op -> {
            Instant now = clock.now();
            Held row = lockOwned(p, propertyId);
            var s = settle(p, row, now, op);
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("operationId", op);
            body.put("propertyId", propertyId);
            body.put("claimedIncome", s.amount());
            body.put("wholeMinutes", s.wholeMinutes());
            body.put("incomeCalculatedAt", s.cursor().toString());
            body.put("coinBalance", balance(p));
            return body;
        });
    }

    /** 잠긴 부동산 한 채. */
    public record Held(UUID asset, UUID owner, String lifecycle, boolean released, String name, long basePrice, int slots,
            long income, long maintenance, int sellRateBp, int sellFeeBp, int capMinutes, Instant cursor) {
        boolean active() { return "ACTIVE".equals(lifecycle); }
        int effectiveSlots() { return active() ? slots : 0; }
    }

    /** 부동산 owned_assets · property_instances 행을 잠그고 읽는다. 없으면 null. 호출자가 players 행을 먼저 잠근다. */
    public Held lock(UUID asset) {
        return db.sql("""
            SELECT oa.id, oa.owner_player_id, oa.lifecycle_status, pi.released_at IS NOT NULL AS released, pp.name, pp.base_price,
                   c.garage_slots, COALESCE(pp.income_per_minute,c.income_per_minute) AS income_per_minute, COALESCE(pp.maintenance_per_minute,c.maintenance_per_minute) AS maintenance_per_minute, c.sell_rate_bp, c.sell_fee_bp, c.offline_cap_minutes,
                   pi.income_calculated_at
            FROM owned_assets oa
            JOIN property_instances pi ON pi.owned_asset_id = oa.id
            JOIN property_parcels pp ON pp.id = pi.parcel_id
            JOIN property_class_configs c ON c.property_class = pp.property_class
            WHERE oa.id = ? AND oa.asset_type = 'PROPERTY'
            FOR UPDATE OF oa, pi
            """).param(asset).query((rs, i) -> new Held(rs.getObject("id", UUID.class), rs.getObject("owner_player_id", UUID.class),
                rs.getString("lifecycle_status"), rs.getBoolean("released"), rs.getString("name"), rs.getLong("base_price"),
                rs.getInt("garage_slots"), rs.getLong("income_per_minute"), rs.getLong("maintenance_per_minute"), rs.getInt("sell_rate_bp"),
                rs.getInt("sell_fee_bp"), rs.getInt("offline_cap_minutes"),
                rs.getObject("income_calculated_at", OffsetDateTime.class).toInstant())).optional().orElse(null);
    }

    private Held lockOwned(UUID p, UUID asset) {
        Held row = lock(asset);
        if (row == null || !p.equals(row.owner))
            throw new ApiProblem(404, "PROPERTY_NOT_OWNED", "내 부동산을 찾을 수 없습니다.");
        if (row.released)
            throw new ApiProblem(409, "PROPERTY_ALREADY_SOLD", "이미 팔렸거나 압류된 부동산입니다.");
        return row;
    }

    /**
     * 미수령 수익 정산 (수령 · 판매 · 압류 · 중지 공통). 잠긴 행에 대해 같은 트랜잭션에서 부른다.
     * 완전한 시간이 없으면 아무것도 바꾸지 않는다. 지급액이 0 이면 커서만 옮기고 지갑·원장은 그대로다.
     *
     * @param op 원장에 남길 업무 작업 (압류처럼 작업이 없으면 null)
     */
    public PropertyIncome.Settlement settle(UUID p, Held row, Instant now, UUID op) {
        var s = PropertyIncome.settle(row.cursor, now, row.income, row.maintenance, row.capMinutes, row.active());
        if (!s.moves()) return s;
        if (s.amount() > 0) {
            long after = PropertyIncome.add(balance(p), s.amount());
            db.sql("UPDATE players SET coin_balance=?,row_version=row_version+1,updated_at=now() WHERE id=?").params(after, p).update();
            db.sql("""
                INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id,leg_type)
                VALUES(?,?,?,?,'PROPERTY_INCOME',?,?,'INCOME_CREDIT')
                """).params(UUID.randomUUID(), p, s.amount(), after, row.asset, op).update();
        }
        db.sql("UPDATE property_instances SET income_calculated_at=? WHERE owned_asset_id=?").params(Timestamp.from(s.cursor()), row.asset).update();
        return s;
    }

    // --- 판매 ----------------------------------------------------------------

    /**
     * 시스템 매입 판매. 서버가 가격·수수료·차단 조건을 모두 다시 계산한다.
     * 미수령 수익 정산 · 보유 종료 · 판매 대금 · SALE 이전 기록이 한 트랜잭션이다.
     */
    @Transactional
    public BusinessOperations.Result sell(UUID account, UUID propertyId, String key) {
        UUID p = player(account, true);
        return operations.execute(p, "PROPERTY_SELL", key, "sell:" + propertyId, 200, op -> {
            Instant now = clock.now();
            Held row = lockOwned(p, propertyId);
            var loans = db.sql("""
                SELECT id, due_at < now() AS overdue FROM loans
                WHERE collateral_asset_id=? AND status='ACTIVE' ORDER BY id FOR UPDATE
                """).param(propertyId).query((rs, i) -> Map.<String, Object>of("loanId", rs.getObject("id"),
                    "status", rs.getBoolean("overdue") ? "OVERDUE" : "ACTIVE")).list();
            long parked = db.sql("SELECT count(*) FROM vehicle_instances WHERE parked_property_asset_id=?").param(propertyId).query(Long.class).single();
            if (parked > 0)
                throw new ApiProblem(409, "PROPERTY_HAS_VEHICLES", "차고에 세워 둔 차를 먼저 빼 주세요.", Map.of("parkedVehicles", parked));
            if (!loans.isEmpty())
                throw new ApiProblem(409, "PROPERTY_COLLATERALIZED", "대출 담보로 잡힌 집은 팔 수 없어요. 먼저 갚아 주세요.", Map.of("loans", loans));
            var cap = capacity.of(p);
            long after = cap.provided() - row.effectiveSlots();
            if (after < cap.used())
                throw new ApiProblem(409, "VEHICLE_CAPACITY_EXCEEDED", "팔면 차 둘 자리가 모자라요. 차를 줄이거나 다른 차고를 먼저 사 주세요.",
                        Map.of("usedSlots", cap.used(), "providedAfterSale", after));

            var income = settle(p, row, now, op);
            var q = PropertyIncome.quote(row.basePrice, row.sellRateBp, row.sellFeeBp, PropertyIncome.net(row.income, row.maintenance));
            properties.terminate(propertyId);
            long balance = balance(p);
            if (q.payout() > 0) {
                balance = PropertyIncome.add(balance, q.payout());
                db.sql("UPDATE players SET coin_balance=?,row_version=row_version+1,updated_at=now() WHERE id=?").params(balance, p).update();
                db.sql("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id) VALUES(?,?,?,?,'PROPERTY_SELL',?,?)")
                        .params(UUID.randomUUID(), p, q.payout(), balance, propertyId, op).update();
            }
            db.sql("INSERT INTO asset_transfers(id,asset_id,from_player_id,to_player_id,transfer_type,business_operation_id) VALUES(?,?,?,NULL,'SALE',?)")
                    .params(UUID.randomUUID(), propertyId, p, op).update();
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("operationId", op);
            body.put("propertyId", propertyId);
            body.put("name", row.name);
            body.put("currentPrice", q.currentPrice());
            body.put("gross", q.gross());
            body.put("fee", q.fee());
            body.put("payout", q.payout());
            body.put("settledIncome", income.amount());
            body.put("coinBalance", balance);
            body.put("capacity", capacityView(capacity.of(p)));
            return body;
        });
    }

    // --- 주차 ----------------------------------------------------------------

    /**
     * 차를 내 활성 부동산 차고에 세우거나(propertyId) 뺀다(null). 같은 목표로 다시 보내면 버전과 상관없이 200 이다
     * (응답을 못 받은 재시도가 409 가 되지 않게). 목표가 다를 때만 expectedRowVersion 을 검사한다.
     */
    @Transactional
    public Map<String, Object> park(UUID account, UUID vehicleId, UUID target, long expectedRowVersion) {
        UUID p = player(account, true);
        // 출발 차고를 미리 읽고(잠금 없이) 출발·도착 부동산을 UUID 순으로 잠근 뒤 차량을 잠근다.
        // 차 소유자는 내 players 행을 잡아야만 바뀌므로(차량 시장) 여기서 읽은 소유·위치는 잠금 뒤에도 같다.
        var before = db.sql("""
            SELECT vi.parked_property_asset_id FROM vehicle_instances vi JOIN owned_assets oa ON oa.id = vi.owned_asset_id
            WHERE vi.owned_asset_id=? AND oa.owner_player_id=? AND oa.lifecycle_status <> 'BURNED'
            """).params(vehicleId, p).query((rs, i) -> java.util.Optional.ofNullable(rs.getObject(1, UUID.class))).optional()
                .orElseThrow(PropertyEconomyService::vehicleNotOwned).orElse(null);
        // 남의 부동산 행은 잠그지 않는다 (부동산 소유자는 바뀌지 않는다).
        if (target != null && !db.sql("SELECT EXISTS(SELECT 1 FROM owned_assets WHERE id=? AND asset_type='PROPERTY' AND owner_player_id=?)")
                .params(target, p).query(Boolean.class).single())
            throw new ApiProblem(404, "PROPERTY_NOT_OWNED", "내 부동산을 찾을 수 없습니다.");
        var ids = new java.util.TreeSet<UUID>();
        if (before != null) ids.add(before);
        if (target != null) ids.add(target);
        Map<UUID, Held> locked = new LinkedHashMap<>();
        for (UUID id : ids) locked.put(id, lock(id));
        var vehicle = lockVehicle(vehicleId);
        if (vehicle == null || !p.equals(vehicle.owner) || "BURNED".equals(vehicle.lifecycle)) throw vehicleNotOwned();
        if (!java.util.Objects.equals(vehicle.parked, before))
            throw new ApiProblem(409, "STALE_VEHICLE_VERSION", "다른 곳에서 주차 위치가 바뀌었어요. 다시 불러와 주세요.", vehicleDetails(vehicle));
        if (java.util.Objects.equals(vehicle.parked, target)) return vehicleView(vehicle, false);
        if (vehicle.rowVersion != expectedRowVersion)
            throw new ApiProblem(409, "STALE_VEHICLE_VERSION", "다른 곳에서 주차 위치가 바뀌었어요. 다시 불러와 주세요.", vehicleDetails(vehicle));
        if (target != null) {
            Held garage = locked.get(target);
            if (garage == null || !p.equals(garage.owner) || garage.released)
                throw new ApiProblem(404, "PROPERTY_NOT_OWNED", "내 부동산을 찾을 수 없습니다.");
            if (!garage.active())
                throw new ApiProblem(409, "PROPERTY_SUSPENDED", "지금은 쓸 수 없는 부동산이에요.");
            long occupied = db.sql("SELECT count(*) FROM vehicle_instances WHERE parked_property_asset_id=?").param(target).query(Long.class).single();
            if (occupied >= garage.slots)
                throw new ApiProblem(409, "GARAGE_FULL", "차고가 가득 찼어요.", Map.of("garageSlots", garage.slots, "occupancy", occupied));
        }
        long version = db.sql("UPDATE vehicle_instances SET parked_property_asset_id=?,row_version=row_version+1 WHERE owned_asset_id=? RETURNING row_version")
                .params(target, vehicleId).query(Long.class).single();
        return vehicleView(new Vehicle(vehicleId, vehicle.owner, vehicle.lifecycle, target, version), true);
    }

    private record Vehicle(UUID id, UUID owner, String lifecycle, UUID parked, long rowVersion) {}

    private Vehicle lockVehicle(UUID id) {
        return db.sql("""
            SELECT oa.id, oa.owner_player_id, oa.lifecycle_status, vi.parked_property_asset_id, vi.row_version
            FROM owned_assets oa JOIN vehicle_instances vi ON vi.owned_asset_id = oa.id
            WHERE oa.id = ? AND oa.asset_type = 'VEHICLE' FOR UPDATE OF oa, vi
            """).param(id).query((rs, i) -> new Vehicle(rs.getObject("id", UUID.class), rs.getObject("owner_player_id", UUID.class),
                rs.getString("lifecycle_status"), rs.getObject("parked_property_asset_id", UUID.class), rs.getLong("row_version")))
                .optional().orElse(null);
    }

    private static ApiProblem vehicleNotOwned() {
        return new ApiProblem(404, "VEHICLE_NOT_OWNED", "내 차를 찾을 수 없습니다.");
    }

    private static Map<String, Object> vehicleDetails(Vehicle v) {
        Map<String, Object> d = new LinkedHashMap<>();
        d.put("parkedPropertyId", v.parked == null ? "" : v.parked.toString());
        d.put("rowVersion", v.rowVersion);
        return d;
    }

    private static Map<String, Object> vehicleView(Vehicle v, boolean changed) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("vehicleAssetId", v.id);
        m.put("parkedPropertyId", v.parked);
        m.put("rowVersion", v.rowVersion);
        m.put("changed", changed);
        return m;
    }

    /** 이 부동산에 세운 차를 id 순으로 잠근다 (압류). 부동산 행을 잠근 트랜잭션에서 부른다. */
    public List<UUID> lockParked(UUID property) {
        return db.sql("SELECT owned_asset_id FROM vehicle_instances WHERE parked_property_asset_id=? ORDER BY owned_asset_id FOR UPDATE")
                .param(property).query(UUID.class).list();
    }

    /**
     * 잠근 차들의 주차만 푼다 (압류). 차는 지우지 않고 소유권·선택 상태도 그대로 둔다. 버전을 올려
     * 이전 화면에서 보낸 주차 요청은 409 STALE_VEHICLE_VERSION 이 된다.
     */
    public void unpark(List<UUID> vehicles) {
        for (UUID id : vehicles)
            db.sql("UPDATE vehicle_instances SET parked_property_asset_id=NULL,row_version=row_version+1 WHERE owned_asset_id=?").param(id).update();
    }

    // --- 운영: 중지 · 재개 ---------------------------------------------------

    /** 부동산 운영 중지. 그때까지의 수익은 정산하고 커서를 지금으로 옮긴다. 중지 기간에는 슬롯·수익이 0 이다. */
    @Transactional
    public void suspend(UUID propertyId) {
        UUID owner = lockOwnerOf(propertyId);
        Held row = lockOwned(owner, propertyId);
        if (!row.active()) return;
        Instant now = clock.now();
        settle(owner, row, now, null);
        db.sql("UPDATE owned_assets SET lifecycle_status='SUSPENDED',row_version=row_version+1,updated_at=now() WHERE id=?").param(propertyId).update();
        db.sql("UPDATE property_instances SET income_calculated_at=? WHERE owned_asset_id=?").params(Timestamp.from(now), propertyId).update();
    }

    /** 운영 재개. 커서를 지금으로 재설정해 중지 기간 수익을 주지 않는다. 슬롯이 늘기만 하므로 용량 검사는 없다. */
    @Transactional
    public void reactivate(UUID propertyId) {
        UUID owner = lockOwnerOf(propertyId);
        Held row = lockOwned(owner, propertyId);
        if (!"SUSPENDED".equals(row.lifecycle)) return;
        db.sql("UPDATE owned_assets SET lifecycle_status='ACTIVE',row_version=row_version+1,updated_at=now() WHERE id=?").param(propertyId).update();
        db.sql("UPDATE property_instances SET income_calculated_at=? WHERE owned_asset_id=?").params(Timestamp.from(clock.now()), propertyId).update();
    }

    private UUID lockOwnerOf(UUID propertyId) {
        UUID owner = db.sql("SELECT owner_player_id FROM owned_assets WHERE id=? AND asset_type='PROPERTY'").param(propertyId).query(UUID.class)
                .optional().orElseThrow(() -> new ApiProblem(404, "PROPERTY_NOT_OWNED", "부동산을 찾을 수 없습니다."));
        db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(owner).query(UUID.class).single();
        return owner;
    }

    // --- 공통 ----------------------------------------------------------------

    private long balance(UUID p) {
        return db.sql("SELECT coin_balance FROM players WHERE id=?").param(p).query(Long.class).single();
    }

    private UUID player(UUID account, boolean lock) {
        return db.sql("SELECT id FROM players WHERE account_id=?" + (lock ? " FOR UPDATE" : "")).param(account).query(UUID.class).optional()
                .orElseThrow(() -> new ApiProblem(401, "AUTH_REQUIRED", "플레이어를 찾을 수 없습니다."));
    }
}
