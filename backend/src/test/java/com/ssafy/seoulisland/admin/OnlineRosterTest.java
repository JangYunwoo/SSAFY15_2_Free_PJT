package com.ssafy.seoulisland.admin;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 관리자 [접속 중] 정리: 사람 단위 묶기 · 사용자/에이전트/손님 구분 · 상태. */
class OnlineRosterTest {

    private static Map<String, Object> conn(String publicId, UUID playerId, String name, String joinedAt,
                                            boolean away, boolean reconnecting, String place) {
        Map<String, Object> m = new HashMap<>();
        m.put("publicId", publicId);
        m.put("playerId", playerId);
        m.put("name", name);
        m.put("member", playerId != null);
        m.put("place", place);
        m.put("joinedAt", joinedAt);
        m.put("away", away);
        m.put("reconnecting", reconnecting);
        return m;
    }

    @Test
    @DisplayName("사용자 · 에이전트 · 손님을 나눠 세고, 에이전트는 서버가 준 집합으로만 정한다")
    void 구분() {
        UUID human = UUID.randomUUID();
        UUID agent = UUID.randomUUID();
        List<Map<String, Object>> live = List.of(
                conn("m1", human, "철수", "2026-11-07T01:00:00Z", false, false, "world"),
                conn("m2", agent, "바다", "2026-11-07T01:01:00Z", true, false, "farm"),
                conn("g1", null, "손님1", "2026-11-07T01:02:00Z", false, false, "world"));

        Map<String, Object> out = OnlineRoster.summarize(live, Set.of(agent), Map.of(agent, "fishing"), 300);

        assertThat(out).containsEntry("count", 3).containsEntry("connections", 3).containsEntry("max", 300)
                .containsEntry("humans", 2).containsEntry("members", 1).containsEntry("guests", 1).containsEntry("agents", 1);
        List<?> players = (List<?>) out.get("players");
        assertThat(players.stream().map(p -> String.valueOf(((Map<?, ?>) p).get("kind"))).toList()).containsExactly("human", "agent", "guest");
        Map<?, ?> a = (Map<?, ?>) players.get(1);
        assertThat(a.get("state")).isEqualTo("away");
        assertThat(a.get("place")).isEqualTo("farm");
        assertThat(a.get("activity")).isEqualTo("fishing");
        assertThat(((Map<?, ?>) players.get(0)).containsKey("activity")).as("사람에겐 하는 일을 붙이지 않음").isFalse();
        assertThat(((Map<?, ?>) players.get(2)).get("member")).isEqualTo(false);
    }

    @Test
    @DisplayName("같은 회원의 여러 연결은 한 명: 살아 있는 연결을 대표로, 접속 시간은 처음 연결부터")
    void 중복_접속() {
        UUID human = UUID.randomUUID();
        List<Map<String, Object>> live = List.of(
                conn("m1", human, "철수", "2026-11-07T01:00:00Z", false, true, "world"),
                conn("m1", human, "철수", "2026-11-07T01:05:00Z", false, false, "shop"),
                conn("m1", human, "철수", "2026-11-07T01:03:00Z", true, false, "farm"));

        Map<String, Object> out = OnlineRoster.summarize(live, Set.of(), Map.of(), 300);

        assertThat(out).containsEntry("count", 1).containsEntry("connections", 3).containsEntry("humans", 1)
                .containsEntry("agents", 0);
        Map<?, ?> p = (Map<?, ?>) ((List<?>) out.get("players")).get(0);
        assertThat(p.get("place")).as("다시 연결 중이 아닌 가장 최근 연결").isEqualTo("shop");
        assertThat(p.get("state")).isEqualTo("active");
        assertThat(p.get("connections")).isEqualTo(3);
        assertThat(p.get("joinedAt")).isEqualTo("2026-11-07T01:00:00Z");
    }

    @Test
    @DisplayName("모두 다시 연결 중이면 대표도 다시 연결 중, 손님은 서로 묶지 않는다")
    void 다시_연결과_손님() {
        UUID agent = UUID.randomUUID();
        List<Map<String, Object>> live = List.of(
                conn("m9", agent, "에이", "2026-11-07T01:00:00Z", false, true, "world"),
                conn("g1", null, "손님", "2026-11-07T01:01:00Z", false, false, "world"),
                conn("g2", null, "손님", "2026-11-07T01:02:00Z", false, false, "world"));

        Map<String, Object> out = OnlineRoster.summarize(live, Set.of(agent), Map.of(), 10);

        assertThat(out).containsEntry("count", 3).containsEntry("guests", 2).containsEntry("agents", 1).containsEntry("humans", 2);
        Map<?, ?> a = (Map<?, ?>) ((List<?>) out.get("players")).get(0);
        assertThat(a.get("state")).isEqualTo("reconnecting");
        assertThat(a.containsKey("activity")).isFalse();
    }

    @Test
    @DisplayName("빈 섬")
    void 빈_섬() {
        Map<String, Object> out = OnlineRoster.summarize(List.of(), Set.of(), Map.of(), 0);
        assertThat(out).containsEntry("count", 0).containsEntry("humans", 0).containsEntry("agents", 0);
        assertThat((List<?>) out.get("players")).isEmpty();
    }
}
