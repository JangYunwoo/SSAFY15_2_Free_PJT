package com.ssafy.seoulisland.admin.report;

import com.ssafy.seoulisland.admin.AdminReason;
import com.ssafy.seoulisland.admin.AdminAuditLog;
import com.ssafy.seoulisland.admin.sanction.SanctionService;
import com.ssafy.seoulisland.mail.MailService;
import com.ssafy.seoulisland.mvp.ApiProblem;
import java.sql.Timestamp;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;

/**
 * 관리자 신고함 (server-scale-and-admin F-2). 대상별로 묶어 보고, 버튼 하나로 기존 제재 API 를 부른다.
 *
 * <ul>
 *   <li>처리 = {@link SanctionService#issue} (사유 · reportId 를 채움) + 신고를 RESOLVED, 기각 = DISMISSED</li>
 *   <li>같이 처리(group)면 같은 대상의 다른 열린 신고도 같은 결과로 닫는다 (제재는 한 번)</li>
 *   <li>신고자마다 폰 메일 한 통 — 누가 무슨 제재를 받았는지는 말하지 않는다</li>
 *   <li>감사 로그: 신고마다 {@code REPORT_RESOLVE} / {@code REPORT_DISMISS} (제재는 SanctionService 가 따로 남김)</li>
 * </ul>
 */
@Service
public class ReportAdminService {

    static final Set<String> STATUSES = Set.of("OPEN", "RESOLVED", "DISMISSED");
    static final Set<String> ACTIONS = Set.of("WARNING", "CHAT_MUTE", "GAME_BAN", "DISMISS");

    private final JdbcClient db;
    private final JsonMapper json;
    private final SanctionService sanctions;
    private final AdminAuditLog audit;
    private final MailService mail;

    public ReportAdminService(JdbcClient db, JsonMapper json, SanctionService sanctions, AdminAuditLog audit, MailService mail) {
        this.db = db;
        this.json = json;
        this.sanctions = sanctions;
        this.audit = audit;
        this.mail = mail;
    }

    /** 대상별 묶음 (최근 신고가 있는 사람부터 100명) + 상태별 수 */
    @Transactional(readOnly = true)
    public Map<String, Object> list(String status, String reason) {
        String st = status == null || status.isBlank() ? "OPEN" : status.strip().toUpperCase();
        String rs = reason == null || reason.isBlank() ? null : reason.strip().toUpperCase();
        if (!st.equals("ALL") && !STATUSES.contains(st)) {
            throw new ApiProblem(400, "INVALID_REQUEST", "상태는 OPEN · RESOLVED · DISMISSED · ALL 이에요.");
        }
        if (rs != null && !PlayerReportService.REASONS.contains(rs)) {
            throw new ApiProblem(400, "INVALID_REQUEST", "까닭은 ABUSE · SPAM · SCAM · INAPPROPRIATE · OTHER 예요.");
        }
        List<Map<String, Object>> rows = db.sql("""
                SELECT r.id, r.target_player_id, t.nickname AS target_name, r.reporter_player_id, r.source,
                       COALESCE(p.nickname, CASE r.source
                           WHEN 'PROFANITY' THEN '욕설 필터 자동 신고'
                           WHEN 'LAYA' THEN '자동 신고'
                           ELSE '알 수 없는 신고자' END) AS reporter_name,
                       r.type, r.description, r.status, r.place, r.repeat_count, r.created_at, r.updated_at,
                       jsonb_array_length(COALESCE(r.evidence -> 'chat', '[]'::jsonb)) AS chat_lines
                  FROM player_reports r
                  JOIN players t ON t.id = r.target_player_id
                  LEFT JOIN players p ON p.id = r.reporter_player_id
                 WHERE (? = 'ALL' OR r.status = ?) AND (?::text IS NULL OR r.type = ?)
                 ORDER BY r.created_at DESC
                 LIMIT 500
                """).params(st, st, rs, rs).query((x, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", x.getObject("id", UUID.class));
                    m.put("targetId", x.getObject("target_player_id", UUID.class));
                    m.put("targetName", x.getString("target_name"));
                    m.put("reporterId", x.getObject("reporter_player_id", UUID.class));
                    m.put("reporterName", x.getString("reporter_name"));
                    m.put("source", x.getString("source"));
                    m.put("reason", x.getString("type"));
                    m.put("note", x.getString("description"));
                    m.put("status", x.getString("status"));
                    m.put("place", x.getString("place"));
                    m.put("repeat", x.getInt("repeat_count"));
                    m.put("chatLines", x.getInt("chat_lines"));
                    m.put("createdAt", iso(x.getTimestamp("created_at")));
                    m.put("updatedAt", iso(x.getTimestamp("updated_at")));
                    return m;
                }).list();
        Map<UUID, Map<String, Object>> groups = new LinkedHashMap<>();
        for (Map<String, Object> r : rows) {
            Map<String, Object> g = groups.computeIfAbsent((UUID) r.get("targetId"), k -> {
                Map<String, Object> n = new LinkedHashMap<>();
                n.put("targetId", k);
                n.put("targetName", r.get("targetName"));
                n.put("count", 0);
                n.put("latestAt", r.get("createdAt"));
                n.put("reasons", new LinkedHashMap<String, Integer>());
                n.put("reports", new ArrayList<Map<String, Object>>());
                return n;
            });
            g.put("count", (Integer) g.get("count") + 1);
            @SuppressWarnings("unchecked") Map<String, Integer> reasons = (Map<String, Integer>) g.get("reasons");
            reasons.merge((String) r.get("reason"), 1, Integer::sum);
            @SuppressWarnings("unchecked") List<Map<String, Object>> list = (List<Map<String, Object>>) g.get("reports");
            list.add(r);
        }
        Map<String, Object> counts = new LinkedHashMap<>();
        for (String s : List.of("OPEN", "RESOLVED", "DISMISSED")) {
            counts.put(s, 0L);
        }
        db.sql("SELECT status, count(*) AS n FROM player_reports GROUP BY status").query((x, i) -> {
            counts.put(x.getString("status"), x.getLong("n"));
            return null;
        }).list();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("groups", groups.values().stream().limit(100).toList());
        out.put("counts", counts);
        return out;
    }

