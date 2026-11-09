package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.agent.AgentContentPlan.Tier;

/** 콘텐츠 인구 계획 (작업지시 1번): 활성 콘텐츠 3명 이상 · 부하가 높으면 활성 수를 줄임 · 사람이 있으면 늘 활성 · 20분마다 순환 */
class AgentContentPlanTest {

    static Map<String, Object> row(String id, String type, int capacity, int reserve, int humans, int agents, int desired) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("placeId", id);
        m.put("type", type);
        m.put("capacity", capacity);
        m.put("humanReserve", reserve);
        m.put("humans", humans);
        m.put("agents", agents);
        m.put("desiredAgents", desired);
        return m;
    }

    static List<Map<String, Object>> island(int humansAtClaw) {
        List<Map<String, Object>> rows = new ArrayList<>();
        for (String g : List.of("karaoke", "claw", "kpop", "stairs", "conductor", "factory", "parade", "locks", "homerun"))
            rows.add(row("mini:" + g, "minigame", 6, 1, g.equals("claw") ? humansAtClaw : 0, 0, 1));
        rows.add(row("shop:casino", "casino", 16, 4, 0, 0, 2));
        for (int f = 1; f <= 3; f++) rows.add(row("shop:farmtower:" + f, "farm", 8, 2, 0, 0, 1));
        rows.add(row("shop:furniture", "shop", 4, 1, 0, 0, 1));
        return rows;
    }

    static long active(List<Map<String, Object>> rows) {
        return rows.stream().filter(r -> Boolean.TRUE.equals(r.get("active"))).count();
    }

    @Test
    @DisplayName("부하 단계: p99 50ms · CPU 60% 부터 HIGH, 100ms · 80% 부터 CRITICAL, 모르면 NORMAL")
    void 단계() {
        assertThat(AgentContentPlan.tier(null, null)).isEqualTo(Tier.NORMAL);
        assertThat(AgentContentPlan.tier(30.0, 0.4)).isEqualTo(Tier.NORMAL);
        assertThat(AgentContentPlan.tier(55.0, 0.4)).isEqualTo(Tier.HIGH);
        assertThat(AgentContentPlan.tier(30.0, 0.65)).isEqualTo(Tier.HIGH);
        assertThat(AgentContentPlan.tier(120.0, 0.1)).isEqualTo(Tier.CRITICAL);
        assertThat(AgentContentPlan.tier(10.0, 0.85)).isEqualTo(Tier.CRITICAL);
    }

    @Test
    @DisplayName("평소: 에이전트가 넉넉하면 순환 콘텐츠 13곳 모두 활성, 활성마다 최소 3명 (수용 · 사람 몫 안), 가게는 계획 밖")
    void 평소() {
        List<Map<String, Object>> rows = island(0);
        Map<String, Object> plan = AgentContentPlan.apply(rows, Tier.NORMAL, 150, Instant.parse("2026-11-08T03:00:00Z"));
        assertThat(active(rows)).isEqualTo(13);
        assertThat(plan).containsEntry("maxActive", 13).containsEntry("tier", "NORMAL");
        for (Map<String, Object> r : rows) {
            if ("shop".equals(r.get("type"))) { assertThat(r).doesNotContainKey("active"); continue; }
            assertThat(((Number) r.get("desiredAgents")).intValue()).as(String.valueOf(r.get("placeId"))).isGreaterThanOrEqualTo(3);
            assertThat(r).containsEntry("status", "UNDER");
        }
    }

    @Test
    @DisplayName("부하가 높으면 콘텐츠당 3명은 지키고 활성 수를 줄인다 (HIGH 6 · CRITICAL 3) · 비활성은 PAUSED · 에이전트가 적으면 그만큼만")
    void 부하() {
        List<Map<String, Object>> high = island(0);
        AgentContentPlan.apply(high, Tier.HIGH, 150, Instant.EPOCH);
        assertThat(active(high)).isEqualTo(6);
        assertThat(high.stream().filter(r -> "PAUSED".equals(r.get("status")))).hasSize(7)
                .allSatisfy(r -> assertThat(r).containsEntry("desiredAgents", 0));
        assertThat(high.stream().filter(r -> Boolean.TRUE.equals(r.get("active"))))
                .allSatisfy(r -> assertThat(((Number) r.get("desiredAgents")).intValue()).isGreaterThanOrEqualTo(3));

        List<Map<String, Object>> critical = island(0);
        AgentContentPlan.apply(critical, Tier.CRITICAL, 150, Instant.EPOCH);
        assertThat(active(critical)).isEqualTo(3);

        List<Map<String, Object>> few = island(0);
        Map<String, Object> plan = AgentContentPlan.apply(few, Tier.NORMAL, 7, Instant.EPOCH);
        assertThat(active(few)).as("7명이면 3명씩 2곳만").isEqualTo(2);
        assertThat(plan).containsEntry("maxActive", 2);
    }

    @Test
    @DisplayName("사람이 있는 콘텐츠는 상한과 상관없이 활성, 사람 몫을 빼고 남는 자리까지만 에이전트")
    void 사람() {
        List<Map<String, Object>> rows = island(4);
        AgentContentPlan.apply(rows, Tier.CRITICAL, 3, Instant.EPOCH);
        Map<String, Object> claw = rows.stream().filter(r -> "mini:claw".equals(r.get("placeId"))).findFirst().orElseThrow();
        assertThat(claw).containsEntry("active", true);
        assertThat(((Number) claw.get("desiredAgents")).intValue()).as("수용 6 - 사람 4 = 2자리").isEqualTo(2);
        assertThat(active(rows)).as("사람 있는 곳 + 상한 1(3명/3)").isEqualTo(1);
    }

    @Test
    @DisplayName("순환: 같은 20분 안엔 같은 콘텐츠, 창이 바뀌면 활성 콘텐츠가 바뀐다 (한 콘텐츠에 고정되지 않음)")
    void 순환() {
        Instant t = Instant.parse("2026-11-08T03:00:00Z");
        List<String> a = activeIds(t), same = activeIds(t.plusSeconds(60)), next = activeIds(t.plusSeconds(20 * 60));
        assertThat(same).isEqualTo(a);
        boolean changed = false;
        Instant w = t;
        for (int i = 1; i <= 6 && !changed; i++) changed = !activeIds(w = w.plusSeconds(20 * 60)).equals(a);
        assertThat(changed).as("몇 창 안에 활성 조합이 바뀜 " + next).isTrue();
    }

    static List<String> activeIds(Instant at) {
        List<Map<String, Object>> rows = island(0);
        AgentContentPlan.apply(rows, Tier.CRITICAL, 150, at);
        return rows.stream().filter(r -> Boolean.TRUE.equals(r.get("active"))).map(r -> String.valueOf(r.get("placeId"))).sorted().toList();
    }
}
