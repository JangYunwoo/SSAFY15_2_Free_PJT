package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.agent.AgentNicknameCleanup.Agent;

/** 숫자 꼬리 닉네임 정리 규칙 · 외국인 30% 목표 (작업지시 5번) */
class AgentNicknameCleanupTest {

    static Agent agent(String nick) {
        return new Agent(UUID.randomUUID(), "login" + nick.hashCode(), nick);
    }

    @Test
    @DisplayName("끝 숫자 떼기: 하늘97 → 하늘 · Emma23 → Emma · 바다_11 → 바다 · 중간 숫자는 그대로")
    void 떼기() {
        assertThat(AgentNicknameCleanup.strip("하늘97")).isEqualTo("하늘");
        assertThat(AgentNicknameCleanup.strip("Emma23")).isEqualTo("Emma");
        assertThat(AgentNicknameCleanup.strip("바다_11")).isEqualTo("바다");
        assertThat(AgentNicknameCleanup.strip("2호선팬")).isEqualTo("2호선팬");
    }

    @Test
    @DisplayName("규칙: 떼서 겹치지 않으면 strip, 겹치거나 숫자만 남으면 숫자 없는 새 이름(new), 정한 새 이름끼리도 안 겹침")
    void 규칙() {
        AgentNicknameCleanup c = new AgentNicknameCleanup(null, null);
        List<Agent> agents = List.of(agent("하늘97"), agent("Moss42"), agent("Moss9"), agent("12345"));
        List<String> existing = new ArrayList<>(List.of("하늘97", "Moss42", "Moss9", "12345", "구름"));
        List<Map<String, Object>> plan = c.plan(agents, existing, 7);
        assertThat(plan.get(0)).containsEntry("rule", "strip").containsEntry("proposed", "하늘");
        assertThat(plan.get(1)).as("Moss9 가 아직 있어 Moss 는 숫자만 다른 이름 → 새 이름").containsEntry("rule", "new");
        assertThat(plan.get(2)).as("앞사람이 새 이름으로 바뀐 뒤엔 Moss 를 쓸 수 있음").containsEntry("rule", "strip").containsEntry("proposed", "Moss");
        assertThat(plan.get(3)).as("숫자만 → 새 이름").containsEntry("rule", "new");
        List<String> proposed = plan.stream().map(m -> (String) m.get("proposed")).toList();
        assertThat(proposed).doesNotHaveDuplicates().allSatisfy(n -> assertThat(AgentNicknames.digitTail(n)).isFalse())
                .allSatisfy(n -> assertThat(n).doesNotMatch(".*[0-9]$"));
        assertThat(c.plan(agents, existing, 7)).as("같은 seed 면 같은 결과 (미리보기 = 적용)").isEqualTo(plan);
    }

    @Test
    @DisplayName("외국인 목표 30%: 모자라면 더, 넘치면 덜, 비슷하면 30% · 뽑기 결과 비율도 그쪽으로")
    void 외국인() {
        assertThat(AgentIdentity.foreignChance(null)).isEqualTo(0.30);
        assertThat(AgentIdentity.foreignChance(0.15)).isGreaterThan(0.6);
        assertThat(AgentIdentity.foreignChance(0.40)).isEqualTo(0.1);
        assertThat(AgentIdentity.foreignChance(0.30)).isEqualTo(0.30);
        Random rng = new Random(1);
        int foreign = 0;
        for (int i = 0; i < 3000; i++) if (!"ko-KR".equals(AgentIdentity.draw(rng, 0.30).get("locale"))) foreign++;
        assertThat(foreign / 3000.0).isBetween(0.27, 0.33);
    }
}
