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

import tools.jackson.databind.json.JsonMapper;

/**
 * 부동산 경제: 매물·내 부동산 조회, 시스템 매입 판매, 운영 중지·재개 (docs/designs/property-economy-mvp.md).
 * 보유 수익(V20261026012038)과 차고 칸 · 주차(V20261026021123)는 없앴다. 수익 계산 · 수령 코드는 남아 있지만 지급액은 늘 0 이다.
 *
 * <p>잠금 순서 (경로마다 고정):
 * <ul>
 *   <li>수익 수령: players → 부동산 owned_assets · property_instances</li>
 *   <li>판매: players → 부동산 → 그 집이 담보인 ACTIVE loans (id 순)</li>
 *   <li>중지·재개(운영): players → 부동산</li>
 * </ul>
 * 같은 플레이어의 부동산을 바꾸는 모든 쓰기(구매·판매·수익·압류)는 그 플레이어의 players 행을
 * 먼저 잡으므로, 판매와 수익 수령의 경쟁도 여기서 줄을 선다.
 *
 * <p>시간은 {@link PropertyClock} 으로 한 작업에서 한 번 읽는다. 기기 시간은 쓰지 않는다.
 * 목록·내 부동산 응답은 부동산 수와 상관없이 고정된 몇 개의 쿼리로 만든다 (N+1 없음).
 */
@Service
public class PropertyEconomyService {
    private final JdbcClient db;
    private final BusinessOperations operations;
    private final PropertyService properties;
    private final PropertyClock clock;
    private final JsonMapper json;
    /** 판매 견적 기준 · 매입률 · 수수료 · 재판매 대기 (app.property.*, 기본값 = 예전 동작) */
    private final PropertyEconomyProperties config;

    public PropertyEconomyService(JdbcClient db, BusinessOperations operations, PropertyService properties,
            PropertyClock clock, JsonMapper json, PropertyEconomyProperties config) {
        this.db = db; this.operations = operations; this.properties = properties; this.clock = clock; this.json = json; this.config = config;
    }

    /** 콘텐츠별 수입 원장 (없으면 건너뜀) */
    private com.ssafy.seoulisland.economy.IncomeFatigue income;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void incomeFatigue(com.ssafy.seoulisland.economy.IncomeFatigue income) { this.income = income; }

    /**
     * 이 집의 판매 견적. 기준 가격은 {@link SellBasis} (`app.property.sell-basis`), 매입률 · 수수료는 설정이 있으면 설정값,
     * 없으면 DB 등급값 (`property_class_configs`).
     */
    private PropertyIncome.Quote quote(long currentPrice, long purchasePrice, int sellRateBp, int sellFeeBp, long netPerMinute) {
        return PropertyIncome.quote(config.sellBasis().basis(currentPrice, purchasePrice),
                config.sellRateBp(sellRateBp), config.sellFeeBp(sellFeeBp), netPerMinute);
    }

    /** 재판매 대기가 켜져 있으면 이 집을 팔 수 있는 시각 (산 시각 = DB property_instances.created_at + N분). 꺼져 있으면 null. */
    private Instant resaleAvailableAt(Instant purchasedAt) {
        long minutes = config.resaleCooldownMinutes();
        return minutes <= 0 ? null : purchasedAt.plusSeconds(minutes * 60);
    }

    /** 견적 응답 공통 필드 (내 부동산 sellQuote · 판매 응답). 기존 키(currentPrice · gross · fee · payout)는 그대로 둔다. */
    private static void putQuote(Map<String, Object> m, PropertyIncome.Quote q, long currentPrice, long purchasePrice) {
        m.put("currentPrice", currentPrice);
        m.put("purchasePrice", purchasePrice);
        m.put("basis", q.basis());
        m.put("gross", q.gross());
        m.put("fee", q.fee());
        m.put("payout", q.payout());
    }

    // --- 조회 ----------------------------------------------------------------

