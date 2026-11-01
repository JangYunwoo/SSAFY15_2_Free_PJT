package com.ssafy.seoulisland.npc;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/** {@code npc_reports} 저장소 (설계 14-2 11단계 대사 신고): 신고 한 번 = 한 줄 · 관리자 목록은 닉네임을 붙여 최근 것부터 · 처리(6단계) */
@Component
class NpcReports implements NpcReportStore {

    private final JdbcClient db;

    NpcReports(JdbcClient db) {
        this.db = db;
    }

    @Override
    public void save(UUID player, String npc, String mode, String noteId, String speech, String reason) {
        db.sql("INSERT INTO npc_reports (player_id, npc_code, mode, note_id, speech, reason) VALUES (?, ?, ?, ?, ?, ?)")
                .params(player, npc, mode, noteId, speech, reason).update();
    }

    @Override
    public java.util.Optional<Report> find(UUID id) {
        return db.sql("SELECT r.*, p.nickname FROM npc_reports r JOIN players p ON p.id = r.player_id WHERE r.id = ?")
                .param(id).query(NpcReports::row).optional();
    }

    @Override
    public List<Report> recent(int limit) {
        return recent(limit, null, null);
    }

    @Override
    public List<Report> recent(int limit, String npc, Boolean handled) {
        return db.sql("""
                SELECT r.*, p.nickname FROM npc_reports r JOIN players p ON p.id = r.player_id
                WHERE (CAST(:npc AS VARCHAR) IS NULL OR r.npc_code = :npc)
                  AND (CAST(:handled AS BOOLEAN) IS NULL OR (r.handled_at IS NOT NULL) = :handled)
                ORDER BY r.created_at DESC LIMIT :limit""")
                .param("npc", npc).param("handled", handled).param("limit", limit)
                .query(NpcReports::row).list();
    }

    @Override
    public boolean resolve(UUID id, UUID admin, String resolution) {
        return db.sql("UPDATE npc_reports SET handled_at = now(), handled_by = ?, resolution = ? WHERE id = ? AND handled_at IS NULL")
                .params(admin, resolution, id).update() == 1;
    }

    @Override
    public Map<String, Long> countByNpc(Instant since) {
        Map<String, Long> out = new TreeMap<>();
        db.sql("SELECT npc_code, count(*) AS n FROM npc_reports WHERE created_at >= ? GROUP BY npc_code").param(Timestamp.from(since))
                .query((rs, i) -> out.put(rs.getString("npc_code"), rs.getLong("n"))).list();
        return out;
    }

    private static Report row(ResultSet rs, int i) throws SQLException {
        Timestamp handled = rs.getTimestamp("handled_at");
        return new Report(rs.getObject("id", UUID.class), rs.getObject("player_id", UUID.class), rs.getString("nickname"),
                rs.getString("npc_code"), rs.getString("mode"), rs.getString("note_id"), rs.getString("speech"), rs.getString("reason"),
                rs.getTimestamp("created_at").toInstant(), handled == null ? null : handled.toInstant(), rs.getString("resolution"));
    }
}