    /** 신고 하나 (증거 포함) */
    @Transactional(readOnly = true)
    public Map<String, Object> detail(UUID id) {
        return db.sql("""
                SELECT r.*, t.nickname AS target_name, COALESCE(p.nickname, CASE r.source
                           WHEN 'PROFANITY' THEN '욕설 필터 자동 신고'
                           WHEN 'LAYA' THEN '자동 신고'
                           ELSE '알 수 없는 신고자' END) AS reporter_name, h.nickname AS handler_name,
                       (SELECT count(*) FROM player_reports o WHERE o.target_player_id = r.target_player_id) AS target_total,
                       (SELECT count(*) FROM player_reports o WHERE o.target_player_id = r.target_player_id AND o.status = 'OPEN') AS target_open
                  FROM player_reports r
                  JOIN players t ON t.id = r.target_player_id
                  LEFT JOIN players p ON p.id = r.reporter_player_id
                  LEFT JOIN players h ON h.id = r.handled_by
                 WHERE r.id = ?
                """).param(id).query((x, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", x.getObject("id", UUID.class));
                    m.put("targetId", x.getObject("target_player_id", UUID.class));
                    m.put("targetName", x.getString("target_name"));
                    m.put("reporterId", x.getObject("reporter_player_id", UUID.class));
                    m.put("reporterName", x.getString("reporter_name"));
                    m.put("source", x.getString("source"));
                    m.put("reason", x.getString("type"));
                    m.put("note", x.getString("description"));
                    m.put("status", x.getString("status"));
                    m.put("place", x.getString("place"));
                    m.put("repeat", x.getInt("repeat_count"));
                    m.put("evidence", json.readTree(x.getString("evidence")));
                    m.put("createdAt", iso(x.getTimestamp("created_at")));
                    m.put("updatedAt", iso(x.getTimestamp("updated_at")));
                    m.put("handledBy", x.getString("handler_name"));
                    m.put("handledAt", iso(x.getTimestamp("handled_at")));
                    m.put("handleNote", x.getString("handle_note"));
                    m.put("sanctionId", x.getObject("resolution_sanction_id", UUID.class));
                    m.put("targetTotal", x.getLong("target_total"));
                    m.put("targetOpen", x.getLong("target_open"));
                    return m;
                }).optional().orElseThrow(() -> new ApiProblem(404, "NOT_FOUND", "신고를 찾을 수 없어요."));
    }

