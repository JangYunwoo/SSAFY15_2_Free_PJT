package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 관계 판정 규칙 (DB 없이) */
class AgentSocietyTest {

    @Test
    @DisplayName("친구는 게임 친구 수락, 단골은 같이 놀기 + 대화 3번, 라이벌은 경쟁 3번, 팀은 같이 놀기 5번")
    void 관계규칙() {
        assertThat(AgentSociety.kinds(false, 0, 0, 0)).isEmpty();
        assertThat(AgentSociety.kinds(true, 0, 0, 0)).containsExactly("friend");
        assertThat(AgentSociety.kinds(false, 1, 2, 0)).containsExactly("regular");
        assertThat(AgentSociety.kinds(false, 0, 0, 3)).containsExactly("rival");
        assertThat(AgentSociety.kinds(true, 5, 0, 3)).containsExactly("friend", "regular", "rival", "team");
    }

    @Test
    @DisplayName("약속 완료·복구는 신뢰를 올리고 실패·안 옴은 내린다")
    void 약속신뢰() {
        assertThat(AgentSociety.promiseTrust(Map.of("accepted", 1L, "completed", 2L))).isEqualTo(11);
        assertThat(AgentSociety.promiseTrust(Map.of("failed", 1L, "no_show", 1L, "repaired", 1L))).isEqualTo(-8);
    }
}
