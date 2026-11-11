package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 7단계 타임라인: 저장된 목표 상태 ↔ 지금 소유 사실 판정 (DB 없는 단위 시험) */
class AgentAiTimelineGoalFactTest {

    @Test
    @DisplayName("판정표: ACTIVE+1 · DONE+1 · ACTIVE+0 · DONE+0 · 목표 없음 · 소유 확인 불가")
    void 판정표() {
        assertThat(AgentAiTimeline.goalFact("ACTIVE", 1, 1L)).containsEntry("code", "CONDITION_MET_PENDING_UPDATE").containsEntry("conditionMet", true);
        assertThat(AgentAiTimeline.goalFact("BLOCKED", 1, 2L)).containsEntry("code", "CONDITION_MET_PENDING_UPDATE");
        assertThat(AgentAiTimeline.goalFact("DONE", 1, 1L)).containsEntry("code", "DONE_AND_OWNED");
        assertThat(AgentAiTimeline.goalFact("ACTIVE", 1, 0L)).containsEntry("code", "IN_PROGRESS").containsEntry("conditionMet", false);
        assertThat(AgentAiTimeline.goalFact("DONE", 1, 0L)).containsEntry("code", "DONE_BUT_NOT_OWNED_NOW").containsEntry("storedStatus", "DONE");
        assertThat(AgentAiTimeline.goalFact(null, 1, 0L)).containsEntry("code", "NO_GOAL_RECORD");
        assertThat(AgentAiTimeline.goalFact(null, 1, 1L)).containsEntry("code", "CONDITION_MET_NO_GOAL_RECORD");
        assertThat(AgentAiTimeline.goalFact("ACTIVE", 2, 1L)).as("필요한 집 수(homesAtLeast)를 따른다").containsEntry("code", "IN_PROGRESS");
        assertThat(AgentAiTimeline.goalFact("ABANDONED", 1, 1L)).containsEntry("code", "OTHER");
        assertThat(AgentAiTimeline.goalFact("ACTIVE", 1, null)).containsEntry("code", "OWNERSHIP_UNKNOWN").containsEntry("residentialHomes", null)
                .containsEntry("conditionMet", null);
    }

    @Test
    @DisplayName("소유 조회 실패는 0 이 아니라 null (확인 불가)")
    void 소유_조회_실패() {
        AgentAiCitizenActive active = mock(AgentAiCitizenActive.class);
        when(active.residentialHomes(any(UUID.class))).thenThrow(new IllegalStateException("db down"));
        AgentAiTimeline timeline = new AgentAiTimeline(null, null, active, null);
        assertThat(timeline.residentialHomesOrNull(UUID.randomUUID())).isNull();
        AgentAiCitizenActive ok = mock(AgentAiCitizenActive.class);
        when(ok.residentialHomes(any(UUID.class))).thenReturn(0L);
        assertThat(new AgentAiTimeline(null, null, ok, null).residentialHomesOrNull(UUID.randomUUID())).isEqualTo(0L);
    }

    @Test
    @DisplayName("homesAtLeast 읽기: 없거나 이상하면 1")
    void 필요한_집_수() {
        assertThat(AgentAiTimeline.parseLongOr("2", 1)).isEqualTo(2);
        assertThat(AgentAiTimeline.parseLongOr(null, 1)).isEqualTo(1);
        assertThat(AgentAiTimeline.parseLongOr("x", 1)).isEqualTo(1);
    }
}
