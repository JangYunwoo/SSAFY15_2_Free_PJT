package com.ssafy.seoulisland.admin.content;

import com.ssafy.seoulisland.admin.AdminAuditLog;
import com.ssafy.seoulisland.island.IslandBroadcast;
import com.ssafy.seoulisland.mail.MailService;
import com.ssafy.seoulisland.mvp.ApiProblem;
import java.sql.Timestamp;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 배치형 단독주택 괴롭힘 배치 철거 (2026-10-26).
 *
 * <p>철거하면 섬에서 집이 내려간다 (home_placements 행 삭제 · 섬 알림 {t:home, op:del}). 주인은 집 · 가구를 그대로 갖고 있고
 * 다른 자리에 다시 놓을 수 있다 (다시 놓기는 처음 놓기처럼 무료). 필요하면 정한 시간 동안 새로 놓기 · 옮기기를 막는다
 * (home_placement_bans · {@code HomeSiteService.place} 가 확인). 사유 필수 · 감사 로그 · 주인에게 폰 메일.
 */
@Service
public class AdminHomeSiteService {
    public static final int MAX_BAN_HOURS = 24 * 30;

    private final JdbcClient db;
    private final AdminAuditLog audit;
    private final MailService mail;
    private final ApplicationEventPublisher events;

    public AdminHomeSiteService(JdbcClient db, AdminAuditLog audit, MailService mail, ApplicationEventPublisher events) {
        this.db = db;
        this.audit = audit;
        this.mail = mail;
        this.events = events;
    }

    /** 섬에 놓인 집 (최근에 놓거나 옮긴 순 50) · 주인 닉네임 · 집 이름으로 찾기 · 주인의 놓기 금지 기한 */
    @Transactional(readOnly = true)
    public List<Map<String, Object>> list(UUID owner, String q) {
        String like = q == null || q.isBlank() ? null : "%" + q.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
        return db.sql("""
                SELECT hp.property_asset_id, pp.name, oa.owner_player_id, p.nickname, hp.x, hp.z, hp.rot, hp.house_style, hp.roof_color, hp.wall_color,
                       hp.placed_at, hp.updated_at, b.until AS ban_until
                  FROM home_placements hp
                  JOIN owned_assets oa ON oa.id = hp.property_asset_id
                  JOIN property_instances pi ON pi.owned_asset_id = oa.id AND pi.released_at IS NULL
                  JOIN property_parcels pp ON pp.id = pi.parcel_id
                  JOIN players p ON p.id = oa.owner_player_id
                  LEFT JOIN home_placement_bans b ON b.player_id = oa.owner_player_id AND b.until > now()
                 WHERE (CAST(? AS uuid) IS NULL OR oa.owner_player_id = ?)
                   AND (CAST(? AS varchar) IS NULL OR p.nickname ILIKE ? OR pp.name ILIKE ?)
                 ORDER BY hp.updated_at DESC LIMIT 50
                """).params(owner, owner, like, like, like).query((rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("propertyId", rs.getObject("property_asset_id", UUID.class));
                    m.put("name", rs.getString("name"));
                    m.put("ownerId", rs.getObject("owner_player_id", UUID.class));
                    m.put("owner", rs.getString("nickname"));
                    m.put("x", rs.getDouble("x"));
                    m.put("z", rs.getDouble("z"));
                    m.put("rot", rs.getInt("rot"));
                    m.put("style", rs.getString("house_style"));
                    m.put("roof", rs.getString("roof_color"));
                    m.put("wall", rs.getString("wall_color"));
                    m.put("placedAt", rs.getTimestamp("placed_at").toInstant().toString());
                    m.put("updatedAt", rs.getTimestamp("updated_at").toInstant().toString());
                    Timestamp ban = rs.getTimestamp("ban_until");
                    m.put("banUntil", ban == null ? null : ban.toInstant().toString());
                    return m;
                }).list();
    }

    /** reason: 기록용(필수) · message: 주인에게 보일 말(100자) · banHours: 0 이면 막지 않음, 최대 30일 */
    public record Remove(String reason, String message, Integer banHours) {}

