package com.ssafy.seoulisland.admin.report;

import static org.assertj.core.api.Assertions.assertThat;

import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.AdminFixtures.Who;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

/** 채팅 보존 기간: 일반 30일 · 처리된 신고 증거 90일 · 열린 신고는 그대로 · 증거 열람은 감사 (docs/chat-history.md) */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class ChatRetentionJobTest {

    @Value("${local.server.port}")
    int port;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    ChatRetentionJob job;

    private AdminFixtures fx() {
        return new AdminFixtures(new ApiClient(port), jdbc);
    }

    private UUID chatLine(Who who, Instant at) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO island_chat_history (message_id, player_id, public_id, name, place, text, at) VALUES (?, ?, 'm1', '주민', 'world', '보존 시험', ?)",
                id, who.playerId(), Timestamp.from(at));
        return id;
    }

    private UUID report(Who reporter, Who target, String status, Instant handledAt, Who admin) {
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO player_reports (id, reporter_player_id, target_player_id, type, description, status, evidence, handled_by, handled_at)
                VALUES (?, ?, ?, 'ABUSE', '설명', ?, '{"chat":[{"text":"원문"}],"context":[{"text":"문맥"}],"channel":"BATTLE","matchId":"room-1"}'::jsonb, ?, ?)
                """, id, reporter.playerId(), target.playerId(), status, handledAt == null ? null : admin.playerId(),
                handledAt == null ? null : Timestamp.from(handledAt));
        return id;
    }

    private Boolean exists(UUID messageId) {
        return jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM island_chat_history WHERE message_id = ?)", Boolean.class, messageId);
    }

    @Test
    @DisplayName("30일 지난 채팅은 지우고, 처리 뒤 90일 지난 신고 증거만 비우며 열린 신고 · 최근 처리는 남긴다")
    void 보존_기간() {
        Instant now = Instant.now();
        Who a = fx().member();
        Who b = fx().member();
        Who admin = fx().admin();
        UUID old = chatLine(a, now.minus(31, ChronoUnit.DAYS));
        UUID recent = chatLine(a, now.minus(29, ChronoUnit.DAYS));
        UUID handledLong = report(b, a, "RESOLVED", now.minus(91, ChronoUnit.DAYS), admin);
        UUID dismissedLong = report(b, a, "DISMISSED", now.minus(100, ChronoUnit.DAYS), admin);
        UUID handledRecent = report(b, a, "RESOLVED", now.minus(10, ChronoUnit.DAYS), admin);
        UUID open = report(b, a, "OPEN", null, admin);
        jdbc.update("UPDATE player_reports SET created_at = now() - interval '200 days' WHERE id = ?", open);

        ChatRetentionJob.Purged purged = job.purge(now);

        assertThat(exists(old)).isFalse();
        assertThat(exists(recent)).isTrue();
        assertThat(purged.chatLines()).isGreaterThanOrEqualTo(1);
        for (UUID id : new UUID[] {handledLong, dismissedLong}) {
            String ev = jdbc.queryForObject("SELECT evidence::text FROM player_reports WHERE id = ?", String.class, id);
            assertThat(ev).contains("\"purged\": true").contains("BATTLE").contains("room-1").doesNotContain("원문").doesNotContain("문맥");
            assertThat(jdbc.queryForObject("SELECT description FROM player_reports WHERE id = ?", String.class, id)).isEmpty();
            assertThat(jdbc.queryForObject("SELECT status FROM player_reports WHERE id = ?", String.class, id)).isNotEqualTo("OPEN");
        }
        for (UUID id : new UUID[] {handledRecent, open}) {
            assertThat(jdbc.queryForObject("SELECT evidence::text FROM player_reports WHERE id = ?", String.class, id)).contains("원문");
        }
        assertThat(purged.reports()).isGreaterThanOrEqualTo(2);
        // 두 번 돌려도 이미 비운 것은 다시 건드리지 않는다
        assertThat(job.purge(now).reports()).isZero();
    }

    @Test
    @DisplayName("관리자가 신고 증거를 열면 감사 로그에 REPORT_VIEW 가 남는다")
    void 열람_감사() {
        Who a = fx().member();
        Who b = fx().member();
        Who admin = fx().admin();
        UUID id = report(b, a, "OPEN", null, admin);
        assertThat(fx().call(admin, "GET", "/api/v1/admin/player-reports/" + id, null).status()).isEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM admin_actions WHERE action = 'REPORT_VIEW' AND target_id = ? AND admin_player_id = ?",
                Integer.class, id.toString(), admin.playerId())).isEqualTo(1);
    }
}
