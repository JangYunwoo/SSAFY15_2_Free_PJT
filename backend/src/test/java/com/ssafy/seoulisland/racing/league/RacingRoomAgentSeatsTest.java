package com.ssafy.seoulisland.racing.league;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.racing.league.RacingLeagueData.Ref;

/** 멀티 방 빈자리 AI = 에이전트 (DB 없이): 방장이 정한 AI 수 · 에이전트가 앞 자리부터 · 모자라면 이름만 있는 AI. */
class RacingRoomAgentSeatsTest {
    static final String MAP = "seoul-cityhall-short";
    static final Map<String, Integer> BALANCED = Map.of("topSpeed", 40, "acceleration", 40, "cornering", 40, "braking", 40, "control", 40);
    final Ref ref = RacingLeagueData.resolve("silver", MAP, LocalDate.now(RacingLeagueService.KST));

    RacingRoomMatch room(int capacity, int aiCount, List<RacingAgentDrivers.AgentDriver> pool) {
        RacingRoomMatch m = new RacingRoomMatch("ABCDEF", "테스트", "ARCADE", "silver", MAP, ref, 1, capacity, true, aiCount, 0);
        m.agentPool.addAll(pool);
        m.join(UUID.randomUUID(), "host", "kart-red", "default", BALANCED, 0);
        m.start(m.host, 0);
        return m;
    }

    static RacingAgentDrivers.AgentDriver agent(String name) {
        return new RacingAgentDrivers.AgentDriver(UUID.randomUUID(), name, null);
    }

    @Test
    void 정한_수만큼_에이전트가_빈자리에_앉는다() {
        var a = agent("솜이");
        var b = agent("모카");
        RacingRoomMatch m = room(6, 2, List.of(a, b, agent("남는")));
        assertThat(m.ai).hasSize(2);
        assertThat(m.ai).extracting(r -> r.id).containsExactly(a.id(), b.id());
        assertThat(m.ai).extracting(r -> r.nickname).containsExactly("솜이", "모카");
        assertThat(m.ai).allMatch(r -> r.bot && r.key().startsWith("ai:"));
        assertThat(m.summary().get("aiCount")).isEqualTo(2);
    }

    @Test
    void 정원까지_채우면_에이전트가_모자란_자리는_이름만_있는_AI() {
        var a = agent("솜이");
        RacingRoomMatch m = room(4, -1, List.of(a));
        assertThat(m.ai).hasSize(3);
        assertThat(m.ai.get(0).id).isEqualTo(a.id());
        assertThat(m.ai.get(1).id).isNull();
        assertThat(m.ai.get(2).id).isNull();
    }

    @Test
    void AI_0대면_사람만() {
        RacingRoomMatch m = room(4, 0, List.of(agent("솜이")));
        assertThat(m.ai).isEmpty();
    }
}
