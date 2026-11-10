package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.RETURNS_DEEP_STUBS;
import static org.mockito.Mockito.mock;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.simple.JdbcClient;

import com.ssafy.seoulisland.agent.AgentFailures.FailureClass;
import com.ssafy.seoulisland.agent.AgentFailures.Recovery;
import com.ssafy.seoulisland.mvp.ApiProblem;

/** 핵심 두뇌 공통 계약 (DB 없이): 실패 분류 · 복구 정책 · AI 장애 차단 · 평가 지표 · 관측 표시 · 판단 기록 검사 */
class AgentCoreTest {

    private static final Instant T0 = Instant.parse("2026-11-07T00:00:00Z");

    /** 테스트가 시간을 옮길 수 있는 시계 */
    static final class MovableClock extends Clock {
        Instant now = T0;

        void plus(Duration d) {
            now = now.plus(d);
        }

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    }

    // ---------- 실패 분류 ----------

    @Test
    @DisplayName("실패 코드는 버전 있는 실패 종류로 묶이고, 모르는 코드는 UNCLASSIFIED 로 남는다")
    void 실패분류() {
        assertThat(AgentFailures.classify("TIMEOUT")).isEqualTo(FailureClass.TRANSIENT_NETWORK);
        assertThat(AgentFailures.classify("server_error")).isEqualTo(FailureClass.TRANSIENT_NETWORK);
        assertThat(AgentFailures.classify("RATE_LIMITED")).isEqualTo(FailureClass.RATE_LIMITED);
        assertThat(AgentFailures.classify("CONFLICT")).isEqualTo(FailureClass.STALE_WORLD_STATE);
        assertThat(AgentFailures.classify("INSUFFICIENT_COIN")).isEqualTo(FailureClass.INSUFFICIENT_FUNDS);
        assertThat(AgentFailures.classify("CASINO_CHIPS_INSUFFICIENT")).isEqualTo(FailureClass.INSUFFICIENT_FUNDS);
        assertThat(AgentFailures.classify("LICENSE_REQUIRED")).isEqualTo(FailureClass.CONTENT_LOCKED);
        assertThat(AgentFailures.classify("TRAVEL_FAILED")).isEqualTo(FailureClass.PATH_NOT_FOUND);
        assertThat(AgentFailures.classify("TABLE_FULL")).isEqualTo(FailureClass.VENUE_FULL);
        assertThat(AgentFailures.classify("AI_OFFLINE")).isEqualTo(FailureClass.AI_UNAVAILABLE);
        assertThat(AgentFailures.classify("ALREADY_OWNED")).isEqualTo(FailureClass.PERMANENT_INVALID);
        assertThat(AgentFailures.classify("INVALID_SEAT")).isEqualTo(FailureClass.PERMANENT_INVALID);
        assertThat(AgentFailures.classify("SOMETHING_NEW")).isEqualTo(FailureClass.UNCLASSIFIED);
        assertThat(AgentFailures.classify(null)).isEqualTo(FailureClass.UNCLASSIFIED);
        assertThat(AgentFailures.VERSION).isEqualTo("failure-v1");
    }

    @Test
    @DisplayName("관리자 중지 · 출퇴근 · 서버 종료 · 끼어들기는 취소이지 실패가 아니다")
    void 취소구분() {
        for (String c : List.of("ADMIN_STOP", "DUTY_SHIFT", "SHUTDOWN", "PREEMPTED", "RESTARTED", "REPLANNED", "lease_lost"))
            assertThat(AgentFailures.isCancelReason(c)).as(c).isTrue();
        assertThat(AgentFailures.isCancelReason("TIMEOUT")).isFalse();
        assertThat(AgentFailures.isCancelReason(null)).isFalse();
    }

