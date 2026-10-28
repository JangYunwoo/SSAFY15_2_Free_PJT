package com.ssafy.seoulisland.admin;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * 관리자 확인 한 곳. 요청마다 DB 의 {@code accounts.role} · {@code status} 를 본다.
 *
 * <p>세션에 권한을 담지 않으므로 DB 에서 역할을 내리면 다음 요청부터 바로 막힌다.
 * 예전에는 컨트롤러 · 서비스마다 같은 SQL 을 복사해 두었다.
 *
 * <p>GitLab 로그인이 켜져 있으면({@link GitLabProperties#enabled()}) 역할만으로는 부족하다:
 * 허용 목록에 있는 GitLab 아이디로 로그인한 계정이어야 한다. 게임 계정에 ADMIN 을 줘도 관리자 화면에 못 들어온다.
 * 허용 목록에서 빼면 다음 요청부터 막힌다.
 */
@Component
public class AdminGuard {

    private static final String ACTIVE_ADMIN_SQL =
            "SELECT EXISTS(SELECT 1 FROM accounts WHERE id = ? AND role = 'ADMIN' AND status = 'ACTIVE')";
    private static final String ACTIVE_ADMIN_PLAYER_SQL = """
            SELECT EXISTS(SELECT 1 FROM players p JOIN accounts a ON a.id = p.account_id
                           WHERE p.id = ? AND a.role = 'ADMIN' AND a.status = 'ACTIVE')
            """;
    private static final String GITLAB_ADMIN_SQL = """
            SELECT EXISTS(SELECT 1 FROM accounts a JOIN auth_identities ai ON ai.account_id = a.id
                           WHERE a.id = ? AND a.role = 'ADMIN' AND a.status = 'ACTIVE'
                             AND ai.provider = 'GITLAB' AND ai.provider_subject = ANY (?::text[]))
            """;

    private final JdbcClient db;
    private final GitLabProperties gitlab;

    public AdminGuard(JdbcClient db, GitLabProperties gitlab) {
        this.db = db;
        this.gitlab = gitlab;
    }

    public boolean isActiveAdmin(UUID accountId) {
        if (accountId == null) {
            return false;
        }
        Boolean ok = gitlab.enabled()
                ? db.sql(GITLAB_ADMIN_SQL).params(accountId, allowedArray()).query(Boolean.class).single()
                : db.sql(ACTIVE_ADMIN_SQL).param(accountId).query(Boolean.class).single();
        return Boolean.TRUE.equals(ok);
    }

    /** Game-side privilege check. Reads current DB role on every request so revocation is immediate. */
    public boolean isActiveAdminPlayer(UUID playerId) {
        if (playerId == null) return false;
        return Boolean.TRUE.equals(db.sql(ACTIVE_ADMIN_PLAYER_SQL).param(playerId).query(Boolean.class).single());
    }

    /** 관리자 플레이어 id 전부 (점검 중에도 들어올 수 있는 사람) */
    public Set<UUID> adminPlayerIds() {
        List<UUID> ids = gitlab.enabled()
                ? db.sql("""
                        SELECT p.id FROM players p JOIN accounts a ON a.id = p.account_id
                          JOIN auth_identities ai ON ai.account_id = a.id
                         WHERE a.role = 'ADMIN' AND a.status = 'ACTIVE' AND ai.provider = 'GITLAB'
                           AND ai.provider_subject = ANY (?::text[])
                        """).param(allowedArray()).query(UUID.class).list()
                : db.sql("""
                        SELECT p.id FROM players p JOIN accounts a ON a.id = p.account_id
                         WHERE a.role = 'ADMIN' AND a.status = 'ACTIVE'
                        """).query(UUID.class).list();
        return ids.stream().collect(Collectors.toUnmodifiableSet());
    }

    /** 관리자가 아니면 403 {@code NOT_OWNER}. */
    public void require(UUID accountId) {
        require(accountId, "관리자 권한이 필요합니다.");
    }

    public void require(UUID accountId, String message) {
        if (!isActiveAdmin(accountId)) {
            throw ApiV1Exception.of(ErrorCode.NOT_OWNER, message);
        }
    }

    private String allowedArray() {
        // GitLab 아이디는 영문 · 숫자 · . _ - 만 쓰므로 Postgres 배열 글자로 그대로 둔다
        return "{" + String.join(",", gitlab.allowedUsers()) + "}";
    }
}
