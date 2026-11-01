package com.ssafy.seoulisland.npc;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.UUID;

/**
 * 주민 대사 신고 (설계 14-2 11단계 R8): 대화창 대답의 [신고] 한 번 = 한 줄. 실제 구현은 {@link NpcReports} (DB {@code npc_reports}),
 * 테스트는 {@link Local}. 관리자 목록은 최근 것부터. 6단계부터 관리자가 처리(fixed · ignored · watch)한다
 */
interface NpcReportStore {

    /** 처리 결과 */
    List<String> RESOLUTIONS = List.of("fixed", "ignored", "watch");

    /**
     * 신고 한 줄.
     *
     * @param mode       talk(대화 모드, LLM) · rest(쉬는 모드, 노트)
     * @param noteId     쉬는 모드 노트 변형 id (대화 모드면 null)
     * @param handledAt  처리한 때 (null 이면 아직 안 봄)
     * @param resolution fixed · ignored · watch (안 봤으면 null)
     */
    record Report(UUID id, UUID player, String nickname, String npc, String mode, String noteId, String speech, String reason, Instant at,
            Instant handledAt, String resolution) {
        Report(UUID id, UUID player, String nickname, String npc, String mode, String noteId, String speech, String reason, Instant at) {
            this(id, player, nickname, npc, mode, noteId, speech, reason, at, null, null);
        }
    }

    void save(UUID player, String npc, String mode, String noteId, String speech, String reason);

    /** 최근 신고 (limit 개까지) */
    List<Report> recent(int limit);

    /** 최근 신고를 주민 · 처리 여부로 거른다 (npc · handled 가 null 이면 안 거름) */
    default List<Report> recent(int limit, String npc, Boolean handled) {
        return recent(500).stream()
                .filter(r -> npc == null || npc.equals(r.npc()))
                .filter(r -> handled == null || handled == (r.handledAt() != null))
                .limit(limit).toList();
    }

    /** 신고 한 줄 (없으면 빈 값) */
    default java.util.Optional<Report> find(UUID id) {
        return recent(500).stream().filter(r -> r.id().equals(id)).findFirst();
    }

    /** 처리 (이미 처리된 신고면 false) */
    boolean resolve(UUID id, UUID admin, String resolution);

    /** since 이후 주민별 신고 수 */
    default Map<String, Long> countByNpc(Instant since) {
        Map<String, Long> out = new TreeMap<>();
        recent(500).stream().filter(r -> !r.at().isBefore(since)).forEach(r -> out.merge(r.npc(), 1L, Long::sum));
        return out;
    }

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

        @Override
        public synchronized boolean resolve(UUID id, UUID admin, String resolution) {
            for (int i = 0; i < rows.size(); i++) {
                Report r = rows.get(i);
                if (r.id().equals(id) && r.handledAt() == null) {
                    rows.set(i, new Report(r.id(), r.player(), r.nickname(), r.npc(), r.mode(), r.noteId(), r.speech(), r.reason(), r.at(),
                            Instant.now(), resolution));
                    return true;
                }
            }
            return false;
        }
    }
}
