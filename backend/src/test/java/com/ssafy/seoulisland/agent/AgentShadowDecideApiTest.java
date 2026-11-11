package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

import com.ssafy.seoulisland.npc.NpcThinkBridge;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

/**
 * AI 시민 3단계 Shadow Mode (docs/agents/ai-citizen-shadow-mode.md): 기존 판단 기록 {@code POST /api/v1/agent/decide} 의
 * {@code shadow} 칸. 규칙 선택만 pick 으로 남고, AI 추천은 evidence.shadow 에 기록만 된다. 새 테이블 · 마이그레이션 없음.
 * 컨텍스트는 {@link AgentCoreApiTest} 와 같은 설정이라 재사용된다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "app.agents.login-ids=agenttesta,agenttestb")
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AgentShadowDecideApiTest {

    @Value("${local.server.port}")
    private int port;

    @Autowired
    private JdbcTemplate jdbc;

    @MockitoBean
    private NpcThinkBridge brain;

    private ApiClient api;

    private ApiClient api() {
        if (api == null) api = new ApiClient(port);
        return api;
    }

    private String agent(String nickname) {
        String loginId = "sh" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        jdbc.update("INSERT INTO agent_cards(login_id,nickname,card) VALUES (?,?,CAST(? AS jsonb))", loginId, nickname, "{}");
        api().send("POST", "/api/v1/auth/signup", Map.of("loginId", loginId, "password", "testpassword1", "nickname", nickname), null);
        Res r = api().send("POST", "/api/v1/auth/login", Map.of("loginId", loginId, "password", "testpassword1"), null);
        assertThat(r.cookie()).isNotNull();
        return r.cookie();
    }

    private UUID player(String session) {
        return UUID.fromString((String) api().send("GET", "/api/v1/me", null, session).child("player").get("id"));
    }

    /** 실행기 shadow.mjs 가 보내는 모양: 규칙 낚시(WORK fishing) vs AI 구매 추천 */
    private static Map<String, Object> shadow(UUID correlationId) {
        Map<String, Object> s = new LinkedHashMap<>();
        s.put("v", "ai-citizen-shadow-v1");
        s.put("correlationId", correlationId.toString());
        s.put("goalKey", "long.home");
        s.put("worldStateVersion", 101);
        s.put("ledgerVersion", 41);
        s.put("shortfall", 1100);
        s.put("coins", 1500);
        s.put("rule", Map.of("pick", "fishing", "action", "WORK", "arguments", Map.of("activity", "fishing"), "source", "rule",
                "reasonCode", "RULE_SELECTED", "reasonSummary", "fishing 성향 72/100을 반영했다"));
        Map<String, Object> ai = new LinkedHashMap<>();
        ai.put("action", "BUY_PROPERTY");
        ai.put("arguments", Map.of("propertyId", "HACK-999"));
        ai.put("reasonSummary", null);
        ai.put("valid", false);
        ai.put("allowed", false);
        ai.put("code", "UNKNOWN_PROPERTY");
        ai.put("detail", "후보에 없는 propertyId HACK-999 문의 kang@example.com");
        ai.put("targetChange", true);
        ai.put("jsonParsed", true);
        ai.put("retries", 0);
        ai.put("modelCalls", 1);
        ai.put("extra", "모르는 칸은 버린다");
        s.put("ai", ai);
        s.put("candidates", List.of(Map.of("action", "WORK", "allowed", true), Map.of("action", "BUY_PROPERTY", "allowed", false)));
        s.put("excluded", List.of(Map.of("id", "tool:buy_property", "reason", "NO_AFFORDABLE_HOME"), Map.of("id", "home:DEMO-HOME", "reason", "INSUFFICIENT_FUNDS")));
        s.put("model", "qwen3:8b");
        s.put("promptVersion", "home-planner-prompt-v5");
        s.put("inputSchema", "home-planner-input-v1");
        s.put("outputSchema", "home-plan-v1");
        s.put("latencyMs", 2300);
        s.put("fallback", Map.of("used", true, "code", "UNKNOWN_PROPERTY"));
        s.put("sameAction", false);
        s.put("sameChoice", false);
        s.put("executedPolicy", "RULE");
        s.put("aiExecuted", false);
        return s;
    }

    private static Map<String, Object> body(Map<String, Object> shadow) {
        Map<String, Object> b = new HashMap<>();
        b.put("candidates", List.of(Map.of("id", "check_world_state", "about", "확인"), Map.of("id", "move_to", "about", "이동"),
                Map.of("id", "work", "about", "일"), Map.of("id", "buy_property", "about", "구매"), Map.of("id", "report_result", "about", "보고")));
        b.put("rulePick", "work");
        b.put("ruleWhy", "fishing 성향 72/100을 반영했다");
        b.put("reasonCode", "RULE_SELECTED");
        b.put("goalKey", "long.home");
        b.put("worldStateVersion", 101);
        b.put("importance", "high"); // 일부러 high: shadow 가 있으면 그래도 서버 AI 를 부르지 않는다
        b.put("policy", "rule");
        b.put("shadow", shadow);
        return b;
    }

    @SuppressWarnings("unchecked")
    @Test
    @DisplayName("Shadow 기록: 규칙 선택만 pick 으로 남고 서버 AI 는 부르지 않으며, AI 추천은 evidence.shadow 에 정해진 칸만 · 가림 처리로 남는다")
    void shadow_기록() throws Exception {
        String a = agent("섀도하나");
        UUID id = player(a);
        long coins = jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, id);
        when(brain.available()).thenReturn(true);
        when(brain.think(anyString(), anyString())).thenReturn(Optional.of("{\"pick\": \"buy_property\", \"why\": \"산다\"}"));
        UUID corr = UUID.randomUUID();

        Res d = api().send("POST", "/api/v1/agent/decide", body(shadow(corr)), a);
        assertThat(d.status()).isEqualTo(200);
        assertThat(d.body()).containsEntry("pick", "work").containsEntry("by", "rule").containsEntry("policySource", "rule")
                .containsEntry("shadow", true).containsEntry("executedPolicy", "RULE");
        verify(brain, never()).think(anyString(), anyString());

        long decisionId = ((Number) d.body().get("id")).longValue();
        Map<String, Object> row = jdbc.queryForMap("SELECT picked, decided_by, policy_source, goal_key, world_state_version, evidence::text AS ev "
                + "FROM agent_decisions WHERE id=?", decisionId);
        assertThat(row).containsEntry("picked", "work").containsEntry("decided_by", "rule").containsEntry("policy_source", "rule")
                .containsEntry("goal_key", "long.home").containsEntry("world_state_version", 101L);
        Map<String, Object> ev = new tools.jackson.databind.json.JsonMapper().readValue((String) row.get("ev"), Map.class);
        assertThat(ev).containsEntry("aiFailed", "shadow_mode");
        Map<String, Object> s = (Map<String, Object>) ev.get("shadow");
        assertThat(s).containsEntry("correlationId", corr.toString()).containsEntry("executedPolicy", "RULE").containsEntry("aiExecuted", false)
                .containsEntry("model", "qwen3:8b").containsEntry("promptVersion", "home-planner-prompt-v5")
                .containsEntry("inputSchema", "home-planner-input-v1").containsEntry("outputSchema", "home-plan-v1")
                .containsEntry("shortfall", 1100).containsEntry("ledgerVersion", 41);
        Map<String, Object> rule = (Map<String, Object>) s.get("rule");
        assertThat(rule).containsEntry("action", "WORK").containsEntry("arguments", Map.of("activity", "fishing"));
        Map<String, Object> ai = (Map<String, Object>) s.get("ai");
        assertThat(ai).containsEntry("action", "BUY_PROPERTY").containsEntry("code", "UNKNOWN_PROPERTY").containsEntry("targetChange", true)
                .doesNotContainKey("extra");
        assertThat((String) ai.get("detail")).contains("[가림]").doesNotContain("kang@example.com");
        assertThat((String) row.get("ev")).doesNotContain("reasoning").doesNotContain("prompt\"");

        assertThat(jdbc.queryForObject("SELECT llm_status FROM agent_decision_explanations WHERE decision_id=?", String.class, decisionId))
                .isEqualTo("shadow");
        // 판단 기록만: 돈 · 소유 · 행동 기록 변화 없음
        assertThat(jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, id)).isEqualTo(coins);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM agent_action_runs WHERE player_id=?", Integer.class, id)).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM owned_assets WHERE owner_player_id=?", Integer.class, id)).isZero();

        // 실제 규칙 행동은 같은 correlationId 로 agent_action_runs 에 이어진다
        UUID key = UUID.randomUUID();
        Map<String, Object> run = new HashMap<>(Map.of("actionKey", key.toString(), "activity", "fishing", "source", "rule", "status", "SELECTED",
                "correlationId", corr.toString()));
        assertThat(api().send("POST", "/api/v1/agent/actions", run, a).status()).isEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT correlation_id FROM agent_action_runs WHERE action_key=?", UUID.class, key)).isEqualTo(corr);
    }

    @Test
    @DisplayName("Shadow 기록 거절: AI 실행(ACTIVE) 표시 · 숨은 추론 키 · rulePick 불일치 · 버전 · correlationId 형식")
    void shadow_거절() {
        String a = agent("섀도둘");
        Map<String, Object> active = shadow(UUID.randomUUID());
        active.put("aiExecuted", true);
        Res r1 = api().send("POST", "/api/v1/agent/decide", body(active), a);
        assertThat(r1.status()).isEqualTo(400);
        assertThat(r1.code()).isEqualTo("SHADOW_EXECUTION_FORBIDDEN");

        Map<String, Object> aiPolicy = shadow(UUID.randomUUID());
        aiPolicy.put("executedPolicy", "AI");
        assertThat(api().send("POST", "/api/v1/agent/decide", body(aiPolicy), a).code()).isEqualTo("SHADOW_EXECUTION_FORBIDDEN");

        Map<String, Object> reasoning = shadow(UUID.randomUUID());
        reasoning.put("ai", Map.of("action", "WORK", "chainOfThought", "숨은 생각"));
        assertThat(api().send("POST", "/api/v1/agent/decide", body(reasoning), a).code()).isEqualTo("REASONING_NOT_STORED");

        Map<String, Object> mismatch = body(shadow(UUID.randomUUID()));
        mismatch.put("rulePick", "buy_property");
        assertThat(api().send("POST", "/api/v1/agent/decide", mismatch, a).status()).as("AI 추천을 pick 으로 바꿔 끼울 수 없다").isEqualTo(400);

        Map<String, Object> version = shadow(UUID.randomUUID());
        version.put("v", "other");
        assertThat(api().send("POST", "/api/v1/agent/decide", body(version), a).status()).isEqualTo(400);

        Map<String, Object> corr = shadow(UUID.randomUUID());
        corr.put("correlationId", "not-a-uuid");
        assertThat(api().send("POST", "/api/v1/agent/decide", body(corr), a).status()).isEqualTo(400);

        assertThat(jdbc.queryForObject("SELECT count(*) FROM agent_decisions WHERE player_id=?", Integer.class, player(a))).isZero();
    }

    @Test
    @DisplayName("shadow 칸이 없으면 기존 판단 그대로 (서버 AI 가 후보 안의 답을 고를 수 있다)")
    void 기존_판단_회귀() {
        String a = agent("섀도셋");
        when(brain.available()).thenReturn(true);
        when(brain.think(anyString(), anyString())).thenReturn(Optional.of("{\"pick\": \"casino\", \"why\": \"한 판\"}"));
        Res d = api().send("POST", "/api/v1/agent/decide", Map.of("candidates", List.of(Map.of("id", "fishing", "about", "낚시"),
                Map.of("id", "casino", "about", "카지노")), "rulePick", "fishing", "ruleWhy", "규칙"), a);
        assertThat(d.body()).containsEntry("pick", "casino").containsEntry("by", "ai").doesNotContainKey("shadow");
    }
}