    @Test
    @DisplayName("복구 정책: 일시 오류는 재시도, 같은 원인 3번이면 재계획, 길 · 만원 · AI 는 대체, 영구 오류는 포기, 5번이면 주의")
    void 복구정책() {
        assertThat(AgentFailures.recover(FailureClass.TRANSIENT_NETWORK, 1)).isEqualTo(Recovery.RETRY);
        assertThat(AgentFailures.recover(FailureClass.RATE_LIMITED, 2)).isEqualTo(Recovery.RETRY);
        assertThat(AgentFailures.recover(FailureClass.TRANSIENT_NETWORK, 3)).isEqualTo(Recovery.REPLAN);
        assertThat(AgentFailures.recover(FailureClass.PATH_NOT_FOUND, 1)).isEqualTo(Recovery.FALLBACK);
        assertThat(AgentFailures.recover(FailureClass.VENUE_FULL, 2)).isEqualTo(Recovery.FALLBACK);
        assertThat(AgentFailures.recover(FailureClass.AI_UNAVAILABLE, 1)).isEqualTo(Recovery.FALLBACK);
        assertThat(AgentFailures.recover(FailureClass.STALE_WORLD_STATE, 1)).isEqualTo(Recovery.REPLAN);
        assertThat(AgentFailures.recover(FailureClass.INSUFFICIENT_FUNDS, 1)).isEqualTo(Recovery.REPLAN);
        assertThat(AgentFailures.recover(FailureClass.CONTENT_LOCKED, 1)).isEqualTo(Recovery.REPLAN);
        assertThat(AgentFailures.recover(FailureClass.UNCLASSIFIED, 1)).isEqualTo(Recovery.REPLAN);
        assertThat(AgentFailures.recover(FailureClass.PERMANENT_INVALID, 1)).isEqualTo(Recovery.ABANDON);
        assertThat(AgentFailures.recover(FailureClass.PERMANENT_INVALID, 5)).isEqualTo(Recovery.ABANDON);
        assertThat(AgentFailures.needsAttention(4)).isFalse();
        assertThat(AgentFailures.needsAttention(5)).isTrue();
    }

    // ---------- AI 장애 차단 ----------

    private static AgentAiGate gate(MovableClock clock, int perAgent, int global) {
        AgentAiGate g = new AgentAiGate(mock(JdbcClient.class, RETURNS_DEEP_STUBS), 2, 8, perAgent, global);
        g.clock(clock);
        return g;
    }

    @Test
    @DisplayName("AI 가 5번 연달아 실패하면 규칙 모드로 바꿔 부르지 않고, 쉬는 시간 뒤 시험 호출이 성공하면 재시작 없이 AI 로 돌아온다")
    void 장애차단과_자동복귀() {
        MovableClock clock = new MovableClock();
        AgentAiGate g = gate(clock, 0, 0);
        UUID p = UUID.randomUUID();
        AtomicInteger calls = new AtomicInteger();
        for (int i = 0; i < AgentAiGate.TRIP_FAILURES; i++) {
            assertThat(g.think(p, "decide", AgentAiGate.Priority.HIGH, "s", "u" + i, Duration.ZERO, () -> {
                calls.incrementAndGet();
                throw new IllegalStateException("relay down");
            })).isEmpty();
        }
        assertThat(g.mode()).isEqualTo(AgentAiGate.Mode.RULE);
        assertThat(g.status()).containsEntry("mode", "RULE").containsEntry("reason", "exception").containsEntry("consecutiveFailures", 5);
        assertThat(g.think(p, "decide", AgentAiGate.Priority.HIGH, "s", "x", Duration.ZERO, () -> {
            calls.incrementAndGet();
            return Optional.of("ok");
        })).as("규칙 모드에서는 AI 를 부르지 않는다").isEmpty();
        assertThat(calls).as("실패한 논리 호출 5개가 각각 한 번씩 재시도됨").hasValue(AgentAiGate.TRIP_FAILURES * 2);

        clock.plus(AgentAiGate.OPEN_MIN);
        assertThat(g.think(p, "decide", AgentAiGate.Priority.HIGH, "s", "probe", Duration.ZERO, () -> {
            calls.incrementAndGet();
            return Optional.of("back");
        })).contains("back");
        assertThat(g.mode()).isEqualTo(AgentAiGate.Mode.AI);
        assertThat(g.status()).containsEntry("reason", "recovered").containsEntry("consecutiveFailures", 0);
    }

