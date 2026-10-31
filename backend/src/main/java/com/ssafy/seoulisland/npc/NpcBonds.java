package com.ssafy.seoulisland.npc;

import java.sql.Date;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** {@code npc_bonds} 저장소 (설계 9장). 점수 규칙은 {@link NpcBondStore#apply} — 한 줄을 잠그고 읽어 규칙을 돌린 뒤 쓴다 */
@Component
class NpcBonds implements NpcBondStore {

    private final JdbcClient db;
    private final Clock clock;

    @Autowired
    NpcBonds(JdbcClient db) {
        this(db, Clock.systemUTC());
    }

    NpcBonds(JdbcClient db, Clock clock) {
        this.db = db;
        this.clock = clock;
    }

    @Override
    public Bond load(UUID playerId, String npcCode) {
        return db.sql("SELECT * FROM npc_bonds WHERE player_id = ? AND npc_code = ?")
                .params(playerId, npcCode).query(NpcBonds::row).optional().orElse(Bond.NONE);
    }

    @Override
    @Transactional
    public Bond record(UUID playerId, String npcCode, List<String> kinds, long day) {
        Bond old = db.sql("SELECT * FROM npc_bonds WHERE player_id = ? AND npc_code = ? FOR UPDATE")
                .params(playerId, npcCode).query(NpcBonds::row).optional().orElse(Bond.NONE);
        Instant now = clock.instant();
        Bond b = NpcBondStore.apply(NpcBondStore.rule(npcCode), old, kinds, day, now);
        db.sql("""
                INSERT INTO npc_bonds (player_id, npc_code, score, met_count, last_met_at, talk_day, gain_date, gain_today, together_count,
                    streak_days, streak_date, recall_date)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (player_id, npc_code) DO UPDATE SET score = EXCLUDED.score, met_count = EXCLUDED.met_count,
                    last_met_at = EXCLUDED.last_met_at, talk_day = EXCLUDED.talk_day, gain_date = EXCLUDED.gain_date,
                    gain_today = EXCLUDED.gain_today, together_count = EXCLUDED.together_count,
                    streak_days = EXCLUDED.streak_days, streak_date = EXCLUDED.streak_date, recall_date = EXCLUDED.recall_date""")
                .params(playerId, npcCode, b.score(), b.metCount(), Timestamp.from(b.lastMetAt()), b.talkDay(),
                        Date.valueOf(b.gainDate()), b.gainToday(), b.together(), b.streakDays(),
                        b.streakDate() == null ? null : Date.valueOf(b.streakDate()), b.recallDate() == null ? null : Date.valueOf(b.recallDate()))
                .update();
        return b;
    }

    @Override
    public Map<String, String> stages(UUID playerId) {
        Instant now = clock.instant();
        Map<String, String> out = new LinkedHashMap<>();
        db.sql("SELECT * FROM npc_bonds WHERE player_id = ? ORDER BY npc_code").param(playerId)
                .query((rs, i) -> Map.entry(rs.getString("npc_code"), row(rs, i)))
                .list().forEach(e -> out.put(e.getKey(), e.getValue().stage(NpcBondStore.rule(e.getKey()), now)));
        return out;
    }

    private static Bond row(ResultSet rs, int i) throws SQLException {
        Date gain = rs.getDate("gain_date");
        Date streak = rs.getDate("streak_date");
        Date recall = rs.getDate("recall_date");
        return new Bond(rs.getInt("score"), rs.getInt("met_count"), rs.getTimestamp("last_met_at").toInstant(), rs.getLong("talk_day"),
                gain == null ? null : gain.toLocalDate(), rs.getInt("gain_today"),
                rs.getInt("together_count"), rs.getInt("streak_days"), streak == null ? null : streak.toLocalDate(),
                recall == null ? null : recall.toLocalDate());
    }
}
