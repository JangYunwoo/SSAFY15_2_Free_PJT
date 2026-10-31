package com.ssafy.seoulisland.admin.report;

import java.time.Duration;
import java.time.Instant;
import java.sql.Timestamp;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * 채팅 기록 보존 기간 (docs/chat-history.md "보존 · 개인정보"). 하루 한 번, main 노드에서 한 번만 ({@code MainJobGate}).
 *
 * <ul>
 *   <li>일반 채팅 기록({@code island_chat_history}): {@code retention-days}(기본 30일) 지나면 지운다.</li>
 *   <li>신고 증거({@code player_reports.evidence} 의 원문 · 앞뒤 문맥): 처리(조치 · 기각) 뒤 {@code report-retention-days}
 *       (기본 90일) 지나면 증거와 신고 설명을 비운다. 신고 줄 자체(누가 · 언제 · 처리 결과 · 제재 연결)는 감사용으로 남긴다.
 *       아직 열린 신고는 건드리지 않는다.</li>
 * </ul>
 * 원문은 로그에 남기지 않고 지운 수만 남긴다.
 */
@Component
public class ChatRetentionJob {

    private static final Logger log = LoggerFactory.getLogger(ChatRetentionJob.class);
    static final int BATCH = 5_000;

    /** 예약 작업 관문: main 역할에서만 · advisory lock 으로 한 번만. new 로 만든 테스트에서는 null */
    private com.ssafy.seoulisland.ops.role.MainJobGate mainJobGate;

    @Autowired(required = false)
    void mainJobGate(com.ssafy.seoulisland.ops.role.MainJobGate gate) { this.mainJobGate = gate; }

    private final JdbcClient db;
    private final Duration chatKeep;
    private final Duration reportKeep;

    public ChatRetentionJob(JdbcClient db, @Value("${app.chat.retention-days:30}") int chatDays,
            @Value("${app.chat.report-retention-days:90}") int reportDays) {
        if (chatDays < 1 || reportDays < 1) throw new IllegalArgumentException("chat retention days must be positive");
        this.db = db;
        this.chatKeep = Duration.ofDays(chatDays);
        this.reportKeep = Duration.ofDays(reportDays);
    }

    public record Purged(int chatLines, int reports) {}

    @Scheduled(cron = "${app.chat.retention-cron:0 40 4 * * *}", zone = "Asia/Seoul")
    public void run() {
        com.ssafy.seoulisland.ops.role.MainJobGate.run(mainJobGate, "chat-retention", () -> {
            try {
                Purged p = purge(Instant.now());
                log.info("event=chat_retention chatLines={} reports={}", p.chatLines(), p.reports());
            } catch (RuntimeException e) {
                log.warn("event=chat_retention_failed error={}", e.getClass().getSimpleName());
            }
        });
    }

    /** now 기준으로 보존 기간이 지난 것을 지운다. 지운 채팅 줄 수 · 비운 신고 수 */
    public Purged purge(Instant now) {
        Timestamp chatBefore = Timestamp.from(now.minus(chatKeep));
        int lines = 0;
        for (int n; (n = db.sql("""
                DELETE FROM island_chat_history
                 WHERE seq IN (SELECT seq FROM island_chat_history WHERE at < ? ORDER BY at LIMIT ?)
                """).params(chatBefore, BATCH).update()) > 0;) {
            lines += n;
            if (n < BATCH) break;
        }
        int reports = db.sql("""
                UPDATE player_reports
                   SET evidence = jsonb_build_object('purged', true, 'purgedAt', ?::text,
                                                     'channel', evidence -> 'channel', 'matchId', evidence -> 'matchId'),
                       description = '', updated_at = now()
                 WHERE status <> 'OPEN' AND handled_at IS NOT NULL AND handled_at < ?
                   AND evidence -> 'purged' IS NULL
                """).params(now.toString(), Timestamp.from(now.minus(reportKeep))).update();
        return new Purged(lines, reports);
    }
}
