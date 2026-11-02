package com.ssafy.seoulisland.admin.feedback;

import com.ssafy.seoulisland.admin.AdminAuditLog;
import com.ssafy.seoulisland.admin.AdminReason;
import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.mail.MailService;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.storage.ObjectStorage;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;

/**
 * 관리자 QA 보드 · 체크리스트 (docs/designs/admin-console.md §2, server-scale-and-admin.md F-1).
 *
 * <p>상태 규칙
 * <ul>
 *   <li>NEW 로는 되돌릴 수 없다 (한 번 본 티켓은 TRIAGED 부터). 그 밖의 칸끼리는 자유롭게 옮긴다 (끌어 옮기기)</li>
 *   <li>DUPLICATE 는 원본(duplicateOf)이 있어야 하고, 원본은 자기 자신 · 다른 중복이면 안 된다. DUPLICATE 에서 나가면 원본 연결을 푼다</li>
 *   <li>RESOLVED 가 되면 신고한 유저에게 폰 메일 (TICKET_REPLY, 티켓마다 한 번)</li>
 *   <li>공개 답장은 폰 메일로 간다. 내부 메모는 관리자만 본다</li>
 *   <li>받아들인 버그 · 제안은 GitLab 이슈로 미러되고({@link QaGitLabSync}), 이슈가 닫히면 {@link #resolveFromIssue}</li>
 *   <li>[👍 좋은 신고](good) 는 받아들인 상태({@link QaRewards#ACCEPTED})에서만 켤 수 있다. 바꾼 뒤 {@link QaRewards#settle} 로 베타 테스터 보상</li>
 * </ul>
 * 바꾸는 일은 모두 감사 로그 한 줄 (사유를 비우면 "QA 보드").
 */
@Service
public class TicketAdminService {

    private static final Logger log = LoggerFactory.getLogger(TicketAdminService.class);

    static final Set<String> STATUSES = Set.of("NEW", "TRIAGED", "IN_PROGRESS", "RESOLVED", "WONTFIX", "DUPLICATE");
    static final Set<String> PRIORITIES = Set.of("P0", "P1", "P2", "P3");
    static final int NOTE_MAX = 1000;
    private static final Pattern RELEASE = Pattern.compile("^[\\w.:-]{1,40}$");
    private static final Pattern ITEM = Pattern.compile("^[\\w.-]{1,80}$");
    private static final Set<String> QA_STATUSES = Set.of("PASS", "FAIL", "SKIP");

    private final JdbcClient db;
    private final JsonMapper json;
    private final ObjectStorage storage;
    private final MailService mail;
    private final AdminAuditLog audit;
    private final AdminGuard admins;
    private final QaRewards rewards;
    private final QaGitLabProperties gitlab;

    public TicketAdminService(JdbcClient db, JsonMapper json, ObjectStorage storage, MailService mail, AdminAuditLog audit,
                              AdminGuard admins, QaRewards rewards, QaGitLabProperties gitlab) {
        this.db = db;
        this.json = json;
        this.storage = storage;
        this.mail = mail;
        this.audit = audit;
        this.admins = admins;
        this.rewards = rewards;
        this.gitlab = gitlab;
    }

    public record Filter(String status, String category, String priority, String assignee, UUID me) {}

    private static final String SELECT = """
            SELECT t.id, t.player_id, t.category, t.title, t.body, t.status, t.priority, t.assignee_player_id,
                   t.duplicate_of, t.screenshot_id, t.created_at, t.updated_at, t.context::text AS context,
                   t.good, t.reward_base_coins, t.reward_bonus_coins, t.gitlab_issue_iid, t.gitlab_error,
                   p.nickname AS reporter, p.beta_tester AS reporter_beta_tester, a.nickname AS assignee,
                   (SELECT count(*) FROM ticket_notes n WHERE n.ticket_id = t.id) AS notes
              FROM feedback_tickets t
              JOIN players p ON p.id = t.player_id
              LEFT JOIN players a ON a.id = t.assignee_player_id
            """;

