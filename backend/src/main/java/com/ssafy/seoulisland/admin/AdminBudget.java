package com.ssafy.seoulisland.admin;

import com.ssafy.seoulisland.mvp.QuestService;
import java.sql.Timestamp;
import java.time.Instant;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * 서버 전체 하루 관리자 발행 예산 {@code app.admin.daily-issue-budget} (admin-console.md §3, eng review E10).
 * 단건 조정 · 우편 첨부 · 보상 캠페인이 같은 예산 하나를 쓴다. 하루는 게임 하루(오전 5시 기준).
 *
 * <p>쓰는 쪽은 같은 트랜잭션에서 {@link #lock()} 으로 줄을 선 뒤 읽는다.
 */
@Component
public class AdminBudget {

    private final JdbcClient db;
    private final AdminProperties limits;

    public AdminBudget(JdbcClient db, AdminProperties limits) {
        this.db = db;
        this.limits = limits;
    }

    /** 관리자 여러 명이 동시에 예산을 보지 않게 (트랜잭션 끝까지) */
    public void lock() {
        db.sql("SELECT pg_advisory_xact_lock(hashtext('admin-coin-budget'))").query().listOfRows();
    }

    public long budget() {
        return limits.dailyIssueBudget();
    }

    /** 오늘 이미 관리자 지급(+)으로 만든 벨 + 실행 중 캠페인이 아직 안 준 몫(잡아 둔 예산) */
    public long usedToday() {
        Timestamp dayStart = Timestamp.from(QuestService.periodStart(Instant.now()));
        long issued = db.sql("""
                SELECT COALESCE(SUM(amount), 0) FROM coin_transactions
                 WHERE reason_type = 'ADMIN_ADJUSTMENT' AND amount > 0 AND created_at >= ?
                """).param(dayStart).query(Long.class).single();
        long reserved = db.sql("""
                SELECT COALESCE(SUM(c.amount), 0) FROM campaign_recipients r JOIN reward_campaigns c ON c.id = r.campaign_id
                 WHERE c.status = 'RUNNING' AND r.status = 'PENDING'
                """).query(Long.class).single();
        return issued + reserved;
    }
}
