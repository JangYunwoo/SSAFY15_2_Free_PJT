package com.ssafy.seoulisland.racing.league;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;

import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import com.ssafy.seoulisland.economy.IncomeSource;
import com.ssafy.seoulisland.economy.SeasonRewards;
import com.ssafy.seoulisland.mvp.CustomizationCatalog;
import com.ssafy.seoulisland.vehiclemodel.VehicleModelService;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 레이싱 리그 6a 보상 (docs/designs/racing-league.md 7장, 규칙 shared/racing-rewards.json).
 *
 * <ul>
 * <li>보상 한 개 = racing_rewards 한 줄 (player, code). 이미 있으면 아무것도 하지 않는다 → 같은 보상 두 번 없음.
 *     강등 · 시즌 전환에도 지우지 않는다.
 * <li>item 은 회원 옷장 · 가구 재고(customization_stock)에 1개, vehicle 은 섬 차고 성능 모델(player_vehicle_models),
 *     coins 는 시즌 보상(SEASON_REWARD, {@link SeasonRewards} — 하루 한도 밖 · 시즌 상한). livery · title · badge 는 줄 자체가 보상.
 * <li>호출자는 같은 트랜잭션 안에서 부른다 (승급 = 랭크 반영, 시즌 · 오늘의 서킷 = 정산).
 * </ul>
 */
@Service
public class RacingRewardService {
    static final JsonNode RULES = read();
    private static final String OPERATION_TYPE = "RACING_REWARD";

    private final JdbcClient db;
    private final SeasonRewards seasons;
    private final CustomizationCatalog items;

    public RacingRewardService(JdbcClient db, SeasonRewards seasons, CustomizationCatalog items) {
        this.db = db;
        this.seasons = seasons;
        this.items = items;
        for (String id : rewardItems())
            if (!items.item(id).path("reward").asBoolean(false)) throw new IllegalStateException("racing-rewards.json: " + id + " is not a reward item");
    }

    /** 보상 한 줄. ref = 아이템 · 모델 · 리버리 id, expiresAt = 칭호만. */
    public record Grant(String code, String kind, String ref, String label, Integer season, long coins, Instant expiresAt) {
    }

    /** 보상함 한 줄 (회원 GET /racing/rewards). */
    public record RewardView(String code, String kind, String ref, String label, Integer season, long coins, String expiresAt, String grantedAt, boolean seen) {
    }

    /**
     * 이름표 위 칭호 (손님도 GET /racing/public/titles).
     *
     * @param custom 관리자 칭호
     * @param chosen 주민이 고른 대표 칭호 (게임 숙련 · 시즌 칭호, player_representative_title)
     */
    public record TitleView(UUID playerId, String nickname, String title, String color, String colorTarget, String effect,
                            String expiresAt, boolean custom, boolean chosen) {
    }

    /** 명예의 전당 동상: 가장 최근 끝난 시즌 다이아 1위. */
    public record HallOfFame(int season, UUID playerId, String nickname, int rp) {
    }