    @Transactional(readOnly = true)
    public Map<String, Object> list(Filter f) {
        StringBuilder sql = new StringBuilder(SELECT).append(" WHERE 1=1");
        List<Object> args = new ArrayList<>();
        if (notBlank(f.status())) {
            sql.append(" AND t.status = ?");
            args.add(f.status());
        }
        if (notBlank(f.category())) {
            sql.append(" AND t.category = ?");
            args.add(f.category());
        }
        if (notBlank(f.priority())) {
            if ("none".equals(f.priority())) {
                sql.append(" AND t.priority IS NULL");
            } else {
                sql.append(" AND t.priority = ?");
                args.add(f.priority());
            }
        }
        if (notBlank(f.assignee())) {
            if ("none".equals(f.assignee())) {
                sql.append(" AND t.assignee_player_id IS NULL");
            } else {
                sql.append(" AND t.assignee_player_id = ?");
                args.add("me".equals(f.assignee()) ? f.me() : uuid(f.assignee()));
            }
        }
        sql.append(" ORDER BY CASE t.priority WHEN 'P0' THEN 0 WHEN 'P1' THEN 1 WHEN 'P2' THEN 2 WHEN 'P3' THEN 3 ELSE 4 END, t.created_at DESC LIMIT 500");
        List<Map<String, Object>> rows = db.sql(sql.toString()).params(args).query((rs, i) -> row(rs, false)).list();
        Map<String, Long> counts = new LinkedHashMap<>();
        for (String s : List.of("NEW", "TRIAGED", "IN_PROGRESS", "RESOLVED", "WONTFIX", "DUPLICATE")) {
            counts.put(s, 0L);
        }
        db.sql("SELECT status, count(*) FROM feedback_tickets GROUP BY status")
                .query((rs, i) -> counts.put(rs.getString(1), rs.getLong(2))).list();
        Map<String, Object> r = new LinkedHashMap<>();
        r.put("tickets", rows);
        r.put("counts", counts);
        return r;
    }

    @Transactional(readOnly = true)
    public Map<String, Object> detail(UUID id) {
        Map<String, Object> t = find(id).orElseThrow(TicketAdminService::notFound);
        UUID shot = (UUID) t.remove("screenshotId");
        if (shot != null) {
            String key = db.sql("SELECT storage_key FROM feedback_screenshots WHERE id = ?").param(shot).query(String.class).single();
            try {
                t.put("screenshotUrl", storage.presignDownload(key, Duration.ofMinutes(5)).toString());
            } catch (RuntimeException e) {
                t.put("screenshotUrl", null); // 스토리지가 잠깐 안 돼도 나머지는 보여 준다
            }
        }
        t.put("notes", db.sql("""
                SELECT n.id, n.public, n.body, n.created_at, p.nickname FROM ticket_notes n JOIN players p ON p.id = n.author_player_id
                 WHERE n.ticket_id = ? ORDER BY n.created_at
                """).param(id).query((rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", rs.getObject("id", UUID.class));
                    m.put("public", rs.getBoolean("public"));
                    m.put("body", rs.getString("body"));
                    m.put("author", rs.getString("nickname"));
                    m.put("createdAt", rs.getTimestamp("created_at").toInstant());
                    return m;
                }).list());
        t.put("duplicates", db.sql("SELECT id, title FROM feedback_tickets WHERE duplicate_of = ? ORDER BY created_at")
                .param(id).query((rs, i) -> Map.of("id", rs.getObject(1, UUID.class), "title", rs.getString(2))).list());
        t.put("reporterTickets", db.sql("SELECT count(*) FROM feedback_tickets WHERE player_id = ?")
                .param(t.get("playerId")).query(Long.class).single());
        return t;
    }

    /** status · priority · assignee · duplicateOf · good 중 보낸 것만 바꾼다. priority · assignee 는 "" 이면 비움 */
    public record Patch(String status, String priority, String assignee, UUID duplicateOf, Boolean good, String reason) {

