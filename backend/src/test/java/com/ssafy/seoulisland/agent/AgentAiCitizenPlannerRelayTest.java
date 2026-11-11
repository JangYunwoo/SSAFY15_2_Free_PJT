package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.RETURNS_DEEP_STUBS;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.jdbc.core.simple.JdbcClient;

import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.npc.NpcThinkBridge;

/** AI 시민 Planner 로컬 Qwen 연결 (docs/agents/ai-citizen-local-qwen-connection.md): 허락 · 검증 · 관문 · 실패 코드 (DB · 릴레이 없이) */
class AgentAiCitizenPlannerRelayTest {

    static final UUID SHINIL = UUID.fromString("00000000-0000-0000-0000-0000000000a1");
    static final UUID SEYEON = UUID.fromString("00000000-0000-0000-0000-0000000000c3");
    static final Map<String, Object> SCHEMA = Map.of("type", "object", "properties", Map.of());

    final AgentAccounts accounts = mock(AgentAccounts.class);
    final NpcThinkBridge brain = mock(NpcThinkBridge.class);
    final AgentAiGate gate = new AgentAiGate(mock(JdbcClient.class, RETURNS_DEEP_STUBS), 2, 8);

    AgentAiCitizenPlannerRelay relay(boolean enabled) {
        when(accounts.isAgent(SHINIL)).thenReturn(true);
        when(accounts.isAgent(SEYEON)).thenReturn(true);
        return new AgentAiCitizenPlannerRelay(accounts, gate, brain, enabled, SHINIL + ",not-a-uuid", "qwen3:8b", 15_000);
    }

    static AgentAiCitizenPlannerRelay.PlanRequest req(String model, List<AgentAiCitizenPlannerRelay.Message> messages, Map<String, Object> format) {
        return new AgentAiCitizenPlannerRelay.PlanRequest(model, "home-planner-prompt-v8", messages, format);
    }

    static List<AgentAiCitizenPlannerRelay.Message> ask() {
        return List.of(new AgentAiCitizenPlannerRelay.Message("system", "규칙"), new AgentAiCitizenPlannerRelay.Message("user", "input: {}"));
    }

    static String code(Throwable t) {
        return ((ApiProblem) t).code();
    }

    static int status(Throwable t) {
        return ((ApiProblem) t).status();
    }

    @Test
    @DisplayName("기본 꺼짐: 켜지 않으면 503 AI_CITIZEN_RELAY_OFF, 모델을 부르지 않는다")
    void offByDefault() {
        var r = relay(false);
        assertThatThrownBy(() -> r.ask(SHINIL, req("qwen3:8b", ask(), SCHEMA))).satisfies(t -> {
            assertThat(status(t)).isEqualTo(503);
            assertThat(code(t)).isEqualTo("AI_CITIZEN_RELAY_OFF");
        });
        verify(brain, never()).plan(any(), any(), any());
    }

    @Test
    @DisplayName("허락한 시민 UUID 의 에이전트만: 에이전트 아님 403 NOT_AN_AGENT · 다른 시민(세연) 403 AI_CITIZEN_NOT_TARGET")
    void onlyListedCitizen() {
        var r = relay(true);
        UUID human = UUID.randomUUID();
        assertThatThrownBy(() -> r.ask(human, req(null, ask(), SCHEMA))).satisfies(t -> assertThat(code(t)).isEqualTo("NOT_AN_AGENT"));
        assertThatThrownBy(() -> r.ask(SEYEON, req(null, ask(), SCHEMA))).satisfies(t -> {
            assertThat(status(t)).isEqualTo(403);
            assertThat(code(t)).isEqualTo("AI_CITIZEN_NOT_TARGET");
        });
        assertThatThrownBy(() -> r.status(SEYEON)).satisfies(t -> assertThat(code(t)).isEqualTo("AI_CITIZEN_NOT_TARGET"));
        verify(brain, never()).plan(any(), any(), any());
    }

    @Test
    @DisplayName("요청 검증: 다른 모델 · 순서 · 개수 · 형식 · 길이 오류는 400")
    void validates() {
        var r = relay(true);
        when(brain.planReady()).thenReturn(true);
        assertThatThrownBy(() -> r.ask(SHINIL, req("llama3:70b", ask(), SCHEMA))).satisfies(t -> assertThat(code(t)).isEqualTo("MODEL_NOT_ALLOWED"));
        assertThatThrownBy(() -> r.ask(SHINIL, req(null, List.of(new AgentAiCitizenPlannerRelay.Message("user", "x"),
                new AgentAiCitizenPlannerRelay.Message("system", "y")), SCHEMA))).satisfies(t -> assertThat(code(t)).isEqualTo("INVALID_PLANNER_REQUEST"));
        assertThatThrownBy(() -> r.ask(SHINIL, req(null, ask().subList(0, 1), SCHEMA))).satisfies(t -> assertThat(code(t)).isEqualTo("INVALID_PLANNER_REQUEST"));
        assertThatThrownBy(() -> r.ask(SHINIL, req(null, ask(), Map.of("type", "array")))).satisfies(t -> assertThat(code(t)).isEqualTo("INVALID_PLANNER_REQUEST"));
        assertThatThrownBy(() -> r.ask(SHINIL, req(null, List.of(new AgentAiCitizenPlannerRelay.Message("system", "s"),
                new AgentAiCitizenPlannerRelay.Message("user", "x".repeat(AgentAiCitizenPlannerRelay.MAX_CHARS))), SCHEMA)))
                .satisfies(t -> assertThat(code(t)).isEqualTo("INVALID_PLANNER_REQUEST"));
        verify(brain, never()).plan(any(), any(), any());
    }

