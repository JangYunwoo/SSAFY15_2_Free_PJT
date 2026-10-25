package com.ssafy.seoulisland.npc;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/**
 * 주민 대사 신고 (설계 14-2 11단계 R8): 대화창 대답의 [신고] 한 번 = 한 줄. 실제 구현은 {@link NpcReports} (DB {@code npc_reports}),
 * 테스트는 {@link Local}. 관리자 목록은 최근 것부터
 */
interface NpcReportStore {

    /**
     * 신고 한 줄.
     *
     * @param mode   talk(대화 모드, LLM) · rest(쉬는 모드, 노트)
     * @param noteId 쉬는 모드 노트 변형 id (대화 모드면 null)
     */
    record Report(UUID id, UUID player, String nickname, String npc, String mode, String noteId, String speech, String reason, Instant at) {
    }

    void save(UUID player, String npc, String mode, String noteId, String speech, String reason);

    /** 최근 신고 (limit 개까지) */
    List<Report> recent(int limit);

    final class Local implements NpcReportStore {
        final List<Report> rows = new ArrayList<>();

        @Override
        public synchronized void save(UUID player, String npc, String mode, String noteId, String speech, String reason) {
            rows.addFirst(new Report(UUID.randomUUID(), player, null, npc, mode, noteId, speech, reason, Instant.now()));
        }

        @Override
        public synchronized List<Report> recent(int limit) {
            return List.copyOf(rows.subList(0, Math.min(limit, rows.size())));
        }
    }
}
