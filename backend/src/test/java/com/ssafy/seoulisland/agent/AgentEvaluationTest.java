package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.mvp.ApiProblem;

/** 평가기 계산 (DB 없이): 멈춤 · 무한 반복 · 중복 · 정상 활동 시간 · 기억 오류 · 스냅샷 차이 */
class AgentEvaluationTest {

    private static final Instant T0 = Instant.parse("2026-11-06T00:00:00Z");

    private static AgentEvaluation.Beat beat(int minute, String state, long progress, float x, String waiting, boolean forced) {
        return new AgentEvaluation.Beat(T0.plus(Duration.ofMinutes(minute)), "fishing", state, x, 0f, progress, waiting, forced,
                null, null, null, null);
    }

    private static AgentEvaluation.Action action(int minute, String activity, String status, String failure, String dedupe) {
        return new AgentEvaluation.Action(T0.plus(Duration.ofMinutes(minute)), activity, "rule", status, 1, failure, dedupe, 0);
    }

    @Test
    @DisplayName("진행도 · 위치가 10분 넘게 그대로면 멈춤, 기다리는 이유가 있거나 쉬는 상태면 멈춤이 아니다")
    void 멈춤() {
        List<AgentEvaluation.Beat> beats = new ArrayList<>();
        for (int m = 0; m <= 12; m++) beats.add(beat(m, "fishing", 5, 10f, null, false));
        assertThat(AgentEvaluation.stalls(beats)).hasSize(1).first().satisfies(s -> assertThat(s.get("minutes")).isEqualTo(12L));

        List<AgentEvaluation.Beat> waiting = new ArrayList<>();
        for (int m = 0; m <= 12; m++) waiting.add(beat(m, "story", 5, 10f, "npc_busy", false));
        assertThat(AgentEvaluation.stalls(waiting)).as("NPC 기다리는 중").isEmpty();

        List<AgentEvaluation.Beat> resting = new ArrayList<>();
        for (int m = 0; m <= 12; m++) resting.add(beat(m, "away", 5, 10f, null, false));
        assertThat(AgentEvaluation.stalls(resting)).as("자리 비움").isEmpty();

        List<AgentEvaluation.Beat> moving = new ArrayList<>();
        for (int m = 0; m <= 12; m++) moving.add(beat(m, "fishing", m, 10f, null, false));
        assertThat(AgentEvaluation.stalls(moving)).as("진행 중").isEmpty();

        List<AgentEvaluation.Beat> walking = new ArrayList<>();
        for (int m = 0; m <= 12; m++) walking.add(beat(m, "travel", 5, m * 5f, null, false));
        assertThat(AgentEvaluation.stalls(walking)).as("걸어서 이동 중").isEmpty();

        List<AgentEvaluation.Beat> gap = new ArrayList<>();
        for (int m = 0; m <= 6; m++) gap.add(beat(m, "fishing", 5, 10f, null, false));
        for (int m = 20; m <= 26; m++) gap.add(beat(m, "fishing", 5, 10f, null, false));
        assertThat(AgentEvaluation.stalls(gap)).as("접속이 끊긴 구간은 이어 붙이지 않는다").isEmpty();
    }

    @Test
    @DisplayName("같은 활동이 같은 이유로 3번 연달아 실패하면 무한 반복, 사이에 성공이 끼면 아니다")
    void 무한반복() {
        List<AgentEvaluation.Action> loop = List.of(
                action(0, "farming", "FAILED", "TRAVEL_FAILED", null),
                action(1, "farming", "FAILED", "TRAVEL_FAILED", null),
                action(2, "farming", "FAILED", "TRAVEL_FAILED", null),
                action(3, "fishing", "DONE", null, null));
        assertThat(AgentEvaluation.loops(loop)).hasSize(1).first().satisfies(l -> {
            assertThat(l.get("activity")).isEqualTo("farming");
            assertThat(l.get("times")).isEqualTo(3);
        });
        List<AgentEvaluation.Action> broken = List.of(
                action(0, "farming", "FAILED", "TRAVEL_FAILED", null),
                action(1, "farming", "DONE", null, null),
                action(2, "farming", "FAILED", "TRAVEL_FAILED", null),
                action(3, "farming", "FAILED", "SERVER_ERROR", null));
        assertThat(AgentEvaluation.loops(broken)).isEmpty();
    }

