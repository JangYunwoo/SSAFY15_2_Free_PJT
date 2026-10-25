package com.ssafy.seoulisland.npc;

import java.util.List;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/** {@code npc_reports} 저장소 (설계 14-2 11단계 대사 신고): 신고 한 번 = 한 줄 · 관리자 목록은 닉네임을 붙여 최근 것부터 */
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
    public List<Report> recent(int limit) {
        return db.sql("""
                SELECT r.*, p.nickname FROM npc_reports r JOIN players p ON p.id = r.player_id
                ORDER BY r.created_at DESC LIMIT ?""").param(limit)
                .query((rs, i) -> new Report(rs.getObject("id", UUID.class), rs.getObject("player_id", UUID.class), rs.getString("nickname"),
                        rs.getString("npc_code"), rs.getString("mode"), rs.getString("note_id"), rs.getString("speech"), rs.getString("reason"),
                        rs.getTimestamp("created_at").toInstant()))
                .list();
    }
}
