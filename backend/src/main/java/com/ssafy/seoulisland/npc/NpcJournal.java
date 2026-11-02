package com.ssafy.seoulisland.npc;

import java.sql.Timestamp;
import java.time.Clock;
import java.util.List;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/** {@code npc_journal} 저장소 (설계 ai-npc-world 7장 · S6). 닉네임은 쓸 때가 아니라 읽을 때 players 에서 (바꾼 닉네임도 맞게) */
@Component
class NpcJournal implements NpcJournalStore {

    private static final Logger log = LoggerFactory.getLogger(NpcJournal.class);

    private final JdbcClient db;
    private final Clock clock;

    @Autowired
    NpcJournal(JdbcClient db) {
        this(db, Clock.systemUTC());
    }

    NpcJournal(JdbcClient db, Clock clock) {
        this.db = db;
        this.clock = clock;
    }

    @Override
    public void record(String npcCode, UUID player, String kind, String subject) {
        if (npcCode == null || player == null || subject == null || subject.isBlank()) {
            return;
        }
        String cut = subject.strip().substring(0, Math.min(80, subject.strip().length()));
        try {
            db.sql("INSERT INTO npc_journal (npc_code, player_id, kind, subject, created_at) VALUES (?, ?, ?, ?, ?)")
                    .params(npcCode, player, kind, cut, Timestamp.from(clock.instant())).update();
            db.sql("DELETE FROM npc_journal WHERE npc_code = ? AND created_at < ?")
                    .params(npcCode, Timestamp.from(clock.instant().minus(KEEP))).update();
        } catch (RuntimeException e) {
            log.warn("NPC 일지 쓰기 실패 npc={}: {}", npcCode, e.getClass().getSimpleName()); // 게임은 그대로
        }
    }

    @Override
    public List<Entry> recent(String npcCode, UUID exclude, int limit) {
        try {
            return db.sql("""
                    SELECT j.player_id, p.nickname, j.kind, j.subject, j.created_at
                    FROM npc_journal j JOIN players p ON p.id = j.player_id
                    WHERE j.npc_code = ? AND j.player_id <> ? AND j.created_at > ?
                    ORDER BY j.created_at DESC
                    LIMIT ?""")
                    .params(npcCode, exclude == null ? new UUID(0, 0) : exclude, Timestamp.from(clock.instant().minus(KEEP)), limit)
                    .query((rs, i) -> new Entry(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4),
                            rs.getTimestamp(5).toInstant()))
                    .list();
        } catch (RuntimeException e) {
            log.warn("NPC 일지 읽기 실패 npc={}: {}", npcCode, e.getClass().getSimpleName());
            return List.of();
        }
    }
}
