package com.ssafy.seoulisland.property;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.island.IslandBroadcast;
import com.ssafy.seoulisland.island.IslandPositions;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;

/**
 * 배치형 단독주택 (2026-10-26 기획): 단독주택을 사면 원하는 빈 땅에 직접 놓는다. 한 사람당 한 채.
 *
 * <ul>
 *   <li>사기: 집마다 새 필지(HOMESITE-…, 등급 HOME)를 만들고 기존 {@link PropertyService#buyParcel} 로 결제 · 소유 · 실내 공간 → 필지는 바로 판매 중지
 *       (FarmService 텃밭과 같은 방식). 그래서 판매 · 압류 · 무료 택시 · 입장 · 가구 배치는 기존 부동산 흐름 그대로다.</li>
 *   <li>놓기 · 옮기기 · 모양 · 색 바꾸기: 처음 놓기는 무료, 옮기면 이사비, 모양(박공집 · 둥근 오두막 · 비늘 지붕집) · 색만 바꾸면 색칠비 (shared/home-sites.json).
 *       서버가 다시 확인: 격자 · 칸 지도(빈 땅) · 지금 내 섬 위치 근처 · 다른 집과의 간격(advisory lock + 겹침 금지 제약).</li>
 *   <li>넓히기: 1~5단계 (4단계부터 2층집) — 동글스울 부동산 건물 안(섬에 알린 장소 shop:realty)에서만 · 한 단계씩, 낸 돈은 집값(필지 base_price · 담보 purchase_price)에 더해 판매 · 대출에 반영 (shared/home-sites.json levels).</li>
 *   <li>섬의 모두가 본다: 공개 목록 + 바뀌면 커밋 뒤 섬 알림 {t:home}. 판매 · 압류로 집이 끝나면 {@link PropertyService#terminate} 가 내린다.</li>
 * </ul>
 * 잠금 순서: players → 부동산 owned_assets → home_placements(advisory lock) — 판매(players → 부동산)와 같은 방향.
 */
@Service
public class HomeSiteService {
    public static final String PREFIX = "HOMESITE-";
    /** 집 넓히기를 할 수 있는 곳: 동글스울 부동산 건물 안 (프론트 interiorPlace 'shop:realty') */
    static final String REALTY = "shop:realty";
    private static final double EPS = 1e-6; // 저장 영역을 아주 조금 줄임: 딱 맞닿은 두 집(간격 정확히 gap)을 DB 겹침(&&, 경계 포함)이 막지 않게

    private final JdbcClient db;
    private final BusinessOperations operations;
    private final PropertyService properties;
    private final HomeSiteRules rules;
    private final IslandPositions positions;
    private final ApplicationEventPublisher events;

    public HomeSiteService(JdbcClient db, BusinessOperations operations, PropertyService properties, HomeSiteRules rules,
            IslandPositions positions, ApplicationEventPublisher events) {
        this.db = db; this.operations = operations; this.properties = properties; this.rules = rules; this.positions = positions; this.events = events;
    }

    // --- 사기 ----------------------------------------------------------------

    @Transactional
    public BusinessOperations.Result purchase(UUID account, String roof, String wall, String key) {
        UUID p = player(account);
        if (!rules.validLook(roof, wall)) throw new ApiProblem(400, "INVALID_HOME_LOOK", "고를 수 없는 색이에요.");
        return operations.execute(p, "HOME_SITE_BUY", key, "home-site:" + roof + ":" + wall, 201, op -> buyInside(p, roof, wall, op));
    }

    /**
     * 이미 잠근 플레이어(p)의 작업(op) 안에서 사기 — 그냥 사기와 대출로 사기(LoanService.mortgageHome)가 같이 쓴다.
     * 대출로 살 땐 대출금이 먼저 지갑에 들어온 뒤 여기서 집값이 나간다.
     */
    public Map<String, Object> buyInside(UUID p, String roof, String wall, UUID op) {
        requireRoom(p, roof, wall);
        UUID parcel = newParcel(p);
        Map<String, Object> body = new LinkedHashMap<>(properties.buyParcel(p, parcel, op));
        db.sql("UPDATE property_parcels SET sale_status='DISABLED' WHERE id=?").param(parcel).update(); // 팔리거나 압류돼 풀려도 다시 분양되지 않게
        body.put("homeSite", true);
        body.put("look", Map.of("roof", roof, "wall", wall));
        body.put("placement", null);
        return body;
    }

