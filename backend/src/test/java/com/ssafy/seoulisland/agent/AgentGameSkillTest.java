package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.agent.AgentGameSkill.Skill;

/** 에이전트 게임 실력 성장 (작업지시 3번): 실제 지표로 · 구간 상한 · 판당 · 하루 상한 · 잠수 무시 · 행동 능력으로 바뀜 */
class AgentGameSkillTest {

    static Skill skill(String tier, double level, int samples) {
        return new Skill(tier, level, AgentGameSkill.CAPS.get(tier), samples, 0, null);
    }

    @Test
    @DisplayName("시연: 모든 에이전트가 같은 중간 실력 (DB 실력 기록을 읽지도 지우지도 않음) · 끄면 각자 실력")
    void 시연중간실력() {
        org.springframework.jdbc.core.simple.JdbcClient db = org.mockito.Mockito.mock(org.springframework.jdbc.core.simple.JdbcClient.class);
        AgentGameSkill skills = new AgentGameSkill(db, tools.jackson.databind.json.JsonMapper.builder().build());
        skills.demo(com.ssafy.seoulisland.demo.CompanionDemo.of(true));
        Map<String, Object> a = skills.battleProfile(UUID.randomUUID()), b = skills.battleProfile(UUID.randomUUID());
        assertThat(a).isEqualTo(b).containsEntry("tier", "intermediate").containsEntry("level", 0.5);
        assertThat(a).containsAllEntriesOf(AgentGameSkill.battleParams(0.5));
        org.mockito.Mockito.verifyNoInteractions(db);
    }

    @Test
    @DisplayName("구간은 id 로 고정 · 초급 40% · 중급 40% · 고급 20% 쯤 섞인다")
    void 구간() {
        Map<String, Integer> count = new HashMap<>();
        for (int i = 0; i < 2000; i++) count.merge(AgentGameSkill.tierOf(UUID.randomUUID()), 1, Integer::sum);
        assertThat(count.get("beginner")).isBetween(650, 950);
        assertThat(count.get("intermediate")).isBetween(650, 950);
        assertThat(count.get("advanced")).isBetween(280, 520);
        UUID one = UUID.randomUUID();
        assertThat(AgentGameSkill.tierOf(one)).isEqualTo(AgentGameSkill.tierOf(one));
    }

    @Test
    @DisplayName("성적: 1등 · 끝까지 생존 · 피해 150 이면 1, 꼴찌 · 바로 탈락 · 피해 0 이면 0")
    void 성적() {
        assertThat(AgentGameSkill.battlePerformance(1, 8, 300, 300, 200)).isEqualTo(1.0);
        assertThat(AgentGameSkill.battlePerformance(8, 8, 0, 300, 0)).isEqualTo(0.0);
        assertThat(AgentGameSkill.battlePerformance(4, 8, 150, 300, 75)).isBetween(0.4, 0.6);
    }

    @Test
    @DisplayName("성장: 기대보다 잘하면 오르고 못하면 내림 · 판당 상한 · 하루 상한 · 구간 상한 · 판이 쌓이면 천천히")
    void 성장() {
        Skill s = skill("intermediate", 0.30, 0);
        double up = AgentGameSkill.next(s, 1.0, 0);
        double down = AgentGameSkill.next(s, 0.0, 0);
        assertThat(up).isGreaterThan(0.30).isLessThanOrEqualTo(0.30 + AgentGameSkill.STEP_MAX);
        assertThat(down).isLessThan(0.30);
        assertThat(AgentGameSkill.next(s, 1.0, AgentGameSkill.DAY_GAIN_MAX)).as("하루 상한이면 안 오름").isEqualTo(0.30);
        assertThat(AgentGameSkill.next(skill("beginner", 0.349, 0), 1.0, 0)).as("초급 상한 0.35").isLessThanOrEqualTo(0.35);
        double fresh = AgentGameSkill.next(skill("advanced", 0.5, 0), 1.0, 0) - 0.5;
        double veteran = AgentGameSkill.next(skill("advanced", 0.5, 400), 1.0, 0) - 0.5;
        assertThat(veteran).isLessThan(fresh);
    }

    @Test
    @DisplayName("반영 안 함: 일찍 나감 · 교전 없이 30초 안에 끝 (잠수 · 고의 패배 의심)")
    void 무시() {
        assertThat(AgentGameSkill.ignoreReason(true, 200, true)).isEqualTo("LEFT_EARLY");
        assertThat(AgentGameSkill.ignoreReason(false, 10, false)).isEqualTo("NO_ENGAGEMENT");
        assertThat(AgentGameSkill.ignoreReason(false, 120, false)).isNull();
        assertThat(AgentGameSkill.ignoreReason(true, 5, false)).isNull();
    }

    @Test
    @DisplayName("실력 → 행동 능력: 레벨이 오르면 반응이 빨라지고 조준 오차가 줄고 연사가 길어진다 (승률을 직접 건드리지 않음)")
    void 행동() {
        Map<String, Object> low = AgentGameSkill.battleParams(0.0), high = AgentGameSkill.battleParams(1.0);
        assertThat((Integer) high.get("reactionMs")).isLessThan((Integer) low.get("reactionMs"));
        assertThat((Double) high.get("aimError")).isLessThan((Double) low.get("aimError"));
        assertThat((Integer) high.get("burstMs")).isGreaterThan((Integer) low.get("burstMs"));
        assertThat((Integer) high.get("reactionMs")).as("최고 레벨도 사람 반응 속도 수준").isGreaterThanOrEqualTo(500);
    }
}