    /**
     * 처음 받는 보상이면 주고 true, 이미 받았으면 false.
     * 냥은 시즌 보상({@link SeasonRewards}: SEASON_REWARD · 하루 한도 밖 · 시즌 상한)으로 — racing_rewards 줄의 coins 는 실제로 준 금액.
     */
    boolean grant(UUID player, Grant g) {
        Instant now = Instant.now().truncatedTo(ChronoUnit.MICROS);
        boolean pays = g.coins() > 0;
        if ("coins".equals(g.kind()) || pays)
            db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(player).query(UUID.class).single();
        int inserted = db.sql("""
                INSERT INTO racing_rewards(player_id, code, kind, ref, label, season, coins, expires_at, granted_at)
                VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?) ON CONFLICT DO NOTHING
                """).params(player, g.code(), g.kind(), g.ref(), g.label(), g.season(), utc(g.expiresAt()), utc(now)).update();
        if (inserted == 0) return false;
        UUID operationId = ("vehicle".equals(g.kind()) || pays) ? operation(player, g.code(), now) : null;
        switch (g.kind()) {
            // 가구(트로피)는 시즌마다 하나씩 늘고, 옷 · 헬멧은 한 개만 (회원 옷장 규칙과 같음)
            case "item" -> db.sql("furniture".equals(items.item(g.ref()).path("kind").asString())
                    ? "INSERT INTO customization_stock(player_id, item_code, quantity) VALUES (?, ?, 1) ON CONFLICT (player_id, item_code) DO UPDATE SET quantity = customization_stock.quantity + 1"
                    : "INSERT INTO customization_stock(player_id, item_code, quantity) VALUES (?, ?, 1) ON CONFLICT DO NOTHING").params(player, g.ref()).update();
            case "vehicle" -> {
                // F1 은 한 사람에 한 대: 운영자 F1 을 이미 받았으면 새 차를 만들지 않고 그 차를 이 보상(승급)에 잇는다
                // (6번 작업 4장 — 관리자 지급과 다이아 승급이 겹쳐도 차고 F1 은 한 대)
                UUID existing = VehicleModelService.REWARD_F1.equals(g.ref()) ? activeF1(player) : null;
                if (existing == null) {
                    grantRewardVehicle(player, g, operationId);
                } else {
                    db.sql("DELETE FROM racing_reward_vehicles WHERE owned_asset_id = ?").param(existing).update();
                    db.sql("INSERT INTO racing_reward_vehicles(player_id, reward_code, owned_asset_id) VALUES (?, ?, ?)")
                            .params(player, g.code(), existing).update();
                }
            }
            default -> {
            }
        }
        if (pays) {
            long coins = seasons.pay(player, IncomeSource.RACING, g.coins(), operationId, operationId, now, true, true).coins();
            if (coins > 0)
                db.sql("UPDATE racing_rewards SET coins = ? WHERE player_id = ? AND code = ?").params(coins, player, g.code()).update();
        }
        return true;
    }

    /** Vehicle rewards are real, non-tradable garage assets, not reusable model skins. */
    private UUID grantRewardVehicle(UUID player, Grant reward, UUID operationId) {
        UUID[] template = db.sql("""
                SELECT id, template_item_id FROM vehicle_templates
                 WHERE code = 'seoul-car' AND status = 'ACTIVE'
                 ORDER BY version DESC LIMIT 1
                """).query((rs, row) -> new UUID[] {
                        rs.getObject(1, UUID.class), rs.getObject(2, UUID.class)
                }).optional().orElseThrow(() -> new IllegalStateException("active seoul-car template is missing"));
        UUID assetId = UUID.randomUUID();
        db.sql("""
                INSERT INTO owned_assets(id, asset_type, template_item_id, creator_player_id, owner_player_id,
                                         lifecycle_status, tradable)
                VALUES (?, 'VEHICLE', ?, ?, ?, 'ACTIVE', FALSE)
                """).params(assetId, template[1], player, player).update();
        db.sql("""
                INSERT INTO vehicle_instances(owned_asset_id, vehicle_template_id, appearance_kind, model_code)
                VALUES (?, ?, 'PROCEDURAL', ?)
                """).params(assetId, template[0], reward.ref()).update();
        db.sql("""
                INSERT INTO asset_transfers(id, asset_id, from_player_id, to_player_id, transfer_type,
                                            business_operation_id)
                VALUES (?, ?, NULL, ?, 'CREATE', ?)
                """).params(UUID.randomUUID(), assetId, player, operationId).update();
        db.sql("""
                INSERT INTO racing_reward_vehicles(player_id, reward_code, owned_asset_id)
                VALUES (?, ?, ?)
                """).params(player, reward.code(), assetId).update();
        return assetId;
    }

    private UUID operation(UUID player, String code, Instant now) {
        UUID op = UUID.randomUUID();
        db.sql("""
                INSERT INTO business_operations(id, actor_player_id, operation_type, idempotency_key, request_hash, status, created_at)
                VALUES (?, ?, ?, ?, ?, 'COMMITTED', ?)
                """).params(op, player, OPERATION_TYPE, "racing-reward:" + code, "0".repeat(64), utc(now)).update();
        return op;
    }