    /** 고른 색 · 1인 1채 확인 (대출로 살 땐 돈 확인보다 먼저 알려 주려고 따로 부름) */
    public void requireRoom(UUID p, String roof, String wall) {
        if (!rules.validLook(roof, wall)) throw new ApiProblem(400, "INVALID_HOME_LOOK", "고를 수 없는 색이에요.");
        long held = heldHomes(p);
        if (held >= rules.maxPerPlayer)
            throw new ApiProblem(409, "HOME_LIMIT_REACHED", "단독주택은 한 사람당 " + rules.maxPerPlayer + "채만 가질 수 있어요. 가진 집을 옮겨 보세요.",
                    Map.of("maxHomes", rules.maxPerPlayer, "heldHomes", held));
    }

    public long price() { return rules.price; }

    private UUID newParcel(UUID p) {
        UUID id = UUID.randomUUID();
        String nickname = db.sql("SELECT nickname FROM players WHERE id=?").param(p).query(String.class).single();
        db.sql("""
            INSERT INTO property_parcels(id,parcel_code,name,district,property_type,property_class,base_price,sort_order,
                                         development_stage,exterior_style,furniture_allowance)
            VALUES(?,?,?,'동글스울','STUDIO','HOME',?,900,'BUILT','COTTAGE','{}'::jsonb)
            """).params(id, PREFIX + id.toString().replace("-", "").substring(0, 12), nickname + "의 집", rules.price).update();
        return id;
    }

    /** 가진 배치형 단독주택 수 (운영 중지 포함) */
    public long heldHomes(UUID p) {
        return db.sql("""
            SELECT count(*) FROM owned_assets oa JOIN property_instances pi ON pi.owned_asset_id = oa.id AND pi.released_at IS NULL
            JOIN property_parcels pp ON pp.id = pi.parcel_id AND pp.parcel_code LIKE 'HOMESITE-%'
            WHERE oa.owner_player_id=? AND oa.asset_type='PROPERTY' AND oa.lifecycle_status IN ('ACTIVE','SUSPENDED')
            """).param(p).query(Long.class).single();
    }

    // --- 놓기 · 옮기기 · 모양 · 색 바꾸기 -----------------------------------------

    private record Current(double x, double z, int rot, String style, String roof, String wall, long revision) {}