    @Transactional
    public Map<String, Object> remove(UUID admin, UUID propertyId, Remove in, String ip) {
        String reason = reason(in == null ? null : in.reason());
        String shown = in.message() == null || in.message().isBlank() ? null : in.message().strip();
        if (shown != null && shown.length() > 100) throw new ApiProblem(400, "INVALID_REQUEST", "유저에게 보일 말은 100자까지예요.");
        int banHours = in.banHours() == null ? 0 : in.banHours();
        if (banHours < 0 || banHours > MAX_BAN_HOURS) throw new ApiProblem(400, "INVALID_REQUEST", "놓기 금지는 0~" + MAX_BAN_HOURS + "시간이에요.");
        var row = db.sql("""
                SELECT oa.owner_player_id, pp.name, hp.x, hp.z FROM home_placements hp
                  JOIN owned_assets oa ON oa.id = hp.property_asset_id
                  JOIN property_instances pi ON pi.owned_asset_id = oa.id
                  JOIN property_parcels pp ON pp.id = pi.parcel_id
                 WHERE hp.property_asset_id = ? FOR UPDATE OF hp
                """).param(propertyId).query((rs, i) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2), rs.getDouble(3), rs.getDouble(4)})
                .optional().orElseThrow(() -> new ApiProblem(404, "NOT_FOUND", "섬에 놓인 집을 찾을 수 없어요 (이미 철거 · 판매됐을 수 있어요)."));
        UUID owner = (UUID) row[0];
        String name = (String) row[1];
        db.sql("DELETE FROM home_placements WHERE property_asset_id = ?").param(propertyId).update();
        Timestamp until = null;
        if (banHours > 0) {
            until = db.sql("""
                    INSERT INTO home_placement_bans (player_id, until, reason, banned_by) VALUES (?, now() + make_interval(hours => ?), ?, ?)
                    ON CONFLICT (player_id) DO UPDATE SET until = GREATEST(home_placement_bans.until, EXCLUDED.until),
                        reason = EXCLUDED.reason, banned_by = EXCLUDED.banned_by, created_at = now()
                    RETURNING until
                    """).params(owner, banHours, reason, admin).query(Timestamp.class).single();
        }
        String ban = until == null ? "" : " " + banHours + "시간 동안은 집을 새로 놓을 수 없어요.";
        mail.send(owner, MailService.Kind.ADMIN_NOTICE, "집이 섬에서 내려갔어요",
                "운영 정책에 맞지 않는 자리라서 '" + name + "'을(를) 섬에서 내렸어요. 집과 가구는 그대로예요 — 부동산 → 내 집 짓기에서 다른 자리에 다시 놓을 수 있어요 (무료)."
                        + ban + (shown == null ? "" : " · " + shown),
                Map.of("type", "HOME_SITE_REMOVED", "propertyId", propertyId.toString()), null);
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("owner", owner.toString());
        payload.put("name", name);
        payload.put("x", row[2]);
        payload.put("z", row[3]);
        payload.put("banHours", banHours);
        audit.record(new AdminAuditLog.Entry(admin, "HOME_SITE_REMOVE", "PROPERTY", propertyId.toString(), reason, payload, null, ip));
        events.publishEvent(new IslandBroadcast(Map.of("t", "home", "op", "del", "propertyId", propertyId.toString())));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("propertyId", propertyId);
        out.put("removed", true);
        out.put("banUntil", until == null ? null : until.toInstant().toString());
        return out;
    }

    /** 놓기 금지 풀기 (이미 풀렸으면 바뀐 것 없음 · 기록도 없음) */
    @Transactional
    public Map<String, Object> lift(UUID admin, UUID player, String rawReason, String ip) {
        String reason = reason(rawReason);
        int n = db.sql("DELETE FROM home_placement_bans WHERE player_id = ? AND until > now()").param(player).update();
        db.sql("DELETE FROM home_placement_bans WHERE player_id = ?").param(player).update(); // 지난 기록도 정리
        if (n == 0) return Map.of("playerId", player, "changed", false);
        audit.record(new AdminAuditLog.Entry(admin, "HOME_SITE_BAN_LIFT", "PLAYER", player.toString(), reason, Map.of(), null, ip));
        mail.send(player, MailService.Kind.ADMIN_NOTICE, "다시 집을 놓을 수 있어요", "집 놓기 제한이 풀렸어요. 부동산 → 내 집 짓기에서 자리를 정해 보세요.",
                Map.of("type", "HOME_SITE_BAN_LIFTED"), null);
        return Map.of("playerId", player, "changed", true);
    }

    private static String reason(String raw) {
        String reason = raw == null ? "" : raw.strip();
        if (reason.isEmpty() || reason.length() > 500) throw new ApiProblem(400, "INVALID_REQUEST", "사유(500자 이내)를 넣어 주세요.");
        return reason;
    }
}
