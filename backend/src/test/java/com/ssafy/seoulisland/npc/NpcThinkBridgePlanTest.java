package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeoutException;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.npc.NpcLlm.NpcLlmException;

/** AI 시민 Planner 문 (docs/agents/ai-citizen-local-qwen-connection.md): 릴레이 예외를 연결 · 시간 · 줄 · 모델 코드로 나눈다 */
class NpcThinkBridgePlanTest {

    @Test
    @DisplayName("릴레이 예외 → 코드: 시간 초과 · PC 없음 · 줄 꽉 참 · 그 밖은 모델 오류")
    void codes() {
        assertThat(NpcThinkBridge.planCode(new NpcLlmException("NPC 릴레이 대답 시간 초과", new TimeoutException()))).isEqualTo("MODEL_TIMEOUT");
        assertThat(NpcThinkBridge.planCode(new NpcLlmException("NPC 릴레이 PC 가 연결돼 있지 않음 (plan)", null))).isEqualTo("RELAY_OFFLINE");
        assertThat(NpcThinkBridge.planCode(new NpcLlmException("생각 줄이 꽉 참", null))).isEqualTo("MODEL_BUSY");
        assertThat(NpcThinkBridge.planCode(new NpcLlmException("NPC 릴레이 실패: OllamaDown", null))).isEqualTo("MODEL_ERROR");
    }

    @Test
    @DisplayName("relay 모드가 아닌 LLM(서버 PC Ollama 직접)은 Planner 를 받지 않는다 → planReady false · RELAY_OFFLINE")
    void nonRelayRefuses() {
        NpcLlm direct = messages -> "{}";
        NpcThinkBridge bridge = new NpcThinkBridge(direct);
        assertThat(bridge.planReady()).isFalse();
        NpcThinkBridge.PlanReply r = bridge.plan(List.<String[]>of(new String[] {"system", "s"}, new String[] {"user", "u"}), Map.of(), Duration.ofSeconds(1));
        assertThat(r.ok()).isFalse();
        assertThat(r.code()).isEqualTo("RELAY_OFFLINE");
    }

    @Test
    @DisplayName("릴레이가 빈 답을 주면 MODEL_ERROR, 본문이 있으면 그대로")
    void replies() {
        NpcRelay relay = new NpcRelay(new NpcProperties(true, null, null, Duration.ofSeconds(5), 20, null, null, false)) {
            @Override
            public String plan(List<Message> messages, Map<String, Object> job, Duration timeout) {
                return job.containsKey("empty") ? " " : "{\"ok\":true}";
            }
        };
        NpcThinkBridge bridge = new NpcThinkBridge(relay);
        List<String[]> m = List.<String[]>of(new String[] {"system", "s"}, new String[] {"user", "u"});
        assertThat(bridge.plan(m, Map.of(), Duration.ofSeconds(1))).isEqualTo(new NpcThinkBridge.PlanReply("{\"ok\":true}", null));
        assertThat(bridge.plan(m, Map.of("empty", true), Duration.ofSeconds(1)).code()).isEqualTo("MODEL_ERROR");
    }
}
