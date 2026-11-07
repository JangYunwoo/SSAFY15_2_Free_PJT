package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 행동 프로필 · 사람 집단 패턴 (로드맵 15단계) */
class AgentProfileTest {

    private final AgentGenerator generator = new AgentGenerator(null, null, null, null, null);

    @Test
    @DisplayName("규칙 생성기 200개: 행동 프로필이 카드 검사를 통과하고 성격과 모순되지 않으며 서로 다르다")
    @SuppressWarnings("unchecked")
    void 프로필_다양성() {
        Random rng = new Random(11);
        Set<String> shapes = new HashSet<>();
        Set<Object> finals = new HashSet<>(), tiers = new HashSet<>();
        for (int i = 0; i < 200; i++) {
            Map<String, Object> draft = generator.ruleDraft(rng);
            Map<String, Object> card = AgentCardRules.normalize(draft);
            Map<String, Object> p = (Map<String, Object>) card.get("profile");
            assertThat(p).isNotNull();
            List<String> fav = (List<String>) p.get("favorites"), dislikes = (List<String>) card.get("dislikes");
            assertThat(fav).isNotEmpty();
            for (String d : dislikes) assertThat(fav).doesNotContain(d);
            if ("never".equals(card.get("casino"))) assertThat(fav).doesNotContain("casino");
            shapes.add(fav + "|" + p.get("repeatLimit") + "|" + p.get("activeHours"));
            finals.add(((Map<String, Object>) p.get("carGoal")).get("final"));
            tiers.add(((Map<String, Object>) p.get("homeGoal")).get("tier"));
        }
        assertThat(shapes.size()).as("평균으로 모이지 않음").isGreaterThan(60);
        assertThat(finals).hasSizeGreaterThanOrEqualTo(3);
        assertThat(tiers).hasSizeGreaterThanOrEqualTo(2);
    }

    @Test
    @DisplayName("사람 시간대 분포에서 접속 시간을 뽑는다 (밤에 몰린 집단이면 대부분 밤)")
    @SuppressWarnings("unchecked")
    void 사람분포() {
        List<Double> hourly = new ArrayList<>();
        for (int h = 0; h < 24; h++) hourly.add(h == 21 ? 10.0 : 0.01);
        Map<String, Object> pop = Map.of("usable", true, "hourly", hourly, "sessionMinutes", Map.of("p25", 30, "median", 45, "p75", 60));
        Random rng = new Random(3);
        int night = 0;
        for (int i = 0; i < 100; i++) {
            Map<String, Object> card = generator.ruleDraft(rng);
            Map<String, Object> p = AgentProfile.draw(card, pop, rng);
            List<Integer> hours = (List<Integer>) p.get("activeHours");
            if (AgentProfileTest.covers(hours.get(0), hours.get(1), 21)) night++;
            int minutes = (Integer) p.get("sessionMinutes");
            assertThat(minutes).isBetween(30, 120);
        }
        assertThat(night).isGreaterThan(80);
    }

    static boolean covers(int s, int e, int h) {
        return s <= e ? h >= s && h < e : h >= s || h < e;
    }

    @Test
    @DisplayName("프로필 모순 거절: 싫어하는 걸 선호 · 카지노 안 하는데 선호 · 저축왕 spender · 위험 회피 bold 대출")
    void 모순() {
        Map<String, Object> base = new HashMap<>(AgentCardRulesTest.valid());
        Map<String, Object> ok = new HashMap<>(Map.of("activeHours", List.of(19, 23), "favorites", List.of("fishing"), "rare", List.of("casino")));
        base.put("profile", ok);
        assertThat(AgentCardRules.normalize(base)).containsKey("profile");
        Map<String, Object> bad = new HashMap<>(ok);
        bad.put("favorites", List.of("casino"));
        bad.put("rare", List.of());
        base.put("profile", bad);
        assertThatThrownBy(() -> AgentCardRules.normalize(base)).hasMessageContaining("선호");
        Map<String, Object> saver = new HashMap<>(ok);
        saver.put("spendingStyle", "spender");
        Map<String, Object> rich = new HashMap<>(AgentCardRulesTest.valid());
        rich.put("saving", 90);
        rich.put("profile", saver);
        assertThatThrownBy(() -> AgentCardRules.normalize(rich)).hasMessageContaining("spender");
        Map<String, Object> unknown = new HashMap<>(ok);
        unknown.put("favorites", List.of("skydiving"));
        base.put("profile", unknown);
        assertThatThrownBy(() -> AgentCardRules.normalize(base)).hasMessageContaining("게임에 없는");
    }

    @Test
    @DisplayName("주 단위 갱신은 지난주 70% + 이번 주 30% · 활동 분포 거리 · 실제 유저 한 명과 지나치게 같은 프로필 경고")
    void 집단패턴() {
        Map<String, Object> prev = Map.of("activityMix", Map.of("fishing", 0.5, "minigame", 0.5), "hourly", List.of(1.0, 0.0));
        Map<String, Object> cur = Map.of("activityMix", Map.of("fishing", 0.0, "minigame", 1.0, "chat", 0.2), "hourly", List.of(0.0, 1.0));
        Map<String, Object> b = AgentPopulation.blend(prev, cur);
        assertThat((Map<String, Object>) b.get("activityMix")).containsEntry("fishing", 0.35).containsEntry("minigame", 0.65).containsEntry("chat", 0.2);
        assertThat((List<Object>) b.get("hourly")).containsExactly(0.7, 0.3);
        assertThat(AgentPopulation.distance(Map.of("fishing", 1.0), Map.of("minigame", 1.0))).isEqualTo(1.0);
        assertThat(AgentPopulation.distance(Map.of("fishing", 0.5, "chat", 0.5), Map.of("fishing", 0.5, "chat", 0.5))).isEqualTo(0.0);
        List<double[]> humans = new ArrayList<>();
        for (int i = 0; i < 30; i++) humans.add(new double[] { 0.3, 0.2, 0.2, 0.1, 0.1, 0.05, 0.0, 0.05 });
        humans.add(new double[] { 0, 0, 0, 0, 0, 0, 1.0, 0 }); // 카지노만 하는 한 사람 (흔하지 않은 패턴)
        assertThat(AgentPopulation.tooSimilar(new double[] { 0, 0, 0, 0, 0, 0, 0.99, 0.01 }, humans)).isEqualTo(1);
        assertThat(AgentPopulation.tooSimilar(new double[] { 0.3, 0.2, 0.2, 0.1, 0.1, 0.05, 0.0, 0.05 }, humans)).as("흔한 패턴은 경고 아님").isZero();
        assertThat(HumanBehaviorAnalysis.activityOfPlace("MINI:kart")).isEqualTo("minigame");
        assertThat(HumanBehaviorAnalysis.activityOfPlace("SHOP:noryangjin")).isEqualTo("fishing");
        assertThat(HumanBehaviorAnalysis.activityOfPlace("SHOP:clothes")).isEqualTo("shopping");
        assertThat(AgentPopulation.activityOf("sell")).isEqualTo("fishing");
    }
}