        public Patch(String status, String priority, String assignee, UUID duplicateOf, String reason) {
            this(status, priority, assignee, duplicateOf, null, reason);
        }
    }

    @Transactional
    public Map<String, Object> update(UUID admin, UUID id, Patch in, String ip) {
        if (in == null) {
            throw new ApiProblem(400, "INVALID_REQUEST", "바꿀 값을 넣어 주세요.");
        }
        String reason = reason(in.reason());
        Current cur = lock(id);
        String status = in.status() == null ? cur.status() : in.status().strip().toUpperCase();
        if (in.duplicateOf() != null && in.status() == null) {
            status = "DUPLICATE";
        }
        if (!STATUSES.contains(status)) {
            throw new ApiProblem(400, "INVALID_REQUEST", "상태 값이 올바르지 않아요.");
        }
        if ("NEW".equals(status) && !"NEW".equals(cur.status())) {
            throw new ApiProblem(409, "INVALID_TRANSITION", "한 번 본 티켓은 NEW 로 되돌릴 수 없어요. TRIAGED 로 옮겨 주세요.");
        }
        UUID duplicateOf = null;
        if ("DUPLICATE".equals(status)) {
            duplicateOf = in.duplicateOf() != null ? in.duplicateOf() : cur.duplicateOf();
            if (duplicateOf == null) {
                throw new ApiProblem(400, "DUPLICATE_TARGET_REQUIRED", "어느 티켓의 중복인지 골라 주세요.");
            }
            if (duplicateOf.equals(id)) {
                throw new ApiProblem(409, "INVALID_TRANSITION", "자기 자신의 중복으로 묶을 수 없어요.");
            }
            String target = db.sql("SELECT status FROM feedback_tickets WHERE id = ?").param(duplicateOf).query(String.class)
                    .optional().orElseThrow(() -> new ApiProblem(404, "NOT_FOUND", "원본 티켓을 찾을 수 없어요."));
            if ("DUPLICATE".equals(target)) {
                throw new ApiProblem(409, "INVALID_TRANSITION", "원본도 중복이에요. 맨 처음 티켓으로 묶어 주세요.");
            }
        }
        String priority = cur.priority();
        if (in.priority() != null) {
            priority = in.priority().isBlank() ? null : in.priority().strip().toUpperCase();
            if (priority != null && !PRIORITIES.contains(priority)) {
                throw new ApiProblem(400, "INVALID_REQUEST", "우선순위는 P0~P3 이에요.");
            }
        }
        UUID assignee = cur.assignee();
        if (in.assignee() != null) {
            assignee = in.assignee().isBlank() ? null : uuid(in.assignee());
            if (assignee != null && !admins.adminPlayerIds().contains(assignee)) {
                throw new ApiProblem(400, "INVALID_REQUEST", "담당은 관리자만 맡을 수 있어요.");
            }
        }
        boolean good = in.good() == null ? cur.good() : in.good();
        if (good && !QaRewards.ACCEPTED.contains(status)) {
            throw new ApiProblem(409, "INVALID_TRANSITION", "좋은 신고는 받아들인 티켓(TRIAGED · IN_PROGRESS · RESOLVED)만 표시할 수 있어요.");
        }
        db.sql("""
                UPDATE feedback_tickets SET status = ?, priority = ?, assignee_player_id = ?, duplicate_of = ?, good = ?, updated_at = now()
                 WHERE id = ?
                """).params(status, priority, assignee, duplicateOf, good, id).update();
        if (duplicateOf != null) {
            // 이 티켓에 묶여 있던 중복들도 새 원본으로 옮긴다 (중복의 중복을 만들지 않음)
            db.sql("UPDATE feedback_tickets SET duplicate_of = ?, updated_at = now() WHERE duplicate_of = ?")
                    .params(duplicateOf, id).update();
        }
        if ("RESOLVED".equals(status) && !"RESOLVED".equals(cur.status())) {
            resolvedMail(cur.player(), cur.title(), id);
        }
        Map<String, Integer> paid = rewards.settle(id);
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("before", change(cur.status(), cur.priority(), cur.assignee(), cur.duplicateOf(), cur.good()));
        payload.put("after", change(status, priority, assignee, duplicateOf, good));
        if (!paid.isEmpty()) {
            payload.put("qaReward", paid);
        }
        audit.record(new AdminAuditLog.Entry(admin, "TICKET_UPDATE", "TICKET", id.toString(), reason, payload, null, ip));
        return detail(id);
    }