    @Transactional
    /** style: null 이면 지금 모양 그대로 (처음 놓으면 기본 모양) — 모양을 모르는 옛 화면도 그대로 쓰게 */
    public BusinessOperations.Result place(UUID account, UUID propertyId, double x, double z, int rot, String style, String roof, String wall, String key) {
        UUID p = player(account);
        String request = "home-place:%s:%s:%s:%d:%s:%s:%s".formatted(propertyId, x, z, rot, style, roof, wall);
        return operations.execute(p, "HOME_PLACE", key, request, 200, op -> {
            var owned = db.sql("""
                SELECT oa.owner_player_id, oa.lifecycle_status, pi.released_at IS NOT NULL AS released, pp.parcel_code
                FROM owned_assets oa JOIN property_instances pi ON pi.owned_asset_id = oa.id JOIN property_parcels pp ON pp.id = pi.parcel_id
                WHERE oa.id=? AND oa.asset_type='PROPERTY' FOR UPDATE OF oa, pi
                """).param(propertyId).query((rs, i) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2), rs.getBoolean(3), rs.getString(4)})
                    .optional().orElse(null);
            if (owned == null || !p.equals(owned[0]) || !((String) owned[3]).startsWith(PREFIX))
                throw new ApiProblem(404, "PROPERTY_NOT_OWNED", "내 단독주택을 찾을 수 없어요.");
            if ((boolean) owned[2]) throw new ApiProblem(409, "PROPERTY_ALREADY_SOLD", "이미 팔렸거나 압류된 집이에요.");
            if (!"ACTIVE".equals(owned[1])) throw new ApiProblem(409, "PROPERTY_SUSPENDED", "지금은 쓸 수 없는 집이에요.");
            if (!rules.validLook(roof, wall)) throw new ApiProblem(400, "INVALID_HOME_LOOK", "고를 수 없는 색이에요.");
            if (style != null && !rules.validStyle(style)) throw new ApiProblem(400, "INVALID_HOME_LOOK", "고를 수 없는 모양이에요.");
            String spot = rules.spotError(x, z, rot);
            if ("INVALID".equals(spot)) throw new ApiProblem(400, "INVALID_HOME_SPOT", "집 자리를 다시 골라 주세요.");
            if (spot != null) throw new ApiProblem(422, "HOME_SPOT_BLOCKED", "빈 잔디에만 지을 수 있어요.", Map.of("reason", spot));

            Current cur = db.sql("SELECT x, z, rot, house_style, roof_color, wall_color, revision FROM home_placements WHERE property_asset_id=? FOR UPDATE").param(propertyId)
                    .query((rs, i) -> new Current(rs.getDouble(1), rs.getDouble(2), rs.getInt(3), rs.getString(4), rs.getString(5), rs.getString(6), rs.getLong(7)))
                    .optional().orElse(null);
            String shape = style != null ? style : cur != null ? cur.style : rules.defaultStyle();
            boolean moved = cur == null || cur.x != x || cur.z != z || cur.rot != rot;
            boolean recolored = cur != null && (!cur.style.equals(shape) || !cur.roof.equals(roof) || !cur.wall.equals(wall));
            long balance = db.sql("SELECT coin_balance FROM players WHERE id=?").param(p).query(Long.class).single();
            if (!moved && !recolored) return view(propertyId, x, z, rot, shape, roof, wall, cur.revision, 0, balance); // 같은 자리 · 같은 모양 · 색: 아무것도 안 함

            if (moved) {
                // 운영자가 괴롭힘 배치로 철거하며 정한 기한까지는 새로 놓기 · 옮기기 금지 (색 바꾸기는 됨)
                var ban = db.sql("SELECT until FROM home_placement_bans WHERE player_id=? AND until > now()").param(p)
                        .query(java.sql.Timestamp.class).optional();
                if (ban.isPresent())
                    throw new ApiProblem(409, "HOME_PLACEMENT_BANNED", "운영 정책으로 지금은 집을 새로 놓을 수 없어요.", Map.of("until", ban.get().toInstant().toString()));
                double[] at = positions.outdoorPositionOf(p);
                if (at == null) throw new ApiProblem(409, "NOT_ON_ISLAND", "섬 바깥에 나와 있을 때 집을 놓을 수 있어요.");
                if (Math.hypot(at[0] - x, at[1] - z) > rules.nearRadius)
                    throw new ApiProblem(409, "HOME_TOO_FAR", "집을 놓을 자리 가까이 가 주세요.", Map.of("nearRadius", rules.nearRadius));
                db.sql("SELECT pg_advisory_xact_lock(hashtext('home_placements'))").query((rs, i) -> 1).single();
                var r = rules.spacedRect(x, z, rot);
                boolean taken = db.sql("SELECT EXISTS(SELECT 1 FROM home_placements WHERE property_asset_id<>? AND x0 < ? AND ? < x1 AND z0 < ? AND ? < z1)")
                        .params(propertyId, r.x1(), r.x0(), r.z1(), r.z0()).query(Boolean.class).single();
                if (taken) throw new ApiProblem(409, "HOME_SPOT_TAKEN", "다른 집과 너무 가까워요.");
            }
            long fee = cur == null ? 0 : moved ? rules.moveFee : rules.recolorFee;
            if (fee > 0) {
                if (balance < fee) throw new ApiProblem(422, "INSUFFICIENT_COIN", "냥이 모자라요.", Map.of("price", fee, "coinBalance", balance));
                balance = db.sql("UPDATE players SET coin_balance=coin_balance-?,row_version=row_version+1,updated_at=now() WHERE id=? RETURNING coin_balance")
                        .params(fee, p).query(Long.class).single();
                db.sql("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id) VALUES(?,?,?,?,'PROPERTY_MOVE',?,?)")
                        .params(UUID.randomUUID(), p, -fee, balance, propertyId, op).update();
            }
            var r = rules.spacedRect(x, z, rot);
            long revision = cur == null ? 1 : cur.revision + 1;
            db.sql("""
                INSERT INTO home_placements(property_asset_id,x,z,rot,house_style,roof_color,wall_color,x0,z0,x1,z1,revision)
                VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
                ON CONFLICT (property_asset_id) DO UPDATE SET x=EXCLUDED.x, z=EXCLUDED.z, rot=EXCLUDED.rot, house_style=EXCLUDED.house_style, roof_color=EXCLUDED.roof_color,
                    wall_color=EXCLUDED.wall_color, x0=EXCLUDED.x0, z0=EXCLUDED.z0, x1=EXCLUDED.x1, z1=EXCLUDED.z1, revision=EXCLUDED.revision, updated_at=now()
                """).params(propertyId, x, z, rot, shape, roof, wall, r.x0() + EPS, r.z0() + EPS, r.x1() - EPS, r.z1() - EPS, revision).update();
            if (moved && cur != null) {
                // 옮긴 집 안에 있는 사람(주인 · 손님)은 나오면 새 문 앞으로
                var d = rules.door(x, z, rot);
                db.sql("""
                    UPDATE player_space_presence SET return_position = jsonb_build_object('x', ?::float8, 'z', ?::float8, 'ry', ?::float8)
                    WHERE space_id IN (SELECT id FROM space_instances WHERE property_asset_id=?)
                    """).params(d.retX(), d.retZ(), d.retYaw(), propertyId).update();
            }
            var si = db.sql("SELECT id, home_level FROM space_instances WHERE property_asset_id=?").param(propertyId)
                    .query((rs, i) -> new Object[] {rs.getObject(1, UUID.class), rs.getInt(2)}).optional().orElse(new Object[] {null, 1});
            Map<String, Object> home = item(propertyId, (UUID) si[0], x, z, rot, shape, roof, wall, revision, db.sql("SELECT nickname FROM players WHERE id=?").param(p).query(String.class).single(), (int) si[1]);
            events.publishEvent(new IslandBroadcast(Map.of("t", "home", "op", "put", "home", home)));
            return view(propertyId, x, z, rot, shape, roof, wall, revision, fee, balance);
        });
    }

    private static Map<String, Object> view(UUID propertyId, double x, double z, int rot, String style, String roof, String wall, long revision, long fee, long balance) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("propertyId", propertyId);
        m.put("placement", Map.of("x", x, "z", z, "rot", rot, "style", style, "roof", roof, "wall", wall, "revision", revision));
        m.put("fee", fee);
        m.put("coinBalance", balance);
        return m;
    }

    /** spaceId: 집 안 공간 (누구나 들어가 구경 · PropertyVisits) · level: 집 넓히기 단계 (4단계부터 2층집으로 보임) */
    private static Map<String, Object> item(UUID propertyId, UUID spaceId, double x, double z, int rot, String style, String roof, String wall, long revision, String ownerName, int level) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("propertyId", propertyId.toString());
        m.put("spaceId", spaceId == null ? null : spaceId.toString());
        m.put("ownerName", ownerName);
        m.put("x", x); m.put("z", z); m.put("rot", rot); m.put("style", style); m.put("roof", roof); m.put("wall", wall); m.put("revision", revision);
        m.put("level", level);
        return m;
    }

    // --- 넓히기 ----------------------------------------------------------------

    /**
     * 한 단계 넓히기. level: 넓힐 단계 (지금 + 1) — 화면이 본 단계와 다르면(두 번 누름 · 다른 기기) 409 로 막아 두 단계를 한 번에 사지 않게.
     * 집 안에 있어도 된다 (다시 들어오면 넓어진 방). 놓인 집이면 섬 알림으로 겉모습(2층)도 바뀐다.
     */
    @Transactional
    public BusinessOperations.Result expand(UUID account, UUID propertyId, int level, String key) {
        UUID p = player(account);
        return operations.execute(p, "HOME_EXPAND", key, "home-expand:" + propertyId + ":" + level, 200, op -> {
            var owned = db.sql("""
                SELECT oa.owner_player_id, oa.lifecycle_status, pi.released_at IS NOT NULL AS released, pp.parcel_code, pp.id AS parcel, si.home_level
                FROM owned_assets oa JOIN property_instances pi ON pi.owned_asset_id = oa.id JOIN property_parcels pp ON pp.id = pi.parcel_id
                JOIN space_instances si ON si.property_asset_id = oa.id
                WHERE oa.id=? AND oa.asset_type='PROPERTY' FOR UPDATE OF oa, pi, si
                """).param(propertyId).query((rs, i) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2), rs.getBoolean(3), rs.getString(4), rs.getObject(5, UUID.class), rs.getInt(6)})
                    .optional().orElse(null);
            if (owned == null || !p.equals(owned[0]) || !((String) owned[3]).startsWith(PREFIX))
                throw new ApiProblem(404, "PROPERTY_NOT_OWNED", "내 단독주택을 찾을 수 없어요.");
            if ((boolean) owned[2]) throw new ApiProblem(409, "PROPERTY_ALREADY_SOLD", "이미 팔렸거나 압류된 집이에요.");
            if (!"ACTIVE".equals(owned[1])) throw new ApiProblem(409, "PROPERTY_SUSPENDED", "지금은 쓸 수 없는 집이에요.");
            if (!REALTY.equals(positions.placeOf(p)))
                throw new ApiProblem(409, "NOT_AT_REALTY", "집 넓히기는 동글스울 부동산에서 할 수 있어요.");
            int now = (int) owned[5];
            if (now >= rules.maxLevel()) throw new ApiProblem(409, "HOME_MAX_LEVEL", "이미 가장 큰 집이에요.", Map.of("homeLevel", now, "maxLevel", rules.maxLevel()));
            if (level != now + 1) throw new ApiProblem(409, "HOME_LEVEL_CHANGED", "집 단계가 바뀌었어요. 다시 확인해 주세요.", Map.of("homeLevel", now));
            var next = rules.level(level);
            long balance = db.sql("SELECT coin_balance FROM players WHERE id=?").param(p).query(Long.class).single();
            if (balance < next.price()) throw new ApiProblem(422, "INSUFFICIENT_COIN", "냥이 모자라요.", Map.of("price", next.price(), "coinBalance", balance));
            balance = db.sql("UPDATE players SET coin_balance=coin_balance-?,row_version=row_version+1,updated_at=now() WHERE id=? RETURNING coin_balance")
                    .params(next.price(), p).query(Long.class).single();
            db.sql("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id) VALUES(?,?,?,?,'PROPERTY_BUILD',?,?)")
                    .params(UUID.randomUUID(), p, -next.price(), balance, propertyId, op).update();
            // layout_version 은 그대로 (가구는 안 바뀜 — 올리면 집 안 주인의 다음 배치 저장이 STALE_VERSION 으로 막힘)
            db.sql("UPDATE space_instances SET home_level=?, updated_at=now() WHERE property_asset_id=?").params(level, propertyId).update();
            // 집값: 판매 견적(이 집만의 필지 base_price)과 담보 한도(purchase_price)에 넓힌 값을 더함
            db.sql("UPDATE property_parcels SET base_price=base_price+? WHERE id=?").params(next.price(), owned[4]).update();
            db.sql("UPDATE property_instances SET purchase_price=purchase_price+? WHERE owned_asset_id=?").params(next.price(), propertyId).update();
            // 놓인 집이면 겉모습(4단계부터 2층)을 섬 모두에게 — revision 을 올려 화면이 새 모습으로 바꾸게
            var placed = db.sql("""
                UPDATE home_placements SET revision=revision+1, updated_at=now() WHERE property_asset_id=?
                RETURNING x, z, rot, house_style, roof_color, wall_color, revision
                """).param(propertyId).query((rs, i) -> new Current(rs.getDouble(1), rs.getDouble(2), rs.getInt(3), rs.getString(4), rs.getString(5), rs.getString(6), rs.getLong(7)))
                    .optional().orElse(null);
            if (placed != null) {
                UUID space = db.sql("SELECT id FROM space_instances WHERE property_asset_id=?").param(propertyId).query(UUID.class).single();
                String owner = db.sql("SELECT nickname FROM players WHERE id=?").param(p).query(String.class).single();
                events.publishEvent(new IslandBroadcast(Map.of("t", "home", "op", "put",
                        "home", item(propertyId, space, placed.x, placed.z, placed.rot, placed.style, placed.roof, placed.wall, placed.revision, owner, level))));
            }
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("propertyId", propertyId);
            m.put("homeLevel", level);
            m.put("price", next.price());
            m.put("coinBalance", balance);
            m.put("revision", placed == null ? null : placed.revision);
            return m;
        });
    }

    // --- 공개 목록 (손님도) ----------------------------------------------------

    @Transactional(readOnly = true)
    public Map<String, Object> list() {
        List<Map<String, Object>> items = new ArrayList<>(db.sql("""
            SELECT hp.property_asset_id, pl.nickname, hp.x, hp.z, hp.rot, hp.roof_color, hp.wall_color, hp.revision, hp.house_style, si.id AS space_id, COALESCE(si.home_level, 1)
            FROM home_placements hp
            LEFT JOIN space_instances si ON si.property_asset_id = hp.property_asset_id
            JOIN property_instances pi ON pi.owned_asset_id = hp.property_asset_id AND pi.released_at IS NULL
            JOIN owned_assets oa ON oa.id = hp.property_asset_id
            JOIN players pl ON pl.id = oa.owner_player_id
            ORDER BY hp.placed_at, hp.property_asset_id
            """).query((rs, i) -> item(rs.getObject(1, UUID.class), rs.getObject(10, UUID.class), rs.getDouble(3), rs.getDouble(4), rs.getInt(5), rs.getString(9), rs.getString(6), rs.getString(7),
                rs.getLong(8), rs.getString(2), rs.getInt(11))).list());
        return Map.of("items", items);
    }

    private UUID player(UUID account) {
        return db.sql("SELECT id FROM players WHERE account_id=? FOR UPDATE").param(account).query(UUID.class).optional()
                .orElseThrow(() -> new ApiProblem(401, "AUTH_REQUIRED", "플레이어를 찾을 수 없습니다."));
    }
}
