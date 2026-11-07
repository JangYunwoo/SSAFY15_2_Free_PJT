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
    @DisplayName("생활형 · 게임형 랜덤 100개씩: 가장 높은 성향이 각각 생활 · 게임, 게임형은 미니게임 · 레이싱을, 생활형은 낚시 · 농사를 더 좋아한다")
    void 생활형_게임형_분포() {
        int lifeTop = 0, gameTop = 0, lifeLikesLife = 0, gameLikesGame = 0;
        for (long seed = 0; seed < 100; seed++) {
            Map<String, Object> life = AgentCardRules.normalize(generator.ruleDraft(new Random(seed), "life"));
            Map<String, Object> game = AgentCardRules.normalize(generator.ruleDraft(new Random(seed + 1000), "game"));
            if (top(life).equals("life")) lifeTop++;
            if (top(game).equals("minigame")) gameTop++;
            if (((List<?>) life.get("likes")).stream().anyMatch(x -> List.of("fishing", "farming").contains(x))) lifeLikesLife++;
            if (((List<?>) game.get("likes")).stream().anyMatch(x -> List.of("minigame", "kart").contains(x))) gameLikesGame++;
            assertThat(stat(life, "life")).isGreaterThan(stat(life, "minigame"));
            assertThat(stat(game, "minigame")).isGreaterThan(stat(game, "life"));
            assertThat(AgentNicknames.digitTail((String) life.get("nickname"))).isFalse();
            assertThat(AgentNicknames.digitTail((String) game.get("nickname"))).isFalse();
        }
        assertThat(lifeTop).isEqualTo(100);
        assertThat(gameTop).isEqualTo(100);
        assertThat(lifeLikesLife).isGreaterThan(70);
        assertThat(gameLikesGame).isGreaterThan(70);
    }

    @Test
    @DisplayName("행동 프로필 비교: 같은 값이면 바뀐 칸이 없고, 다른 값만 전 · 후로 나온다")
    void 프로필_차이() {
        Map<String, Object> before = Map.of("activeHours", List.of(19, 23), "sessionMinutes", 40);
        assertThat(AgentGenerator.profileChanges(before, Map.of("activeHours", List.of(19, 23), "sessionMinutes", 40))).isEmpty();
        List<Map<String, Object>> changes = AgentGenerator.profileChanges(before, Map.of("activeHours", List.of(8, 12), "sessionMinutes", 40));
        assertThat(changes).singleElement().satisfies(c -> {
            assertThat(c).containsEntry("field", "activeHours").containsEntry("label", "접속 시간대");
            assertThat(c.get("after")).isEqualTo(List.of(8, 12));
        });
    }

    private static String top(Map<String, Object> card) {
        return AgentCardRules.STATS.stream().max((a, b) -> Integer.compare(stat(card, a), stat(card, b))).orElseThrow();
    }

    @SuppressWarnings("unchecked")
    private static int stat(Map<String, Object> card, String key) {
        return ((Number) ((Map<String, Object>) card.get("stats")).get(key)).intValue();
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