    /** 승급으로 최고 티어가 올랐을 때: 그 티어 승급 보상 (처음 한 번). */
    List<String> promoted(UUID player, String beforePeak, String afterPeak) {
        List<String> got = new ArrayList<>();
        int from = RacingLeagueData.TIERS.indexOf(beforePeak), to = RacingLeagueData.TIERS.indexOf(afterPeak);
        for (int i = from + 1; i <= to; i++) {
            String tier = RacingLeagueData.TIERS.get(i);
            JsonNode r = RULES.path("promotion").path(tier);
            if (r.isMissingNode()) continue;
            long coins = r.path("coins").asLong(0);
            if (grant(player, new Grant("promo:" + tier, r.path("kind").asString(), r.path("ref").asString(), r.path("label").asString(), null, coins, null)))
                got.add(r.path("emoji").asString() + " " + r.path("label").asString() + (coins > 0 ? " + " + coins + "냥" : ""));
        }
        return got;
    }

    /** 관리자 (AdminProgressFill): 승급 보상 전부 · 다이아 칭호를 냥 없이. 이미 받은 보상은 그대로. 같은 트랜잭션에서 부른다. */
    public void grantAllPromotions(UUID player) {
        for (String tier : RacingLeagueData.TIERS) {
            JsonNode r = RULES.path("promotion").path(tier);
            if (r.isMissingNode()) continue;
            grant(player, new Grant("promo:" + tier, r.path("kind").asString(), r.path("ref").asString(), r.path("label").asString(), null, 0, null));
        }
        ensureDiamondTitle(player);
    }

    /** 관리자 콘솔이 주는 F1 의 보상 코드 (V20261028013936 운영자 F1 과 같음). */
    static final String OPERATOR_F1 = "admin:f1";

    /** 지금 쓸 수 있는 F1 지급 차량이 있나 (승급 보상 · 운영자 지급 어느 쪽이든). */
    public boolean hasF1(UUID player) {
        return db.sql("""
                SELECT EXISTS (SELECT 1 FROM owned_assets a JOIN vehicle_instances vi ON vi.owned_asset_id = a.id
                                WHERE a.owner_player_id = ? AND a.asset_type = 'VEHICLE' AND a.lifecycle_status = 'ACTIVE'
                                  AND vi.model_code = ?)
                """).params(player, VehicleModelService.REWARD_F1).query(Boolean.class).single();
    }

    /** 지금 쓸 수 있는 F1 지급 차량 하나 (먼저 받은 것), 없으면 null. */
    private UUID activeF1(UUID player) {
        return db.sql("""
                SELECT a.id FROM owned_assets a JOIN vehicle_instances vi ON vi.owned_asset_id = a.id
                 WHERE a.owner_player_id = ? AND a.asset_type = 'VEHICLE' AND a.lifecycle_status = 'ACTIVE' AND vi.model_code = ?
                 ORDER BY a.created_at, a.id LIMIT 1 FOR UPDATE OF a
                """).params(player, VehicleModelService.REWARD_F1).query(UUID.class).optional().orElse(null);
    }

    /** 관리자 콘솔 F1 켜기: 없으면 운영자 F1 한 대를 차고에 준다. 이미 있으면 false. 같은 트랜잭션에서 부른다. */
    public boolean grantOperatorF1(UUID player) {
        if (hasF1(player)) return false;
        Instant now = Instant.now().truncatedTo(ChronoUnit.MICROS);
        db.sql("""
                INSERT INTO racing_rewards(player_id, code, kind, ref, label, season, coins, granted_at)
                VALUES (?, ?, 'vehicle', ?, '운영자 F1 (섬 차고)', NULL, 0, ?) ON CONFLICT DO NOTHING
                """).params(player, OPERATOR_F1, VehicleModelService.REWARD_F1, utc(now)).update();
        // 전에 거둔 운영자 F1 연결은 지우고 새 차로 잇는다
        db.sql("DELETE FROM racing_reward_vehicles WHERE player_id = ? AND reward_code = ?").params(player, OPERATOR_F1).update();
        UUID op = UUID.randomUUID();
        db.sql("""
                INSERT INTO business_operations(id, actor_player_id, operation_type, idempotency_key, request_hash, status, created_at)
                VALUES (?, ?, ?, ?, ?, 'COMMITTED', ?)
                """).params(op, player, OPERATION_TYPE, "admin-f1:" + op, "0".repeat(64), utc(now)).update();
        UUID assetId = grantRewardVehicle(player, new Grant(OPERATOR_F1, "vehicle", VehicleModelService.REWARD_F1, "운영자 F1 (섬 차고)", null, 0, null), op);
        db.sql("""
                INSERT INTO player_vehicle_selections(player_id, world_id, vehicle_asset_id, updated_at)
                SELECT ?, id, ?, ? FROM worlds WHERE code='seoul-island'
                ON CONFLICT (player_id, world_id)
                DO UPDATE SET vehicle_asset_id=EXCLUDED.vehicle_asset_id, updated_at=EXCLUDED.updated_at
                """).params(player, assetId, utc(now)).update();
        return true;
    }