    private static final String PARCEL_SELECT = """
        SELECT pp.id, pp.parcel_code, pp.name, pp.district, pp.property_type, pp.property_class, pp.base_price, pp.sale_status, pp.development_stage, pp.exterior_style, pp.building_code, pp.unit_label, pp.description, pp.area_m2, pp.soil_type, pp.water_supply,
               pp.furniture_allowance::text AS allowance, c.display_name, COALESCE(pp.income_per_minute,c.income_per_minute) AS income_per_minute, COALESCE(pp.maintenance_per_minute,c.maintenance_per_minute) AS maintenance_per_minute,
               c.sell_rate_bp, c.sell_fee_bp, c.offline_cap_minutes, oa.owner_player_id AS owner, owner_player.nickname AS owner_name, si.id AS space_id
        FROM property_parcels pp
        JOIN property_class_configs c ON c.property_class = pp.property_class
        LEFT JOIN property_instances pi ON pi.parcel_id = pp.id AND pi.released_at IS NULL
        LEFT JOIN owned_assets oa ON oa.id = pi.owned_asset_id
        LEFT JOIN players owner_player ON owner_player.id = oa.owner_player_id
        LEFT JOIN space_instances si ON si.property_asset_id = oa.id
        """;

    /** 매물 목록. 필지·등급·보유자를 한 쿼리로, 내 잔액·보유 수를 한 쿼리로 읽는다. */
    @Transactional(readOnly = true)
    public Map<String, Object> parcels(UUID account) {
        UUID p = player(account, false);
        Buyer buyer = buyer(p);
        // 농장 빌딩 텃밭(FARMTOWER-*)은 한 칸씩 팔지 않고 [텃밭 분양받기](FarmService.claim)로만 준다 · 배치형 단독주택(HOMESITE-*)은 [내 집 짓기](HomeSiteService)로만
        var items = db.sql(PARCEL_SELECT + " WHERE pp.sale_status <> 'DISABLED' AND pp.property_class NOT IN ('SHOP','FARMLAND') AND pp.parcel_code NOT LIKE 'FARMISLAND-F%' AND pp.parcel_code NOT LIKE 'FARMTOWER-%' AND pp.parcel_code NOT LIKE 'HOMESITE-%' ORDER BY pp.sort_order, pp.parcel_code")
                .query((rs, i) -> parcelView(rs, p, buyer)).list();
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("maxProperties", properties.maxHeld());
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
        m.put("incomePerMinute", income);
        m.put("maintenancePerMinute", maintenance);
        m.put("netIncomePerMinute", net);
        m.put("paybackMinutes", PropertyIncome.payback(price, net));
        m.put("offlineCapMinutes", rs.getInt("offline_cap_minutes"));
        m.put("status", status);
        m.put("ownerName", owner == null ? "동글서울 분양소" : rs.getString("owner_name"));
        // 남의 집(단독주택 · 주거 단지 세대)은 누구나 들어가 구경 (PropertyVisits.VISITABLE)
        if (owner != null && PropertyVisits.VISITABLE.contains(rs.getString("property_class"))) m.put("spaceId", rs.getObject("space_id"));
        List<String> blockers = new ArrayList<>();
        if ("AVAILABLE".equals(status)) {
            if (!"FARM".equals(rs.getString("property_class")) && buyer.held >= properties.maxHeld()) blockers.add("PROPERTY_LIMIT_REACHED");
            if (buyer.coins < price) blockers.add("INSUFFICIENT_COIN");
        }
        Map<String, Object> req = new LinkedHashMap<>();
        req.put("maxProperties", properties.maxHeld());
        req.put("heldProperties", buyer.held);
        req.put("coinBalance", buyer.coins);
        req.put("blockers", blockers);
        m.put("requirements", req);
        m.put("furnitureAllowance", json.readTree(rs.getString("allowance")));
        return m;
    }

