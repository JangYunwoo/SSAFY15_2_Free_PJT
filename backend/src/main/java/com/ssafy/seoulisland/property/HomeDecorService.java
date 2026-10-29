package com.ssafy.seoulisland.property;

import java.io.IOException;
import java.io.InputStream;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 논현 홈데코: 냥을 내고 내 집 실내 벽지 · 바닥 색을 바꾼다. 값은 shared/home-decor.json (프론트와 같은 파일).
 * 단독주택 외관(모양 · 지붕 · 벽 색)은 {@link HomeSiteService#place} 색칠비 그대로.
 *
 * <ul>
 *   <li>색: 추천 색이든 직접 고른 색이든 '#' + 소문자 16진수 6자리. null 이면 집 종류별 기본으로 되돌림 (무료).</li>
 *   <li>같은 색으로 다시 칠하면 아무것도 안 함 (무료).</li>
 *   <li>내가 가진 · 쓸 수 있는 집 공간만 (텃밭 제외). 남의 집이거나 없으면 똑같이 404.</li>
 *   <li>집 안에 있어도 된다 — 화면이 방을 다시 짓는다. 손님은 다음에 들어올 때 새 벽지 · 바닥을 본다.</li>
 * </ul>
 * 잠금 순서: players → space_instances (가구 배치 저장과 같은 방향).
 */
@Service
public class HomeDecorService {
    /** 칠할 곳: 응답 키 · space_instances 칸 · 작업 종류 */
    public enum Part {
        WALLPAPER("wallpaper", "wallpaper_color", "HOME_WALLPAPER", "INVALID_WALLPAPER"),
        FLOOR("floor", "floor_color", "HOME_FLOOR", "INVALID_FLOOR");
        final String key, column, operation, invalid;
        Part(String key, String column, String operation, String invalid) { this.key = key; this.column = column; this.operation = operation; this.invalid = invalid; }
    }

    private final JdbcClient db;
    private final BusinessOperations operations;
    private final Map<Part, Long> prices = new java.util.EnumMap<>(Part.class);

    public HomeDecorService(JdbcClient db, BusinessOperations operations, JsonMapper mapper) throws IOException {
        this.db = db; this.operations = operations;
        JsonNode r;
        try (InputStream in = new ClassPathResource("home-decor.json").getInputStream()) { r = mapper.readTree(in); }
        for (Part part : Part.values()) {
            long price = r.path(part.key).path("price").asLong();
            if (price <= 0) throw new IllegalStateException("home-decor.json " + part.key + ".price 가 올바르지 않아요");
            prices.put(part, price);
        }
    }

    public long price(Part part) { return prices.get(part); }

    static boolean validColor(String c) { return c == null || c.matches("#[0-9a-f]{6}"); }

    @Transactional
    public BusinessOperations.Result paint(UUID account, UUID spaceId, Part part, String color, String key) {
        if (!validColor(color)) throw new ApiProblem(400, part.invalid, "고를 수 없는 색이에요.");
        UUID p = db.sql("SELECT id FROM players WHERE account_id=? FOR UPDATE").param(account).query(UUID.class).optional()
                .orElseThrow(() -> new ApiProblem(401, "AUTH_REQUIRED", "플레이어를 찾을 수 없습니다."));
        return operations.execute(p, part.operation, key, part.key + ":" + spaceId + ":" + color, 200, op -> {
            var current = db.sql("""
                SELECT si.%s FROM space_instances si
                JOIN owned_assets oa ON oa.id = si.property_asset_id
                JOIN property_instances pi ON pi.owned_asset_id = oa.id
                JOIN property_parcels pp ON pp.id = pi.parcel_id
                WHERE si.id=? AND oa.owner_player_id=? AND oa.asset_type='PROPERTY' AND oa.lifecycle_status='ACTIVE'
                  AND pi.released_at IS NULL AND pp.development_stage='BUILT' AND pp.property_class<>'FARM'
                FOR UPDATE OF si
                """.formatted(part.column)).params(spaceId, p).query((rs, i) -> java.util.Optional.ofNullable(rs.getString(1))).optional()
                    .orElseThrow(() -> new ApiProblem(404, "SPACE_NOT_FOUND", "내 집을 찾을 수 없어요."));
            long balance = db.sql("SELECT coin_balance FROM players WHERE id=?").param(p).query(Long.class).single();
            boolean same = current.orElse(null) == null ? color == null : current.get().equals(color);
            long fee = same || color == null ? 0 : price(part);
            if (!same) {
                if (balance < fee) throw new ApiProblem(422, "INSUFFICIENT_COIN", "냥이 모자라요.", Map.of("price", fee, "coinBalance", balance));
                if (fee > 0) {
                    balance = db.sql("UPDATE players SET coin_balance=coin_balance-?,row_version=row_version+1,updated_at=now() WHERE id=? RETURNING coin_balance")
                            .params(fee, p).query(Long.class).single();
                    db.sql("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id) VALUES(?,?,?,?,'SHOP_PURCHASE',?,?)")
                            .params(UUID.randomUUID(), p, -fee, balance, spaceId, op).update();
                }
                // layout_version 은 그대로 (가구는 안 바뀜 — 올리면 집 안 주인의 다음 배치 저장이 STALE_VERSION 으로 막힘)
                db.sql("UPDATE space_instances SET %s=?, updated_at=now() WHERE id=?".formatted(part.column)).params(color, spaceId).update();
            }
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("spaceId", spaceId);
            m.put(part.key, color);
            m.put("price", fee);
            m.put("coinBalance", balance);
            return m;
        });
    }
}
