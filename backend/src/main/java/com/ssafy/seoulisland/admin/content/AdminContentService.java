package com.ssafy.seoulisland.admin.content;

import com.ssafy.seoulisland.admin.AdminReason;
import com.ssafy.seoulisland.admin.AdminAuditLog;
import com.ssafy.seoulisland.drawnvehicle.DrawnVehicleService;
import com.ssafy.seoulisland.mail.MailService;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.storage.ObjectStorage;
import com.ssafy.seoulisland.vehiclemodel.VehicleGradeLimits;
import java.sql.Timestamp;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * 콘텐츠 신고 탭의 그린 차(그림으로 만든 탈것) 숨기기 (server-scale-and-admin.md F-3 · F-7).
 *
 * <p>숨기면 다른 주민 화면에서 안 보인다 (섬 공유 · 몸통 API 가 숨긴 것을 없는 것처럼). 주인은 그대로 갖고 있고 탈 수도 있지만
 * 자기 화면에서만 보인다. 되돌리기 가능. 둘 다 사유 필수 · 감사 로그 · 주인에게 폰 메일.
 * 마켓 디자인은 기존 심사 API({@code /admin/design-versions/{id}/moderation} SUSPENDED)로 숨긴다.
 */
@Service
public class AdminContentService {

    private final JdbcClient db;
    private final AdminAuditLog audit;
    private final MailService mail;
    private final ApplicationEventPublisher events;
    private final ObjectProvider<ObjectStorage> storage;
    private final VehicleGradeLimits gradeLimits;

    @Value("${app.generation.max-image-bytes:12582912}")
    private long maxImageBytes;

    public AdminContentService(JdbcClient db, AdminAuditLog audit, MailService mail, ApplicationEventPublisher events,
                               ObjectProvider<ObjectStorage> storage, VehicleGradeLimits gradeLimits) {
        this.db = db;
        this.audit = audit;
        this.mail = mail;
        this.events = events;
        this.storage = storage;
        this.gradeLimits = gradeLimits;
    }

    @Transactional(readOnly = true)
    public List<Map<String, Object>> adminRecipients() {
        return db.sql("""
                SELECT p.id, p.nickname FROM players p JOIN accounts a ON a.id = p.account_id
                 WHERE a.role = 'ADMIN' AND a.status = 'ACTIVE'
                 ORDER BY p.nickname, p.id
                """).query((rs, i) ->
                Map.<String, Object>of("id", rs.getObject("id", UUID.class), "nickname", rs.getString("nickname")))
                .list();
    }

    private record Source(UUID owner, String name, UUID front, UUID side, String modelCode) {}
    private record Image(String key, String mimeType) {}

    /** 관리자 차고에 원본과 독립적인 차량 및 사진 파일을 만든다. 호출자는 멱등성 트랜잭션 안에 있어야 한다. */
    public Map<String, Object> copyToAdmin(UUID admin, UUID sourceId, UUID target, UUID operation, String ip) {
        db.sql("SELECT id FROM players WHERE id = ? FOR UPDATE").param(target).query(UUID.class).single();
        Source source = db.sql("""
                SELECT owner_player_id, name, source_file_id, side_source_file_id, model_code
                  FROM drawn_vehicles
                 WHERE id = ? AND deleted_at IS NULL AND hidden_at IS NULL AND vehicle_type = 'CAR'
                 FOR UPDATE
                """).param(sourceId).query((rs, i) -> new Source(rs.getObject(1, UUID.class), rs.getString(2),
                        rs.getObject(3, UUID.class), rs.getObject(4, UUID.class), rs.getString(5)))
                .optional().orElseThrow(() -> new ApiProblem(404, "NOT_FOUND", "복사할 차량을 찾을 수 없어요."));
        var full = gradeLimits.check(target, gradeLimits.gradeOf(target, source.modelCode()), null, null);
        if (full != null) throw new ApiProblem(409, "VEHICLE_GRADE_FULL", full.message(), full.details());

        UUID front = copyImage(source.front(), target);
        UUID side = copyImage(source.side(), target);
        UUID copy = UUID.randomUUID();
        db.sql("""
                INSERT INTO owned_assets(id, asset_type, creator_player_id, owner_player_id, lifecycle_status, tradable)
                VALUES (?, 'DRAWN_VEHICLE', ?, ?, 'ACTIVE', false)
                """).params(copy, source.owner(), target).update();
        db.sql("""
                INSERT INTO drawn_vehicles(id, owner_player_id, name, source_file_id, side_source_file_id,
                                           generator_version, mesh_json, look_json, model_code,
                                           business_operation_id, vehicle_type)
                SELECT ?, ?, name, ?, ?, generator_version, mesh_json, look_json, model_code, ?, vehicle_type
                  FROM drawn_vehicles WHERE id = ?
                """).params(copy, target, front, side, operation, sourceId).update();
        audit.record(new AdminAuditLog.Entry(admin, "DRAWN_VEHICLE_COPY", "DRAWN_VEHICLE", copy.toString(),
                "관리자 차고에 차량 복사", Map.of("sourceId", sourceId.toString(), "sourceOwner", source.owner().toString(),
                        "targetPlayerId", target.toString(), "name", source.name()), null, ip));
        return Map.of("id", copy, "sourceId", sourceId, "targetPlayerId", target);
    }