    /**
     * 내 부동산 관리 화면. 부동산 · 시각을 준다. 미수령 수익 · 판매 견적 · 판매 차단 사유(대출 담보)를 함께 준다.
     * (차고 칸 · 주차 · 차 보유 한도는 없앴다 — 차는 부동산과 상관없이 몇 대든 가질 수 있다)
     */
    @Transactional(readOnly = true)
    public Map<String, Object> mine(UUID account) {
        UUID p = player(account, false);
        Instant now = clock.now();
        var rows = db.sql("""
            SELECT oa.id AS property_id, oa.lifecycle_status, pp.id AS parcel_id, pp.parcel_code, pp.name, pp.district,
                   pi.property_type, pp.property_class, pp.base_price, pi.purchase_price, pi.created_at, pi.income_calculated_at, pp.development_stage, pp.exterior_style, pp.building_code, pp.unit_label, pp.description, pp.area_m2, pp.soil_type, pp.water_supply,
                   c.display_name, COALESCE(pp.income_per_minute,c.income_per_minute) AS income_per_minute, COALESCE(pp.maintenance_per_minute,c.maintenance_per_minute) AS maintenance_per_minute, c.sell_rate_bp, c.sell_fee_bp, c.offline_cap_minutes,
                   si.id AS space_id, si.layout_version, si.home_level, si.wallpaper_color, si.floor_color, si.wallpaper_pattern, si.floor_pattern, si.door_style, si.stairs_style, si.window_style,
                   COALESCE(l.active, 0) AS active_loans, COALESCE(l.overdue, 0) AS overdue_loans,
                   hp.x AS home_x, hp.z AS home_z, hp.rot AS home_rot, hp.house_style, hp.roof_color, hp.wall_color, hp.revision AS home_revision
            FROM owned_assets oa
            JOIN property_instances pi ON pi.owned_asset_id = oa.id AND pi.released_at IS NULL
            JOIN property_parcels pp ON pp.id = pi.parcel_id
            JOIN property_class_configs c ON c.property_class = pp.property_class
            JOIN space_instances si ON si.property_asset_id = oa.id
            LEFT JOIN home_placements hp ON hp.property_asset_id = oa.id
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
                // 배치형 단독주택: 놓은 자리 (아직 안 놓았으면 null) · homeSite 로 구분
                boolean homeSite = rs.getString("parcel_code").startsWith("HOMESITE-");
                m.put("homeSite", homeSite);
                if (homeSite) {
                    Object hx = rs.getObject("home_x");
                    m.put("placement", hx == null ? null : Map.of("x", rs.getDouble("home_x"), "z", rs.getDouble("home_z"), "rot", rs.getInt("home_rot"),
                            "style", rs.getString("house_style"), "roof", rs.getString("roof_color"), "wall", rs.getString("wall_color"), "revision", rs.getLong("home_revision")));
                }
                m.put("layoutVersion", rs.getLong("layout_version"));
                m.put("homeLevel", rs.getInt("home_level")); // 집 넓히기 단계 (배치형 단독주택만 2단계 이상 · shared/home-sites.json levels)
                m.put("wallpaper", rs.getString("wallpaper_color")); // 실내 벽지 · 바닥 색 · null 이면 기본 (HomeDecorService · 논현 홈데코)
                m.put("floor", rs.getString("floor_color"));
                m.put("wallpaperPattern", rs.getString("wallpaper_pattern")); // 무늬 벽지 · 바닥 · 입구 문 · 계단 · 창문 모양 id · null 이면 기본
                m.put("floorPattern", rs.getString("floor_pattern"));
                m.put("door", rs.getString("door_style"));
                m.put("stairs", rs.getString("stairs_style"));
                m.put("window", rs.getString("window_style"));
                m.put("incomePerMinute", income);
                m.put("maintenancePerMinute", maintenance);
                m.put("netIncomePerMinute", PropertyIncome.net(income, maintenance));
                m.put("offlineCapMinutes", rs.getInt("offline_cap_minutes"));
                m.put("incomeCalculatedAt", cursor.toString());
                m.put("claimableIncome", com.ssafy.seoulisland.economy.DevelopmentIncomeBonus.apply(db, p,
                        com.ssafy.seoulisland.economy.CoinReasonType.PROPERTY_INCOME,
                        PropertyIncome.claimable(cursor, now, income, maintenance, rs.getInt("offline_cap_minutes"), active)));
                long purchase = rs.getLong("purchase_price");
                var q = quote(price, purchase, rs.getInt("sell_rate_bp"), rs.getInt("sell_fee_bp"), PropertyIncome.net(income, maintenance));
                Map<String, Object> quote = new LinkedHashMap<>();
                putQuote(quote, q, price, purchase);
                quote.put("paybackMinutes", q.paybackMinutes());
                m.put("sellQuote", quote);
                Instant availableAt = resaleAvailableAt(rs.getObject("created_at", OffsetDateTime.class).toInstant());
                m.put("_resaleAvailableAt", availableAt != null && now.isBefore(availableAt) ? availableAt : null);
                m.put("_activeLoans", rs.getLong("active_loans"));
                m.put("_overdueLoans", rs.getLong("overdue_loans"));
                return m;
            }).list();

        for (var m : rows) {
            long activeLoans = (long) m.remove("_activeLoans"), overdueLoans = (long) m.remove("_overdueLoans");
            Instant resaleAt = (Instant) m.remove("_resaleAvailableAt");
            List<Map<String, Object>> blockers = new ArrayList<>();
            if (activeLoans > 0) blockers.add(blocker("PROPERTY_COLLATERALIZED",
                    overdueLoans > 0 ? "연체 중인 대출의 담보예요. 먼저 갚아 주세요." : "대출 담보로 잡힌 집이에요. 먼저 갚아 주세요.",
                    Map.of("loanStatus", overdueLoans > 0 ? "OVERDUE" : "ACTIVE", "activeLoans", activeLoans)));
            if (resaleAt != null) blockers.add(blocker("PROPERTY_RESALE_COOLDOWN", "산 지 얼마 안 된 집은 조금 뒤에 팔 수 있어요.",
                    Map.of("availableAt", resaleAt.toString())));
            m.put("canSell", blockers.isEmpty());
            m.put("sellBlockers", blockers);
        }
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("serverTime", now.toString());
        body.put("maxProperties", properties.maxHeld());
        body.put("heldProperties", rows.stream().filter(row -> !"FARM".equals(row.get("propertyClass"))).count());
        body.put("items", rows);
        return body;
    }

    private static Map<String, Object> blocker(String code, String message, Map<String, Object> details) {
        Map<String, Object> b = new LinkedHashMap<>();
        b.put("code", code);
        b.put("message", message);
        b.put("details", details);
        return b;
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
    public record Held(UUID asset, UUID owner, String lifecycle, boolean released, String name, long basePrice, long purchasePrice,
            long income, long maintenance, int sellRateBp, int sellFeeBp, int capMinutes, Instant cursor, Instant purchasedAt) {
        boolean active() { return "ACTIVE".equals(lifecycle); }
    }

    /** 부동산 owned_assets · property_instances 행을 잠그고 읽는다. 없으면 null. 호출자가 players 행을 먼저 잠근다. */
    public Held lock(UUID asset) {
        return db.sql("""
            SELECT oa.id, oa.owner_player_id, oa.lifecycle_status, pi.released_at IS NOT NULL AS released, pp.name, pp.base_price, pi.purchase_price,
                   COALESCE(pp.income_per_minute,c.income_per_minute) AS income_per_minute, COALESCE(pp.maintenance_per_minute,c.maintenance_per_minute) AS maintenance_per_minute, c.sell_rate_bp, c.sell_fee_bp, c.offline_cap_minutes,
                   pi.income_calculated_at, pi.created_at AS purchased_at
            FROM owned_assets oa
            JOIN property_instances pi ON pi.owned_asset_id = oa.id
            JOIN property_parcels pp ON pp.id = pi.parcel_id
            JOIN property_class_configs c ON c.property_class = pp.property_class
            WHERE oa.id = ? AND oa.asset_type = 'PROPERTY'
            FOR UPDATE OF oa, pi
            """).param(asset).query((rs, i) -> new Held(rs.getObject("id", UUID.class), rs.getObject("owner_player_id", UUID.class),
                rs.getString("lifecycle_status"), rs.getBoolean("released"), rs.getString("name"), rs.getLong("base_price"),
                rs.getLong("purchase_price"), rs.getLong("income_per_minute"), rs.getLong("maintenance_per_minute"), rs.getInt("sell_rate_bp"),
                rs.getInt("sell_fee_bp"), rs.getInt("offline_cap_minutes"),
                rs.getObject("income_calculated_at", OffsetDateTime.class).toInstant(),
                rs.getObject("purchased_at", OffsetDateTime.class).toInstant())).optional().orElse(null);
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
        s = new PropertyIncome.Settlement(s.wholeMinutes(), com.ssafy.seoulisland.economy.DevelopmentIncomeBonus.apply(db, p,
                com.ssafy.seoulisland.economy.CoinReasonType.PROPERTY_INCOME, s.amount()), s.cursor());
        if (s.amount() > 0) {
            long after = PropertyIncome.add(balance(p), s.amount());
            db.sql("UPDATE players SET coin_balance=?,row_version=row_version+1,updated_at=now() WHERE id=?").params(after, p).update();
            db.sql("""
                INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id,leg_type)
                VALUES(?,?,?,?,'PROPERTY_INCOME',?,?,'INCOME_CREDIT')
                """).params(UUID.randomUUID(), p, s.amount(), after, row.asset, op).update();
            // 부동산 수입도 수입 원장에 남긴다 (2번작업 5단계 · IncomeSource.PROPERTY)
            if (income != null)
                income.record(p, com.ssafy.seoulisland.economy.IncomeSource.PROPERTY, s.amount(), s.amount(),
                        com.ssafy.seoulisland.economy.IncomeFatigue.FULL_BPS, now);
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
            if (!loans.isEmpty())
                throw new ApiProblem(409, "PROPERTY_COLLATERALIZED", "대출 담보로 잡힌 집은 팔 수 없어요. 먼저 갚아 주세요.", Map.of("loans", loans));
            // 재판매 대기 (기본 꺼짐): 산 시각은 잠근 DB 행에서만 읽는다 — 요청 값은 쓰지 않는다
            Instant availableAt = resaleAvailableAt(row.purchasedAt);
            if (availableAt != null && now.isBefore(availableAt))
                throw new ApiProblem(409, "PROPERTY_RESALE_COOLDOWN", "산 지 얼마 안 된 집은 조금 뒤에 팔 수 있어요.",
                        Map.of("availableAt", availableAt.toString()));

            var income = settle(p, row, now, op);
            var q = quote(row.basePrice, row.purchasePrice, row.sellRateBp, row.sellFeeBp, PropertyIncome.net(row.income, row.maintenance));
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
            putQuote(body, q, row.basePrice, row.purchasePrice);
            body.put("settledIncome", income.amount());
            body.put("coinBalance", balance);
            return body;
        });
    }

    // --- 운영: 중지 · 재개 ---------------------------------------------------

    /** 부동산 운영 중지. 그때까지의 수익은 정산하고 커서를 지금으로 옮긴다. 중지 기간에는 수익이 0 이다. */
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

    /** 운영 재개. 커서를 지금으로 재설정해 중지 기간 수익을 주지 않는다. */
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
