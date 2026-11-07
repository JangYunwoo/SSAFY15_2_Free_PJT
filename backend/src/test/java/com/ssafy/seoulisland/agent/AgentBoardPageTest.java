package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 에이전트 목록 서버 페이지네이션 (2026-11-07 터미널 2 §4) */
class AgentBoardPageTest {

    static Map<String, Object> row(int i) {
        Map<String, Object> r = new LinkedHashMap<>();
        r.put("playerId", "p" + i);
        r.put("nickname", String.format("에이전트%02d", i));
        r.put("status", i % 5 == 0 ? "꺼짐" : i % 2 == 0 ? "접속 중" : "접속 안 함");
        r.put("place", i % 3 == 0 ? "coex" : "world");
        r.put("goalSummary", i % 4 == 0 ? "집 구매 " + i + "%" : "메인스토리 ACT 1");
        r.put("goalProgress", i / 100.0);
        r.put("lastActivityAt", Instant.parse("2026-11-07T00:00:00Z").plusSeconds(i).toString());
        List<Map<String, Object>> w = new ArrayList<>();
        if (i % 7 == 0) w.add(Map.of("code", "REPEATED_FAILURE", "label", "반복 실패"));
        if (i % 6 == 0) w.add(Map.of("code", "OUTFIT_STALE", "label", "오래 옷을 안 바꿈"));
        r.put("warnings", w);
        r.put("onDuty", i % 2 == 0);
        return AgentBoardPage.summarize(r);
    }

    static List<Map<String, Object>> sixty() {
        List<Map<String, Object>> out = new ArrayList<>();
        for (int i = 1; i <= 60; i++) out.add(row(i));
        return out;
    }

    @Test
    @DisplayName("경고 여러 개는 문제 수 + 심각도 하나로 합친다")
    void 문제_합치기() {
        Map<String, Object> both = row(42); // 7 · 6 의 배수
        assertThat(both).containsEntry("problems", 2).containsEntry("severity", "high");
        assertThat(row(6)).containsEntry("problems", 1).containsEntry("severity", "medium");
        assertThat(row(1)).containsEntry("problems", 0).containsEntry("severity", "none");
    }

    @Test
    @DisplayName("60명: 페이지 크기 · 쪽수 · 범위 밖 쪽은 마지막 쪽, 기본 정렬은 심각한 문제 먼저, 이름 · 진행률 정렬")
    void 페이지와_정렬() {
        Instant now = Instant.parse("2026-11-07T01:00:00Z");
        Map<String, Object> p1 = AgentBoardPage.slice(sixty(), new AgentBoardPage.Query(1, 20, null, null, null, null, null, null), now);
        assertThat(p1).containsEntry("total", 60L).containsEntry("totalPages", 3).containsEntry("page", 1).containsEntry("size", 20);
        List<?> agents = (List<?>) p1.get("agents");
        assertThat(agents).hasSize(20);
        assertThat(((Map<?, ?>) agents.get(0)).get("severity")).isEqualTo("high");
        Map<String, Object> last = AgentBoardPage.slice(sixty(), new AgentBoardPage.Query(99, 25, null, null, null, null, null, "name"), now);
        assertThat(last).containsEntry("page", 3);
        assertThat((List<?>) last.get("agents")).hasSize(10);
        assertThat(((Map<?, ?>) ((List<?>) last.get("agents")).get(9)).get("nickname")).isEqualTo("에이전트60");
        Map<String, Object> progress = AgentBoardPage.slice(sixty(), new AgentBoardPage.Query(1, 5, null, null, null, null, null, "progress"), now);
        assertThat(((Map<?, ?>) ((List<?>) progress.get("agents")).get(0)).get("nickname")).isEqualTo("에이전트60");
        assertThat(AgentBoardPage.slice(sixty(), new AgentBoardPage.Query(1, 1000, null, null, null, null, null, null), now)).containsEntry("size", 100);
        assertThat(AgentBoardPage.slice(List.of(), null, now)).containsEntry("total", 0L).containsEntry("totalPages", 1);
    }

    @Test
    @DisplayName("검색 · 상태 · 출근 · 장소 · 목표 · 문제 필터")
    void 필터() {
        Instant now = Instant.now();
        assertThat(total(new AgentBoardPage.Query(1, 20, "에이전트0", null, null, null, null, null), now)).isEqualTo(9);
        assertThat(total(new AgentBoardPage.Query(1, 20, null, "disabled", null, null, null, null), now)).isEqualTo(12);
        assertThat(total(new AgentBoardPage.Query(1, 20, null, "duty", null, null, null, null), now)).isEqualTo(30);
        assertThat(total(new AgentBoardPage.Query(1, 20, null, null, "coex", null, null, null), now)).isEqualTo(20);
        assertThat(total(new AgentBoardPage.Query(1, 20, null, null, null, "집 구매", null, null), now)).isEqualTo(15);
        assertThat(total(new AgentBoardPage.Query(1, 20, null, null, null, null, "high", null), now)).isEqualTo(8);
        assertThat(total(new AgentBoardPage.Query(1, 20, null, null, null, null, "none", null), now)).isEqualTo(60 - 8 - 10 + 1);
        Map<String, Object> out = AgentBoardPage.slice(sixty(), null, now);
        assertThat(out.get("places")).isEqualTo(List.of("coex", "world"));
    }

    private static long total(AgentBoardPage.Query q, Instant now) {
        return (Long) AgentBoardPage.slice(sixty(), q, now).get("total");
    }

    @Test
    @DisplayName("목표 한 줄 요약: 제목 + 진행률, 긴 제목은 자른다")
    void 목표_요약() {
        assertThat(AgentBoard.goalSummary("집 구매", 0.384)).isEqualTo("집 구매 38%");
        assertThat(AgentBoard.goalSummary("메인스토리 ACT 1", null)).isEqualTo("메인스토리 ACT 1");
        assertThat(AgentBoard.goalSummary("아주아주아주아주긴목표이름입니다요", 1.5)).isEqualTo("아주아주아주아주긴목표이름… 100%");
    }
}
