package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.when;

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
 * AI 에이전트 유저의 일기 · 판단 기록 (설계 docs/designs/ai-agent-users.md 4단계).
 * LLM 은 가짜({@link NpcThinkBridge} 목)로 바꿔 AI 선택 · 후보 밖 대답 · 꺼짐을 확인한다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "app.agents.login-ids=agenttesta,agenttestb")
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AgentApiTest {

    @Value("${local.server.port}")
    private int port;

    @Autowired
    private JdbcTemplate jdbc;

    @MockitoBean
    private NpcThinkBridge brain;

    private ApiClient api;

    private ApiClient api() {
        if (api == null) {
            api = new ApiClient(port);
        }
        return api;
    }

    private String login(String loginId) {
        api().send("POST", "/api/v1/auth/signup", Map.of("loginId", loginId, "password", "testpassword1",
                "nickname", loginId.endsWith("a") ? "에이전트A" : "에이전트B"), null);
        Res r = api().send("POST", "/api/v1/auth/login", Map.of("loginId", loginId, "password", "testpassword1"), null);
        assertThat(r.cookie()).isNotNull();
        return r.cookie();
    }

    private static Map<String, Object> decideBody() {
        return Map.of(
                "candidates", List.of(Map.of("id", "fishing", "about", "한강에서 낚시"), Map.of("id", "sightsee", "about", "명소 구경")),
                "rulePick", "fishing", "ruleWhy", "낚시 좋아함",
                "state", Map.of("fish", 2),
                "persona", Map.of("summary", "시끄러운 단골", "risk", 90, "saving", 20, "likes", List.of("fishing"), "wish", "슈퍼카"));
    }

    @Test
    @DisplayName("에이전트가 아니면 일기 · 판단을 쓸 수 없다")
    void 에이전트만() {
        String person = api().newSession();
        assertThat(api().send("POST", "/api/v1/agent/journal",
                Map.of("kind", "did", "activity", "fishing", "summary", "x"), person).status()).isEqualTo(403);
        assertThat(api().send("POST", "/api/v1/agent/decide", decideBody(), person).status()).isEqualTo(403);
    }

    @Test
    @DisplayName("AI 가 켜져 있으면 후보 안의 AI 선택 · 이유가 남고, 근거에 일기 숫자가 들어간다. 결과를 붙일 수 있다")
    void AI_선택과_근거() {
        String agent = login("agenttesta");
        Res j1 = api().send("POST", "/api/v1/agent/journal",
                Map.of("kind", "did", "activity", "fishing", "coins", 300, "count", 4, "summary", "낚시 4마리 300냥"), agent);
        assertThat(j1.status()).isEqualTo(200);
        api().send("POST", "/api/v1/agent/journal",
                Map.of("kind", "did", "activity", "fishing", "coins", 100, "summary", "낚시 1마리 100냥"), agent);

        when(brain.available()).thenReturn(true);
        when(brain.think(anyString(), anyString())).thenReturn(Optional.of(
                "{\"pick\": \"sightsee\", \"why\": \"낚시는 어제 많이 했으니 구경도 해 보자\", \"evidence\": \"낚시 평균 200냥\"}"));
        Res d = api().send("POST", "/api/v1/agent/decide", decideBody(), agent);
        assertThat(d.status()).isEqualTo(200);
        assertThat(d.body()).containsEntry("pick", "sightsee").containsEntry("by", "ai");
        assertThat(d.body().get("why")).asString().contains("구경");

        long id = ((Number) d.body().get("id")).longValue();
        String evidence = jdbc.queryForObject("SELECT evidence::text FROM agent_decisions WHERE id = ?", String.class, id);
        assertThat(evidence).contains("\"activity\": \"fishing\"").contains("\"avgCoins\": 200").contains("낚시 평균 200냥");

        Res r = api().send("POST", "/api/v1/agent/decisions/" + id + "/result", Map.of("result", "명소 3곳 구경"), agent);
        assertThat(r.status()).isEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT result FROM agent_decisions WHERE id = ?", String.class, id)).isEqualTo("명소 3곳 구경");
    }

    @Test
    @DisplayName("AI 가 후보 밖을 고르거나 꺼져 있으면 규칙의 선택이 남는다 (누가 골랐는지 rule)")
    void 규칙으로_대신() {
        String agent = login("agenttestb");
        when(brain.available()).thenReturn(true);
        when(brain.think(anyString(), anyString())).thenReturn(Optional.of("{\"pick\": \"casino\", \"why\": \"한탕\"}"));
        Res outside = api().send("POST", "/api/v1/agent/decide", decideBody(), agent);
        assertThat(outside.body()).containsEntry("pick", "fishing").containsEntry("by", "rule").containsEntry("why", "낚시 좋아함");

        when(brain.available()).thenReturn(false);
        Res off = api().send("POST", "/api/v1/agent/decide", decideBody(), agent);
        assertThat(off.body()).containsEntry("pick", "fishing").containsEntry("by", "rule");
        long id = ((Number) off.body().get("id")).longValue();
        assertThat(jdbc.queryForObject("SELECT evidence::text FROM agent_decisions WHERE id = ?", String.class, id)).contains("offline");
    }

    @Test
    @DisplayName("잘못된 후보 · 규칙 선택이 후보 밖이면 400, 다른 에이전트의 판단에는 결과를 못 붙인다")
    void 검사() {
        String a = login("agenttesta");
        when(brain.available()).thenReturn(false);
        assertThat(api().send("POST", "/api/v1/agent/decide",
                Map.of("candidates", List.of(Map.of("id", "fishing")), "rulePick", "casino"), a).status()).isEqualTo(400);
        assertThat(api().send("POST", "/api/v1/agent/decide",
                Map.of("candidates", List.of(Map.of("id", "Bad Id!")), "rulePick", "Bad Id!"), a).status()).isEqualTo(400);
        long id = ((Number) api().send("POST", "/api/v1/agent/decide", decideBody(), a).body().get("id")).longValue();
        String b = login("agenttestb");
        assertThat(api().send("POST", "/api/v1/agent/decisions/" + id + "/result", Map.of("result", "x"), b).status()).isEqualTo(404);
    }

    @Test
    @DisplayName("관리자는 에이전트별 판단(고른 것 · 이유 · 근거 · 결과)과 일기를 본다. 일반 회원은 못 본다")
    void 관리자_화면() {
        String a = login("agenttesta");
        when(brain.available()).thenReturn(false);
        api().send("POST", "/api/v1/agent/decide", decideBody(), a);

        String person = api().newSession();
        assertThat(api().send("GET", "/api/v1/admin/agents", null, person).status()).isEqualTo(403);

        String admin = api().newSession();
        UUID adminPlayer = UUID.fromString((String) api().send("GET", "/api/v1/me", null, admin).child("player").get("id"));
        jdbc.update("UPDATE accounts SET role = 'ADMIN' WHERE id = (SELECT account_id FROM players WHERE id = ?)", adminPlayer);
        Res o = api().send("GET", "/api/v1/admin/agents", null, admin);
        assertThat(o.status()).isEqualTo(200);
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> agents = (List<Map<String, Object>>) o.body().get("agents");
        Map<String, Object> mine = agents.stream().filter(x -> "에이전트A".equals(x.get("nickname"))).findFirst().orElseThrow();
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> decisions = (List<Map<String, Object>>) mine.get("decisions");
        assertThat(decisions).isNotEmpty();
        assertThat(decisions.get(0)).containsKeys("picked", "reason", "evidence", "by", "result");

        Res metrics = api().send("GET", "/api/v1/admin/agents/metrics?hours=24", null, admin);
        assertThat(metrics.status()).isEqualTo(200);
        assertThat(metrics.body()).containsKeys("windowHours", "humanBaseline", "agents");
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> measured = (List<Map<String, Object>>) metrics.body().get("agents");
        assertThat(measured).anySatisfy(x -> assertThat(x).containsKeys("humanLikeScore", "chat", "decisions", "activity"));
    }
}
