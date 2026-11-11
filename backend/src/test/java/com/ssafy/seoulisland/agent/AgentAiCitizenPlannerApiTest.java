package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Map;
import java.util.Set;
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
import org.springframework.test.util.ReflectionTestUtils;

import com.ssafy.seoulisland.npc.NpcThinkBridge;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

/**
 * AI 시민 Planner 로컬 Qwen 연결 API (docs/agents/ai-citizen-local-qwen-connection.md): 인증 · 대상 시민 · 모델 응답 · 연결 없음.
 * 이 컨텍스트만 연결을 켠다 (기본 · 운영은 꺼짐). 릴레이 PC 는 가짜 (NpcThinkBridge mock).
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "app.agents.ai-citizen.relay.enabled=true",
        "app.agents.ai-citizen.relay.timeout-ms=3000"})
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AgentAiCitizenPlannerApiTest {

    static final String PATH = "/api/v1/agent/ai-citizen/planner-model";

    @Value("${local.server.port}")
    private int port;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private AgentAiCitizenPlannerRelay relay;

    @MockitoBean
    private NpcThinkBridge brain;

    private ApiClient api;

    private ApiClient api() {
        if (api == null) api = new ApiClient(port);
        return api;
    }

    private String login(String nickname, boolean agent) {
        String loginId = "pq" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        if (agent) jdbc.update("INSERT INTO agent_cards(login_id,nickname,card) VALUES (?,?,CAST(? AS jsonb))", loginId, nickname, "{}");
        api().send("POST", "/api/v1/auth/signup", Map.of("loginId", loginId, "password", "testpassword1", "nickname", nickname), null);
        return api().send("POST", "/api/v1/auth/login", Map.of("loginId", loginId, "password", "testpassword1"), null).cookie();
    }

    private UUID player(String session) {
        return UUID.fromString((String) api().send("GET", "/api/v1/me", null, session).child("player").get("id"));
    }

    private static Map<String, Object> body() {
        return Map.of("model", "qwen3:8b", "promptVersion", "home-planner-prompt-v8",
                "messages", List.of(Map.of("role", "system", "content", "규칙"), Map.of("role", "user", "content", "input: {}")),
                "format", Map.of("type", "object", "properties", Map.of()));
    }

    @Test
    @DisplayName("인증: 세션 없음 · 잘못된 세션은 401, 사람 계정은 403 NOT_AN_AGENT, 목록 밖 에이전트는 403 — 모델을 부르지 않는다")
    void rejectsUnauthenticatedAndOthers() {
        reset(brain);
        assertThat(api().send("POST", PATH, body(), null).status()).isEqualTo(401);
        assertThat(api().send("POST", PATH, body(), "SESSION=not-a-session").status()).isEqualTo(401);
        String human = login("사람" + UUID.randomUUID().toString().substring(0, 4), false);
        Res h = api().send("POST", PATH, body(), human);
        assertThat(h.status()).isEqualTo(403);
        assertThat(h.code()).isEqualTo("NOT_AN_AGENT");
        String other = login("목록밖" + UUID.randomUUID().toString().substring(0, 4), true);
        ReflectionTestUtils.setField(relay, "players", Set.of());
        Res o = api().send("POST", PATH, body(), other);
        assertThat(o.status()).isEqualTo(403);
        assertThat(o.code()).isEqualTo("AI_CITIZEN_NOT_TARGET");
        verify(brain, never()).plan(any(), any(), any());
    }

    @Test
    @DisplayName("대상 시민: 릴레이 PC 가 있으면 200 { content, model }, 없으면 503 MODEL_UNAVAILABLE · 상태 확인은 질문 없이")
    void answersForTargetCitizen() {
        reset(brain);
        String shinil = login("판단" + UUID.randomUUID().toString().substring(0, 4), true);
        ReflectionTestUtils.setField(relay, "players", Set.of(player(shinil)));
        when(brain.planReady()).thenReturn(true);
        when(brain.plan(any(), any(), any())).thenReturn(new NpcThinkBridge.PlanReply("{\"schema\":\"home-plan-v1\"}", null));
        Res ok = api().send("POST", PATH, body(), shinil);
        assertThat(ok.status()).isEqualTo(200);
        assertThat(ok.body()).containsEntry("content", "{\"schema\":\"home-plan-v1\"}").containsEntry("model", "qwen3:8b");
        Res st = api().send("GET", PATH + "/status", null, shinil);
        assertThat(st.status()).isEqualTo(200);
        assertThat(st.body()).containsEntry("relayOnline", true).containsEntry("model", "qwen3:8b");

        when(brain.planReady()).thenReturn(false);
        Res off = api().send("POST", PATH, body(), shinil);
        assertThat(off.status()).isEqualTo(503);
        assertThat(off.code()).isEqualTo("MODEL_UNAVAILABLE");

        Res bad = api().send("POST", PATH, Map.of("model", "other:1b", "messages", List.of(), "format", Map.of()), shinil);
        assertThat(bad.status()).isEqualTo(400);
    }

    @Autowired
    private AgentAiGate sharedGate;

    @Test
    @DisplayName("A안: 신일 판단이 연달아 시간 초과돼 Planner 관문이 RULE 이 돼도, 다른 시민 판단이 쓰는 공용 AI 관문은 그대로")
    void plannerFailuresDoNotTripSharedGate() {
        reset(brain);
        String shinil = login("판단" + UUID.randomUUID().toString().substring(0, 4), true);
        ReflectionTestUtils.setField(relay, "players", Set.of(player(shinil)));
        when(brain.planReady()).thenReturn(true);
        when(brain.plan(any(), any(), any())).thenReturn(new NpcThinkBridge.PlanReply(null, "MODEL_TIMEOUT"));
        Object original = ReflectionTestUtils.getField(relay, "gate");
        ReflectionTestUtils.setField(relay, "gate", AgentAiCitizenPlannerRelay.plannerGate(jdbcClient)); // 이 시험만의 새 Planner 관문
        try {
        Object sharedMode = sharedGate.status().get("mode");
        Object sharedFailures = sharedGate.status().get("consecutiveFailures");
        for (int i = 0; i < AgentAiGate.TRIP_FAILURES; i++) {
            Res r = api().send("POST", PATH, body(), shinil);
            assertThat(r.status()).isEqualTo(503);
            assertThat(r.code()).isEqualTo("MODEL_TIMEOUT");
        }
        assertThat(api().send("GET", PATH + "/status", null, shinil).body()).containsEntry("gateMode", "RULE");
        assertThat(api().send("POST", PATH, body(), shinil).code()).isEqualTo("MODEL_SKIPPED"); // Planner 관문만 쉰다
        assertThat(sharedGate.status().get("mode")).isEqualTo(sharedMode);
        assertThat(sharedGate.status().get("consecutiveFailures")).isEqualTo(sharedFailures);
        assertThat(ReflectionTestUtils.getField(relay, "gate")).isNotSameAs(sharedGate);
        assertThat(original).isNotSameAs(sharedGate);
        } finally {
            ReflectionTestUtils.setField(relay, "gate", original);
        }
    }

    @Autowired
    private org.springframework.jdbc.core.simple.JdbcClient jdbcClient;
}
