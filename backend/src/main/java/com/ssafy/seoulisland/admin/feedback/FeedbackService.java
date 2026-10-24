package com.ssafy.seoulisland.admin.feedback;

import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.storage.ObjectStorage;
import com.ssafy.seoulisland.storage.PresignedUpload;
import com.ssafy.seoulisland.storage.StoredObject;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 게임 안 [🐞 버그 · 의견 보내기] (docs/designs/admin-console.md §2).
 *
 * <ul>
 *   <li>회원만 (세션 필요). 시간당 {@value #PER_HOUR}건 — DB 의 최근 1시간 건수로 센다 (재시작해도 유지)</li>
 *   <li>스크린샷: PNG/JPEG · 2MB 이하. 업로드 URL 을 받고 {@value #ATTACH_MINUTES}분 안에 티켓에 붙여야 한다 (안 붙은 파일은 정리 배치가 지움)</li>
 *   <li>자동 첨부 정보는 {@link FeedbackContext} 로 다시 거른다</li>
 * </ul>
 */
@Service
public class FeedbackService {

    static final int PER_HOUR = 5;
    static final int SHOTS_PER_HOUR = 10;
    static final long ATTACH_MINUTES = 10;
    static final long SHOT_MAX_BYTES = 2 * 1024 * 1024;
    static final int TITLE_MAX = 80;
    static final int BODY_MAX = 2000;
    static final Set<String> CATEGORIES = Set.of("BUG", "IDEA", "QUESTION", "APPEAL");
    private static final Map<String, String> EXT = Map.of("image/png", "png", "image/jpeg", "jpg");

    private final JdbcClient db;
    private final JsonMapper json;
    private final ObjectStorage storage;

    public FeedbackService(JdbcClient db, JsonMapper json, ObjectStorage storage) {
        this.db = db;
        this.json = json;
        this.storage = storage;
    }

    public record ShotRequest(String contentType, Long sizeBytes) {}

    /** 스크린샷 업로드 URL 발급 */
    @Transactional
    public Map<String, Object> presignScreenshot(UUID player, ShotRequest in) {
        String type = in == null ? null : in.contentType();
        long size = in == null || in.sizeBytes() == null ? 0 : in.sizeBytes();
        if (type == null || !EXT.containsKey(type)) {
            throw new ApiProblem(400, "UNSUPPORTED_FILE", "스크린샷은 PNG 나 JPEG 만 올릴 수 있어요.");
        }
        if (size <= 0 || size > SHOT_MAX_BYTES) {
            throw new ApiProblem(400, "FILE_TOO_LARGE", "스크린샷은 2MB 까지 올릴 수 있어요.");
        }
        lockPlayer(player);
        long recent = db.sql("SELECT count(*) FROM feedback_screenshots WHERE player_id = ? AND created_at > now() - interval '1 hour'")
                .param(player).query(Long.class).single();
        if (recent >= SHOTS_PER_HOUR) {
            throw new ApiProblem(429, "FEEDBACK_RATE_LIMITED", "스크린샷을 너무 자주 올렸어요. 잠시 뒤에 다시 해 주세요.");
        }
        UUID id = UUID.randomUUID();
        String key = storage.feedbackKey(player, id, EXT.get(type));
        PresignedUpload up = storage.presignUpload(key, type, size);
        db.sql("INSERT INTO feedback_screenshots (id, player_id, storage_key, content_type, size_bytes) VALUES (?, ?, ?, ?, ?)")
                .params(id, player, key, type, (int) size).update();
        Map<String, Object> r = new LinkedHashMap<>();
        r.put("screenshotId", id);
        r.put("uploadUrl", up.url());
        r.put("method", up.method());
        r.put("requiredHeaders", up.requiredHeaders());
        r.put("expiresAt", up.expiresAt());
        return r;
    }

    public record Submit(String category, String title, String body, JsonNode context, UUID screenshotId) {}

    @Transactional
    public Map<String, Object> submit(UUID player, Submit in) {
        if (in == null) {
            throw new ApiProblem(400, "INVALID_REQUEST", "종류 · 제목 · 내용을 넣어 주세요.");
        }
        String category = in.category() == null ? "" : in.category().strip().toUpperCase();
        String title = in.title() == null ? "" : in.title().strip();
        String body = in.body() == null ? "" : in.body().strip();
        if (!CATEGORIES.contains(category)) {
            throw new ApiProblem(400, "INVALID_REQUEST", "종류를 골라 주세요.");
        }
        if (title.isEmpty() || title.length() > TITLE_MAX || body.isEmpty() || body.length() > BODY_MAX) {
            throw new ApiProblem(400, "INVALID_REQUEST", "제목은 1~" + TITLE_MAX + "자, 내용은 1~" + BODY_MAX + "자로 써 주세요.");
        }
        // 같은 사람의 동시 요청을 줄 세워 한도를 정확히 센다
        lockPlayer(player);
        long recent = db.sql("SELECT count(*) FROM feedback_tickets WHERE player_id = ? AND created_at > now() - interval '1 hour'")
                .param(player).query(Long.class).single();
        if (recent >= PER_HOUR) {
            throw new ApiProblem(429, "FEEDBACK_RATE_LIMITED", "한 시간에 " + PER_HOUR + "건까지 보낼 수 있어요. 잠시 뒤에 다시 보내 주세요.");
        }
        UUID shot = in.screenshotId() == null ? null : attachable(player, in.screenshotId());
        UUID id = UUID.randomUUID();
        db.sql("""
                INSERT INTO feedback_tickets (id, player_id, category, title, body, context, screenshot_id)
                VALUES (?, ?, ?, ?, ?, ?::jsonb, ?)
                """)
                .params(id, player, category, title, body, json.writeValueAsString(FeedbackContext.sanitize(in.context())), shot)
                .update();
        if (shot != null) {
            db.sql("UPDATE feedback_screenshots SET attached_at = now() WHERE id = ?").param(shot).update();
        }
        Map<String, Object> r = new LinkedHashMap<>();
        r.put("id", id);
        r.put("status", "NEW");
        return r;
    }

    /** 내 스크린샷 · 아직 안 붙음 · 10분 안 · 실제로 올라가 있음 */
    private UUID attachable(UUID player, UUID shotId) {
        record Shot(String key, String type, int size, boolean fresh, boolean attached) {}
        Shot s = db.sql("""
                SELECT storage_key, content_type, size_bytes, created_at > now() - make_interval(mins => ?) AS fresh,
                       attached_at IS NOT NULL AS attached
                  FROM feedback_screenshots WHERE id = ? AND player_id = ? FOR UPDATE
                """)
                .params((int) ATTACH_MINUTES, shotId, player)
                .query((rs, i) -> new Shot(rs.getString(1), rs.getString(2), rs.getInt(3), rs.getBoolean(4), rs.getBoolean(5)))
                .optional()
                .orElseThrow(() -> new ApiProblem(404, "SCREENSHOT_NOT_FOUND", "스크린샷을 다시 올려 주세요."));
        if (s.attached() || !s.fresh()) {
            throw new ApiProblem(409, "SCREENSHOT_EXPIRED", "스크린샷을 다시 올려 주세요.");
        }
        StoredObject o = storage.head(s.key())
                .orElseThrow(() -> new ApiProblem(409, "SCREENSHOT_NOT_UPLOADED", "스크린샷이 아직 올라가지 않았어요. 다시 시도해 주세요."));
        if (o.sizeBytes() != s.size() || o.sizeBytes() > SHOT_MAX_BYTES) {
            throw new ApiProblem(400, "UNSUPPORTED_FILE", "스크린샷 파일이 올바르지 않아요.");
        }
        return shotId;
    }

    /** 내 문의 (최근 30건) + 공개 답장 */
    @Transactional(readOnly = true)
    public Map<String, Object> mine(UUID player) {
        List<Map<String, Object>> items = new ArrayList<>(db.sql("""
                SELECT id, category, title, body, status, created_at, updated_at, reward_base_coins, reward_bonus_coins FROM feedback_tickets
                 WHERE player_id = ? ORDER BY created_at DESC LIMIT 30
                """).param(player).query((rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", rs.getObject("id", UUID.class));
                    m.put("category", rs.getString("category"));
                    m.put("title", rs.getString("title"));
                    m.put("body", rs.getString("body"));
                    m.put("status", rs.getString("status"));
                    m.put("createdAt", rs.getTimestamp("created_at").toInstant());
                    m.put("updatedAt", rs.getTimestamp("updated_at").toInstant());
                    m.put("rewardCoins", TicketAdminService.rewardCoins(rs));
                    m.put("replies", new ArrayList<Map<String, Object>>());
                    return m;
                }).list());
        if (!items.isEmpty()) {
            Map<UUID, Map<String, Object>> byId = new LinkedHashMap<>();
            items.forEach(m -> byId.put((UUID) m.get("id"), m));
            db.sql("""
                    SELECT n.ticket_id, n.body, n.created_at FROM ticket_notes n JOIN feedback_tickets t ON t.id = n.ticket_id
                     WHERE t.player_id = ? AND n.public ORDER BY n.created_at
                    """).param(player).query((rs, i) -> {
                        Map<String, Object> t = byId.get(rs.getObject("ticket_id", UUID.class));
                        if (t != null) {
                            @SuppressWarnings("unchecked")
                            List<Map<String, Object>> replies = (List<Map<String, Object>>) t.get("replies");
                            replies.add(Map.of("body", rs.getString("body"), "at", rs.getTimestamp("created_at").toInstant()));
                        }
                        return 0;
                    }).list();
        }
        long recent = db.sql("SELECT count(*) FROM feedback_tickets WHERE player_id = ? AND created_at > now() - interval '1 hour'")
                .param(player).query(Long.class).single();
        Map<String, Object> r = new LinkedHashMap<>();
        r.put("items", items);
        r.put("remainingThisHour", Math.max(0, PER_HOUR - recent));
        return r;
    }

    /** 시간 지난 · 안 붙은 스크린샷 지우기 (파일 먼저, 행은 뒤에). 지운 개수 */
    public int purgeOrphans(java.time.Instant now) {
        List<Map.Entry<UUID, String>> rows = db.sql("""
                SELECT id, storage_key FROM feedback_screenshots
                 WHERE attached_at IS NULL AND created_at < ? ORDER BY created_at LIMIT 500
                """).param(java.sql.Timestamp.from(now.minus(Duration.ofMinutes(ATTACH_MINUTES))))
                .query((rs, i) -> Map.entry(rs.getObject(1, UUID.class), rs.getString(2))).list();
        int n = 0;
        for (var row : rows) {
            storage.delete(row.getValue());
            n += db.sql("DELETE FROM feedback_screenshots WHERE id = ? AND attached_at IS NULL").param(row.getKey()).update();
        }
        return n;
    }

    private void lockPlayer(UUID player) {
        db.sql("SELECT id FROM players WHERE id = ? FOR UPDATE").param(player).query(UUID.class).optional()
                .orElseThrow(() -> new ApiProblem(401, "AUTH_REQUIRED", "로그인이 필요해요."));
    }
}
