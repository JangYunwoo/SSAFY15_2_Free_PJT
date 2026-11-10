package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.mvp.ApiProblem;

/** 기억 계산 (DB 없이): 민감 정보 · 만료 · 관련성 · 회상 점수 · 믿음 표시 */
class AgentMemoryTest {

    private static final Instant NOW = Instant.parse("2026-11-07T00:00:00Z");

    private static AgentMemory.Memory memory(String kind, String origin, String content, UUID counterpart, int importance, Duration age,
            Map<String, Object> facts) {
        return new AgentMemory.Memory(1, kind, origin, "x", counterpart, content, facts, importance, NOW.minus(age), null, 0);
    }

    @Test
    @DisplayName("전화 · 이메일 · 주민번호 · 계좌 · 비밀번호 · 주소 같은 말은 민감 정보로 본다")
    void 민감정보() {
        assertThat(AgentMemory.sensitive("내 번호 010-1234-5678 이야")).isTrue();
        assertThat(AgentMemory.sensitive("메일은 abc@test.com")).isTrue();
        assertThat(AgentMemory.sensitive("900101-1234567")).isTrue();
        assertThat(AgentMemory.sensitive("비밀번호 알려줄게")).isTrue();
        assertThat(AgentMemory.sensitive("우리 집 주소는 비밀")).isTrue();
        assertThat(AgentMemory.sensitive("오늘 낚시 3마리 잡았어")).isFalse();
    }

    @Test
    @DisplayName("사소한 대화는 3일, 중요한 대화는 14일, 큰 사건은 1년 · 사실 · 관계 · 절차는 만료 없음")
    void 만료() {
        assertThat(AgentMemory.expiry("conversation", 2, NOW)).isEqualTo(NOW.plus(Duration.ofDays(3)));
        assertThat(AgentMemory.expiry("conversation", 5, NOW)).isEqualTo(NOW.plus(Duration.ofDays(14)));
        assertThat(AgentMemory.expiry("episode", 8, NOW)).isEqualTo(NOW.plus(Duration.ofDays(365)));
        assertThat(AgentMemory.expiry("fact", 5, NOW)).isNull();
        assertThat(AgentMemory.expiry("relation", 5, NOW)).isNull();
    }

    @Test
    @DisplayName("AI 요약은 summary 종류 · ai 출처로만, 직접 경험을 주장할 수 없다")
    void 요약규칙() {
        assertThatThrownBy(() -> AgentMemory.validate(new AgentMemory.MemoryRequest("summary", "direct", "day.summary", null, "오늘 요약", null, 3, null)))
                .isInstanceOf(ApiProblem.class);
        assertThatThrownBy(() -> AgentMemory.validate(new AgentMemory.MemoryRequest("episode", "ai", "x", null, "AI 가 지어낸 사건", null, 3, null)))
                .isInstanceOf(ApiProblem.class);
        AgentMemory.validate(new AgentMemory.MemoryRequest("summary", "ai", "day.summary", null, "오늘 요약", null, 3, null));
    }

    @Test
    @DisplayName("관련성은 글자 묶음 겹침: 조사가 달라도 같은 낱말이면 높다")
    void 관련성() {
        assertThat(AgentMemory.similarity("낚시 어땠어", "어제 한강에서 낚시를 했다")).isGreaterThan(0.3);
        assertThat(AgentMemory.similarity("집 샀어?", "레이싱에서 졌다")).isZero();
    }

    @Test
    @DisplayName("회상 점수: 같은 상대 · 관련 있음 · 중요 · 최근이 위로, 방금 꺼낸 기억은 반복 감점")
    void 점수() {
        UUID friend = UUID.randomUUID();
        AgentMemory.Memory withFriend = memory("relation", "direct", "친구와 낚시를 같이 했다", friend, 5, Duration.ofHours(2), Map.of());
        AgentMemory.Memory old = memory("episode", "direct", "낚시로 큰 고기를 잡았다", null, 5, Duration.ofDays(20), Map.of());
        AgentMemory.Memory unrelated = memory("episode", "direct", "레이싱에서 졌다", null, 5, Duration.ofHours(1), Map.of());
        double a = AgentMemory.score("낚시", withFriend, friend, 1, NOW);
        double b = AgentMemory.score("낚시", old, friend, 1, NOW);
        double c = AgentMemory.score("낚시", unrelated, friend, 1, NOW);
        assertThat(a).isGreaterThan(b).isGreaterThan(c);
        AgentMemory.Memory repeated = new AgentMemory.Memory(1, "relation", "direct", "x", friend, "친구와 낚시를 같이 했다", Map.of(), 5,
                NOW.minus(Duration.ofHours(2)), NOW.minus(Duration.ofMinutes(5)), 3);
        assertThat(AgentMemory.score("낚시", repeated, friend, 1, NOW)).isLessThan(a);
    }

    @Test
    @DisplayName("믿음 표시: 사실 기억은 원장과 같으면 verified · 다르면 stale, AI 요약 · 상대 말 · 소문은 그대로 구분")
    void 믿음() {
        Map<String, Object> ledger = Map.of("homes", 1L, "coins", 500L);
        assertThat(AgentMemory.trust(memory("fact", "direct", "집이 있다", null, 5, Duration.ZERO, Map.of("homes", 1)), ledger)).isEqualTo("verified");
        assertThat(AgentMemory.trust(memory("fact", "direct", "집이 두 채", null, 5, Duration.ZERO, Map.of("homes", 2)), ledger)).isEqualTo("stale");
        assertThat(AgentMemory.trust(memory("summary", "ai", "부자가 됐다", null, 5, Duration.ZERO, Map.of()), ledger)).isEqualTo("interpretation");
        assertThat(AgentMemory.trust(memory("conversation", "claim", "상대가 우승했대", null, 5, Duration.ZERO, Map.of()), ledger)).isEqualTo("claim");
        assertThat(AgentMemory.trust(memory("episode", "rumor", "누가 슈퍼카 샀대", null, 5, Duration.ZERO, Map.of()), ledger)).isEqualTo("rumor");
    }
}
