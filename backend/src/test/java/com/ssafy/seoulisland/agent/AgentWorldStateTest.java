package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 세계 상태 계산 (DB 없이): 원장 요약 · 변화 → 사실 이벤트 · 추론 원문 차단 · 출처와 신뢰 짝 */
class AgentWorldStateTest {

    @Test
    @DisplayName("원장 요약에서 사건이 되는 숫자만 뽑는다")
    void 요약() {
        Map<String, Object> ledger = Map.of(
                "money", Map.of("coins", 1500L),
                "debt", Map.of("loans", 1L, "owed", 300L),
                "assets", Map.of("homes", 1L, "vehicles", 0L, "furniture", 3L),
                "friends", Map.of("count", 2L, "names", List.of("a", "b")),
                "quests", Map.of("claimed", 4L),
                "story", Map.of("chapter", 1, "step", "ARRIVE_GWANGHWAMUN", "act", "ACT3"),
                "fish", Map.of("error", "unavailable"));
        Map<String, Object> s = AgentWorldState.summary(ledger);
        assertThat(s).containsEntry("coins", 1500L).containsEntry("homes", 1L).containsEntry("friends", 2L)
                .containsEntry("questsClaimed", 4L).containsEntry("story", "1:ARRIVE_GWANGHWAMUN:ACT3");
    }

    @Test
    @DisplayName("처음엔 기준선만, 이후 집 · 친구 · 스토리 · 큰 돈 변화만 사실 이벤트가 된다")
    void 변화() {
        assertThat(AgentWorldState.changes(Map.of(), Map.of("coins", 10L))).isEmpty();
        Map<String, Object> before = Map.of("coins", 1000L, "homes", 0L, "friends", 1L, "story", "1:A:ACT3");
        Map<String, Object> small = Map.of("coins", 1500L, "homes", 0L, "friends", 1L, "story", "1:A:ACT3");
        assertThat(AgentWorldState.changes(before, small)).as("작은 돈 변화는 사건이 아님").isEmpty();
        Map<String, Object> after = Map.of("coins", 5000L, "homes", 1L, "friends", 2L, "story", "1:A:ACT4");
        List<Map<String, Object>> changes = AgentWorldState.changes(before, after);
        assertThat(changes).extracting(c -> c.get("type"))
                .containsExactlyInAnyOrder("asset.acquired", "friend.added", "coins.changed", "story.advanced");
    }

    @Test
    @DisplayName("AI 추론 원문 키는 어디에 숨어 있어도 막는다")
    void 추론원문() {
        assertThat(AgentWorldState.containsForbidden(Map.of("fish", 3))).isFalse();
        assertThat(AgentWorldState.containsForbidden(Map.of("chainOfThought", "..."))).isTrue();
        assertThat(AgentWorldState.containsForbidden(Map.of("a", List.of(Map.of("raw_text", "x"))))).isTrue();
        assertThat(AgentWorldState.containsForbidden(Map.of("a", Map.of("Reasoning", "x")))).isTrue();
    }

    @Test
    @DisplayName("출처와 신뢰는 짝이다: 서버=사실, 실행기=본 것, AI=해석")
    void 신뢰() {
        assertThat(AgentWorldState.trustOf("server")).isEqualTo("fact");
        assertThat(AgentWorldState.trustOf("runner")).isEqualTo("observation");
        assertThat(AgentWorldState.trustOf("ai")).isEqualTo("interpretation");
    }
}