    /** 관리자 콘솔 F1 끄기: 쓸 수 있는 F1 지급 차량을 모두 거둔다 (장착 해제 · 소각). 거둔 대수. 같은 트랜잭션에서 부른다. */
    public int revokeF1(UUID player) {
        List<UUID> assets = db.sql("""
                SELECT a.id FROM owned_assets a JOIN vehicle_instances vi ON vi.owned_asset_id = a.id
                 WHERE a.owner_player_id = ? AND a.asset_type = 'VEHICLE' AND a.lifecycle_status = 'ACTIVE' AND vi.model_code = ?
                 FOR UPDATE OF a
                """).params(player, VehicleModelService.REWARD_F1).query(UUID.class).list();
        for (UUID asset : assets) {
            db.sql("DELETE FROM player_vehicle_selections WHERE vehicle_asset_id = ?").param(asset).update();
            db.sql("""
                    UPDATE owned_assets SET lifecycle_status = 'BURNED', row_version = row_version + 1, updated_at = now()
                     WHERE id = ?
                    """).param(asset).update();
        }
        return assets.size();
    }

    /** 롤링 배포나 과거 데이터에서 빠진 다이아 영구 칭호도 다음 랭크 처리 때 한 번만 복구한다. */
    String ensureDiamondTitle(UUID player) {
        boolean exists = db.sql("SELECT EXISTS (SELECT 1 FROM racing_rewards WHERE player_id=? AND code LIKE 'promo:diamond:title:%')")
                .param(player).query(Boolean.class).single();
        if (exists) return null;
        JsonNode titles = RULES.path("diamondTitles");
        JsonNode title = titles.get(ThreadLocalRandom.current().nextInt(titles.size()));
        String label = title.path("label").asString();
        return grant(player, new Grant("promo:diamond:title:" + title.path("code").asString(), "title", null, label, null, 0, null))
                ? "✨ " + label : null;
    }

    public List<RewardView> list(UUID player) {
        return db.sql("SELECT code, kind, ref, label, season, coins, expires_at, granted_at, seen_at IS NOT NULL FROM racing_rewards WHERE player_id=? ORDER BY granted_at DESC, code")
                .param(player).query((rs, i) -> new RewardView(rs.getString(1), rs.getString(2), rs.getString(3), rs.getString(4),
                        (Integer) rs.getObject(5, Integer.class), rs.getLong(6), iso(rs.getObject(7, OffsetDateTime.class)), iso(rs.getObject(8, OffsetDateTime.class)), rs.getBoolean(9)))
                .list();
    }

    /** 보상함을 열었다: 지금까지 받은 보상을 모두 본 것으로 (홈 "새 보상" 배지가 꺼짐). */
    public void markSeen(UUID player) {
        db.sql("UPDATE racing_rewards SET seen_at = now() WHERE player_id = ? AND seen_at IS NULL").param(player).update();
    }

    /** 고른 대표 칭호에 색이 없을 때 (게임 숙련 칭호) 이름표 칭호 색 */
    static final String CHOSEN_TITLE_COLOR = "#2a5d8f";

