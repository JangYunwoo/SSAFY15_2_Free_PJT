package com.ssafy.seoulisland.island;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.UUID;
import org.springframework.boot.sql.init.dependency.DependsOnDatabaseInitialization;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Service
@DependsOnDatabaseInitialization
public class IslandChatHistory {
    public record Message(UUID id, UUID playerId, String publicId, String name, String place, String text, Instant at) {}
    public record Page(List<Message> items, String nextCursor) {}
    private record Row(long seq, Message message) {}

    private static final String COLUMNS = "seq, message_id, player_id, public_id, name, place, text, at";
    private final JdbcClient db;

    public IslandChatHistory(JdbcClient db) {
        this.db = db;
    }

    // A caller may publish only after this independent transaction has committed.
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void append(Message message) {
        db.sql("""
                INSERT INTO island_chat_history(message_id, player_id, public_id, name, place, text, at)
                VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING
                """)
                .params(message.id(), message.playerId(), message.publicId(), message.name(), message.place(),
                        message.text(), message.at().atOffset(ZoneOffset.UTC))
                .update();
    }

    public List<Message> latestPublic(int limit) {
        List<Message> messages = new ArrayList<>(db.sql("SELECT " + COLUMNS + """
                 FROM island_chat_history WHERE place NOT LIKE 'space:%' ORDER BY seq DESC LIMIT ?
                """).param(limit).query(IslandChatHistory::row).list().stream().map(Row::message).toList());
        Collections.reverse(messages);
        return List.copyOf(messages);
    }

    public Page search(Instant from, Instant to, Long before, int size) {
        List<Row> rows = db.sql("SELECT " + COLUMNS + """
                 FROM island_chat_history WHERE at >= :from AND at < :to
                """ + (before == null ? "" : " AND seq < :before") + " ORDER BY seq DESC LIMIT :limit")
                .params(before == null
                        ? java.util.Map.of("from", from.atOffset(ZoneOffset.UTC), "to", to.atOffset(ZoneOffset.UTC), "limit", size + 1)
                        : java.util.Map.of("from", from.atOffset(ZoneOffset.UTC), "to", to.atOffset(ZoneOffset.UTC), "before", before, "limit", size + 1))
                .query(IslandChatHistory::row).list();
        boolean more = rows.size() > size;
        List<Row> page = rows.subList(0, Math.min(size, rows.size()));
        return new Page(page.stream().map(Row::message).toList(), more ? Long.toString(page.getLast().seq()) : null);
    }

    private static Row row(ResultSet rs, int index) throws SQLException {
        return new Row(rs.getLong("seq"), new Message(rs.getObject("message_id", UUID.class),
                rs.getObject("player_id", UUID.class), rs.getString("public_id"), rs.getString("name"),
                rs.getString("place"), rs.getString("text"), rs.getObject("at", OffsetDateTime.class).toInstant()));
    }
}