    /**
     * GitLab 이슈가 닫혔다 (수정 MR 의 Closes #n 등). 열린 티켓을 RESOLVED 로 — 해결 메일 한 번.
     * 관리자가 한 일이 아니라 감사 로그 대신 서버 로그에 남는다. 이슈는 이미 닫혀 있으니 gitlab_closed 도 맞춘다.
     */
    @Transactional
    public void resolveFromIssue(UUID id, int iid) {
        Current cur = lock(id);
        db.sql("UPDATE feedback_tickets SET status = 'RESOLVED', gitlab_closed = true, updated_at = now() WHERE id = ?").param(id).update();
        resolvedMail(cur.player(), cur.title(), id);
        log.info("qa.ticket.resolved_from_gitlab ticket={} iid={}", id, iid);
    }

    private void resolvedMail(UUID player, String title, UUID id) {
        mail.send(player, MailService.Kind.TICKET_REPLY, "🐞 보내 주신 문의가 해결됐어요",
                "「" + title + "」 — 알려 주셔서 고마워요! 폰 [버그 · 의견] 에서 볼 수 있어요.",
                Map.of("type", "TICKET_RESOLVED", "ticketId", id), "ticket-resolved:" + id);
    }

    /** reason: 비우면 기본 문구 (기본안 D4) */
    public record Note(Boolean isPublic, String body, String reason) {

        public Note(Boolean isPublic, String body) {
            this(isPublic, body, null);
        }
    }

    @Transactional
    public Map<String, Object> note(UUID admin, UUID id, Note in, String ip) {
        String body = in == null || in.body() == null ? "" : in.body().strip();
        if (body.isEmpty() || body.length() > NOTE_MAX) {
            throw new ApiProblem(400, "INVALID_REQUEST", "내용은 1~" + NOTE_MAX + "자로 써 주세요.");
        }
        boolean pub = in.isPublic() != null && in.isPublic();
        String reason = AdminReason.optional(in.reason(), pub ? "문의 공개 답장" : "QA 보드 메모");
        Current cur = lock(id);
        UUID noteId = UUID.randomUUID();
        db.sql("INSERT INTO ticket_notes (id, ticket_id, author_player_id, public, body) VALUES (?, ?, ?, ?, ?)")
                .params(noteId, id, admin, pub, body).update();
        db.sql("UPDATE feedback_tickets SET updated_at = now() WHERE id = ?").param(id).update();
        if (pub) {
            mail.send(cur.player(), MailService.Kind.TICKET_REPLY, "💬 문의에 답장이 왔어요",
                    "「" + cur.title() + "」\n" + body, Map.of("type", "TICKET_REPLY", "ticketId", id, "noteId", noteId),
                    "ticket-note:" + noteId);
            audit.record(new AdminAuditLog.Entry(admin, "TICKET_REPLY", "TICKET", id.toString(), reason,
                    Map.of("noteId", noteId.toString(), "length", body.length()), null, ip));
        } else {
            // 내부 메모도 남긴다 (9번 2-b). 본문은 넣지 않고 길이만
            audit.record(new AdminAuditLog.Entry(admin, "TICKET_NOTE", "TICKET", id.toString(), reason,
                    Map.of("noteId", noteId.toString(), "length", body.length()), null, ip));
        }
        return detail(id);
    }

    /** 담당으로 고를 수 있는 관리자 */
    @Transactional(readOnly = true)
    public List<Map<String, Object>> assignees() {
        Set<UUID> ids = admins.adminPlayerIds();
        if (ids.isEmpty()) {
            return List.of();
        }
        return db.sql("SELECT id, nickname FROM players WHERE id = ANY (?) ORDER BY nickname")
                .param(ids.toArray(UUID[]::new))
                .query((rs, i) -> Map.<String, Object>of("id", rs.getObject(1, UUID.class), "nickname", rs.getString(2))).list();
    }

