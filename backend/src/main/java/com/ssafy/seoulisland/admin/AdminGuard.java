package com.ssafy.seoulisland.admin;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * 관리자 확인 한 곳. 요청마다 DB 의 {@code accounts.role} · {@code status} 를 본다.
 *
 * <p>세션에 권한을 담지 않으므로 DB 에서 역할을 내리면 다음 요청부터 바로 막힌다.
 * 예전에는 컨트롤러 · 서비스마다 같은 SQL 을 복사해 두었다.
 */
@Component
public class AdminGuard {

    private static final String ACTIVE_ADMIN_SQL =
            "SELECT EXISTS(SELECT 1 FROM accounts WHERE id = ? AND role = 'ADMIN' AND status = 'ACTIVE')";

    private final JdbcClient db;

    public AdminGuard(JdbcClient db) {
        this.db = db;
    }

    public boolean isActiveAdmin(UUID accountId) {
        return accountId != null
                && Boolean.TRUE.equals(db.sql(ACTIVE_ADMIN_SQL).param(accountId).query(Boolean.class).single());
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
}