    /**
     * 지금 보이는 칭호: 사람마다 하나.
     * 1등부자 ({@code RichestTitleService}) &gt; 관리자 칭호 &gt; 고른 대표 칭호 (게임 숙련 · 시즌, {@code PlayerTitleService})
     * &gt; 가장 최근에 받은 레이싱 칭호.
     */
    public List<TitleView> titles(Instant now) {
        return db.sql("""
                WITH rich AS (SELECT player_id FROM richest_title WHERE player_id IS NOT NULL)
                SELECT r.player_id, p.nickname, r.title_text, r.color, r.color_target, r.effect, NULL::timestamptz AS expires_at, TRUE AS custom, FALSE AS chosen
                  FROM richest_title r JOIN players p ON p.id = r.player_id
                UNION ALL
                SELECT c.player_id, p.nickname, c.title_text, c.color, c.color_target, c.effect, NULL::timestamptz, TRUE, FALSE
                  FROM player_custom_titles c JOIN players p ON p.id = c.player_id
                 WHERE NOT EXISTS (SELECT 1 FROM rich WHERE rich.player_id = c.player_id)
                UNION ALL
                SELECT r.player_id, p.nickname, t.label, COALESCE(t.color, ?), 'TITLE', 'NONE', NULL::timestamptz, FALSE, TRUE
                  FROM player_representative_title r
                  JOIN player_titles t ON t.player_id = r.player_id AND t.code = r.code
                  JOIN players p ON p.id = r.player_id
                 WHERE NOT EXISTS (SELECT 1 FROM player_custom_titles c WHERE c.player_id = r.player_id)
                   AND NOT EXISTS (SELECT 1 FROM rich WHERE rich.player_id = r.player_id)
                UNION ALL
                SELECT recent.player_id, recent.nickname, recent.label, '#6f4300', 'TITLE', 'SHINE', recent.expires_at, FALSE, FALSE
                  FROM (
                    SELECT DISTINCT ON (r.player_id) r.player_id, p.nickname, r.label, r.expires_at
                      FROM racing_rewards r JOIN players p ON p.id = r.player_id
                     WHERE r.kind = 'title' AND (r.expires_at IS NULL OR r.expires_at > ?)
                       AND NOT EXISTS (SELECT 1 FROM player_custom_titles c WHERE c.player_id = r.player_id)
                       AND NOT EXISTS (SELECT 1 FROM player_representative_title c WHERE c.player_id = r.player_id)
                       AND NOT EXISTS (SELECT 1 FROM rich WHERE rich.player_id = r.player_id)
                     ORDER BY r.player_id, r.granted_at DESC
                  ) recent
                """).params(CHOSEN_TITLE_COLOR, utc(now)).query((rs, i) -> new TitleView(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3),
                        rs.getString(4), rs.getString(5), rs.getString(6), iso(rs.getObject(7, OffsetDateTime.class)), rs.getBoolean(8), rs.getBoolean(9))).list();
    }

    public HallOfFame hallOfFame() {
        return db.sql("""
                SELECT r.season, r.player_id, r.nickname, r.rp FROM racing_season_results r JOIN racing_seasons s ON s.id = r.season
                WHERE s.status = 'ENDED' AND r.tier = 'diamond' AND r.rank = 1 ORDER BY r.season DESC LIMIT 1
                """).query((rs, i) -> new HallOfFame(rs.getInt(1), rs.getObject(2, UUID.class), rs.getString(3), rs.getInt(4))).optional().orElse(null);
    }

    /** 규칙 파일이 주는 옷장 · 가구 아이템 id (시작할 때 카탈로그와 맞는지 검사). */
    static List<String> rewardItems() {
        List<String> out = new ArrayList<>();
        RULES.path("promotion").properties().forEach(e -> { if ("item".equals(e.getValue().path("kind").asString())) out.add(e.getValue().path("ref").asString()); });
        for (JsonNode p : RULES.path("season").path("podium")) out.add(p.path("helmet").asString());
        out.add(RULES.path("season").path("diamondTopItem").asString());
        return out;
    }

    static List<String> liveryIds() {
        List<String> out = new ArrayList<>();
        RULES.path("liveries").properties().forEach(e -> out.add(e.getKey()));
        return out;
    }

    static Map<String, String> badgeEmoji() {
        Map<String, String> m = new LinkedHashMap<>();
        RULES.path("season").path("badgeEmoji").properties().forEach(e -> m.put(e.getKey(), e.getValue().asString()));
        return m;
    }

    private static OffsetDateTime utc(Instant t) {
        return t == null ? null : t.atOffset(ZoneOffset.UTC);
    }

    private static String iso(OffsetDateTime t) {
        return t == null ? null : t.toInstant().toString();
    }

    private static JsonNode read() {
        try (InputStream in = new ClassPathResource("racing-rewards.json").getInputStream()) {
            return JsonMapper.builder().build().readTree(in);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }
}