    // ---------- QA 체크리스트 ----------

    @Transactional(readOnly = true)
    public Map<String, Object> checklist(String release) {
        Map<String, Object> r = new LinkedHashMap<>();
        r.put("releases", db.sql("""
                SELECT release_tag FROM qa_checklist_results GROUP BY release_tag ORDER BY max(updated_at) DESC LIMIT 20
                """).query(String.class).list());
        if (notBlank(release)) {
            r.put("results", db.sql("""
                    SELECT q.item_id, q.status, q.memo, q.ticket_id, q.updated_at, p.nickname, t.status AS ticket_status
                      FROM qa_checklist_results q JOIN players p ON p.id = q.updated_by
                      LEFT JOIN feedback_tickets t ON t.id = q.ticket_id
                     WHERE q.release_tag = ?
                    """).param(release(release)).query((rs, i) -> {
                        Map<String, Object> m = new LinkedHashMap<>();
                        m.put("itemId", rs.getString("item_id"));
                        m.put("status", rs.getString("status"));
                        m.put("memo", rs.getString("memo"));
                        m.put("ticketId", rs.getObject("ticket_id", UUID.class));
                        m.put("ticketStatus", rs.getString("ticket_status"));
                        m.put("by", rs.getString("nickname"));
                        m.put("updatedAt", rs.getTimestamp("updated_at").toInstant());
                        return m;
                    }).list());
        }
        return r;
    }

    /** reason: 비우면 기본 문구 (기본안 D4) */
    public record Mark(String status, String memo, String reason) {

        public Mark(String status, String memo) {
            this(status, memo, null);
        }
    }

    @Transactional
    public Map<String, Object> mark(UUID admin, String release, String item, Mark in) {
        String rel = release(release);
        String it = item(item);
        String status = in == null || in.status() == null ? "" : in.status().strip().toUpperCase();
        if (!QA_STATUSES.contains(status)) {
            throw new ApiProblem(400, "INVALID_REQUEST", "결과는 PASS · FAIL · SKIP 이에요.");
        }
        String memo = memo(in.memo());
        String reason = AdminReason.optional(in.reason(), "QA 체크리스트");
        Map<String, Object> before = db.sql("SELECT status, memo FROM qa_checklist_results WHERE release_tag = ? AND item_id = ? FOR UPDATE")
                .params(rel, it).query((rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("status", rs.getString(1));
                    m.put("memo", rs.getString(2));
                    return m;
                }).optional().orElse(null);
        db.sql("""
                INSERT INTO qa_checklist_results (release_tag, item_id, status, memo, updated_by) VALUES (?, ?, ?, ?, ?)
                ON CONFLICT (release_tag, item_id) DO UPDATE SET status = EXCLUDED.status, memo = EXCLUDED.memo,
                    updated_by = EXCLUDED.updated_by, updated_at = now()
                """).params(rel, it, status, memo, admin).update();
        Map<String, Object> after = new LinkedHashMap<>();
        after.put("status", status);
        after.put("memo", memo);
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("release", rel);
        payload.put("item", it);
        payload.put("before", before == null ? Map.of() : before);
        payload.put("after", after);
        audit.record(admin, "QA_CHECK_SET", "QA_CHECKLIST", rel + ":" + it, reason, payload);
        return Map.of("releaseTag", rel, "itemId", it, "status", status);
    }

    /** reason: 비우면 기본 문구 (기본안 D4) */
    public record FailTicket(String title, String body, String memo, String priority, String reason) {

        public FailTicket(String title, String body, String memo, String priority) {
            this(title, body, memo, priority, null);
        }
    }