    /**
     * action: WARNING · CHAT_MUTE · GAME_BAN (기존 제재) · DISMISS (기각).
     * durationMinutes 는 제재와 같은 규칙 (비우면 영구, 경고는 기간 없음). group 이면 같은 대상의 다른 열린 신고도 같이 닫는다
     */
    public record Resolve(String action, Long durationMinutes, String reason, String publicReason, Boolean group) {}

    @Transactional
    public Map<String, Object> resolve(UUID admin, UUID id, Resolve in, String ip) {
        String action = in == null || in.action() == null ? "" : in.action().strip().toUpperCase();
        if (!ACTIONS.contains(action)) {
            throw new ApiProblem(400, "INVALID_REQUEST", "처리(WARNING · CHAT_MUTE · GAME_BAN · DISMISS)와 사유(500자)를 넣어 주세요.");
        }
        String reason = AdminReason.require(in.reason());
        record Cur(UUID target, String status) {}
        Cur cur = db.sql("SELECT target_player_id, status FROM player_reports WHERE id = ? FOR UPDATE").param(id)
                .query((x, i) -> new Cur(x.getObject(1, UUID.class), x.getString(2))).optional()
                .orElseThrow(() -> new ApiProblem(404, "NOT_FOUND", "신고를 찾을 수 없어요."));
        if (!cur.status().equals("OPEN")) {
            // 두 번째 요청 · 다른 관리자가 먼저 처리: 200 changed:false + 이미 처리한 결과, 감사 · 메일 · 제재 없음 (9번 2-c)
            AdminAuditLog.noChange();
            Map<String, Object> same = new LinkedHashMap<>();
            same.put("changed", false);
            same.put("status", cur.status());
            same.put("handled", 0);
            same.put("sanctionId", db.sql("SELECT resolution_sanction_id FROM player_reports WHERE id = ?").param(id)
                    .query(UUID.class).optional().orElse(null));
            same.put("report", detail(id));
            return same;
        }
        UUID sanctionId = null;
        if (!action.equals("DISMISS")) {
            Map<String, Object> s = sanctions.issue(admin, cur.target(),
                    new SanctionService.Issue(action, in.durationMinutes(), reason, in.publicReason(), id));
            sanctionId = (UUID) s.get("id");
        }
        List<UUID> ids = new ArrayList<>();
        ids.add(id);
        if (Boolean.TRUE.equals(in.group())) {
            ids.addAll(db.sql("SELECT id FROM player_reports WHERE target_player_id = ? AND status = 'OPEN' AND id <> ? FOR UPDATE")
                    .params(cur.target(), id).query(UUID.class).list());
        }
        String status = action.equals("DISMISS") ? "DISMISSED" : "RESOLVED";
        for (UUID rid : ids) {
            record Handled(UUID reporter) {}
            Handled handled = db.sql("""
                    UPDATE player_reports SET status = ?, handled_by = ?, handled_at = now(), handle_note = ?,
                           resolution_sanction_id = ?, updated_at = now()
                     WHERE id = ? AND status = 'OPEN'
                    RETURNING reporter_player_id
                    """).params(status, admin, reason, sanctionId, rid)
                    .query((x, i) -> new Handled(x.getObject("reporter_player_id", UUID.class))).optional().orElse(null);
            if (handled == null) {
                continue;
            }
            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("action", action);
            payload.put("targetPlayerId", cur.target().toString());
            if (sanctionId != null) {
                payload.put("sanctionId", sanctionId.toString());
            }
            audit.record(new AdminAuditLog.Entry(admin, status.equals("RESOLVED") ? "REPORT_RESOLVE" : "REPORT_DISMISS",
                    "PLAYER_REPORT", rid.toString(), reason, payload, null, ip));
            // 누가 무슨 제재를 받았는지는 말하지 않는다 (admin-console §4)
            if (handled.reporter() != null) mail.send(handled.reporter(), MailService.Kind.ADMIN_NOTICE, "🚨 신고가 처리됐어요",
                    status.equals("RESOLVED") ? "신고하신 내용을 확인하고 조치했어요. 알려 주셔서 고마워요."
                            : "신고하신 내용을 확인했어요. 알려 주셔서 고마워요.",
                    Map.of("type", "REPORT_HANDLED", "reportId", rid.toString()), "report-handled:" + rid);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("changed", true);
        out.put("status", status);
        out.put("handled", ids.size());
        out.put("sanctionId", sanctionId);
        out.put("report", detail(id));
        return out;
    }

    private static String iso(Timestamp t) {
        return t == null ? null : t.toInstant().toString();
    }
}
