package com.ssafy.seoulisland.admin.query;

import com.ssafy.seoulisland.admin.AdminAuditLog;
import com.ssafy.seoulisland.mvp.ApiProblem;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 읽기 전용 SQL 창 (server-scale-and-admin.md F-4). 쓰기는 이 창으로 절대 안 된다 — 세 겹으로 막는다:
 *
 * <ol>
 *   <li>DB 역할 {@code admin_readonly} 로 따로 접속: {@code admin_ro} 스키마의 개인정보 뺀 뷰에 SELECT 만 있다 (다른 표는 권한 없음)</li>
 *   <li>{@code SET TRANSACTION READ ONLY} · 끝나면 늘 롤백</li>
 *   <li>한 문장만 (세미콜론으로 이어 붙이기 금지)</li>
 * </ol>
 * 그 밖에: {@code statement_timeout 5s} · 결과 500줄 · 모든 쿼리를 실행 전에 감사 로그에 원문 그대로 ({@code SQL_CONSOLE}).
 * 쓸 수 있는 사람은 {@code app.admin.sql-console-admins} 의 GitLab 아이디뿐이고, 비어 있으면 꺼짐.
 */
@Service
public class SqlConsoleService {

    private static final Logger log = LoggerFactory.getLogger(SqlConsoleService.class);
    static final int MAX_SQL = 10_000;

    private final JdbcClient db;
    private final SqlConsoleProperties props;
    private final AdminAuditLog audit;
    private final TransactionTemplate tx;
    private final String defaultUrl;

    public SqlConsoleService(JdbcClient db, SqlConsoleProperties props, AdminAuditLog audit, PlatformTransactionManager txManager,
                             @Value("${spring.datasource.url:}") String defaultUrl) {
        this.db = db;
        this.props = props;
        this.audit = audit;
        this.tx = new TransactionTemplate(txManager);
        this.defaultUrl = defaultUrl;
    }

    /** 이 관리자가 SQL 창을 쓸 수 있나 (화면에 버튼을 보일지) */
    public Map<String, Object> status(UUID accountId) {
        String who = gitlabUser(accountId);
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("enabled", !props.sqlConsoleAdmins().isEmpty());
        m.put("configured", props.configured());
        m.put("allowed", !props.sqlConsoleAdmins().isEmpty() && props.allows(who));
        m.put("maxRows", AdminQueryService.MAX_ROWS);
        m.put("timeoutSeconds", 5);
        return m;
    }

    private String gitlabUser(UUID accountId) {
        return db.sql("SELECT provider_subject FROM auth_identities WHERE account_id = ? AND provider = 'GITLAB'")
                .param(accountId).query(String.class).optional().orElse(null);
    }

    public Map<String, Object> run(UUID accountId, UUID adminPlayerId, String sql, String ip) {
        if (props.sqlConsoleAdmins().isEmpty()) {
            throw new ApiProblem(403, "SQL_CONSOLE_DISABLED", "SQL 창이 꺼져 있어요 (app.admin.sql-console-admins 가 비어 있음).");
        }
        if (!props.allows(gitlabUser(accountId))) {
            throw new ApiProblem(403, "SQL_CONSOLE_DENIED", "SQL 창은 정해진 GitLab 관리자만 쓸 수 있어요.");
        }
        if (!props.configured()) {
            throw new ApiProblem(503, "SQL_CONSOLE_NOT_CONFIGURED", "읽기 전용 DB 계정 비밀번호(ADMIN_READONLY_DB_PASSWORD)가 아직 없어요.");
        }
        String text = normalize(sql);
        // 실행 전에 원문 그대로 남긴다 (실패 · 시간 초과여도 남음)
        tx.executeWithoutResult(s -> audit.record(new AdminAuditLog.Entry(adminPlayerId, "SQL_CONSOLE", "SQL", null,
                "읽기 전용 SQL 창", Map.of("sql", text), null, ip)));
        long started = System.nanoTime();
        try (Connection c = DriverManager.getConnection(url(), props.readonlyDbUsername(), props.readonlyDbPassword())) {
            c.setAutoCommit(false);
            c.setReadOnly(true);
            try (Statement st = c.createStatement()) {
                st.execute("SET TRANSACTION READ ONLY");
                st.execute("SET LOCAL statement_timeout = '5s'");
                st.execute("SET LOCAL search_path = admin_ro");
                st.setMaxRows(AdminQueryService.MAX_ROWS + 1);
                st.setQueryTimeout(10);
                boolean hasRows = st.execute(text);
                if (!hasRows) {
                    throw new ApiProblem(400, "SQL_NOT_QUERY", "SELECT · WITH 같은 조회만 할 수 있어요.");
                }
                Map<String, Object> out;
                try (ResultSet rs = st.getResultSet()) {
                    out = AdminQueryService.table(rs);
                }
                out.put("ms", (System.nanoTime() - started) / 1_000_000);
                log.info("event=sql_console admin={} rows={}", adminPlayerId, ((java.util.List<?>) out.get("rows")).size());
                return out;
            } finally {
                c.rollback();
            }
        } catch (SQLException e) {
            throw translate(e);
        }
    }

    private String url() {
        String u = props.readonlyDbUrl();
        return u == null || u.isBlank() ? defaultUrl : u.strip();
    }

    /** 앞뒤 공백 · 끝 세미콜론을 떼고 한 문장인지 본다 */
    static String normalize(String sql) {
        if (sql == null || sql.isBlank()) {
            throw new ApiProblem(400, "INVALID_REQUEST", "SQL 을 넣어 주세요.");
        }
        String s = sql.strip();
        while (s.endsWith(";")) {
            s = s.substring(0, s.length() - 1).stripTrailing();
        }
        if (s.length() > MAX_SQL) {
            throw new ApiProblem(400, "SQL_TOO_LONG", "SQL 은 " + MAX_SQL + "자까지예요.");
        }
        if (s.isEmpty() || s.contains(";")) {
            throw new ApiProblem(400, "SQL_ONE_STATEMENT", "한 번에 한 문장만 (세미콜론으로 이어 붙이지 마세요).");
        }
        return s;
    }

    static ApiProblem translate(SQLException e) {
        String state = e.getSQLState() == null ? "" : e.getSQLState();
        String msg = e.getMessage() == null ? "" : e.getMessage().lines().findFirst().orElse("");
        return switch (state) {
            case "57014" -> new ApiProblem(400, "SQL_TIMEOUT", "5초가 넘어 멈췄어요. 범위를 좁혀 주세요.");
            case "25006" -> new ApiProblem(400, "SQL_READ_ONLY", "읽기 전용이에요. 바꾸는 일은 관리자 버튼으로 하세요.");
            case "42501" -> new ApiProblem(400, "SQL_PERMISSION", "볼 수 없는 표예요 (admin_ro 의 뷰만, 쓰기는 안 됨): " + msg);
            case "28P01", "28000", "08001", "08004" -> new ApiProblem(503, "SQL_CONSOLE_NOT_CONFIGURED",
                    "읽기 전용 DB 계정으로 접속하지 못했어요. 역할 · 비밀번호를 확인해 주세요.");
            default -> new ApiProblem(400, "SQL_ERROR", msg.isEmpty() ? "SQL 오류 (" + state + ")" : msg);
        };
    }
}
