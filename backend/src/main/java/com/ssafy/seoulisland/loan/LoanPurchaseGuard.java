package com.ssafy.seoulisland.loan;

import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;

/** Call after locking the buyer's players row, inside the idempotent purchase action. */
public final class LoanPurchaseGuard {
    private LoanPurchaseGuard() {}

    public static void requireRepaid(JdbcClient db, UUID player) {
        boolean active = db.sql("SELECT EXISTS(SELECT 1 FROM players p JOIN accounts a ON a.id=p.account_id WHERE p.id=? AND a.status='ACTIVE')").param(player).query(Boolean.class).single();
        if (!active) throw ApiV1Exception.of(ErrorCode.AUTH_REQUIRED);
        boolean outstanding = db.sql("""
                SELECT EXISTS (SELECT 1 FROM loans
                WHERE player_id=? AND status='ACTIVE' AND (principal_left>0 OR interest_left>0))
                """).param(player).query(Boolean.class).single();
        if (outstanding) {
            throw ApiV1Exception.of(ErrorCode.OUTSTANDING_LOAN);
        }
    }
}
