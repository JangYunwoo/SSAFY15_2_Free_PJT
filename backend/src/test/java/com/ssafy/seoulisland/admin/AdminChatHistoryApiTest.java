package com.ssafy.seoulisland.admin;

import static org.assertj.core.api.Assertions.assertThat;

import com.ssafy.seoulisland.island.IslandChatHistory;
import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AdminChatHistoryApiTest {
    @Value("${local.server.port}") int port;
    @Autowired JdbcTemplate jdbc;
    @Autowired JdbcClient db;
    @Autowired IslandChatHistory history;

    @Test
    void postgresArchiveKeepsPublicAndPrivateMessagesWithAuthorizedDatePaging() {
        var fixtures = new AdminFixtures(new ApiClient(port), jdbc);
        var admin = fixtures.admin();
        var member = fixtures.member();
        Instant start = Instant.parse("2038-10-29T15:00:00Z");
        var publicLine = new IslandChatHistory.Message(UUID.randomUUID(), member.playerId(), "mPublic",
                "공개 주민", "world", "공개 기록", start);
        var privateLine = new IslandChatHistory.Message(UUID.randomUUID(), member.playerId(), "mPrivate",
                "집 주민", "space:" + UUID.randomUUID(), "집 안 기록", start.plusSeconds(1));
        var excludedEnd = new IslandChatHistory.Message(UUID.randomUUID(), member.playerId(), "mEnd",
                "종료 경계 주민", "world", "종료일 다음 날", start.plusSeconds(86400));
        history.append(publicLine);
        history.append(privateLine);
        history.append(excludedEnd);
        history.append(publicLine);

        String path = "/api/v1/admin/chat-history?from=2038-10-29T15:00:00Z&to=2038-10-30T15:00:00Z&size=1";
        var first = fixtures.call(admin, "GET", path, null);
        assertThat(first.status()).isEqualTo(200);
        assertThat(first.list("items")).hasSize(1);
        assertThat(first.list("items").getFirst().toString()).contains(privateLine.id().toString(), "집 안 기록");
        var second = fixtures.call(admin, "GET", path + "&before=" + first.body().get("nextCursor"), null);
        assertThat(second.status()).isEqualTo(200);
        assertThat(second.list("items")).hasSize(1);
        assertThat(second.list("items").getFirst().toString()).contains(publicLine.id().toString(), "공개 기록");
        assertThat(second.body().get("nextCursor")).isNull();

        var restartedStore = new IslandChatHistory(db);
        assertThat(restartedStore.latestPublic(30)).contains(publicLine, excludedEnd).doesNotContain(privateLine);
        assertThat(fixtures.call(member, "GET", path, null).status()).isEqualTo(403);
        assertThat(new ApiClient(port).send("GET", path, null, null).status()).isEqualTo(401);
        assertThat(fixtures.call(admin, "GET", path + "&before=bad", null).code()).isEqualTo("INVALID_PARAM");
    }
}
