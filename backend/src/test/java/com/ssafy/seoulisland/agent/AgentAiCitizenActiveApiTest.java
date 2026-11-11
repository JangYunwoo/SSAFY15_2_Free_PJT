package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.util.ReflectionTestUtils;

import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.npc.NpcThinkBridge;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

/**
 * AI 시민 4단계 ACTIVE 한 번 실행 (docs/agents/ai-citizen-active-one-action.md): 서버 허가.
 * 이 컨텍스트만 ACTIVE 를 켠다 (기본 · 운영은 꺼짐 → {@link AgentShadowDecideApiTest} 의 거절 그대로).
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "app.agents.login-ids=agenttesta,agenttestb",
        "app.agents.ai-citizen.active.enabled=true",
        "app.agents.ai-citizen.active.activities=fishing,farming",
        "app.agents.ai-citizen.active.max-runs=5"})
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AgentAiCitizenActiveApiTest {

    @Value("${local.server.port}")
    private int port;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private AgentAiCitizenActive active;

    @MockitoBean
    private NpcThinkBridge brain;

    private ApiClient api;

    private ApiClient api() {
        if (api == null) api = new ApiClient(port);
        return api;
    }

    private String agent(String nickname) {
        String loginId = "ac" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        jdbc.update("INSERT INTO agent_cards(login_id,nickname,card) VALUES (?,?,CAST(? AS jsonb))", loginId, nickname, "{}");
        api().send("POST", "/api/v1/auth/signup", Map.of("loginId", loginId, "password", "testpassword1", "nickname", nickname), null);
        return api().send("POST", "/api/v1/auth/login", Map.of("loginId", loginId, "password", "testpassword1"), null).cookie();
    }

    private UUID player(String session) {
        return UUID.fromString((String) api().send("GET", "/api/v1/me", null, session).child("player").get("id"));
    }

    /** 실행기 active.mjs 가 보내는 모양: 규칙 산책 vs AI 낚시 (검증 통과) · 실행 정책 AI */
    private static Map<String, Object> record(String action, Map<String, Object> args, boolean valid) {
        Map<String, Object> s = new LinkedHashMap<>();
        s.put("v", "ai-citizen-shadow-v1");
        s.put("correlationId", UUID.randomUUID().toString());
        s.put("goalKey", "long.home");
        s.put("worldStateVersion", 100);
        s.put("ledgerVersion", 40);
        s.put("shortfall", 500);
        s.put("coins", 1500);
        s.put("rule", Map.of("pick", "explore", "action", "OTHER", "arguments", Map.of("activity", "explore"), "source", "rule",
                "reasonCode", "RULE_SELECTED", "reasonSummary", "탐험 성향"));
        Map<String, Object> ai = new HashMap<>();
        ai.put("action", action);
        ai.put("arguments", args);
        ai.put("reasonSummary", "목표 집까지 부족한 돈 500을 번다");
        ai.put("valid", valid);
        ai.put("allowed", valid);
        s.put("ai", ai);
        s.put("model", "qwen3:8b");
        s.put("promptVersion", "home-planner-prompt-v6");
        s.put("fallback", Map.of("used", false));
        s.put("executedPolicy", "AI");
        s.put("aiExecuted", false);
        return s;
    }

    private static Map<String, Object> body(Map<String, Object> shadow) {
        Map<String, Object> b = new HashMap<>();
        b.put("candidates", List.of(Map.of("id", "work", "about", "일"), Map.of("id", "buy_property", "about", "구매"),
                Map.of("id", "report_result", "about", "보고"), Map.of("id", "other:explore", "about", "산책")));
        b.put("rulePick", "other:explore");
        b.put("ruleWhy", "탐험 성향");
        b.put("goalKey", "long.home");
        b.put("worldStateVersion", 100);
        b.put("importance", "low");
        b.put("policy", "rule");
        b.put("shadow", shadow);
        return b;
    }

    private long aiDecisions(UUID id) {
        return jdbc.queryForObject("SELECT count(*) FROM agent_decisions WHERE player_id=? AND evidence->'shadow'->>'executedPolicy'='AI'", Long.class, id);
    }

    @Test
    @DisplayName("허락된 계정 · 낚시 · 검증 통과 → AI 정책 판단 (pick work · by ai · 서버 AI 안 부름) · 두 번째는 409 (설정 5여도 코드 상한 1)")
    void 한번_허가() {
        String a = agent("액티브하나");
        UUID id = player(a);
        ReflectionTestUtils.setField(active, "playerId", id);
        Res ok = api().send("POST", "/api/v1/agent/decide", body(record("WORK", Map.of("activity", "fishing"), true)), a);
        assertThat(ok.status()).isEqualTo(200);
        assertThat(ok.body()).containsEntry("pick", "work").containsEntry("by", "ai").containsEntry("executedPolicy", "AI")
                .containsEntry("reasonCode", "AI_SELECTED");
        Map<String, Object> row = jdbc.queryForMap("""
                SELECT picked, decided_by, policy_source, evidence->'shadow'->>'executedPolicy' AS policy,
                       evidence->'shadow'->'rule'->>'pick' AS rule_pick, evidence->'shadow'->>'aiExecuted' AS executed
                FROM agent_decisions WHERE id=?""", ((Number) ok.body().get("id")).longValue());
        assertThat(row).containsEntry("picked", "work").containsEntry("decided_by", "ai").containsEntry("policy_source", "ai")
                .containsEntry("policy", "AI").containsEntry("rule_pick", "explore").containsEntry("executed", "false");
        verify(brain, never()).think(anyString(), anyString());

        Res again = api().send("POST", "/api/v1/agent/decide", body(record("WORK", Map.of("activity", "fishing"), true)), a);
        assertThat(again.status()).isEqualTo(409);
        assertThat(again.code()).isEqualTo("ACTIVE_LIMIT_REACHED");
        assertThat(aiDecisions(id)).as("한도를 넘은 판단은 남지 않는다").isEqualTo(1L);
        // 실행 정책 RULE (Shadow 기록) 은 한도와 상관없이 그대로 받는다
        Map<String, Object> rule = record("WORK", Map.of("activity", "fishing"), true);
        rule.put("executedPolicy", "RULE");
        assertThat(api().send("POST", "/api/v1/agent/decide", body(rule), a).status()).isEqualTo(200);
    }

    @Test
    @DisplayName("거절: 다른 계정 403 · 다른 활동(농사, 설정에 있어도 코드 상한 밖) · 구매 · 검증 실패 → 판단도 남지 않음")
    void 거절() {
        String target = agent("액티브둘");
        String other = agent("액티브셋");
        UUID targetId = player(target);
        ReflectionTestUtils.setField(active, "playerId", targetId);

        Res notTarget = api().send("POST", "/api/v1/agent/decide", body(record("WORK", Map.of("activity", "fishing"), true)), other);
        assertThat(notTarget.status()).isEqualTo(403);
        assertThat(notTarget.code()).isEqualTo("ACTIVE_NOT_TARGET");
        assertThat(aiDecisions(player(other))).isZero();

        Res farming = api().send("POST", "/api/v1/agent/decide", body(record("WORK", Map.of("activity", "farming"), true)), target);
        assertThat(farming.code()).isEqualTo("ACTIVE_ACTION_NOT_ALLOWED");
        Res buy = api().send("POST", "/api/v1/agent/decide", body(record("BUY_PROPERTY", Map.of("propertyId", "DEMO-HOME"), true)), target);
        assertThat(buy.code()).isEqualTo("ACTIVE_ACTION_NOT_ALLOWED");
        Res invalid = api().send("POST", "/api/v1/agent/decide", body(record("WORK", Map.of("activity", "fishing"), false)), target);
        assertThat(invalid.code()).isEqualTo("SHADOW_EXECUTION_FORBIDDEN");
        Map<String, Object> executed = record("WORK", Map.of("activity", "fishing"), true);
        executed.put("aiExecuted", true);
        assertThat(api().send("POST", "/api/v1/agent/decide", body(executed), target).code()).isEqualTo("SHADOW_EXECUTION_FORBIDDEN");
        assertThat(aiDecisions(targetId)).isZero();
    }

    @Test
    @DisplayName("운영(prod) 프로필 · 꺼짐 · 계정 미설정이면 켜져 있어도 거절, 설정의 활동 · 횟수는 코드 상한(낚시 · 1)으로 잘린다")
    void 환경_거절() {
        UUID id = UUID.randomUUID();
        MockEnvironment prod = new MockEnvironment();
        prod.setActiveProfiles("prod");
        assertThatThrownBy(() -> new AgentAiCitizenActive(null, prod, true, id.toString(), "fishing", 1).check(id, "WORK", "fishing"))
                .isInstanceOf(ApiProblem.class).extracting(e -> ((ApiProblem) e).code()).isEqualTo("SHADOW_EXECUTION_FORBIDDEN");
        assertThatThrownBy(() -> new AgentAiCitizenActive(null, new MockEnvironment(), false, id.toString(), "fishing", 1).check(id, "WORK", "fishing"))
                .extracting(e -> ((ApiProblem) e).code()).isEqualTo("SHADOW_EXECUTION_FORBIDDEN");
        assertThatThrownBy(() -> new AgentAiCitizenActive(null, new MockEnvironment(), true, "", "fishing", 1).check(id, "WORK", "fishing"))
                .extracting(e -> ((ApiProblem) e).code()).isEqualTo("ACTIVE_NOT_TARGET");
        AgentAiCitizenActive local = new AgentAiCitizenActive(null, new MockEnvironment(), true, id.toString(), "fishing,farming,buy", 9);
        local.check(id, "WORK", "fishing");
        assertThatThrownBy(() -> local.check(id, "WORK", "farming")).extracting(e -> ((ApiProblem) e).code()).isEqualTo("ACTIVE_ACTION_NOT_ALLOWED");
        assertThat(ReflectionTestUtils.getField(local, "maxRuns")).isEqualTo(1);
    }

    @Test
    @DisplayName("목표 long.home(homesAtLeast) 는 사는 집만: 텃밭 · 차고만 있으면 0, 사는 집이 있으면 완료, 예전 사실(칸 없음)은 homes")
    void 텃밭은_집이_아님() {
        Map<String, Object> want = Map.of("homesAtLeast", 1);
        assertThat(AgentGoals.progress(want, Map.of("homes", 1L, "residentialHomes", 0L))).isZero();
        assertThat(AgentGoals.progress(want, Map.of("homes", 2L, "residentialHomes", 1L))).isEqualTo(1.0);
        assertThat(AgentGoals.progress(want, Map.of("homes", 1L))).isEqualTo(1.0);
    }
}
