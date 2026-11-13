package com.ssafy.seoulisland.property;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.island.IslandBroadcast;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;
import com.ssafy.seoulisland.shop.ItemCatalog;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * MVP 5 집·부동산. 가격·소유자·공간은 모두 서버가 정하고, 클라이언트는 필지·공간 id 만 보낸다.
 *
 * <p>잠금 순서는 모든 쓰기에서 같다: players 행 → (구매) parcel 행 → (배치) space 행.
 * players 행을 먼저 잡는 것은 {@link BusinessOperations} 의 약속이고, 같은 사람의 겹친 요청도 여기서 줄 선다.
 * 서로 다른 사람이 같은 필지를 사면 parcel 행 잠금에서 줄 서고, 늦은 쪽은 이미 팔린 것을 본다.
 * 마지막 안전장치는 "지금 누가 가진 집"(released_at IS NULL) 안에서의 parcel_id 유일 조건이다 (V24).
 * 판매·압류로 끝난 집은 {@link #terminate} 로 풀려 같은 필지를 다시 분양한다. 판매·압류의 정책 검사와
 * 수익 정산은 {@link PropertyEconomyService} 와 대출 압류가 먼저 한다.
 *
 * <p>목록·내 부동산 조회는 {@link PropertyEconomyService} 가 한다.
 *
 * <p>남의 공간은 존재 여부도 알려 주지 않는다 (404).
 */
@Service
@org.springframework.boot.context.properties.EnableConfigurationProperties(PropertyEconomyProperties.class)
public class PropertyService {
    private static final String FURNITURE_CODE_PREFIX = "MVP5_FURNITURE_";
    // 방 크기 · 놓을 수 없는 칸 · 가구 수는 집 단계(space_instances.home_level)마다 HomeSiteRules.room · level (shared/home-sites.json levels).
    //  배치형 단독주택이 아닌 집은 늘 1단계 = 예전 고정 방 (가운데 |x| ≤ 4.1, -3.1 ≤ z ≤ 3.0 · 40개)
    /** 요청 하나에 받는 가구 수 상한 (가장 큰 집 5단계). 단계별 실제 한도는 validate 가 본다 */
    static final int MAX_PLACEMENTS = 120;
    /** 섬 밖 좌표를 막는 넉넉한 상한. 실제로 걸을 수 있는 자리인지는 프론트가 다시 확인한다. */
    static final double MAX_WORLD = 10_000;

    private final JdbcClient db;
    private final BusinessOperations operations;
    private final ItemCatalog catalog;
    private final JsonMapper json;
    private final PropertyClock clock;
    private final PropertyVisits visits;
    private final ApplicationEventPublisher events;
    private final HomeSiteRules homes;
    /** 보유 한도 · 층 추가 수 등 매매 조건 (app.property.*) */
    private final PropertyEconomyProperties config;

    /** 농장 빌딩 텃밭(FARM)은 5개 한도와 따로 한 사람당 하나 — 더 키우려면 칸 넓히기 (4 → 16칸). 이미 더 가진 주민은 그대로 */
    public static final int MAX_FARMS = 1;

    public PropertyService(JdbcClient db, BusinessOperations operations, ItemCatalog catalog, JsonMapper json, PropertyClock clock, PropertyVisits visits,
            ApplicationEventPublisher events, HomeSiteRules homes, PropertyEconomyProperties config) {
        this.db = db; this.operations = operations; this.catalog = catalog; this.json = json; this.clock = clock; this.visits = visits; this.events = events; this.homes = homes;
        this.config = config;
    }

    /** 한 플레이어가 동시에 보유할 수 있는 부동산 수 (ACTIVE · SUSPENDED, 아직 풀리지 않은 것 · 텃밭 · 상점 제외). `app.property.max-held` */
    public int maxHeld() { return config.maxHeld(); }

    /** floor: 0 = 1층, 1 = 2층 (2층집만) · shelf: 받침 가구의 몇 번째 단에 올린 소품인지 (0 = 윗면 · 1, 2 = 위 선반) */
    public record Placement(String itemId, double x, double z, int rot, int floor, int shelf) {
        public Placement(String itemId, double x, double z, int rot) { this(itemId, x, z, rot, 0, 0); }
        public Placement(String itemId, double x, double z, int rot, int floor) { this(itemId, x, z, rot, floor, 0); }
    }

    // --- 구매 ----------------------------------------------------------------

    /** 최초 분양 구매. 결제·자산·소유권·공간 생성을 한 트랜잭션에서 처리하고, 하나라도 실패하면 전부 되돌린다. */
    @Transactional
    public BusinessOperations.Result purchase(UUID account, UUID parcelId, String key) {
        return purchase(account, parcelId, key, null);
    }

    /** expectedPrice: 호출자가 판단에 쓴 가격 (선택). 같은 키 재전송은 처음 결과 그대로 (BusinessOperations). 한 트랜잭션 */
    @Transactional
    public BusinessOperations.Result purchase(UUID account, UUID parcelId, String key, Long expectedPrice) {
        UUID p = player(account, true);
        return operations.execute(p, "PROPERTY_BUY", key, "property:" + parcelId, 201, op -> buyParcel(p, parcelId, op, expectedPrice));
    }

    /**
     * 분양 한 건 (결제·자산·소유권·공간). 호출자는 같은 트랜잭션에서 p 의 players 행을 잠그고
     * {@link BusinessOperations} 작업(op) 안에서 부른다. 주택담보대출은 대출금을 먼저 넣고 이걸 부른다.
     * 보유 한도({@link #maxHeld()})는 현금·담보 구매가 함께 쓰는 여기서만 검사한다.
     * 매 구매는 새 property_instances 행이고, 수익 커서는 지금(DB 시각)에서 시작한다.
     * 새 공간은 빈 집으로 시작한다.
     */
    public Map<String, Object> buyParcel(UUID p, UUID parcelId, UUID op) {
        return buyParcel(p, parcelId, op, null);
    }

    /** expectedPrice 가 있으면 잠근 매물 가격과 같아야 결제한다 (판단 → 결제 사이 가격 변경 차단) */
    public Map<String, Object> buyParcel(UUID p, UUID parcelId, UUID op, Long expectedPrice) {
        var parcel = db.sql("SELECT base_price, sale_status, property_type, property_class FROM property_parcels WHERE id=? AND property_class NOT IN ('SHOP','FARMLAND') AND parcel_code NOT LIKE 'FARMISLAND-F%' FOR UPDATE")
                .param(parcelId).query((rs, i) -> new Object[] {rs.getLong(1), rs.getString(2), rs.getString(3), rs.getString(4)}).optional()
                .orElseThrow(() -> new ApiProblem(404, "PARCEL_NOT_FOUND", "없는 집입니다."));
        long price = (long) parcel[0];
        if (expectedPrice != null && expectedPrice != price)
            throw new ApiProblem(409, "PRICE_CHANGED", "판단 때와 집값이 다릅니다. 최신 가격을 다시 확인해 주세요.", Map.of("price", price, "expectedPrice", expectedPrice));
        var owner = db.sql("""
            SELECT oa.owner_player_id FROM property_instances pi JOIN owned_assets oa ON oa.id = pi.owned_asset_id
            WHERE pi.parcel_id=? AND pi.released_at IS NULL
            """).param(parcelId).query(UUID.class).optional();
        if (owner.isPresent())
            throw owner.get().equals(p)
                    ? new ApiProblem(409, "ALREADY_OWNED", "이미 가진 집입니다.")
                    : new ApiProblem(409, "PARCEL_SOLD", "다른 주민이 먼저 산 집입니다.");
        if (!"AVAILABLE".equals(parcel[1]))
            throw new ApiProblem(409, "PARCEL_NOT_FOR_SALE", "지금은 팔지 않는 집입니다.");
        long held = heldCount(p);
        int maxHeld = maxHeld();
        if (!"FARM".equals(parcel[3]) && held >= maxHeld)
            throw new ApiProblem(409, "PROPERTY_LIMIT_REACHED", "텃밭을 뺀 부동산은 " + maxHeld + "개까지 가질 수 있어요. 하나를 팔고 다시 사 주세요.",
                    Map.of("maxProperties", maxHeld, "heldProperties", held));
        if ("FARM".equals(parcel[3])) {
            long farms = heldFarms(p);
            if (farms >= MAX_FARMS) throw farmLimit(farms);
        }
        long balance = db.sql("SELECT coin_balance FROM players WHERE id=?").param(p).query(Long.class).single();
        if (balance < price)
            throw new ApiProblem(422, "INSUFFICIENT_COIN", "냥이 모자랍니다.", Map.of("price", price, "coinBalance", balance));

        long after = db.sql("UPDATE players SET coin_balance=coin_balance-?,row_version=row_version+1,updated_at=now() WHERE id=? RETURNING coin_balance")
                .params(price, p).query(Long.class).single();
        UUID asset = UUID.randomUUID(), space = UUID.randomUUID();
        db.sql("INSERT INTO owned_assets(id,asset_type,owner_player_id,lifecycle_status,tradable) VALUES(?,'PROPERTY',?,'ACTIVE',FALSE)")
                .params(asset, p).update();
        db.sql("INSERT INTO property_instances(owned_asset_id,parcel_id,property_type,purchase_price,income_calculated_at) VALUES(?,?,?,?,?)")
                .params(asset, parcelId, parcel[2], price, java.sql.Timestamp.from(clock.now())).update();
        db.sql("INSERT INTO space_instances(id,property_asset_id) VALUES(?,?)").params(space, asset).update();
        db.sql("INSERT INTO asset_transfers(id,asset_id,to_player_id,transfer_type,business_operation_id) VALUES(?,?,?,'CREATE',?)")
                .params(UUID.randomUUID(), asset, p, op).update();
        db.sql("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id) VALUES(?,?,?,?,'PROPERTY_BUY',?,?)")
                .params(UUID.randomUUID(), p, -price, after, asset, op).update();
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("operationId", op);
        body.put("propertyId", asset);
        body.put("parcelId", parcelId);
        body.put("spaceId", space);
        body.put("price", price);
        body.put("coinBalance", after);
        List<Integer> released = releaseFloorsIfSoldOut(parcelId);
        if (!released.isEmpty()) body.put("releasedFloors", released);
        return body;
    }

    /** 다 팔리면 한 번에 더 푸는 층 수 (`app.property.release-floors`, 기본 3) */
    public int releaseFloors() { return config.releaseFloors(); }
    /** 세대 필지 코드 = 건물 코드 + '-' + 호수 (SONGPA-APT1-501) · 호수 = 층 × 100 + 순번 */
    private static final String UNIT_CODE = "pp.parcel_code LIKE pp.building_code || '-%' AND substr(pp.parcel_code, length(pp.building_code) + 2) ~ '^[0-9]{3,4}$'";
    private static final String UNIT_NO = "substr(pp.parcel_code, length(pp.building_code) + 2)::int";

    /**
     * 송파 아파트 · 오피스텔: 방금 산 세대의 건물에 남은 분양 세대가 없으면 꼭대기 바로 윗층부터 {@link #releaseFloors()}개 층을 더 분양한다.
     * 새 세대는 꼭대기 층 세대를 본뜬다 (같은 값 · 같은 기본 가구 · 층당 세대 수). 호수 = 층 × 100 + 순번 (SONGPA-APT1-601 · 601호).
     * 건물마다 advisory lock 으로 한 줄로 세워서, 마지막 두 세대가 동시에 팔려도 한 번만 푼다 (구매 행을 넣은 뒤에 잠그므로 늦게 잠근 쪽이 둘 다 팔린 걸 본다).
     * 층 수는 서버 매물이 정본 — 프론트는 매물 목록의 가장 높은 층만큼 건물 · 엘리베이터를 그린다 (residences.js setResidenceFloors).
     *
     * @return 새로 푼 층 (안 풀었으면 빈 목록)
     */
    List<Integer> releaseFloorsIfSoldOut(UUID parcelId) {
        String building = db.sql("SELECT building_code FROM property_parcels pp WHERE id=? AND " + RESIDENCE_UNIT)
                .param(parcelId).query(String.class).optional().orElse(null);
        if (building == null) return List.of();
        return releaseBuildingFloorsIfSoldOut(building);
    }

    private static final String RESIDENCE_UNIT = "pp.exterior_style IN ('APT_SONGPA','OFFICE_SONGPA') AND " + UNIT_CODE;

    /**
     * 이미 다 팔린 송파 건물도 윗층을 푼다 ({@link ResidenceFloorSweep} 이 서버 뜰 때 부름).
     * 구매할 때만 보면 이 기능 전에 다 팔린 건물은 더 살 세대가 없어서 영영 안 풀린다.
     *
     * @return 건물 코드 → 새로 푼 층 (푼 건물만)
     */
    @Transactional
    public Map<String, List<Integer>> releaseSoldOutResidenceFloors() {
        Map<String, List<Integer>> out = new LinkedHashMap<>();
        for (String building : db.sql("SELECT DISTINCT pp.building_code FROM property_parcels pp WHERE " + RESIDENCE_UNIT + " ORDER BY 1")
                .query(String.class).list()) {
            List<Integer> floors = releaseBuildingFloorsIfSoldOut(building);
            if (!floors.isEmpty()) out.put(building, floors);
        }
        return out;
    }

    private List<Integer> releaseBuildingFloorsIfSoldOut(String building) {
        db.sql("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))").param("residence-floors:" + building).query((rs, i) -> 1).single();
        long unsold = db.sql("""
            SELECT count(*) FROM property_parcels pp WHERE pp.building_code=? AND pp.sale_status='AVAILABLE'
              AND NOT EXISTS (SELECT 1 FROM property_instances pi WHERE pi.parcel_id=pp.id AND pi.released_at IS NULL)
            """).param(building).query(Long.class).single();
        if (unsold > 0) return List.of();
        Integer top = db.sql("SELECT max(" + UNIT_NO + " / 100) FROM property_parcels pp WHERE building_code=? AND " + UNIT_CODE)
                .param(building).query(Integer.class).single();
        if (top == null) return List.of();
        int floors = releaseFloors();
        db.sql("""
            INSERT INTO property_parcels(id, parcel_code, name, district, property_type, property_class, base_price, sale_status, furniture_allowance, sort_order,
                development_stage, exterior_style, income_per_minute, maintenance_per_minute, building_code, unit_label, description)
            SELECT gen_random_uuid(), pp.building_code || '-' || (f * 100 + u.slot), regexp_replace(pp.name, '[0-9]+호$', (f * 100 + u.slot) || '호'), pp.district,
                pp.property_type, pp.property_class, pp.base_price, 'AVAILABLE', pp.furniture_allowance, pp.sort_order,
                pp.development_stage, pp.exterior_style, pp.income_per_minute, pp.maintenance_per_minute, pp.building_code, (f * 100 + u.slot) || '호',
                regexp_replace(pp.description, '[0-9]+층', f || '층')
            FROM property_parcels pp
            CROSS JOIN LATERAL (SELECT {no} % 100 AS slot) u
            CROSS JOIN generate_series(?::int + 1, ?::int + ?::int) f
            WHERE pp.building_code=? AND {code} AND {no} / 100 = ?
            ON CONFLICT DO NOTHING
            """.replace("{no}", UNIT_NO).replace("{code}", UNIT_CODE)).params(top, top, floors, building, top).update();
        return java.util.stream.IntStream.rangeClosed(top + 1, top + floors).boxed().toList();
    }

    /** 지금 보유 중인 부동산 수 (보유 한도용). SUSPENDED 도 센다. */
    /** 가진 텃밭 수 (FARM 등급 · 운영 중지 포함) */
    public long heldFarms(UUID p) {
        return db.sql("""
            SELECT count(*) FROM owned_assets oa JOIN property_instances pi ON pi.owned_asset_id = oa.id AND pi.released_at IS NULL JOIN property_parcels pp ON pp.id=pi.parcel_id AND pp.property_class='FARM'
            WHERE oa.owner_player_id=? AND oa.asset_type='PROPERTY' AND oa.lifecycle_status IN ('ACTIVE','SUSPENDED')
            """).param(p).query(Long.class).single();
    }

    public static ApiProblem farmLimit(long held) {
        return new ApiProblem(409, "FARM_LIMIT_REACHED", "텃밭은 한 사람당 하나만 가질 수 있어요. 가진 텃밭을 넓혀 보세요.",
                Map.of("maxFarms", MAX_FARMS, "heldFarms", held));
    }

    public long heldCount(UUID p) {
        return db.sql("""
            SELECT count(*) FROM owned_assets oa JOIN property_instances pi ON pi.owned_asset_id = oa.id AND pi.released_at IS NULL JOIN property_parcels pp ON pp.id=pi.parcel_id AND pp.property_class NOT IN ('SHOP','FARM')
            WHERE oa.owner_player_id=? AND oa.asset_type='PROPERTY' AND oa.lifecycle_status IN ('ACTIVE','SUSPENDED')
            """).param(p).query(Long.class).single();
    }

    /**
     * 보유 종료 공통 단계 (판매·압류). 정책 검사는 하지 않는다 — 호출자가 소유자·담보를 먼저 확인하고
     * 미수령 수익을 정산한 뒤, 같은 트랜잭션에서 부동산 행을 잠근 채로 부른다.
     * 소유 자산을 BURNED 로 닫고, 필지를 다시 분양할 수 있게 풀고, 가구 배치와 그 집에 들어가 있던 기록을 지운다.
     * 산 가구(inventory_stacks)는 그대로 둔다.
     *
     * @return 풀린 필지 이름 (이미 풀린 집이면 null)
     */
    public String terminate(UUID propertyAsset) {
        var name = db.sql("""
            SELECT pp.name FROM property_instances pi JOIN property_parcels pp ON pp.id = pi.parcel_id
            WHERE pi.owned_asset_id=? AND pi.released_at IS NULL FOR UPDATE OF pi
            """).param(propertyAsset).query(String.class).optional();
        if (name.isEmpty()) return null;
        db.sql("UPDATE property_instances SET released_at=? WHERE owned_asset_id=?").params(java.sql.Timestamp.from(clock.now()), propertyAsset).update();
        db.sql("UPDATE owned_assets SET lifecycle_status='BURNED',row_version=row_version+1,updated_at=now() WHERE id=?").param(propertyAsset).update();
        // 안에 있던 사람(주인 · 초대 손님)은 들어가기 전 섬 위치로 돌려 둔다 → 나가기 · 재접속이 그 자리로 (V51 상점 정리와 같은 식)
        db.sql("""
            UPDATE players p SET last_position=presence.return_position,row_version=p.row_version+1,updated_at=now()
            FROM player_space_presence presence JOIN space_instances si ON si.id=presence.space_id
            WHERE p.id=presence.player_id AND si.property_asset_id=?
            """).param(propertyAsset).update();
        db.sql("DELETE FROM player_space_presence WHERE space_id IN (SELECT id FROM space_instances WHERE property_asset_id=?)").param(propertyAsset).update();
        db.sql("DELETE FROM placed_assets WHERE space_id IN (SELECT id FROM space_instances WHERE property_asset_id=?)").param(propertyAsset).update();
        // 배치형 단독주택: 섬 위 집을 내림 (커밋 뒤 같은 섬 모두에게 — IslandBroadcastRelay)
        if (db.sql("DELETE FROM home_placements WHERE property_asset_id=?").param(propertyAsset).update() > 0)
            events.publishEvent(new IslandBroadcast(Map.of("t", "home", "op", "del", "propertyId", propertyAsset.toString())));
        return name.get();
    }

    /** 기본 가구와 별도로 구매한 가구를 기존 inventory_stacks에 기록한다. */
    @Transactional
    public BusinessOperations.Result purchaseFurniture(UUID account, String itemId, String key) {
        UUID p = player(account, true);
        ItemCatalog.Item item = catalog.item(itemId);
        if (!item.furnitureKind() || item.reward())
            throw new ApiProblem(400, "INVALID_FURNITURE", "구매할 수 없는 가구입니다.");
        return operations.execute(p, "FURNITURE_BUY", key, "furniture:" + itemId, 201, op -> {
            long price = item.price();
            long balance = db.sql("SELECT coin_balance FROM players WHERE id=?").param(p).query(Long.class).single();
            if (balance < price)
                throw new ApiProblem(422, "INSUFFICIENT_COIN", "냥이 모자랍니다.", Map.of("price", price, "coinBalance", balance));

            String code = FURNITURE_CODE_PREFIX + itemId;
            db.sql("""
                INSERT INTO item_definitions(code,name,item_type,base_price,stackable,tradable)
                VALUES(?,?,'FURNITURE',?,TRUE,FALSE) ON CONFLICT(code) DO NOTHING
                """).params(code, item.name(), price).update();
            UUID definition = db.sql("SELECT id FROM item_definitions WHERE code=? AND item_type='FURNITURE'")
                    .param(code).query(UUID.class).single();
            int quantity = db.sql("""
                INSERT INTO inventory_stacks(player_id,item_definition_id,quantity)
                VALUES(?,?,1) ON CONFLICT(player_id,item_definition_id)
                DO UPDATE SET quantity=inventory_stacks.quantity+1,row_version=inventory_stacks.row_version+1
                RETURNING quantity
                """).params(p, definition).query(Integer.class).single();
            long after = db.sql("UPDATE players SET coin_balance=coin_balance-?,row_version=row_version+1,updated_at=now() WHERE id=? RETURNING coin_balance")
                    .params(price, p).query(Long.class).single();
            db.sql("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id) VALUES(?,?,?,?,'SHOP_PURCHASE',?,?)")
                    .params(UUID.randomUUID(), p, -price, after, definition, op).update();
            return Map.of("itemId", itemId, "quantity", quantity, "price", price, "coinBalance", after);
        });
    }

    // --- 공간 입장·퇴장 ------------------------------------------------------

    /**
     * 내 공간에 들어간다. 돌아갈 섬 위치를 서버에 남기고 마지막 위치도 그 자리로 둔다.
     * 그래서 공간 안에서 창을 닫아도 다시 들어오면 들어가기 전 자리에서 이어진다.
     * 이미 어떤 공간에 있으면 처음 들어갈 때의 섬 위치를 그대로 둔다.
     */
    @Transactional
    public Map<String, Object> enter(UUID account, UUID spaceId, Map<String, Double> returnPosition) {
        UUID p = player(account, true);
        Space s = readableSpace(p, spaceId, true);
        String position = json.writeValueAsString(returnPosition);
        db.sql("""
            INSERT INTO player_space_presence(player_id,space_id,return_position) VALUES(?,?,CAST(? AS jsonb))
            ON CONFLICT (player_id) DO UPDATE SET space_id=EXCLUDED.space_id, entered_at=now()
            """).params(p, spaceId, position).update();
        db.sql("""
            UPDATE players SET last_position=(SELECT return_position FROM player_space_presence WHERE player_id=?),
                   row_version=row_version+1, updated_at=now() WHERE id=?
            """).params(p, p).update();
        Map<String, Object> body = layout(s);
        body.put("canEdit", s.owner.equals(p));
        if (!s.owner.equals(p)) body.put("furnitureAllowance", Map.of());
        body.put("returnPosition", presenceOf(p).get("returnPosition"));
        return body;
    }

    /**
     * 공간에서 나온다. 들어가기 전 섬 위치를 돌려준다. 이미 나왔으면 마지막 위치를 그대로 돌려준다 (재시도 안전).
     * 안에 있는 동안 집이 팔리거나 압류됐으면(terminate 가 기록을 지우고 섬 위치를 돌려 둠) 404 대신 그 위치를 준다.
     */
    @Transactional
    public Map<String, Object> exit(UUID account, UUID spaceId) {
        UUID p = player(account, true);
        var stored = db.sql("SELECT return_position::text FROM player_space_presence WHERE player_id=? AND space_id=?")
                .params(p, spaceId).query(String.class).optional();
        if (stored.isEmpty() && !ended(spaceId)) readableSpace(p, spaceId, false);
        if (stored.isPresent()) {
            db.sql("UPDATE players SET last_position=CAST(? AS jsonb),row_version=row_version+1,updated_at=now() WHERE id=?")
                    .params(stored.get(), p).update();
            db.sql("DELETE FROM player_space_presence WHERE player_id=?").param(p).update();
        }
        String last = db.sql("SELECT last_position::text FROM players WHERE id=?").param(p).query(String.class).optional().orElse(null);
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("spaceId", spaceId);
        body.put("returnPosition", last == null ? null : json.readTree(last));
        return body;
    }

    /** 팔리거나 압류돼 보유가 끝난 집의 공간인지 (없는 공간이면 false) */
    private boolean ended(UUID spaceId) {
        return db.sql("""
            SELECT pi.released_at IS NOT NULL FROM space_instances si JOIN property_instances pi ON pi.owned_asset_id=si.property_asset_id
            WHERE si.id=?
            """).param(spaceId).query(Boolean.class).optional().orElse(false);
    }

    /** 재접속 복구: 지금 들어가 있는 공간. 없으면 null. 공간을 잃었으면(소유권 이전 등) 기록을 지우고 null. */
    @Transactional
    public Map<String, Object> presence(UUID account) {
        UUID p = player(account, true);
        Map<String, Object> current = presenceOf(p);
        if (current == null) return null;
        if (!visits.allowed(p, (UUID) current.get("spaceId"))) {
            db.sql("DELETE FROM player_space_presence WHERE player_id=?").param(p).update();
            return null;
        }
        return current;
    }

    private Map<String, Object> presenceOf(UUID p) {
        return db.sql("SELECT space_id, return_position::text AS pos FROM player_space_presence WHERE player_id=?").param(p)
                .query((rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("spaceId", rs.getObject("space_id"));
                    m.put("returnPosition", json.readTree(rs.getString("pos")));
                    return m;
                }).optional().orElse(null);
    }

    // --- 가구 배치 -----------------------------------------------------------

    @Transactional(readOnly = true)
    public Map<String, Object> placements(UUID account, UUID spaceId) {
        UUID p = player(account, false);
        Space s = readableSpace(p, spaceId, false);
        var result = layout(s);
        result.put("canEdit",s.owner.equals(p));
        if (!s.owner.equals(p)) result.put("furnitureAllowance",Map.of());
        return result;
    }

    /**
     * 배치 전체를 한 번에 바꾼다. 클라이언트가 본 {@code layoutVersion} 이 지금과 다르면 409 STALE_VERSION.
     * 놓을 수 있는 가구와 개수는 필지의 기본 가구(furniture_allowance)로 서버가 정한다.
     */
    @Transactional
    public Map<String, Object> saveLayout(UUID account, UUID spaceId, long layoutVersion, List<Placement> items) {
        UUID p = player(account, true);
        Space s = ownedSpace(p, spaceId, true);
        if (s.version != layoutVersion)
            throw new ApiProblem(409, "STALE_VERSION", "다른 곳에서 배치가 바뀌었습니다. 다시 불러와 주세요.",
                    Map.of("layoutVersion", s.version));
        validate(items, effectiveAllowance(s), s.homeLevel);
        requireAquariumRoom(spaceId, items);
        db.sql("DELETE FROM placed_assets WHERE space_id=?").param(spaceId).update();
        for (int i = 0; i < items.size(); i++) {
            Placement it = items.get(i);
            db.sql("INSERT INTO placed_assets(id,space_id,item_code,position_x,position_z,rotation_quarter,sort_order,floor,shelf) VALUES(?,?,?,?,?,?,?,?,?)")
                    .params(UUID.randomUUID(), spaceId, it.itemId(), round(it.x()), round(it.z()), it.rot(), i, it.floor(), it.shelf()).update();
        }
        db.sql("UPDATE space_instances SET layout_version=layout_version+1,updated_at=now() WHERE id=?").param(spaceId).update();
        return layout(ownedSpace(p, spaceId, false));
    }

    /** 수족관을 치우거나 작은 것으로 바꿔 넣어 둔 물고기가 (칸 · 길이 제한으로) 다 못 들어가면 저장하지 않는다 (물고기가 갈 곳이 없어짐) */
    private void requireAquariumRoom(UUID spaceId, List<Placement> items) {
        List<AquariumRules.Fish> fish = db.sql("SELECT id, length_cm FROM sea_fish_catches WHERE aquarium_space_id=? AND status IN ('AQUARIUM','SOLD')")
                .param(spaceId).query((rs, i) -> new AquariumRules.Fish(rs.getString("id"), rs.getDouble("length_cm"))).list();
        if (fish.isEmpty()) return;
        List<String> tanks = items.stream().map(Placement::itemId).filter(AquariumRules::isAquarium).toList();
        if (AquariumRules.pack(tanks, fish).isEmpty())
            throw new ApiProblem(409, "AQUARIUM_NOT_EMPTY", "수족관에 물고기가 있어요. 물고기를 먼저 꺼낸 뒤 수족관을 치우거나 바꿔 주세요.",
                    Map.of("fish", fish.size(), "used", AquariumRules.usedSlots(fish), "capacity", AquariumRules.capacity(tanks)));
    }

    /** 공간 권한 (수족관 등 다른 기능용). edit=true 면 주인만 · 공간을 잠근다. 남의 · 없는 공간은 404. 호출자 트랜잭션 안에서 쓴다 */
    public record SpaceAccess(UUID spaceId, UUID owner, boolean canEdit) {}

    public SpaceAccess spaceAccess(UUID playerId, UUID spaceId, boolean edit) {
        Space s = findSpace(playerId, spaceId, edit, edit);
        return new SpaceAccess(s.id, s.owner, s.owner.equals(playerId));
    }

    private void validate(List<Placement> items, Map<String, Integer> allowance, int homeLevel) {
        var level = homes.level(homeLevel);
        if (items.size() > level.maxFurniture())
            throw new ApiProblem(400, "INVALID_PLACEMENT", "가구는 " + level.maxFurniture() + "개까지 놓을 수 있습니다.", Map.of("maxFurniture", level.maxFurniture()));
        Map<String, Integer> used = new HashMap<>();
        List<Placement> accepted = new ArrayList<>();
        // 층 (바닥 · 벽걸이 · 천장걸이 · 받침 위): 받침 위 소품인지는 배치 전체로 정한다 — 모르는 가구는 아래 고리에서 걸러짐
        Map<String, ItemCatalog.Item> known = new HashMap<>();
        for (var c : catalog.all()) if (c.furnitureKind()) known.put(c.id(), c);
        List<ItemCatalog.Placed> placed = items.stream().filter(p -> p.itemId() != null && known.containsKey(p.itemId()))
                .map(p -> new ItemCatalog.Placed(known.get(p.itemId()), p.x(), p.z(), Math.floorMod(p.rot(), 4), p.floor(), p.shelf())).toList();
        Map<Placement, String> layers = new java.util.IdentityHashMap<>();
        for (int i = 0, k = 0; i < items.size(); i++)
            if (items.get(i).itemId() != null && known.containsKey(items.get(i).itemId())) layers.put(items.get(i), ItemCatalog.placedLayer(placed, k++));
        for (Placement it : items) {
            if (it.itemId() == null || catalog.all().stream().noneMatch(c -> c.id().equals(it.itemId()) && c.furnitureKind()))
                throw new ApiProblem(400, "INVALID_PLACEMENT", "놓을 수 없는 물건입니다.", Map.of("itemId", String.valueOf(it.itemId())));
            if (it.floor() < 0 || it.floor() >= level.floors())
                throw new ApiProblem(400, "INVALID_PLACEMENT", "이 집에는 그 층이 없습니다.", Map.of("itemId", it.itemId(), "floor", it.floor()));
            var room = homes.room(homeLevel, it.floor());
            if (!Double.isFinite(it.x()) || !Double.isFinite(it.z()) || Math.abs(it.x()) > room.centerX() + 1e-9 || it.z() < room.centerMinZ() - 1e-9 || it.z() > room.centerMaxZ() + 1e-9)
                throw new ApiProblem(400, "INVALID_PLACEMENT", "방 밖에는 놓을 수 없습니다.", Map.of("itemId", it.itemId()));
            if (it.rot() < 0 || it.rot() > 3)
                throw new ApiProblem(400, "INVALID_PLACEMENT", "회전은 0~3(90도 단위)입니다.", Map.of("itemId", it.itemId()));
            if (it.shelf() < 0 || it.shelf() > 2)
                throw new ApiProblem(400, "INVALID_PLACEMENT", "선반 단은 0~2입니다.", Map.of("itemId", it.itemId()));
            var furniture = catalog.item(it.itemId());
            double hw = (it.rot() % 2 == 0 ? furniture.width() : furniture.depth()) / 2;
            double hd = (it.rot() % 2 == 0 ? furniture.depth() : furniture.width()) / 2;
            if (it.x() - hw < -room.edgeX() || it.x() + hw > room.edgeX() || it.z() - hd < -room.edgeZ() || it.z() + hd > room.edgeZ())
                throw new ApiProblem(400, "INVALID_PLACEMENT", "집 밖에는 놓을 수 없습니다.");
            if (furniture.wallGap(it.x(), it.z(), it.rot(), room.edgeX(), room.edgeZ()) > ItemCatalog.Item.WALL_REACH + 1e-6)
                throw new ApiProblem(400, "INVALID_PLACEMENT", "벽걸이 가구는 벽에 붙여 걸어 주세요.", Map.of("itemId", it.itemId()));
            for (var b : room.blocks())
                if (overlaps(it.x(), it.z(), hw, hd, b.x0(), b.x1(), b.z0(), b.z1()))
                    throw new ApiProblem(400, "INVALID_PLACEMENT", "출입구 · 계단이나 고정 가구와 겹칩니다.");
            for (Placement other : accepted) {
                if (other.floor() != it.floor()) continue;
                var otherFurniture = catalog.item(other.itemId());
                if (!ItemCatalog.clashes(layers.get(other), layers.get(it))) continue; // 바닥 · 벽걸이 · 천장걸이 · 받침 위는 서로 겹쳐도 됨 · 러그는 러그끼리도
                double ow = (other.rot() % 2 == 0 ? otherFurniture.width() : otherFurniture.depth()) / 2;
                double od = (other.rot() % 2 == 0 ? otherFurniture.depth() : otherFurniture.width()) / 2;
                if (overlaps(it.x(), it.z(), hw, hd, other.x() - ow, other.x() + ow, other.z() - od, other.z() + od))
                    throw new ApiProblem(400, "INVALID_PLACEMENT", "다른 가구와 겹칩니다.");
            }
            int count = used.merge(it.itemId(), 1, Integer::sum);
            if (count > allowance.getOrDefault(it.itemId(), 0))
                throw new ApiProblem(422, "FURNITURE_NOT_OWNED", "이 집에서 놓을 수 있는 개수를 넘었습니다.",
                        Map.of("itemId", it.itemId(), "allowed", allowance.getOrDefault(it.itemId(), 0)));
            accepted.add(it);
        }
    }

    private static boolean overlaps(double x, double z, double hw, double hd,
                                    double bx0, double bx1, double bz0, double bz1) {
        return x - hw < bx1 - 0.05 && x + hw > bx0 + 0.05
                && z - hd < bz1 - 0.05 && z + hd > bz0 + 0.05;
    }

    private static BigDecimal round(double v) { return BigDecimal.valueOf(v).setScale(2, java.math.RoundingMode.HALF_UP); }

    // --- 공통 ----------------------------------------------------------------

    private record Space(UUID id, UUID propertyId, UUID owner, String name, String propertyType, long version, JsonNode allowance, String exteriorStyle, int homeLevel, String wallpaper, String floor, Decor decor) {}
    /** 무늬 벽지 · 바닥 · 입구 문 · 계단 · 창문 모양 id (null 이면 기본 · HomeDecorService) */
    private record Decor(String wallpaperPattern, String floorPattern, String door, String stairs, String window) {}

    private Space readableSpace(UUID p, UUID spaceId, boolean lock) {
        return findSpace(p,spaceId,false,lock);
    }

    /** 세션 플레이어가 가진 공간만 찾는다. 남의 공간이거나 없으면 똑같이 404. */
    private Space ownedSpace(UUID p, UUID spaceId, boolean lock) {
        return findSpace(p,spaceId,true,lock);
    }

    private Space findSpace(UUID p, UUID spaceId, boolean ownerOnly, boolean lock) {
        // 공간/자산 잠금 뒤 권한 검사. 판매·철회와 입장이 서로 엇갈리지 않는다.
        Space s = db.sql("""
            SELECT si.id, oa.id AS property_id, oa.owner_player_id AS owner, pp.name, pi.property_type, si.layout_version, pp.furniture_allowance::text AS allowance, pp.exterior_style, si.home_level, si.wallpaper_color, si.floor_color, si.wallpaper_pattern, si.floor_pattern, si.door_style, si.stairs_style, si.window_style
            FROM space_instances si
            JOIN owned_assets oa ON oa.id = si.property_asset_id
            JOIN property_instances pi ON pi.owned_asset_id = oa.id
            JOIN property_parcels pp ON pp.id = pi.parcel_id
            WHERE si.id=? AND oa.asset_type='PROPERTY' AND oa.lifecycle_status='ACTIVE'
              AND pi.released_at IS NULL AND pp.development_stage='BUILT' AND pp.property_class<>'FARM'
            """ + (lock ? (ownerOnly ? " FOR UPDATE OF si,oa" : " FOR SHARE OF si,oa") : "")).param(spaceId)
                .query((rs, i) -> new Space(rs.getObject("id", UUID.class), rs.getObject("property_id", UUID.class), rs.getObject("owner", UUID.class), rs.getString("name"),
                        rs.getString("property_type"), rs.getLong("layout_version"), json.readTree(rs.getString("allowance")),rs.getString("exterior_style"), rs.getInt("home_level"), rs.getString("wallpaper_color"), rs.getString("floor_color"),
                        new Decor(rs.getString("wallpaper_pattern"), rs.getString("floor_pattern"), rs.getString("door_style"), rs.getString("stairs_style"), rs.getString("window_style"))))
                .optional().orElseThrow(() -> new ApiProblem(404, "SPACE_NOT_FOUND", "공간을 찾을 수 없습니다."));
        if (!s.owner.equals(p) && (ownerOnly || !visits.allowed(p,spaceId)))
            throw new ApiProblem(404,"SPACE_NOT_FOUND","공간을 찾을 수 없습니다.");
        return s;
    }

    /** 기본 가구는 집마다, 구매 가구는 전체 집에서 공유한다. 다른 집의 초과 배치만 구매 수량을 사용한다. */
    private Map<String, Integer> effectiveAllowance(Space s) {
        Map<String, Integer> allowed = new LinkedHashMap<>();
        s.allowance.properties().forEach(entry -> allowed.put(entry.getKey(), entry.getValue().asInt(0)));
        Map<String, Integer> purchased = new HashMap<>();
        db.sql("""
            SELECT i.code, stock.quantity FROM inventory_stacks stock
            JOIN item_definitions i ON i.id=stock.item_definition_id
            WHERE stock.player_id=? AND i.item_type='FURNITURE'
            """).param(s.owner).query((rs, i) -> Map.entry(rs.getString("code"), rs.getInt("quantity")))
                .list().forEach(entry -> {
                    if (entry.getKey().startsWith(FURNITURE_CODE_PREFIX))
                        purchased.put(entry.getKey().substring(FURNITURE_CODE_PREFIX.length()), entry.getValue());
                });
        // 꾸미기 상점과 집 안 가구 상점의 구매분을 함께 인정한다.
        db.sql("SELECT item_code,quantity FROM customization_stock WHERE player_id=?").param(s.owner)
                .query((rs, i) -> Map.entry(rs.getString(1), rs.getInt(2))).list().forEach(entry -> {
                    var item = catalog.all().stream().filter(candidate -> candidate.id().equals(entry.getKey())).findFirst().orElse(null);
                    if (item != null && item.furnitureKind()) purchased.merge(entry.getKey(), entry.getValue(), Integer::sum);
                });
        if (purchased.isEmpty()) return allowed;

        Map<String, Integer> usedElsewhere = new HashMap<>();
        db.sql("""
            SELECT pa.item_code, pp.furniture_allowance::text AS base, COUNT(*) AS used
            FROM placed_assets pa
            JOIN space_instances si ON si.id=pa.space_id
            JOIN owned_assets oa ON oa.id=si.property_asset_id
            JOIN property_instances pi ON pi.owned_asset_id=oa.id
            JOIN property_parcels pp ON pp.id=pi.parcel_id
            WHERE oa.owner_player_id=? AND oa.lifecycle_status='ACTIVE' AND si.id<>? AND pa.item_code IS NOT NULL
            GROUP BY si.id, pa.item_code, pp.furniture_allowance
            """).params(s.owner, s.id).query((rs, i) -> {
                String code = rs.getString("item_code");
                int base = json.readTree(rs.getString("base")).path(code).asInt(0);
                return Map.entry(code, Math.max(0, rs.getInt("used") - base));
            }).list().forEach(entry -> usedElsewhere.merge(entry.getKey(), entry.getValue(), Integer::sum));
        purchased.forEach((code, quantity) -> allowed.merge(code,
                Math.max(0, quantity - usedElsewhere.getOrDefault(code, 0)), Integer::sum));
        return allowed;
    }

    private Map<String, Object> layout(Space s) {
        var items = db.sql("""
            SELECT id, item_code, position_x, position_z, rotation_quarter, floor, shelf FROM placed_assets
            WHERE space_id=? ORDER BY sort_order, id
            """).param(s.id).query((rs, i) -> {
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("id", rs.getObject("id"));
                m.put("itemId", rs.getString("item_code"));
                m.put("x", rs.getBigDecimal("position_x").doubleValue());
                m.put("z", rs.getBigDecimal("position_z").doubleValue());
                m.put("rot", rs.getInt("rotation_quarter"));
                m.put("floor", rs.getInt("floor"));
                if (rs.getInt("shelf") > 0) m.put("shelf", rs.getInt("shelf"));
                return m;
            }).list();
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("spaceId", s.id);
        body.put("propertyId", s.propertyId);
        body.put("name", s.name);
        body.put("propertyType", s.propertyType);
        body.put("exteriorStyle",s.exteriorStyle);
        body.put("homeLevel", s.homeLevel); // 방 크기 · 층 수 (shared/home-sites.json levels — 배치형 단독주택만 2단계 이상)
        body.put("wallpaper", s.wallpaper); // 실내 벽 · 바닥 색 '#rrggbb' · null 이면 집 종류별 기본 (HomeDecorService · 논현 홈데코)
        body.put("floor", s.floor);
        body.put("wallpaperPattern", s.decor.wallpaperPattern);
        body.put("floorPattern", s.decor.floorPattern);
        body.put("door", s.decor.door);
        body.put("stairs", s.decor.stairs);
        body.put("window", s.decor.window);
        body.put("layoutVersion", s.version);
        body.put("furnitureAllowance", effectiveAllowance(s));
        body.put("items", new ArrayList<>(items));
        return body;
    }

    private UUID player(UUID account, boolean lock) {
        return db.sql("SELECT id FROM players WHERE account_id=?" + (lock ? " FOR UPDATE" : "")).param(account).query(UUID.class).optional()
                .orElseThrow(() -> new ApiProblem(401, "AUTH_REQUIRED", "플레이어를 찾을 수 없습니다."));
    }

    static Map<String, Double> position(Map<String, Object> raw) {
        if (raw == null) throw new ApiProblem(400, "INVALID_REQUEST", "returnPosition 이 필요합니다.");
        Map<String, Double> clean = new LinkedHashMap<>();
        for (String k : List.of("x", "z", "ry")) {
            if (!(raw.get(k) instanceof Number n) || !Double.isFinite(n.doubleValue()) || Math.abs(n.doubleValue()) > MAX_WORLD)
                throw new ApiProblem(400, "INVALID_REQUEST", "returnPosition." + k + " 는 숫자여야 합니다.");
            clean.put(k, n.doubleValue());
        }
        if (raw.size() != 3) throw new ApiProblem(400, "INVALID_REQUEST", "returnPosition 은 x, z, ry 만 받습니다.");
        return clean;
    }
}
