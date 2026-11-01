package com.ssafy.seoulisland.admin.feedback;

import com.ssafy.seoulisland.admin.AdminAuditLog;
import com.ssafy.seoulisland.admin.AdminReason;
import com.ssafy.seoulisland.mvp.ApiProblem;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * QA 티켓을 자동 작업에 맡긴다 (scripts/qa-autofix.sh 가 가져가 고치고 MR 을 만든다).
 *
 * <p>관리자가 쓴 "작업 지시" 만 일꾼이 따른다. 신고 제목 · 본문은 테스터가 쓴 글이라 버그 설명으로만 넘긴다 (CLAUDE.md QA TODO).
 * 그래서 지시는 GitLab 이슈 댓글로 따로 남긴다: 첫 줄이 {@value #MARKER} 인 댓글이 지시다.
 * 이슈에는 {@value #LABEL} 라벨을 붙인다 — 이것이 일꾼의 할 일 목록(큐)이다.
 */
@Service
public class QaAutoFixService {

    static final String LABEL = "auto-fix";
    static final String MARKER = "<!-- seoulisland:autofix-instruction -->";
    /** 일꾼이 붙이는 진행 라벨. 다시 맡기면 떼서 처음부터 */
    static final List<String> PROGRESS_LABELS = List.of("auto-fix:working", "auto-fix:done", "auto-fix:failed", "auto-fix:review");
    static final int INSTRUCTION_MIN = 10;
    static final int INSTRUCTION_MAX = 3000;

    private final JdbcClient db;
    private final QaGitLabProperties props;
    private final QaGitLabClient gitlab;
    private final AdminAuditLog audit;
    private final TicketAdminService tickets;

    public QaAutoFixService(JdbcClient db, QaGitLabProperties props, QaGitLabClient gitlab, AdminAuditLog audit,
                            TicketAdminService tickets) {
        this.db = db;
        this.props = props;
        this.gitlab = gitlab;
        this.audit = audit;
        this.tickets = tickets;
    }

    /** reason: 감사 사유 (2~500자, 9번 2-b) */
    public record Request(String instruction, String reason) {

        public Request(String instruction) {
            this(instruction, null);
        }
    }

    /** 자동 작업 맡김 내부 메모 머리 (이 메모가 있으면 이미 맡긴 티켓) */
    static final String AUTOFIX_NOTE = "🤖 자동 작업 맡김 (#";

    @Transactional
    public Map<String, Object> assign(UUID admin, UUID id, Request in, String ip) {
        String reason = AdminReason.require(in == null ? null : in.reason());
        String instruction = in == null || in.instruction() == null ? "" : in.instruction().strip();
        if (instruction.length() < INSTRUCTION_MIN || instruction.length() > INSTRUCTION_MAX) {
            throw new ApiProblem(400, "INVALID_REQUEST", "작업 지시는 " + INSTRUCTION_MIN + "~" + INSTRUCTION_MAX + "자로 써 주세요.");
        }
        var row = db.sql("SELECT status, gitlab_issue_iid FROM feedback_tickets WHERE id = ? FOR UPDATE").param(id)
                .query((rs, i) -> new Object[] {rs.getString(1), rs.getObject(2, Integer.class)}).optional()
                .orElseThrow(() -> new ApiProblem(404, "NOT_FOUND", "티켓을 찾을 수 없어요."));
        String status = (String) row[0];
        Integer iid = (Integer) row[1];
        if (!"TRIAGED".equals(status) && !"IN_PROGRESS".equals(status)) {
            throw new ApiProblem(409, "TICKET_NOT_ACCEPTED", "받아들인(분류됨 · 진행 중) 티켓만 맡길 수 있어요.");
        }
        if (iid == null) {
            throw new ApiProblem(409, "NO_GITLAB_ISSUE", "GitLab 이슈가 아직 없어요. 받아들이고 1분쯤 뒤에 다시 해 주세요.");
        }
        // 같은 지시로 이미 맡겨 진행 중 (두 번 누름 · 다른 관리자가 먼저): 200 changed:false, GitLab · 감사 없음 (9번 2-c).
        // 지시를 바꿔 "다시 맡기기" 는 그대로 된다.
        String note = cut(AUTOFIX_NOTE + iid + ")\n" + instruction);
        boolean handed = "IN_PROGRESS".equals(status) && db.sql("""
                SELECT EXISTS(SELECT 1 FROM ticket_notes WHERE ticket_id = ? AND public = false AND body = ?)
                """).params(id, note).query(Boolean.class).single();
        if (handed) {
            AdminAuditLog.noChange();
            Map<String, Object> same = new java.util.LinkedHashMap<>(tickets.detail(id));
            same.put("changed", false);
            return same;
        }
        if (!props.enabled()) {
            throw new ApiProblem(409, "GITLAB_OFF", "GitLab 연동이 꺼져 있어요 (QA_GITLAB_PROJECT · QA_GITLAB_TOKEN).");
        }
        String author = db.sql("SELECT nickname FROM players WHERE id = ?").param(admin).query(String.class).optional().orElse("관리자");
        try {
            gitlab.addNote(iid, MARKER + "\n### 🤖 작업 지시 (" + author + ")\n\n" + instruction);
            gitlab.changeLabels(iid, List.of(LABEL), PROGRESS_LABELS);
        } catch (QaGitLabClient.GitLabException e) {
            throw new ApiProblem(502, "GITLAB_FAILED", "GitLab 에 못 보냈어요. 잠시 뒤 다시 해 주세요.");
        }
        db.sql("INSERT INTO ticket_notes (id, ticket_id, author_player_id, public, body) VALUES (?, ?, ?, false, ?)")
                .params(UUID.randomUUID(), id, admin, note).update();
        db.sql("UPDATE feedback_tickets SET status = 'IN_PROGRESS', updated_at = now() WHERE id = ?").param(id).update();
        audit.record(new AdminAuditLog.Entry(admin, "TICKET_AUTOFIX", "TICKET", id.toString(), reason,
                Map.of("issue", iid, "length", instruction.length(),
                        "before", Map.of("status", status), "after", Map.of("status", "IN_PROGRESS")), null, ip));
        Map<String, Object> done = new java.util.LinkedHashMap<>(tickets.detail(id));
        done.put("changed", true);
        return done;
    }

    private static String cut(String s) {
        return s.length() > TicketAdminService.NOTE_MAX ? s.substring(0, TicketAdminService.NOTE_MAX - 1) + "…" : s;
    }
}
