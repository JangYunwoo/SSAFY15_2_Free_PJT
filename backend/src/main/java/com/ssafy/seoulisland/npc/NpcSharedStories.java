package com.ssafy.seoulisland.npc;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/** PostgreSQL implementation for S10 consented light stories. */
@Component
class NpcSharedStories implements NpcSharedStoryStore {
    private final JdbcClient db;
    NpcSharedStories(JdbcClient db) { this.db = db; }

    public Story find(String npc, UUID player, String topic) {
        return db.sql("SELECT s.*, p.nickname FROM npc_shared_stories s JOIN players p ON p.id=s.player_id WHERE npc_code=? AND player_id=? AND topic=?")
                .params(npc, player, topic).query(this::row).optional().orElse(null);
    }
    public Story pending(String npc, UUID player) {
        return db.sql("SELECT s.*, p.nickname FROM npc_shared_stories s JOIN players p ON p.id=s.player_id WHERE npc_code=? AND player_id=? AND consent='PENDING' ORDER BY updated_at DESC LIMIT 1")
                .params(npc, player).query(this::row).optional().orElse(null);
    }
    public Story ask(String npc, UUID player, String topic, String subject) {
        db.sql("INSERT INTO npc_shared_stories(id,npc_code,player_id,topic,subject,consent) VALUES(?,?,?,?,?,'PENDING') "
                + "ON CONFLICT(npc_code,player_id,topic) DO UPDATE SET subject=EXCLUDED.subject, updated_at=now() WHERE npc_shared_stories.consent='ALLOWED'")
                .params(UUID.randomUUID(), npc, player, topic, subject).update();
        return find(npc, player, topic);
    }
    public void decide(UUID id, UUID player, boolean allow) {
        db.sql("UPDATE npc_shared_stories SET consent=?, updated_at=now() WHERE id=? AND player_id=? AND consent='PENDING'")
                .params(allow ? ALLOWED : DENIED, id, player).update();
    }
    public List<Story> mentioned(String npc, UUID viewer, String message, int limit) {
        String like = "%" + (message == null ? "" : message.replace(" ", "")) + "%";
        return db.sql("""
                SELECT s.*, p.nickname FROM npc_shared_stories s JOIN players p ON p.id=s.player_id
                WHERE s.npc_code=? AND s.player_id<>? AND s.consent='ALLOWED'
                  AND replace(?, ' ', '') LIKE '%' || replace(p.nickname, ' ', '') || '%'
                  AND length(replace(p.nickname, ' ', '')) >= 2
                  AND NOT EXISTS (SELECT 1 FROM player_reports r WHERE r.reporter_player_id=s.player_id AND r.target_player_id=?)
                ORDER BY s.updated_at DESC LIMIT ?""").params(npc, viewer, like, viewer, limit).query(this::row).list();
    }
    public List<Story> mine(UUID player) {
        return db.sql("SELECT s.*, p.nickname FROM npc_shared_stories s JOIN players p ON p.id=s.player_id WHERE player_id=? ORDER BY updated_at DESC")
                .param(player).query(this::row).list();
    }
    public boolean delete(UUID player, UUID id) { return db.sql("DELETE FROM npc_shared_stories WHERE id=? AND player_id=?").params(id, player).update() == 1; }
    public void allOff(UUID player) { db.sql("UPDATE npc_shared_stories SET consent='OFF', updated_at=now() WHERE player_id=?").param(player).update(); }

    private Story row(java.sql.ResultSet rs, int n) throws java.sql.SQLException {
        Timestamp changed = rs.getTimestamp("updated_at");
        return new Story(rs.getObject("id", UUID.class), rs.getString("npc_code"), rs.getObject("player_id", UUID.class),
                rs.getString("nickname"), rs.getString("topic"), rs.getString("subject"), rs.getString("consent"),
                changed == null ? Instant.EPOCH : changed.toInstant());
    }
}
