package com.ssafy.seoulisland.admin.feedback;

import static org.assertj.core.api.Assertions.assertThat;

import com.ssafy.seoulisland.storage.ObjectStorage;
import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.AdminFixtures.Who;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

/** 10분 안에 티켓에 안 붙은 스크린샷 정리 (파일 + 행). 붙은 것 · 아직 10분 안 된 것은 남긴다. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class FeedbackScreenshotCleanupTest {

    @Value("${local.server.port}")
    int port;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    ObjectStorage storage;

    @Autowired
    FeedbackService feedback;

    private UUID shot(Who who, int minutesAgo, boolean attached) {
        UUID id = UUID.randomUUID();
        String key = storage.feedbackKey(who.playerId(), id, "png");
        storage.write(key, new byte[] {1, 2, 3}, "image/png");
        jdbc.update("""
                INSERT INTO feedback_screenshots (id, player_id, storage_key, content_type, size_bytes, created_at, attached_at)
                VALUES (?, ?, ?, 'image/png', 3, now() - make_interval(mins => ?), CASE WHEN ? THEN now() END)
                """, id, who.playerId(), key, minutesAgo, attached);
        return id;
    }

    private String key(UUID id) {
        return jdbc.queryForObject("SELECT storage_key FROM feedback_screenshots WHERE id = ?", String.class, id);
    }

    @Test
    @DisplayName("10분 넘게 안 붙은 것만 지운다")
    void 고아_정리() {
        Who m = new AdminFixtures(new ApiClient(port), jdbc).member();
        UUID orphan = shot(m, 11, false);
        UUID fresh = shot(m, 3, false);
        UUID attached = shot(m, 60, true);
        String orphanKey = key(orphan);

        int n = feedback.purgeOrphans(Instant.now());

        assertThat(n).isGreaterThanOrEqualTo(1);
        assertThat(storage.head(orphanKey)).isEmpty();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM feedback_screenshots WHERE id = ?", Integer.class, orphan)).isZero();
        assertThat(storage.head(key(fresh))).isPresent();
        assertThat(storage.head(key(attached))).isPresent();
        // 다시 돌려도 남은 것은 그대로
        feedback.purgeOrphans(Instant.now());
        assertThat(jdbc.queryForObject("SELECT count(*) FROM feedback_screenshots WHERE id IN (?, ?)", Integer.class, fresh, attached))
                .isEqualTo(2);
    }
}
