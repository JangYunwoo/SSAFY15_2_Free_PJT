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
    private final MarketService market;
    private final long afterMs;
    public MarketAutoReview(JdbcClient db,MarketService market,@Value("${app.market.auto-approve-after-ms:-1}") long afterMs) { this.db=db; this.market=market; this.afterMs=afterMs; }

    @Scheduled(fixedDelayString="${app.market.auto-review-interval-ms:2000}")
    public void run() { if(afterMs>=0) approve(Instant.now().minusMillis(afterMs)); }

    @Transactional
    public int approve(Instant submittedBefore) {
        var done=db.sql("""
            UPDATE design_versions v SET moderation_status='APPROVED' FROM designs d
            WHERE d.id=v.design_id AND v.moderation_status='PENDING_REVIEW' AND v.created_at<=?
            RETURNING v.id,d.creator_player_id,d.title
            """).param(java.sql.Timestamp.from(submittedBefore))
            .query((rs,i)->new Object[] {rs.getObject(1,java.util.UUID.class),rs.getObject(2,java.util.UUID.class),rs.getString(3)}).list();
        for(var r:done) market.reviewed((java.util.UUID)r[1],(String)r[2],"APPROVED",null,(java.util.UUID)r[0],null); // 📱 만든 사람 메일함
        return done.size();
    }
}
