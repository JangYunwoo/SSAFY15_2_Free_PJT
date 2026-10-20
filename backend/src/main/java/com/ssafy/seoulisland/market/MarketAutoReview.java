package com.ssafy.seoulisland.market;

import java.time.Instant;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * 로컬 개발용 자동 검수. 관리자 화면이 없어서 게임에서 올린 작품이 검수 대기에 멈추지 않게 한다.
 *
 * <p>{@code app.market.auto-approve-after-ms} 가 0 이상일 때만 동작한다 (local 프로필 기본 4초, 그 밖에는 끔).
 * 사람 검수가 아니므로 {@code design_moderations} 감사 기록은 남기지 않는다.
 */
@Component
public class MarketAutoReview {
    private final JdbcClient db;
    private final long afterMs;
    public MarketAutoReview(JdbcClient db,@Value("${app.market.auto-approve-after-ms:-1}") long afterMs) { this.db=db; this.afterMs=afterMs; }

    @Scheduled(fixedDelayString="${app.market.auto-review-interval-ms:2000}")
    public void run() { if(afterMs>=0) approve(Instant.now().minusMillis(afterMs)); }

    @Transactional
    public int approve(Instant submittedBefore) {
        return db.sql("UPDATE design_versions SET moderation_status='APPROVED' WHERE moderation_status='PENDING_REVIEW' AND created_at<=?")
            .param(java.sql.Timestamp.from(submittedBefore)).update();
    }
}