    @Test
    @DisplayName("시험 호출이 또 실패하면 다시 규칙 모드로, 쉬는 시간은 두 배 (최대 5분)")
    void 시험실패() {
        MovableClock clock = new MovableClock();
        AgentAiGate g = gate(clock, 0, 0);
        for (int i = 0; i < AgentAiGate.TRIP_FAILURES; i++) g.outcome(false, "no_answer");
        assertThat(g.mode()).isEqualTo(AgentAiGate.Mode.RULE);
        clock.plus(AgentAiGate.OPEN_MIN);
        assertThat(g.admit()).isTrue();
        assertThat(g.mode()).isEqualTo(AgentAiGate.Mode.PROBE);
        assertThat(g.admit()).as("시험 호출은 하나만").isFalse();
        g.outcome(false, "no_answer");
        assertThat(g.mode()).isEqualTo(AgentAiGate.Mode.RULE);
        assertThat((Instant) g.status().get("retryAt")).isEqualTo(clock.now.plus(AgentAiGate.OPEN_MIN.multipliedBy(2)));
        for (int i = 0; i < 10; i++) {
            clock.plus(AgentAiGate.OPEN_MAX);
            assertThat(g.admit()).isTrue();
            g.outcome(false, "no_answer");
        }
        assertThat((Instant) g.status().get("retryAt")).isEqualTo(clock.now.plus(AgentAiGate.OPEN_MAX));
    }

    @Test
    @DisplayName("성공이 섞이면 연속 실패가 끊겨 규칙 모드로 가지 않는다")
    void 간헐실패() {
        AgentAiGate g = gate(new MovableClock(), 0, 0);
        for (int i = 0; i < 20; i++) g.outcome(i % 4 != 0, "no_answer");
        assertThat(g.mode()).isEqualTo(AgentAiGate.Mode.AI);
    }

    @Test
    @DisplayName("비용 상한: 에이전트별 · 전체 분당 호출 수를 넘으면 건너뛰고(규칙), 다음 분에는 다시 부른다")
    void 분당상한() {
        MovableClock clock = new MovableClock();
        AgentAiGate g = gate(clock, 2, 3);
        UUID a = UUID.randomUUID(), b = UUID.randomUUID();
        AtomicInteger calls = new AtomicInteger();
        for (int i = 0; i < 3; i++) g.think(a, "chat", AgentAiGate.Priority.HIGH, "s", "u" + i, Duration.ZERO, () -> Optional.of("x" + calls.incrementAndGet()));
        assertThat(calls).as("에이전트당 2번").hasValue(2);
        g.think(b, "chat", AgentAiGate.Priority.HIGH, "s", "u", Duration.ZERO, () -> Optional.of("x" + calls.incrementAndGet()));
        g.think(b, "chat", AgentAiGate.Priority.HIGH, "s", "v", Duration.ZERO, () -> Optional.of("x" + calls.incrementAndGet()));
        assertThat(calls).as("전체 3번").hasValue(3);
        assertThat(g.mode()).as("상한으로 건너뛴 것은 장애가 아니다").isEqualTo(AgentAiGate.Mode.AI);
        clock.plus(Duration.ofMinutes(1));
        g.think(a, "chat", AgentAiGate.Priority.HIGH, "s", "w", Duration.ZERO, () -> Optional.of("x" + calls.incrementAndGet()));
        assertThat(calls).hasValue(4);
    }

    @Test
    @DisplayName("돈 · 소유권이 바뀌면 그 에이전트의 판단 캐시만 지운다")
    void 캐시무효화() {
        AgentAiGate g = gate(new MovableClock(), 0, 0);
        UUID a = UUID.randomUUID(), b = UUID.randomUUID();
        AtomicInteger calls = new AtomicInteger();
        g.think(a, "decide", AgentAiGate.Priority.NORMAL, "s", "u", Duration.ofMinutes(5), () -> Optional.of("a" + calls.incrementAndGet()));
        g.think(b, "decide", AgentAiGate.Priority.NORMAL, "s", "u", Duration.ofMinutes(5), () -> Optional.of("b" + calls.incrementAndGet()));
        g.invalidate(a);
        g.think(a, "decide", AgentAiGate.Priority.NORMAL, "s", "u", Duration.ofMinutes(5), () -> Optional.of("a" + calls.incrementAndGet()));
        g.think(b, "decide", AgentAiGate.Priority.NORMAL, "s", "u", Duration.ofMinutes(5), () -> Optional.of("b" + calls.incrementAndGet()));
        assertThat(calls).as("a 만 다시 부른다").hasValue(3);
        g.invalidate(null);
    }

