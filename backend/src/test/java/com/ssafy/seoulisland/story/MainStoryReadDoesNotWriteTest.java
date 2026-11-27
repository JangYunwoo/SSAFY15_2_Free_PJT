package com.ssafy.seoulisland.story;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.support.PostgresInitializer;

import tools.jackson.databind.json.JsonMapper;

/**
 * 메인 스토리 조회(GET /me/main-story)는 이미 참가한 계정에서 DB 에 쓰지 않는다.
 * 예전에는 "최초 발견 지역" upsert 가 조건이 거짓이어도 기존 행을 잠가, 조회마다 쓰기 커밋(디스크 확정 대기)을 했다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class MainStoryReadDoesNotWriteTest {

    private static final JsonMapper JSON = JsonMapper.builder().build();
    private final HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();

    @Value("${local.server.port}")
    private int port;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private MainStoryService story;

    @Autowired
    private PlatformTransactionManager txManager;

    @Test
    @DisplayName("이미 참가한 계정의 스토리 조회는 트랜잭션 번호조차 받지 않는다 (쓰기 · 행 잠금 없음)")
    void readingAgainTakesNoTransactionId() {
        UUID player = signUp();
        story.get(player);
        assertThat(discoveredAt(player)).as("최초 발견 지역은 만들어져 있다").isNotNull();

        Boolean wroteNothing = new TransactionTemplate(txManager).execute(status -> {
            story.get(player);
            return jdbc.queryForObject("SELECT pg_current_xact_id_if_assigned() IS NULL", Boolean.class);
        });
        assertThat(wroteNothing).as("두 번째 조회는 아무것도 쓰거나 잠그지 않는다").isTrue();
    }

    @Test
    @DisplayName("스토리를 다시 시작해 발견 기록이 시작 시각보다 오래됐으면 예전처럼 새로 고친다")
    void staleDiscoveryIsStillRefreshed() {
        UUID player = signUp();
        story.get(player);
        Instant old = Instant.now().minus(Duration.ofDays(3));
        jdbc.update("UPDATE main_story_progress SET status='ACTIVE', started_at=now() WHERE player_id=?", player);
        jdbc.update("UPDATE player_place_discoveries SET discovered_at=? WHERE player_id=?", Timestamp.from(old), player);

        story.get(player);

        assertThat(discoveredAt(player)).as("오래된 발견 기록은 지금 시각으로 바뀐다").isAfter(old.plus(Duration.ofDays(2)));
    }

    private Instant discoveredAt(UUID player) {
        return jdbc.query("SELECT discovered_at FROM player_place_discoveries WHERE player_id=? AND place_code='gwanghwamun'",
                (rs, row) -> rs.getTimestamp(1).toInstant(), player).stream().findFirst().orElse(null);
    }

    private UUID signUp() {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        try {
            HttpResponse<String> signup = client.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/auth/signup"))
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(JSON.writeValueAsString(
                            Map.of("loginId", "ms" + suffix, "password", "carcarcar1", "nickname", suffix))))
                    .build(), HttpResponse.BodyHandlers.ofString());
            assertThat(signup.statusCode()).isEqualTo(201);
            return UUID.fromString(JSON.readTree(signup.body()).path("player").path("id").stringValue());
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }
}