    @Test
    @DisplayName("같은 중복 키로 두 번 끝나면 중복 실행, 사전 조건 실패는 잘못 고른 행동, 활동별 성공률")
    void 중복과_잘못고름() {
        List<AgentEvaluation.Action> actions = List.of(
                action(0, "buy_style", "DONE", null, "buy:hat"),
                action(1, "buy_style", "DONE", null, "buy:hat"),
                action(2, "buy_car", "FAILED", "INSUFFICIENT_COIN", "buy:car"),
                action(3, "fishing", "FAILED", "SERVER_ERROR", null),
                action(4, "fishing", "CANCELLED", "REPLANNED", null));
        Map<String, Object> m = AgentEvaluation.actionMetrics(actions);
        assertThat(m.get("duplicateRate")).isEqualTo(0.5);
        assertThat((List<?>) m.get("duplicates")).hasSize(1);
        assertThat(m.get("wrongChoiceRate")).isEqualTo(0.2);
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> content = (List<Map<String, Object>>) m.get("content");
        assertThat(content).anySatisfy(c -> {
            assertThat(c.get("activity")).isEqualTo("fishing");
            assertThat(c.get("attempts")).isEqualTo(2L);
            assertThat(c.get("successRate")).isEqualTo(0.0);
        });
    }

    @Test
    @DisplayName("정상 활동 시간은 관리자 지시 · 멈춤 · 끊긴 구간을 빼고 센다")
    void 정상활동시간() {
        List<AgentEvaluation.Beat> beats = new ArrayList<>();
        for (int m = 0; m <= 10; m++) beats.add(beat(m, "fishing", m, 10f, null, false)); // 10분
        for (int m = 11; m <= 15; m++) beats.add(beat(m, "fishing", m, 10f, null, true)); // 지시 중 (10→11 은 센다)
        for (int m = 30; m <= 31; m++) beats.add(beat(m, "fishing", m, 10f, null, false)); // 끊긴 뒤 1분
        assertThat(AgentEvaluation.autonomousMinutes(beats, List.of())).isEqualTo(12L);
    }

    @Test
    @DisplayName("실행기가 믿는 지갑 · 물고기 수가 원장과 다르면 기억 오류")
    void 기억오류() {
        List<AgentEvaluation.Beat> beats = List.of(
                new AgentEvaluation.Beat(T0, "fishing", "fishing", 0f, 0f, 1, null, false, 100L, 100L, 3, 4),
                new AgentEvaluation.Beat(T0, "fishing", "fishing", 0f, 0f, 1, null, false, 200L, 200L, 4, 4));
        Map<String, Object> m = AgentEvaluation.memoryErrors(beats);
        assertThat(m.get("checks")).isEqualTo(4L);
        assertThat(m.get("wrong")).isEqualTo(1L);
        assertThat(m.get("errorRate")).isEqualTo(0.25);
    }

    @Test
    @DisplayName("스냅샷 비교는 숫자 지표의 차이를 낸다")
    void 비교() {
        Map<String, Object> before = Map.of("goalSuccessRate", 0.5, "stalls", 3);
        Map<String, Object> after = Map.of("goalSuccessRate", 0.75, "stalls", 1);
        Map<String, Object> d = AgentEvaluation.diff(before, after);
        assertThat(d.get("goalSuccessRate")).isEqualTo(0.25);
        assertThat(d.get("stalls")).isEqualTo(-2.0);
    }

    @Test
    @DisplayName("행동 보고 검사: 모르는 상태 · 출처 · 소문자 실패 코드는 거절")
    void 보고검사() {
        UUID key = UUID.randomUUID();
        AgentEvaluation.validate(new AgentEvaluation.ActionReport(key, "fishing", "rule", "DONE", 1, null, "buy:x", null, 10));
        assertThatThrownBy(() -> AgentEvaluation.validate(new AgentEvaluation.ActionReport(key, "fishing", "rule", "WHAT", 1, null, null, null, null)))
                .isInstanceOf(ApiProblem.class);
        assertThatThrownBy(() -> AgentEvaluation.validate(new AgentEvaluation.ActionReport(key, "fishing", "hacker", "DONE", 1, null, null, null, null)))
                .isInstanceOf(ApiProblem.class);
        assertThatThrownBy(() -> AgentEvaluation.validate(new AgentEvaluation.ActionReport(key, "fishing", "rule", "FAILED", 1, "oops", null, null, null)))
                .isInstanceOf(ApiProblem.class);
        assertThat(AgentEvaluation.rank("SELECTED")).isLessThan(AgentEvaluation.rank("STARTED"));
        assertThat(AgentEvaluation.rank("RUNNING")).isLessThan(AgentEvaluation.rank("DONE"));
    }
}