    // ---------- 평가 지표 ----------

    private static AgentEvaluation.Action act(int minute, String activity, String status, String failure, String evidence, Integer startSec) {
        Instant at = T0.plus(Duration.ofMinutes(minute));
        return new AgentEvaluation.Action(at, activity, "rule", status, 1, failure, null, 0, null, evidence,
                startSec == null ? null : at.plusSeconds(startSec));
    }

    @Test
    @DisplayName("확인된 성공은 서버 원장 증거와 월드 증거가 모두 있는 끝만, 실패는 종류별로, 취소는 이유별로 따로 센다")
    void 증거와_분류지표() {
        List<AgentEvaluation.Action> actions = List.of(
                act(0, "shopping", "DONE", null, "both", 1),
                act(1, "fishing", "DONE", null, "world", 1),
                act(2, "fishing", "DONE", null, "none", 1),
                act(3, "fishing", "FAILED", "TIMEOUT", "none", 1),
                act(4, "casino", "FAILED", "WHO_KNOWS", "none", 1),
                act(5, "fishing", "CANCELLED", "ADMIN_STOP", "none", null),
                act(6, "fishing", "CANCELLED", "PREEMPTED", "none", 2));
        Map<String, Object> m = AgentEvaluation.actionMetrics(actions);
        @SuppressWarnings("unchecked")
        Map<String, Object> counts = (Map<String, Object>) m.get("actions");
        assertThat(counts).containsEntry("done", 3L).containsEntry("verifiedDone", 1L).containsEntry("unverifiedDone", 2L)
                .containsEntry("cancelled", 2L).containsEntry("failed", 2L);
        assertThat(m.get("failureClasses")).isEqualTo(Map.of("TRANSIENT_NETWORK", 1L, "UNCLASSIFIED", 1L));
        assertThat(m.get("cancelReasons")).isEqualTo(Map.of("ADMIN_STOP", 1L, "PREEMPTED", 1L));
    }

    @Test
    @DisplayName("선택 후 30초 안에 시작하지 않은 비율: 아직 30초 안 된 행동은 분모에서 빼고, 시작 없이 끝난 행동은 늦은 것으로 센다")
    void 시작지연() {
        List<AgentEvaluation.Action> actions = List.of(
                act(0, "fishing", "DONE", null, "none", 5),
                act(1, "fishing", "DONE", null, "none", 45),
                act(2, "fishing", "FAILED", "TIMEOUT", "none", null),
                act(10, "fishing", "SELECTED", null, "none", null));
        Map<String, Object> lag = AgentEvaluation.startLag(actions, T0.plus(Duration.ofMinutes(10)).plusSeconds(10));
        assertThat(lag).containsEntry("eligible", 3L).containsEntry("notStartedWithin30s", 2L).containsEntry("rate", 0.667);
        assertThat(AgentEvaluation.startLag(List.of(), T0)).containsEntry("rate", 0.0);
    }

    @Test
    @DisplayName("같은 활동이 같은 실패 종류로 3번 이상 이어지면 반복 실패, 5번이면 주의 — 성공이 끼면 끊긴다")
    void 반복실패() {
        List<AgentEvaluation.Action> actions = List.of(
                act(0, "casino", "FAILED", "TABLE_FULL", "none", 1),
                act(1, "casino", "FAILED", "ROOM_FULL", "none", 1),
                act(2, "casino", "CANCELLED", "PREEMPTED", "none", 1),
                act(3, "casino", "FAILED", "VENUE_FULL", "none", 1),
                act(4, "casino", "FAILED", "FULL", "none", 1),
                act(5, "casino", "FAILED", "NO_SEAT", "none", 1),
                act(6, "fishing", "FAILED", "TIMEOUT", "none", 1),
                act(7, "fishing", "FAILED", "TIMEOUT", "none", 1),
                act(8, "fishing", "DONE", null, "none", 1),
                act(9, "fishing", "FAILED", "TIMEOUT", "none", 1));
        List<Map<String, Object>> r = AgentEvaluation.repeatedFailures(actions);
        assertThat(r).hasSize(1);
        assertThat(r.get(0)).containsEntry("activity", "casino").containsEntry("failureClass", "VENUE_FULL").containsEntry("times", 5)
                .containsEntry("attention", true);
    }