    private UUID copyImage(UUID original, UUID target) {
        if (original == null) return null;
        Image image = db.sql("""
                SELECT storage_key, mime_type FROM uploaded_files
                 WHERE id = ? AND purpose = 'GENERATION_SOURCE' AND scan_status = 'CLEAN' AND purged_at IS NULL
                """).param(original).query((rs, i) -> new Image(rs.getString(1), rs.getString(2)))
                .optional().orElseThrow(() -> new ApiProblem(409, "SOURCE_FILE_UNAVAILABLE", "차량 원본 사진이 없어 복사할 수 없어요."));
        ObjectStorage store = storage.getIfAvailable();
        if (store == null) throw new ApiProblem(503, "STORAGE_UNAVAILABLE", "사진 저장소를 사용할 수 없어요.");
        String extension = switch (image.mimeType()) {
            case "image/png" -> "png";
            case "image/jpeg" -> "jpg";
            case "image/webp" -> "webp";
            default -> throw new ApiProblem(409, "SOURCE_FILE_UNAVAILABLE", "지원하지 않는 차량 사진 형식이에요.");
        };
        UUID fileId = UUID.randomUUID();
        String key = store.sourceKey(target, fileId, extension);
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override public void afterCompletion(int status) {
                if (status != STATUS_COMMITTED) store.delete(key);
            }
        });
        store.write(key, store.read(image.key(), maxImageBytes), image.mimeType());
        db.sql("""
                INSERT INTO uploaded_files(id, uploader_player_id, purpose, storage_key, mime_type, size_bytes,
                                           checksum, width_px, height_px, scan_status, finalized_at, expires_at)
                SELECT ?, ?, 'GENERATION_SOURCE', ?, mime_type, size_bytes, checksum, width_px, height_px,
                       'CLEAN', now(), NULL FROM uploaded_files WHERE id = ?
                """).params(fileId, target, key, original).update();
        return fileId;
    }

    /** 그린 차 목록 (주인 · 숨김 여부로 거르기, 최신 50) + 원본 그림 5분 주소 */
    @Transactional(readOnly = true)
    public List<Map<String, Object>> drawnVehicles(UUID owner, String q, boolean hiddenOnly) {
        String like = q == null || q.isBlank() ? null : "%" + q.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
        return db.sql("""
                SELECT d.id, d.name, d.owner_player_id, p.nickname, d.model_code, d.revision, d.created_at, d.hidden_at,
                       d.hidden_reason, h.nickname AS hidden_by, u.storage_key, u.purged_at,
                       EXISTS (SELECT 1 FROM player_drawn_vehicle_selections s WHERE s.drawn_vehicle_id = d.id) AS selected
                  FROM drawn_vehicles d JOIN players p ON p.id = d.owner_player_id
                  LEFT JOIN players h ON h.id = d.hidden_by
                  LEFT JOIN uploaded_files u ON u.id = d.source_file_id
                 WHERE d.deleted_at IS NULL
                   AND (CAST(? AS uuid) IS NULL OR d.owner_player_id = ?)
                   AND (CAST(? AS varchar) IS NULL OR p.nickname ILIKE ? OR d.name ILIKE ?)
                   AND (? = false OR d.hidden_at IS NOT NULL)
                 ORDER BY d.created_at DESC LIMIT 50
                """).params(owner, owner, like, like, like, hiddenOnly).query((rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", rs.getObject("id", UUID.class));
                    m.put("name", rs.getString("name"));
                    m.put("ownerId", rs.getObject("owner_player_id", UUID.class));
                    m.put("owner", rs.getString("nickname"));
                    m.put("modelCode", rs.getString("model_code"));
                    m.put("revision", rs.getLong("revision"));
                    m.put("createdAt", rs.getTimestamp("created_at").toInstant().toString());
                    Timestamp hidden = rs.getTimestamp("hidden_at");
                    m.put("hiddenAt", hidden == null ? null : hidden.toInstant().toString());
                    m.put("hiddenReason", rs.getString("hidden_reason"));
                    m.put("hiddenBy", rs.getString("hidden_by"));
                    m.put("selected", rs.getBoolean("selected"));
                    String key = rs.getTimestamp("purged_at") == null ? rs.getString("storage_key") : null;
                    ObjectStorage s = storage.getIfAvailable();
                    m.put("sourceUrl", key == null || s == null ? null : s.presignDownload(key, Duration.ofMinutes(5)).toString());
                    return m;
                }).list();
    }

    public record Hide(String reason, String message) {}

    /** 숨기기(hide=true) · 되돌리기(false). 이미 그 상태면 바뀐 것 없음 (기록도 없음) */
    @Transactional
    public Map<String, Object> setHidden(UUID admin, UUID id, boolean hide, Hide in, String ip) {
        String reason = AdminReason.require(in == null ? null : in.reason());
        var row = db.sql("SELECT owner_player_id, name, hidden_at FROM drawn_vehicles WHERE id = ? AND deleted_at IS NULL FOR UPDATE")
                .param(id).query((rs, i) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2), rs.getTimestamp(3)})
                .optional().orElseThrow(() -> new ApiProblem(404, "NOT_FOUND", "그린 차를 찾을 수 없어요 (지워졌을 수 있어요)."));
        UUID owner = (UUID) row[0];
        String name = (String) row[1];
        boolean hiddenNow = row[2] != null;
        if (hiddenNow == hide) {
            return Map.of("id", id, "hidden", hide, "changed", false);
        }
        if (hide) {
            // 숨긴 차는 거래소에서도 내린다 (작업지시 4번 신고 · 판매 중지): 열린 매물은 취소로
            db.sql("UPDATE vehicle_listings SET status='CANCELLED', cancelled_at=now(), listing_version=listing_version+1 WHERE vehicle_asset_id=? AND status='ACTIVE'")
                    .param(id).update();
            db.sql("UPDATE drawn_vehicles SET hidden_at = now(), hidden_by = ?, hidden_reason = ?, updated_at = now() WHERE id = ?")
                    .params(admin, reason, id).update();
        } else {
            db.sql("UPDATE drawn_vehicles SET hidden_at = NULL, hidden_by = NULL, hidden_reason = NULL, updated_at = now() WHERE id = ?")
                    .param(id).update();
        }
        String shown = in.message() == null || in.message().isBlank() ? null : in.message().strip();
        if (shown != null && shown.length() > 100) {
            throw new ApiProblem(400, "INVALID_REQUEST", "유저에게 보일 말은 100자까지예요.");
        }
        mail.send(owner, MailService.Kind.ADMIN_NOTICE, hide ? "그린 탈것이 숨겨졌어요" : "그린 탈것이 다시 보여요",
                hide ? "운영 정책에 맞지 않아 '" + name + "' 탈것이 다른 주민에게 안 보여요" + (shown == null ? "." : " · " + shown)
                        : "'" + name + "' 탈것을 다시 다른 주민에게 보여 줘요.",
                Map.of("type", hide ? "DRAWN_VEHICLE_HIDDEN" : "DRAWN_VEHICLE_SHOWN", "drawnVehicleId", id.toString()), null);
        audit.record(new AdminAuditLog.Entry(admin, hide ? "DRAWN_VEHICLE_HIDE" : "DRAWN_VEHICLE_UNHIDE", "DRAWN_VEHICLE",
                id.toString(), reason, Map.of("owner", owner.toString(), "name", name), null, ip));
        // 섬의 다른 주민 화면에 지금 모습을 다시 알린다 (숨겼으면 기본 차로)
        events.publishEvent(new DrawnVehicleService.SelectionChanged(owner));
        return Map.of("id", id, "hidden", hide, "changed", true);
    }

    /** 레이스 시즌 목록 (탭) — 만들기 · 켜기 · 끝내기는 기존 API */
    @Transactional(readOnly = true)
    public List<Map<String, Object>> raceSeasons() {
        return db.sql("""
                SELECT id, code, name, status, tracks::text AS tracks, badge_code, badge_label, badge_emoji, reward_top,
                       started_at, ended_at, created_at
                  FROM race_seasons ORDER BY created_at DESC LIMIT 50
                """).query((rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", rs.getObject("id", UUID.class));
                    m.put("code", rs.getString("code"));
                    m.put("name", rs.getString("name"));
                    m.put("status", rs.getString("status"));
                    m.put("tracks", rs.getString("tracks"));
                    m.put("badge", rs.getString("badge_emoji") + " " + rs.getString("badge_label") + " (" + rs.getString("badge_code") + ")");
                    m.put("rewardTop", rs.getInt("reward_top"));
                    Timestamp st = rs.getTimestamp("started_at");
                    Timestamp en = rs.getTimestamp("ended_at");
                    m.put("startedAt", st == null ? null : st.toInstant().toString());
                    m.put("endedAt", en == null ? null : en.toInstant().toString());
                    m.put("createdAt", rs.getTimestamp("created_at").toInstant().toString());
                    return m;
                }).list();
    }
}