    /** 실패한 항목을 버튼 하나로 티켓으로. 이미 티켓이 있으면 그 티켓을 돌려준다 (created=false) */
    @Transactional
    public Map<String, Object> failToTicket(UUID admin, String release, String item, FailTicket in, String ip) {
        String rel = release(release);
        String it = item(item);
        String title = in == null || in.title() == null ? "" : in.title().strip();
        if (title.isEmpty()) {
            title = "[QA " + rel + "] " + it;
        }
        if (title.length() > FeedbackService.TITLE_MAX) {
            title = title.substring(0, FeedbackService.TITLE_MAX);
        }
        String priority = in == null || in.priority() == null || in.priority().isBlank() ? null : in.priority().strip().toUpperCase();
        if (priority != null && !PRIORITIES.contains(priority)) {
            throw new ApiProblem(400, "INVALID_REQUEST", "우선순위는 P0~P3 이에요.");
        }
        String newMemo = memo(in == null ? null : in.memo());
        String reason = AdminReason.optional(in == null ? null : in.reason(), "QA 체크리스트 실패");
        // 같은 항목을 두 번 눌러도 티켓은 하나
        db.sql("""
                INSERT INTO qa_checklist_results (release_tag, item_id, status, memo, updated_by) VALUES (?, ?, 'FAIL', ?, ?)
                ON CONFLICT (release_tag, item_id) DO NOTHING
                """).params(rel, it, newMemo, admin).update();
        record Existing(UUID ticket, String memo) {}
        Existing ex = db.sql("SELECT ticket_id, memo FROM qa_checklist_results WHERE release_tag = ? AND item_id = ? FOR UPDATE")
                .params(rel, it).query((rs, i) -> new Existing(rs.getObject(1, UUID.class), rs.getString(2))).single();
        if (ex.ticket() != null) {
            AdminAuditLog.noChange();
            return Map.of("ticketId", ex.ticket(), "created", false);
        }
        String memo = newMemo != null ? newMemo : ex.memo();
        String body = in == null || in.body() == null || in.body().isBlank()
                ? "QA 체크리스트 " + rel + " 의 " + it + " 항목이 실패했어요." + (memo == null ? "" : "\n\n" + memo)
                : in.body().strip();
        if (body.length() > FeedbackService.BODY_MAX) {
            body = body.substring(0, FeedbackService.BODY_MAX);
        }
        UUID id = UUID.randomUUID();
        Map<String, Object> context = new LinkedHashMap<>();
        context.put("source", "QA_CHECKLIST");
        context.put("build", rel);
        context.put("item", it);
        db.sql("""
                INSERT INTO feedback_tickets (id, player_id, category, title, body, context, status, priority, assignee_player_id)
                VALUES (?, ?, 'BUG', ?, ?, ?::jsonb, 'TRIAGED', ?, ?)
                """).params(id, admin, title, body, json.writeValueAsString(context), priority, admin).update();
        db.sql("""
                UPDATE qa_checklist_results SET status = 'FAIL', ticket_id = ?, memo = COALESCE(?, memo), updated_by = ?, updated_at = now()
                 WHERE release_tag = ? AND item_id = ?
                """).params(id, memo, admin, rel, it).update();
        audit.record(new AdminAuditLog.Entry(admin, "QA_FAIL_TICKET", "TICKET", id.toString(), reason,
                Map.of("release", rel, "item", it), null, ip));
        return Map.of("ticketId", id, "created", true);
    }

    // ---------- 도움 ----------

    private record Current(UUID player, String title, String status, String priority, UUID assignee, UUID duplicateOf,
                           boolean good) {}

