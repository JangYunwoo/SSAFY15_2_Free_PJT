package com.ssafy.seoulisland.property;

import java.io.IOException;
import java.io.InputStream;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

import org.springframework.context.ApplicationEventPublisher;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.economy.CoinLedger;
import com.ssafy.seoulisland.economy.CoinLegType;
import com.ssafy.seoulisland.economy.CoinReasonType;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 논현 홈데코: 냥을 내고 내 집 실내 벽지 · 바닥 색 · 무늬, 입구 문 · 계단 · 창문 모양을 바꾼다. 값은 shared/home-decor.json (프론트와 같은 파일).
 * 단독주택 외관(모양 · 지붕 · 벽 색)은 {@link HomeSiteService#place} 색칠비 그대로.
 *
 * <ul>
 *   <li>색: 추천 색이든 직접 고른 색이든 '#' + 소문자 16진수 6자리. 값은 part.price.</li>
 *   <li>무늬 (patterns): home-decor.json 에 있는 id 만. 값은 무늬마다 price. 벽지 · 바닥은 색과 무늬 중 하나만 (하나를 바르면 다른 쪽은 지움).
 *       문 · 계단 · 창문은 무늬만 있음. 계단은 stairs.minLevel 단계(2층집)부터.
 *       창문은 방에 원래 있는 창문(뒷벽 · 2층 앞벽) 모양을 바꾸는 것 — 가구처럼 더 거는 창문이 아님.</li>
 *   <li>색 · 무늬 둘 다 null 이면 집 종류별 기본으로 되돌림 (무료). 지금과 같으면 아무것도 안 함 (무료).</li>
 *   <li>내가 가진 · 쓸 수 있는 집 공간만 (텃밭 제외). 남의 집이거나 없으면 똑같이 404.</li>
 *   <li>집 안에 있어도 된다 — 화면이 방을 다시 짓는다. 손님은 다음에 들어올 때 새 모습을 본다.</li>
 * </ul>
 * 잠금 순서: players → space_instances (가구 배치 저장과 같은 방향).
 */
@Service
public class HomeDecorService {
    /** 바꿀 곳: 응답 키 · space_instances 색 칸(없으면 null) · 무늬 응답 키 · 무늬 칸 · 작업 종류 · 잘못된 값 코드 */
    public enum Part {
        WALLPAPER("wallpaper", "wallpaper_color", "wallpaperPattern", "wallpaper_pattern", "HOME_WALLPAPER", "INVALID_WALLPAPER"),
        FLOOR("floor", "floor_color", "floorPattern", "floor_pattern", "HOME_FLOOR", "INVALID_FLOOR"),
        DOOR("door", null, "door", "door_style", "HOME_DOOR", "INVALID_DOOR"),
        STAIRS("stairs", null, "stairs", "stairs_style", "HOME_STAIRS", "INVALID_STAIRS"),
        WINDOW("window", null, "window", "window_style", "HOME_WINDOW", "INVALID_WINDOW");
        final String key, column, patternKey, patternColumn, operation, invalid;
        Part(String key, String column, String patternKey, String patternColumn, String operation, String invalid) {
            this.key = key; this.column = column; this.patternKey = patternKey; this.patternColumn = patternColumn; this.operation = operation; this.invalid = invalid;
        }
        boolean colored() { return column != null; }
    }

    private final JdbcClient db;
    private final BusinessOperations operations;
    private final CoinLedger ledger;
    private final Map<Part, Long> prices = new java.util.EnumMap<>(Part.class);
    private final Map<Part, Map<String, Long>> patterns = new java.util.EnumMap<>(Part.class);
    private final int stairsMinLevel;
    private final ApplicationEventPublisher events; // 유료 꾸미기 → 메인 스토리 4단계 '집 꾸미기'

    public HomeDecorService(JdbcClient db, BusinessOperations operations, CoinLedger ledger, JsonMapper mapper,
                            ApplicationEventPublisher events) throws IOException {
        this.db = db; this.operations = operations; this.ledger = ledger; this.events = events;
        JsonNode r;
        try (InputStream in = new ClassPathResource("home-decor.json").getInputStream()) { r = mapper.readTree(in); }
        for (Part part : Part.values()) {
            if (part.colored()) {
                long price = r.path(part.key).path("price").asLong();
                if (price <= 0) throw new IllegalStateException("home-decor.json " + part.key + ".price 가 올바르지 않아요");
                prices.put(part, price);
            }
            Map<String, Long> list = new LinkedHashMap<>();
            for (JsonNode pt : r.path(part.key).path("patterns")) {
                String id = pt.path("id").asString("");
                long price = pt.path("price").asLong();
                if (!id.matches("[a-z0-9_]{1,40}") || price <= 0 || list.put(id, price) != null)
                    throw new IllegalStateException("home-decor.json " + part.key + ".patterns 가 올바르지 않아요: " + id);
            }
            patterns.put(part, list);
        }
        stairsMinLevel = Math.max(1, r.path("stairs").path("minLevel").asInt(1));
    }

    public long price(Part part) { return prices.get(part); }

    public long patternPrice(Part part, String id) { return patterns.get(part).get(id); }

    static boolean validColor(String c) { return c == null || c.matches("#[0-9a-f]{6}"); }

    /** 색만 칠하기 (무늬는 지움) — 예전 요청 모양 */
    @Transactional
    public BusinessOperations.Result paint(UUID account, UUID spaceId, Part part, String color, String key) {
        return paint(account, spaceId, part, color, null, key);
    }

    @Transactional
    public BusinessOperations.Result paint(UUID account, UUID spaceId, Part part, String color, String pattern, String key) {
        if (!validColor(color) || (color != null && (!part.colored() || pattern != null))) throw new ApiProblem(400, part.invalid, "고를 수 없는 색이에요.");
        if (pattern != null && !patterns.get(part).containsKey(pattern)) throw new ApiProblem(400, part.invalid, "고를 수 없는 무늬예요.");
        UUID p = db.sql("SELECT id FROM players WHERE account_id=? FOR UPDATE").param(account).query(UUID.class).optional()
                .orElseThrow(() -> new ApiProblem(401, "AUTH_REQUIRED", "플레이어를 찾을 수 없습니다."));
        String colorCol = part.colored() ? "si." + part.column : "NULL";
        return operations.execute(p, part.operation, key, part.key + ":" + spaceId + ":" + color + ":" + pattern, 200, op -> {
            var current = db.sql("""
                SELECT %s, si.%s, si.home_level FROM space_instances si
                JOIN owned_assets oa ON oa.id = si.property_asset_id
                JOIN property_instances pi ON pi.owned_asset_id = oa.id
                JOIN property_parcels pp ON pp.id = pi.parcel_id
                WHERE si.id=? AND oa.owner_player_id=? AND oa.asset_type='PROPERTY' AND oa.lifecycle_status='ACTIVE'
                  AND pi.released_at IS NULL AND pp.development_stage='BUILT' AND pp.property_class<>'FARM'
                FOR UPDATE OF si
                """.formatted(colorCol, part.patternColumn)).params(spaceId, p)
                    .query((rs, i) -> new String[] { rs.getString(1), rs.getString(2), String.valueOf(rs.getInt(3)) }).optional()
                    .orElseThrow(() -> new ApiProblem(404, "SPACE_NOT_FOUND", "내 집을 찾을 수 없어요."));
            if (part == Part.STAIRS && pattern != null && Integer.parseInt(current[2]) < stairsMinLevel)
                throw new ApiProblem(409, "NO_STAIRS", "계단은 2층집부터 꾸밀 수 있어요.");
            long balance = db.sql("SELECT coin_balance FROM players WHERE id=?").param(p).query(Long.class).single();
            boolean same = java.util.Objects.equals(current[0], color) && java.util.Objects.equals(current[1], pattern);
            long fee = same ? 0 : pattern != null ? patternPrice(part, pattern) : color != null ? price(part) : 0;
            if (!same) {
                // 조건부 차감 (13번 9-3): 모자라면 422 INSUFFICIENT_COIN {price, coinBalance}
                if (fee > 0) {
                    balance = ledger.debit(p, fee, CoinReasonType.SHOP_PURCHASE, spaceId, op, CoinLegType.PRIMARY);
                    events.publishEvent(new com.ssafy.seoulisland.story.HomeDecorBought(p, "home_decor", op));
                }
                // layout_version 은 그대로 (가구는 안 바뀜 — 올리면 집 안 주인의 다음 배치 저장이 STALE_VERSION 으로 막힘)
                String set = part.colored() ? "%s=?, %s=?".formatted(part.column, part.patternColumn) : part.patternColumn + "=?";
                var update = db.sql("UPDATE space_instances SET %s, updated_at=now() WHERE id=?".formatted(set));
                (part.colored() ? update.params(color, pattern, spaceId) : update.params(pattern, spaceId)).update();
            }
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("spaceId", spaceId);
            if (part.colored()) m.put(part.key, color);
            m.put(part.patternKey, pattern);
            m.put("price", fee);
            m.put("coinBalance", balance);
            return m;
        });
    }
}
