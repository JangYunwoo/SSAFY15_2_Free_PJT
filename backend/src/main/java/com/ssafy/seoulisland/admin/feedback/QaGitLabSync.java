package com.ssafy.seoulisland.admin.feedback;

import com.ssafy.seoulisland.admin.feedback.QaGitLabClient.GitLabException;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * QA 티켓 ↔ GitLab 이슈 (docs/designs/qa-pipeline.md §2). 분류는 QA 보드가 정하고 GitLab 은 사본이다.
 *
 * <ul>
 *   <li>보내기: 받아들인(TRIAGED · IN_PROGRESS) 버그 · 제안이면 이슈를 만든다. 티켓이 해결 · 안 고침 · 중복이 되면 이슈를 닫고,
 *       다시 열리면 다시 연다. 티켓마다 {@value #MAX_ATTEMPTS}번 실패하면 멈춘다 (gitlab_error 에 이유)</li>
 *   <li>받기: 수정 MR 의 {@code Closes #n} 등으로 닫힌 이슈 → 티켓 RESOLVED (해결 메일 한 번)</li>
 * </ul>
 * 행은 FOR UPDATE SKIP LOCKED 로 잡아서 서버가 여러 대여도 한 대만 보낸다.
 */
@Component
public class QaGitLabSync {

    /** 예약 작업 관문: main 역할에서만 · advisory lock 으로 한 번만 (1번 작업 3단계). new 로 만든 테스트에서는 null */
    private com.ssafy.seoulisland.ops.role.MainJobGate mainJobGate;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void mainJobGate(com.ssafy.seoulisland.ops.role.MainJobGate gate) { this.mainJobGate = gate; }

    private static final Logger log = LoggerFactory.getLogger(QaGitLabSync.class);
    static final int MAX_ATTEMPTS = 5;
    private static final int BATCH = 20;

    private final JdbcClient db;
    private final JsonMapper json;
    private final TransactionTemplate tx;
    private final QaGitLabProperties props;
    private final QaGitLabClient gitlab;
    private final TicketAdminService tickets;
    private Instant pulledUntil = Instant.now().minus(Duration.ofDays(1));

    public QaGitLabSync(JdbcClient db, JsonMapper json, TransactionTemplate tx, QaGitLabProperties props, QaGitLabClient gitlab,
                        TicketAdminService tickets) {
        this.db = db;
        this.json = json;
        this.tx = tx;
        this.props = props;
        this.gitlab = gitlab;
        this.tickets = tickets;
    }

    @Scheduled(fixedDelayString = "${app.qa.gitlab.sync-interval-ms:60000}", initialDelayString = "${app.qa.gitlab.sync-interval-ms:60000}")
    public void run() {
        com.ssafy.seoulisland.ops.role.MainJobGate.run(mainJobGate, "qa-gitlab-sync", this::runNow);
    }

    void runNow() {
        if (!props.enabled()) {
            return;
        }
        try {
            push();
            pull();
        } catch (RuntimeException e) {
            log.warn("qa.gitlab.sync_failed {}", e.getMessage());
        }
    }

    /** 이슈가 있어야 하는데 없거나, 열림/닫힘이 다른 티켓을 GitLab 에 맞춘다. 처리한 수 */
    int push() {
        int n = 0;
        for (int i = 0; i < BATCH; i++) {
            Boolean ok = tx.execute(s -> pushOne());
            if (ok == null) {
                break; // 할 일 없음
            }
            n++;
            if (!ok) {
                break; // GitLab 이 안 되면 다음 주기에
            }
        }
        return n;
    }

    private record Row(UUID id, String title, String category, String status, String priority, String body, String context,
                       String reporter, Integer iid, boolean closed, int attempts) {}

    /** 한 티켓 처리. null = 할 일 없음, false = GitLab 실패 */
    private Boolean pushOne() {
        Optional<Row> row = db.sql("""
                SELECT t.id, t.title, t.category, t.status, t.priority, t.body, t.context::text, p.nickname,
                       t.gitlab_issue_iid, t.gitlab_closed, t.gitlab_attempts
                  FROM feedback_tickets t JOIN players p ON p.id = t.player_id
                 WHERE t.category IN ('BUG', 'IDEA') AND t.gitlab_attempts < ?
                   AND ((t.gitlab_issue_iid IS NULL AND t.status IN ('TRIAGED', 'IN_PROGRESS'))
                     OR (t.gitlab_issue_iid IS NOT NULL AND t.gitlab_closed <> (t.status IN ('RESOLVED', 'WONTFIX', 'DUPLICATE'))))
                 ORDER BY t.updated_at
                 LIMIT 1 FOR UPDATE OF t SKIP LOCKED
                """).param(MAX_ATTEMPTS)
                .query((rs, i) -> new Row(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4),
                        rs.getString(5), rs.getString(6), rs.getString(7), rs.getString(8), (Integer) rs.getObject(9),
                        rs.getBoolean(10), rs.getInt(11)))
                .optional();
        if (row.isEmpty()) {
            return null;
        }
        Row t = row.get();
        try {
            if (t.iid() == null) {
                String marker = QaMarkdown.marker(t.id());
                int iid = gitlab.findIssue(marker).orElseGet(() -> gitlab.createIssue(
                        "[QA] " + QaMarkdown.inert(t.title()),
                        QaMarkdown.issue(t.id(), t.category(), t.priority(), t.reporter(), t.body(), context(t.context())),
                        labels(t)));
                db.sql("UPDATE feedback_tickets SET gitlab_issue_iid = ?, gitlab_closed = false, gitlab_attempts = 0, gitlab_error = NULL WHERE id = ?")
                        .params(iid, t.id()).update();
                log.info("qa.gitlab.issue_created ticket={} iid={}", t.id(), iid);
            } else {
                boolean closed = !t.closed();
                gitlab.setClosed(t.iid(), closed);
                db.sql("UPDATE feedback_tickets SET gitlab_closed = ?, gitlab_attempts = 0, gitlab_error = NULL WHERE id = ?")
                        .params(closed, t.id()).update();
            }
        } catch (GitLabException e) {
            db.sql("UPDATE feedback_tickets SET gitlab_attempts = gitlab_attempts + 1, gitlab_error = ? WHERE id = ?")
                    .params(cut(e.getMessage()), t.id()).update();
            log.warn("qa.gitlab.push_failed ticket={} attempt={} {}", t.id(), t.attempts() + 1, e.getMessage());
            return false;
        }
        return true;
    }

    /** GitLab 에서 닫힌 이슈 → 아직 열린 티켓이면 RESOLVED. 옮긴 수 */
    int pull() {
        Instant from = pulledUntil.minus(Duration.ofMinutes(5)); // 시계 차이 여유. 두 번 봐도 결과는 같다
        Instant now = Instant.now();
        List<Integer> closed = gitlab.closedSince(from);
        int n = 0;
        for (Integer iid : closed) {
            Boolean moved = tx.execute(s -> {
                UUID id = db.sql("""
                        SELECT id FROM feedback_tickets WHERE gitlab_issue_iid = ? AND status IN ('TRIAGED', 'IN_PROGRESS') FOR UPDATE
                        """).param(iid).query(UUID.class).optional().orElse(null);
                if (id == null) {
                    return false;
                }
                tickets.resolveFromIssue(id, iid);
                return true;
            });
            if (Boolean.TRUE.equals(moved)) {
                n++;
            }
        }
        pulledUntil = now;
        return n;
    }

    private Map<String, Object> context(String text) {
        return text == null ? Map.of() : json.readValue(text, new TypeReference<Map<String, Object>>() {});
    }

    private static List<String> labels(Row t) {
        List<String> l = new ArrayList<>(List.of(QaGitLabClient.LABEL, "BUG".equals(t.category()) ? "bug" : "idea"));
        if (t.priority() != null) {
            l.add(t.priority());
        }
        return l;
    }

    private static String cut(String s) {
        return s == null ? null : s.length() > 300 ? s.substring(0, 300) : s;
    }
}