    @Test
    @DisplayName("릴레이 PC 없음: 관문을 부르지 않고 바로 503 MODEL_UNAVAILABLE (PC 꺼짐이 다른 에이전트 AI 장애 차단을 열지 않음)")
    void relayOfflineFailsFastWithoutGate() {
        var r = relay(true);
        when(brain.planReady()).thenReturn(false);
        assertThatThrownBy(() -> r.ask(SHINIL, req(null, ask(), SCHEMA))).satisfies(t -> {
            assertThat(status(t)).isEqualTo(503);
            assertThat(code(t)).isEqualTo("MODEL_UNAVAILABLE");
        });
        verify(brain, never()).plan(any(), any(), any());
        assertThat(gate.status().get("mode")).isEqualTo("AI");
        assertThat(r.status(SHINIL)).containsEntry("relayOnline", false).containsEntry("model", "qwen3:8b");
    }

    @Test
    @DisplayName("성공: 서버가 고정한 모델 · 옵션(temperature 0 · seed 42) · 요청 JSON Schema 로 묻고 대답 본문만 돌려준다")
    @SuppressWarnings("unchecked")
    void asksWithFixedModelAndOptions() {
        var r = relay(true);
        when(brain.planReady()).thenReturn(true);
        when(brain.plan(any(), any(), any())).thenReturn(new NpcThinkBridge.PlanReply("{\"schema\":\"home-plan-v1\"}", null));
        Map<String, Object> out = r.ask(SHINIL, req("qwen3:8b", ask(), SCHEMA));
        assertThat(out).containsEntry("content", "{\"schema\":\"home-plan-v1\"}").containsEntry("model", "qwen3:8b").containsKey("latencyMs");
        ArgumentCaptor<List<String[]>> msgs = ArgumentCaptor.forClass(List.class);
        ArgumentCaptor<Map<String, Object>> job = ArgumentCaptor.forClass(Map.class);
        ArgumentCaptor<Duration> timeout = ArgumentCaptor.forClass(Duration.class);
        verify(brain).plan(msgs.capture(), job.capture(), timeout.capture());
        assertThat(msgs.getValue()).hasSize(2);
        assertThat(msgs.getValue().get(0)).containsExactly("system", "규칙");
        assertThat(job.getValue()).containsEntry("model", "qwen3:8b").containsEntry("modelFamily", "qwen3").containsEntry("format", SCHEMA)
                .containsEntry("options", Map.of("temperature", 0, "seed", 42, "num_predict", 400));
        assertThat(timeout.getValue()).isEqualTo(Duration.ofSeconds(15));
    }

    @Test
    @DisplayName("형식: 후보가 여럿인 planSchemaOf 모양 { anyOf: [object…] } 도 받는다 (격리 실검증에서 400 으로 드러난 경우) · 엉뚱한 anyOf 는 거절")
    void acceptsAnyOfSchema() {
        Map<String, Object> branch = Map.of("type", "object", "properties", Map.of());
        assertThat(AgentAiCitizenPlannerRelay.schema(Map.of("anyOf", List.of(branch, branch)))).isTrue();
        assertThat(AgentAiCitizenPlannerRelay.schema(SCHEMA)).isTrue();
        assertThat(AgentAiCitizenPlannerRelay.schema(Map.of("anyOf", List.of()))).isFalse();
        assertThat(AgentAiCitizenPlannerRelay.schema(Map.of("anyOf", List.of(Map.of("type", "string"))))).isFalse();
        assertThat(AgentAiCitizenPlannerRelay.schema(Map.of("type", "array"))).isFalse();
        assertThat(AgentAiCitizenPlannerRelay.schema(null)).isFalse();
        var r = relay(true);
        when(brain.planReady()).thenReturn(true);
        when(brain.plan(any(), any(), any())).thenReturn(new NpcThinkBridge.PlanReply("{}", null));
        assertThat(r.ask(SHINIL, req(null, ask(), Map.of("anyOf", List.of(branch, branch))))).containsEntry("content", "{}");
    }

    @Test
    @DisplayName("실패 코드 구분: 시간 초과 MODEL_TIMEOUT · 줄 꽉 참 MODEL_BUSY · 도중에 PC 끊김 MODEL_UNAVAILABLE · 관문 차단 MODEL_SKIPPED")
    void failureCodes() {
        var r = relay(true);
        when(brain.planReady()).thenReturn(true);
        for (String[] c : new String[][] {{"MODEL_TIMEOUT", "MODEL_TIMEOUT"}, {"MODEL_BUSY", "MODEL_BUSY"}, {"RELAY_OFFLINE", "MODEL_UNAVAILABLE"},
                {"MODEL_ERROR", "MODEL_ERROR"}}) {
            when(brain.plan(any(), any(), any())).thenReturn(new NpcThinkBridge.PlanReply(null, c[0]));
            assertThatThrownBy(() -> r.ask(SHINIL, req(null, ask(), SCHEMA))).satisfies(t -> {
                assertThat(status(t)).isEqualTo(503);
                assertThat(code(t)).isEqualTo(c[1]);
            });
        }
        // 연속 실패로 관문이 RULE(장애 차단) → 모델을 부르지 않고 MODEL_SKIPPED
        for (int i = 0; i < AgentAiGate.TRIP_FAILURES; i++) {
            try {
                r.ask(SHINIL, req(null, ask(), SCHEMA));
            } catch (ApiProblem ignored) {
                // 실패 누적
            }
        }
        assertThat(gate.status().get("mode")).isEqualTo("RULE");
        assertThatThrownBy(() -> r.ask(SHINIL, req(null, ask(), SCHEMA))).satisfies(t -> assertThat(code(t)).isEqualTo("MODEL_SKIPPED"));
    }
}