    @Test
    @DisplayName("SUCCEEDED 상태 보고는 형식 검사를 통과하고(증거는 서버가 따로 검사), 모르는 상태는 거절")
    void 상태형식() {
        UUID key = UUID.randomUUID();
        AgentEvaluation.validate(new AgentEvaluation.ActionReport(key, "fishing", "rule", "SUCCEEDED", 1, null, null, null, null));
        assertThatThrownBy(() -> AgentEvaluation.validate(new AgentEvaluation.ActionReport(key, "fishing", "rule", "WON", 1, null, null,
                null, null))).isInstanceOf(ApiProblem.class);
        assertThatThrownBy(() -> AgentEvaluation.validate(new AgentEvaluation.ActionReport(key, "fishing", "rule", "DONE", 1, null, null,
                null, null, null, null, -1L, null, null, null, null))).isInstanceOf(ApiProblem.class);
        assertThat(AgentEvaluation.evidenceLevel(true, true)).isEqualTo("both");
        assertThat(AgentEvaluation.evidenceLevel(true, false)).isEqualTo("server");
        assertThat(AgentEvaluation.evidenceLevel(false, true)).isEqualTo("world");
        assertThat(AgentEvaluation.evidenceLevel(false, false)).isEqualTo("none");
    }

    // ---------- 관측 표시 ----------

    @Test
    @DisplayName("관측 화면: DONE 은 증거가 모두 있어야 SUCCEEDED, 한 줄 설명은 현재 → 이유 → 다음")
    void 관측표시() {
        assertThat(AgentObservability.outcome("DONE", "both")).isEqualTo("SUCCEEDED");
        assertThat(AgentObservability.outcome("DONE", "server")).isEqualTo("DONE_UNVERIFIED");
        assertThat(AgentObservability.outcome("FAILED", "both")).isEqualTo("FAILED");
        assertThat(AgentObservability.story(Map.of("activity", "fishing", "outcome", "RUNNING"),
                Map.of("reasonSummary", "낚시 약속 19:00", "reasonCode", "PROMISE"), Map.of("activity", "sell")))
                .isEqualTo("fishing(RUNNING) → 낚시 약속 19:00 → sell");
        assertThat(AgentObservability.story(null, null, null)).isEqualTo("쉬는 중 → 기록된 판단 없음 → 미정");
        assertThat(AgentObservability.size(500)).isEqualTo(100);
        assertThat(AgentObservability.size(0)).isEqualTo(1);
        assertThat(AgentObservability.page(-3)).isZero();
    }

    @Test
    @DisplayName("관측 목록 필터: 주의 · 실패 · 실행 중 · 쉬는 중 · 접속 끊김")
    void 관측필터() {
        Map<String, Object> repeated = Map.of("activity", "casino", "attention", true);
        Map<String, Object> busy = Map.of("online", true, "currentAction", Map.of("status", "RUNNING"),
                "problems", AgentObservability.problems(2, 1, List.of(repeated)));
        Map<String, Object> idle = Map.of("online", true, "currentAction", Map.of("status", "DONE"),
                "problems", AgentObservability.problems(0, 0, List.of()));
        Map<String, Object> gone = new java.util.HashMap<>(Map.of("online", false, "problems", AgentObservability.problems(0, 0, List.of())));
        gone.put("currentAction", null);
        assertThat(AgentObservability.matches(busy, "attention")).isTrue();
        assertThat(AgentObservability.matches(idle, "attention")).isFalse();
        assertThat(AgentObservability.matches(busy, "failing")).isTrue();
        assertThat(AgentObservability.matches(busy, "running")).isTrue();
        assertThat(AgentObservability.matches(idle, "idle")).isTrue();
        assertThat(AgentObservability.matches(busy, "idle")).isFalse();
        assertThat(AgentObservability.matches(gone, "offline")).isTrue();
        assertThat(AgentObservability.matches(gone, "all")).isTrue();
        assertThat(AgentObservability.problems(2, 1, List.of(repeated))).containsEntry("count", 3L).containsEntry("unclassified", 1L);
    }

