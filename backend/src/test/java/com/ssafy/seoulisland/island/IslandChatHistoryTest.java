package com.ssafy.seoulisland.island;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import javax.sql.DataSource;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.EnableTransactionManagement;

class IslandChatHistoryTest {
    @Configuration
    @EnableTransactionManagement
    static class Config {
        @Bean DataSource dataSource() throws Exception {
            DataSource source = new DriverManagerDataSource("jdbc:h2:mem:" + UUID.randomUUID()
                    + ";MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1", "sa", "");
            JdbcTemplate sql = new JdbcTemplate(source);
            try (var in = IslandChatHistoryTest.class.getResourceAsStream(
                    "/db/migration/V20261030005303__island_chat_history.sql")) {
                String ddl = new String(in.readAllBytes(), StandardCharsets.UTF_8)
                        .replace("TIMESTAMPTZ", "TIMESTAMP WITH TIME ZONE");
                for (String statement : ddl.split(";")) {
                    // H2 does not implement PostgreSQL partial indexes.
                    if (!statement.isBlank() && !statement.contains("ix_island_chat_history_public_seq")) sql.execute(statement);
                }
            }
            return source;
        }
        @Bean JdbcClient db(DataSource source) { return JdbcClient.create(source); }
        @Bean PlatformTransactionManager tx(DataSource source) { return new DataSourceTransactionManager(source); }
        @Bean IslandChatHistory history(JdbcClient db) { return new IslandChatHistory(db); }
    }

    AnnotationConfigApplicationContext context;
    IslandChatHistory history;
    final Instant start = Instant.parse("2026-10-01T00:00:00Z");

    @BeforeEach void setUp() {
        context = new AnnotationConfigApplicationContext(Config.class);
        history = context.getBean(IslandChatHistory.class);
    }

    @AfterEach void close() { context.close(); }

    IslandChatHistory.Message message(String text, String place, Instant at) {
        return new IslandChatHistory.Message(UUID.randomUUID(), UUID.randomUUID(), "m123", "주민", place, text, at);
    }

    @Test void duplicateMessageIdKeepsOriginalAndPrivateChatIsAdminOnly() {
        var publicLine = message("공개 대화", "world", start);
        var privateLine = message("집 대화", "space:" + UUID.randomUUID(), start.plusSeconds(1));
        history.append(publicLine);
        history.append(new IslandChatHistory.Message(publicLine.id(), publicLine.playerId(), publicLine.publicId(),
                publicLine.name(), publicLine.place(), "중복 수정", publicLine.at()));
        history.append(privateLine);

        assertThat(history.latestPublic(30)).containsExactly(publicLine);
        var page = history.search(start, start.plusSeconds(2), null, 50);
        assertThat(page.items()).containsExactly(privateLine, publicLine);
        assertThat(page.nextCursor()).isNull();
    }

    @Test void latestPublicKeepsThirtyInAcceptedOrderAcrossNewStoreInstance() {
        for (int i = 0; i < 35; i++) {
            history.append(message("line" + i, "world", start.minusSeconds(i)));
            history.append(message("private" + i, "space:" + UUID.randomUUID(), start.plusSeconds(i)));
        }
        var restarted = new IslandChatHistory(context.getBean(JdbcClient.class));
        assertThat(restarted.latestPublic(30)).hasSize(30);
        assertThat(restarted.latestPublic(30)).extracting(IslandChatHistory.Message::text)
                .containsExactly(java.util.stream.IntStream.range(5, 35).mapToObj(i -> "line" + i).toArray(String[]::new));
    }

    @Test void dateBoundsAreInclusiveExclusiveAndCursorUsesSequenceForEqualTimestamps() {
        var before = message("before", "world", start.minusNanos(1_000));
        var first = message("first", "world", start);
        var second = message("second", "shop:cafe", start);
        var third = message("third", "world", start);
        var end = message("end", "world", start.plusSeconds(1));
        List.of(before, first, second, third, end).forEach(history::append);

        var page = history.search(start, start.plusSeconds(1), null, 2);
        assertThat(page.items()).containsExactly(third, second);
        assertThat(page.nextCursor()).isNotNull();
        var next = history.search(start, start.plusSeconds(1), Long.parseLong(page.nextCursor()), 2);
        assertThat(next.items()).containsExactly(first);
        assertThat(next.nextCursor()).isNull();
        assertThat(history.search(start.plusSeconds(2), start.plusSeconds(3), null, 2).items()).isEmpty();
    }

    @Test void failedAppendDoesNotCreateAHistoryEntry() {
        var invalid = message("x".repeat(81), "world", start);
        assertThatThrownBy(() -> history.append(invalid)).isInstanceOf(org.springframework.dao.DataAccessException.class);
        assertThat(history.latestPublic(30)).isEmpty();
    }
}