    private Current lock(UUID id) {
        return db.sql("""
                SELECT player_id, title, status, priority, assignee_player_id, duplicate_of, good FROM feedback_tickets WHERE id = ? FOR UPDATE
                """).param(id)
                .query((rs, i) -> new Current(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4),
                        rs.getObject(5, UUID.class), rs.getObject(6, UUID.class), rs.getBoolean(7)))
                .optional().orElseThrow(TicketAdminService::notFound);
    }

    private Optional<Map<String, Object>> find(UUID id) {
        return db.sql(SELECT + " WHERE t.id = ?").param(id).query((rs, i) -> row(rs, true)).optional();
    }

    private Map<String, Object> row(ResultSet rs, boolean full) throws SQLException {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", rs.getObject("id", UUID.class));
        m.put("playerId", rs.getObject("player_id", UUID.class));
        m.put("reporter", rs.getString("reporter"));
        m.put("reporterBetaTester", rs.getBoolean("reporter_beta_tester"));
        m.put("category", rs.getString("category"));
        m.put("title", rs.getString("title"));
        m.put("status", rs.getString("status"));
        m.put("priority", rs.getString("priority"));
        m.put("assigneeId", rs.getObject("assignee_player_id", UUID.class));
        m.put("assignee", rs.getString("assignee"));
        m.put("duplicateOf", rs.getObject("duplicate_of", UUID.class));
        m.put("hasScreenshot", rs.getObject("screenshot_id") != null);
        m.put("notes", rs.getLong("notes"));
        m.put("good", rs.getBoolean("good"));
        Integer iid = (Integer) rs.getObject("gitlab_issue_iid");
        if (iid != null) {
            Map<String, Object> issue = new LinkedHashMap<>();
            issue.put("iid", iid);
            issue.put("url", gitlab.issueUrl(iid));
            m.put("gitlabIssue", issue);
        } else {
            m.put("gitlabIssue", null);
        }
        m.put("gitlabError", rs.getString("gitlab_error"));
        m.put("rewardCoins", rewardCoins(rs));
        m.put("createdAt", rs.getTimestamp("created_at").toInstant());
        m.put("updatedAt", rs.getTimestamp("updated_at").toInstant());
        if (full) {
            m.put("body", rs.getString("body"));
            m.put("context", json.readTree(rs.getString("context")));
            m.put("screenshotId", rs.getObject("screenshot_id", UUID.class));
        }
        return m;
    }

    /** 이 티켓으로 준 QA 보상 합 (안 줬으면 null) */
    static Integer rewardCoins(ResultSet rs) throws SQLException {
        Integer base = (Integer) rs.getObject("reward_base_coins");
        Integer bonus = (Integer) rs.getObject("reward_bonus_coins");
        return base == null && bonus == null ? null : (base == null ? 0 : base) + (bonus == null ? 0 : bonus);
    }

    private static Map<String, Object> change(String status, String priority, UUID assignee, UUID duplicateOf, boolean good) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("status", status);
        m.put("priority", priority);
        m.put("assignee", assignee == null ? null : assignee.toString());
        m.put("duplicateOf", duplicateOf == null ? null : duplicateOf.toString());
        m.put("good", good);
        return m;
    }

    private static String reason(String reason) {
        return AdminReason.optional(reason, "QA 보드");
    }

    private static String memo(String memo) {
        if (memo == null || memo.isBlank()) {
            return null;
        }
        String m = memo.strip();
        if (m.length() > 500) {
            throw new ApiProblem(400, "INVALID_REQUEST", "메모는 500자까지예요.");
        }
        return m;
    }

    private static String release(String release) {
        if (release == null || !RELEASE.matcher(release).matches()) {
            throw new ApiProblem(400, "INVALID_REQUEST", "배포 버전은 영문 · 숫자 · . _ - : 40자까지예요.");
        }
        return release;
    }

    private static String item(String item) {
        if (item == null || !ITEM.matcher(item).matches()) {
            throw new ApiProblem(400, "INVALID_REQUEST", "항목 id 가 올바르지 않아요.");
        }
        return item;
    }

    private static UUID uuid(String s) {
        try {
            return UUID.fromString(s.strip());
        } catch (IllegalArgumentException e) {
            throw new ApiProblem(400, "INVALID_REQUEST", "id 가 올바르지 않아요.");
        }
    }

    private static boolean notBlank(String s) {
        return s != null && !s.isBlank();
    }

    private static ApiProblem notFound() {
        return new ApiProblem(404, "NOT_FOUND", "티켓을 찾을 수 없어요.");
    }
}