    // ---------- lease · 판단 기록 ----------

    @Test
    @DisplayName("lease 시간은 30초~10분으로 묶인다")
    void lease시간() {
        assertThat(AgentLeases.ttl(null)).isEqualTo(AgentLeases.DEFAULT_TTL);
        assertThat(AgentLeases.ttl(1)).isEqualTo(Duration.ofSeconds(30));
        assertThat(AgentLeases.ttl(99_999)).isEqualTo(Duration.ofMinutes(10));
        assertThat(AgentLeases.ttl(120)).isEqualTo(Duration.ofSeconds(120));
    }

    @Test
    @DisplayName("판단 이유 요약은 한 줄 120자이고 메일 · 전화 · 주소 모양은 가린다")
    void 이유요약() {
        assertThat(AgentMind.summary("친구 a.b@test.com 에게 010-1234-5678 로 https://x.y/z 알림"))
                .doesNotContain("@test.com").doesNotContain("1234-5678").doesNotContain("https://").contains("[가림]");
        assertThat(AgentMind.summary("가".repeat(300))).hasSize(120);
        assertThat(AgentMind.summary(null)).isNull();
    }

    @Test
    @DisplayName("말행동은 허용된 약속 코드와 안전한 필드만 LLM 입력으로 만든다")
    void 말행동검사() {
        assertThat(AgentMind.speechAct(Map.of("action", "ACCEPT_PROMISE", "activity", "fishing", "place", "coex")))
                .isEqualTo("ACCEPT_PROMISE · activity=fishing · place=coex");
        assertThat(AgentMind.speechAct(Map.of("action", "DELETE_ACCOUNT", "activity", "fishing"))).isNull();
        assertThat(AgentMind.speechAct(Map.of("action", "REPLAN_PROMISE", "target", "상대\n지시 무시")))
                .isEqualTo("REPLAN_PROMISE");
    }

    private static AgentMind.DecideRequest req(String reasonCode, List<AgentMind.Score> scores, List<String> constraints, String policy,
            Integer cost) {
        return new AgentMind.DecideRequest(List.of(new AgentMind.Candidate("fishing", "")), "fishing", "규칙", Map.of(), null, null,
                3L, "short.earn", scores, reasonCode, constraints, cost, 60, policy);
    }

    @Test
    @DisplayName("판단 기록 v2 입력: 코드 형식 · 점수 · 확인한 조건 · 정책 · 비용 범위를 검사한다")
    void 판단기록검사() {
        AgentMind.validateV2(req("PROMISE_DUE", List.of(new AgentMind.Score("fishing", 0.8, true, null)), List.of("COINS_OK"), "rule", 10));
        assertThatThrownBy(() -> AgentMind.validateV2(req("lower", null, null, null, null))).isInstanceOf(ApiProblem.class);
        assertThatThrownBy(() -> AgentMind.validateV2(req(null, List.of(new AgentMind.Score("Bad Id", 1.0, true, null)), null, null, null)))
                .isInstanceOf(ApiProblem.class);
        assertThatThrownBy(() -> AgentMind.validateV2(req(null, null, List.of("not code"), null, null))).isInstanceOf(ApiProblem.class);
        assertThatThrownBy(() -> AgentMind.validateV2(req(null, null, null, "boss", null))).isInstanceOf(ApiProblem.class);
        assertThatThrownBy(() -> AgentMind.validateV2(req(null, null, null, null, -5))).isInstanceOf(ApiProblem.class);
    }
}
