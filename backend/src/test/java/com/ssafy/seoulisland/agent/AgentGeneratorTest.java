package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 자동 생성기 규칙 (DB 없이): 초안 100개가 모두 검사를 통과하고, 겹치지 않으며, 모순이 없다 */
class AgentGeneratorTest {

    private final AgentGenerator generator = new AgentGenerator(null, null, null, null, null);

    @Test
    @DisplayName("규칙 생성기 초안 100개: 서버 카드 검사 · 목표 실현성 · 성향 다양성 · 기존과 겹침 검사를 모두 통과")
    void 백개() {
        Random rng = new Random(42);
        List<Map<String, Object>> existing = new ArrayList<>();
        Set<String> names = new HashSet<>();
        int made = 0;
        for (int i = 0; i < 100; i++) {
            Map<String, Object> draft = null;
            for (int attempt = 0; attempt < 50 && draft == null; attempt++) {
                Map<String, Object> c = generator.ruleDraft(rng);
                if (generator.check(c, existing, names).isEmpty()) draft = c;
            }
            assertThat(draft).as("초안 %d", i).isNotNull();
            Map<String, Object> card = AgentCardRules.normalize(draft);
            assertThat(AgentGenerator.FEASIBLE.matcher((String) card.get("wish")).matches()).isTrue();
            names.add(AgentGenerator.normalizeName((String) card.get("nickname")));
            existing.add(card);
            made++;
        }
        assertThat(made).isEqualTo(100);
        assertThat(names).hasSize(100);
    }

    @Test
    @DisplayName("검사: 이룰 수 없는 목표 · 비슷한 성향 · 금칙어 · 이미 있는 닉네임(비슷한 글자 포함) · 기존과 거의 같은 카드는 거절")
    void 검사() {
        Map<String, Object> base = new java.util.HashMap<>(AgentCardRulesTest.valid());
        assertThat(generator.check(base, List.of(), Set.of())).isEmpty();
        Map<String, Object> space = new java.util.HashMap<>(base);
        space.put("wish", "우주여행");
        assertThat(generator.check(space, List.of(), Set.of())).anyMatch(p -> p.contains("이룰 수 없거나"));
        Map<String, Object> flat = new java.util.HashMap<>(base);
        flat.put("stats", Map.of("life", 50, "story", 52, "minigame", 49, "social", 51, "explore", 50));
        assertThat(generator.check(flat, List.of(), Set.of())).anyMatch(p -> p.contains("비슷함"));
        Map<String, Object> admin = new java.util.HashMap<>(base);
        admin.put("nickname", "운영자봇");
        assertThat(generator.check(admin, List.of(), Set.of())).anyMatch(p -> p.contains("금칙어"));
        assertThat(generator.check(base, List.of(), Set.of(AgentGenerator.normalizeName("새 친구")))).anyMatch(p -> p.contains("닉네임"));
        assertThat(generator.check(base, List.of(AgentCardRules.normalize(base)), Set.of())).anyMatch(p -> p.contains("거의 같음"));
    }

    @Test
    @DisplayName("비슷한 에이전트: 같은 목표 · 취향 근처지만 이름과 성향은 달라진다 · 일부만 다시: 지정한 칸만 바뀐다")
    void 비슷하게_일부만() {
        Map<String, Object> base = AgentCardRules.normalize(new java.util.HashMap<>(AgentCardRulesTest.valid()));
        Map<String, Object> similar = generator.similar(base, new Random(1));
        assertThat(similar.get("wish")).isEqualTo(base.get("wish"));
        assertThat(similar.get("nickname")).isNotEqualTo(base.get("nickname"));
        Map<String, Object> partial = generator.partial(base, List.of("speech"), new Random(2));
        assertThat(partial.get("wish")).isEqualTo(base.get("wish"));
        assertThat(partial.get("stats")).isEqualTo(base.get("stats"));
    }

    @Test
    @DisplayName("성향과 실제 행동 분포의 일치도: 같으면 1, 전혀 다르면 낮다")
    void 일치도() {
        Map<String, Object> stats = Map.of("life", 80, "story", 5, "minigame", 5, "social", 5, "explore", 5);
        assertThat(AgentGenerator.score(stats, Map.of("life", 80L, "story", 5L, "minigame", 5L, "social", 5L, "explore", 5L))).isEqualTo(1.0);
        assertThat(AgentGenerator.score(stats, Map.of("minigame", 100L))).isLessThan(0.2);
        assertThat(AgentGenerator.score(stats, Map.of())).isZero();
    }
}
