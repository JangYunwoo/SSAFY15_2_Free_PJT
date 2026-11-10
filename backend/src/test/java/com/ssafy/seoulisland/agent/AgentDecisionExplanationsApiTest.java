package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.when;

import java.util.HashMap;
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
 * 판단 설명 (2026-11-07): 구조화된 값만 저장 · 규칙/LLM · LLM 꺼짐 침묵 · 결과 · 관리자 권한 · 페이지 한도 · 보존.
 * 컨텍스트는 {@link AgentEvaluationApiTest} 와 같은 설정을 써서 재사용한다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "app.agents.login-ids=agenttesta,agenttestb")
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AgentDecisionExplanationsApiTest {

    @Value("${local.server.port}")
    private int port;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private AgentDecisionExplanations explanations;

    @MockitoBean
    private NpcThinkBridge brain;

    private ApiClient api;

    private ApiClient api() {
        if (api == null) api = new ApiClient(port);
        return api;
    }

    private String agent(String nickname) {
        String loginId = "dx" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        jdbc.update("INSERT INTO agent_cards(login_id,nickname,card) VALUES (?,?,CAST(? AS jsonb))", loginId, nickname, "{}");
        api().send("POST", "/api/v1/auth/signup", Map.of("loginId", loginId, "password", "testpassword1", "nickname", nickname), null);
        Res r = api().send("POST", "/api/v1/auth/login", Map.of("loginId", loginId, "password", "testpassword1"), null);
        assertThat(r.cookie()).isNotNull();
        return r.cookie();
    }

    private UUID player(String session) {
        return UUID.fromString((String) api().send("GET", "/api/v1/me", null, session).child("player").get("id"));
    }

    private Map<String, String> admin() {
        String admin = api().newSession();
        jdbc.update("UPDATE accounts SET role = 'ADMIN' WHERE id = (SELECT account_id FROM players WHERE id = ?)", player(admin));
        Res csrf = api().send("GET", "/api/v1/auth/csrf", null, admin);
        return Map.of("Cookie", admin, (String) csrf.body().get("headerName"), (String) csrf.body().get("token"));
    }

    private static Map<String, Object> decideBody(Map<String, Object> explain, String importance) {
        Map<String, Object> m = new HashMap<>();
        m.put("candidates", List.of(Map.of("id", "fishing", "about", "한강 낚시"), Map.of("id", "explore", "about", "산책")));
        m.put("rulePick", "fishing");
        m.put("ruleWhy", "fishing 성향 70/100을 반영했다");
        m.put("persona", Map.of("summary", "느긋한", "speech", "반말", "risk", 30, "saving", 60, "likes", List.of("fishing"), "wish", "물고기 도감 채우기"));
        m.put("importance", importance);
        if (explain != null) m.put("explain", explain);
        return m;
    }

    private static Map<String, Object> explain() {
        Map<String, Object> e = new HashMap<>();
        e.put("rule", "weighted");
        e.put("goal", Map.of("types", List.of("FISH_DEX", "NOT_A_GOAL", "HOME_OWNER"), "wish", "물고기 도감 채우기"));
        e.put("personality", Map.of("type", "CALM", "stats", Map.of("life", 70, "story", 140, "hack", 5), "risk", 30, "saving", 60));
        e.put("scores", List.of(
                Map.of("id", "fishing", "score", 12.3456, "share", 0.7, "factors", Map.of("personality", 70, "interest", 1.2, "prompt", 99)),
                Map.of("id", "explore", "score", 99999, "share", 0.3, "factors", Map.of("context", 0.8)),
                Map.of("id", "casino", "score", 5, "share", 0.1, "factors", Map.of())));
        e.put("excluded", List.of(Map.of("id", "minigame", "reason", "economy_limit"), Map.of("id", "farming", "reason", "secret thoughts")));
        e.put("thoughts", "LLM 의 숨은 생각");
        return e;
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> latest(Map<String, String> admin, UUID agent) {
        Res r = api().sendWithHeaders("GET", "/api/v1/admin/agents/" + agent + "/explanations?limit=5", null, admin);
        assertThat(r.status()).isEqualTo(200);
        return ((List<Map<String, Object>>) r.body().get("items")).get(0);
    }

    @Test
    @DisplayName("규칙 판단: 구조화된 값만 (모르는 목표 · 곱한 값 · 후보 · 이유 · 덧붙인 생각은 버림), LLM 꺼짐 표시, 결과는 성공/실패 코드로")
    @SuppressWarnings("unchecked")
    void 규칙_판단과_결과() {
        when(brain.available()).thenReturn(false);
        String a = agent("설명하나");
        UUID id = player(a);
        Res d = api().send("POST", "/api/v1/agent/decide", decideBody(explain(), "normal"), a);
        assertThat(d.status()).isEqualTo(200);
        long decisionId = ((Number) d.body().get("id")).longValue();

        Map<String, String> admin = admin();
        Res page = api().sendWithHeaders("GET", "/api/v1/admin/agents/" + id + "/explanations", null, admin);
        assertThat(((Map<String, Object>) page.body().get("current")).get("picked")).as("결과 전에는 지금 하는 일").isEqualTo("fishing");
        Map<String, Object> e = latest(admin, id);
        assertThat(e).containsEntry("kind", "activity").containsEntry("picked", "fishing").containsEntry("engine", "rule")
                .containsEntry("llmStatus", "unavailable").containsEntry("rule", "weighted");
        assertThat((List<Object>) ((Map<String, Object>) e.get("goal")).get("types")).containsExactly("FISH_DEX", "HOME_OWNER");
        Map<String, Object> personality = (Map<String, Object>) e.get("personality");
        assertThat(personality).containsEntry("type", "CALM");
        assertThat((Map<String, Object>) personality.get("stats")).containsOnlyKeys("life", "story").containsEntry("story", 100.0);
        List<Map<String, Object>> scores = (List<Map<String, Object>>) e.get("scores");
        assertThat(scores).extracting(s -> s.get("id")).containsExactly("fishing", "explore");
        assertThat(scores.get(0).get("score")).isEqualTo(12.346);
        assertThat((Map<String, Object>) scores.get(0).get("factors")).containsOnlyKeys("personality", "interest");
        assertThat(scores.get(1).get("score")).as("상한").isEqualTo(1000.0);
        assertThat((List<Object>) e.get("excluded")).hasSize(1);
        String raw = jdbc.queryForObject("SELECT row_to_json(x)::text FROM agent_decision_explanations x WHERE decision_id=?", String.class, decisionId);
        assertThat(raw).doesNotContain("숨은 생각", "secret", "prompt", "한강 낚시", "성향 70/100");

        assertThat(api().send("POST", "/api/v1/agent/decisions/" + decisionId + "/result",
                Map.of("result", "낚시 실패", "outcome", "failure", "failureCode", "TIMEOUT"), a).status()).isEqualTo(200);
        Map<String, Object> done = latest(admin, id);
        assertThat(done).containsEntry("outcome", "failure").containsEntry("failureCode", "TIMEOUT");
        assertThat(done.get("finishedAt")).isNotNull();
        api().send("POST", "/api/v1/agent/decisions/" + decisionId + "/result", Map.of("result", "x", "outcome", "failure", "failureCode", "drop table"), a);
        assertThat(latest(admin, id).get("failureCode")).as("코드 모양이 아니면 버림").isNull();

        // 중요하지 않은 판단 · 설명 없는 예전 실행기
        api().send("POST", "/api/v1/agent/decide", decideBody(null, "low"), a);
        Map<String, Object> low = latest(admin, id);
        assertThat(low).containsEntry("llmStatus", "low_importance").containsEntry("engine", "rule");
        assertThat((List<Map<String, Object>>) low.get("scores")).extracting(s -> s.get("id")).containsExactly("fishing", "explore");
    }

    @Test
    @DisplayName("LLM 판단은 LLM 사용으로 표시하고 LLM 이유 문장 · 프롬프트는 설명에 없다 · LLM 꺼진 채팅은 내용 없이 침묵 한 줄")
    void LLM_사용과_침묵() {
        String a = agent("설명둘");
        UUID id = player(a);
        when(brain.available()).thenReturn(true);
        when(brain.think(anyString(), anyString())).thenReturn(Optional.of("{\"pick\": \"explore\", \"why\": \"숨겨진생각문장\", \"evidence\": \"근거문장\"}"));
        api().send("POST", "/api/v1/agent/decide", decideBody(explain(), "high"), a);
        Map<String, String> admin = admin();
        Map<String, Object> e = latest(admin, id);
        assertThat(e).containsEntry("engine", "llm").containsEntry("llmStatus", "used").containsEntry("picked", "explore");
        String stored = jdbc.queryForObject("SELECT string_agg(row_to_json(x)::text, ',') FROM agent_decision_explanations x WHERE player_id=?", String.class, id);
        assertThat(stored).doesNotContain("숨겨진생각문장", "근거문장", "JSON");

        when(brain.available()).thenReturn(false);
        Res reply = api().send("POST", "/api/v1/agent/chat-reply",
                Map.of("message", "비밀메시지 내 전화번호는 01012345678", "speaker", "철수"), a);
        assertThat(reply.status()).isEqualTo(200);
        Map<String, Object> silent = latest(admin, id);
        assertThat(silent).containsEntry("kind", "chat").containsEntry("engine", "none").containsEntry("llmStatus", "silent_unavailable");
        String all = jdbc.queryForObject("SELECT string_agg(row_to_json(x)::text, ',') FROM agent_decision_explanations x WHERE player_id=?", String.class, id);
        assertThat(all).doesNotContain("비밀메시지", "01012345678", "철수");
    }

    @Test
    @DisplayName("관리자만 · 에이전트가 아니면 404 · 한 번에 최대 50개와 다음 장 커서")
    @SuppressWarnings("unchecked")
    void 권한과_페이지() {
        when(brain.available()).thenReturn(false);
        String a = agent("설명셋");
        UUID id = player(a);
        for (int i = 0; i < 55; i++) {
            jdbc.update("INSERT INTO agent_decision_explanations(player_id, kind, engine, llm_status) VALUES (?, 'chat', 'none', 'silent_unavailable')", id);
        }
        Map<String, String> admin = admin();
        Res first = api().sendWithHeaders("GET", "/api/v1/admin/agents/" + id + "/explanations?limit=500", null, admin);
        List<Map<String, Object>> items = (List<Map<String, Object>>) first.body().get("items");
        assertThat(items).hasSize(AgentDecisionExplanations.PAGE_MAX);
        Object next = first.body().get("next");
        assertThat(next).isNotNull();
        Res second = api().sendWithHeaders("GET", "/api/v1/admin/agents/" + id + "/explanations?limit=50&before=" + next, null, admin);
        List<Map<String, Object>> rest = (List<Map<String, Object>>) second.body().get("items");
        assertThat(rest).hasSize(5);
        assertThat(second.body().get("next")).isNull();
        assertThat(first.body()).containsEntry("keepDays", 7).containsEntry("keepPerAgent", 300);

        assertThat(api().send("GET", "/api/v1/admin/agents/" + id + "/explanations", null, a).status()).isEqualTo(403);
        assertThat(api().send("GET", "/api/v1/admin/agents/" + id + "/explanations", null, api().newSession()).status()).isEqualTo(403);
        String human = api().newSession();
        assertThat(api().sendWithHeaders("GET", "/api/v1/admin/agents/" + player(human) + "/explanations", null, admin).status()).isEqualTo(404);
    }

    @Test
    @DisplayName("보존: 7일 지난 줄과 에이전트마다 최근 300개를 넘는 줄은 지운다 (최신은 남김)")
    void 보존() {
        String a = agent("설명넷");
        UUID id = player(a);
        jdbc.update("""
                INSERT INTO agent_decision_explanations(player_id, kind, engine, llm_status)
                SELECT ?, 'chat', 'none', 'silent_unavailable' FROM generate_series(1, 320)
                """, id);
        jdbc.update("""
                INSERT INTO agent_decision_explanations(player_id, kind, engine, llm_status, created_at)
                VALUES (?, 'chat', 'none', 'silent_unavailable', now() - interval '8 days')
                """, id);
        long newest = jdbc.queryForObject("SELECT max(id) FROM agent_decision_explanations WHERE player_id=? AND created_at > now() - interval '1 day'", Long.class, id);

        explanations.prune();

        assertThat(jdbc.queryForObject("SELECT count(*) FROM agent_decision_explanations WHERE player_id=?", Long.class, id))
                .isEqualTo(AgentDecisionExplanations.KEEP_PER_AGENT);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM agent_decision_explanations WHERE created_at < now() - interval '7 days'", Long.class)).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM agent_decision_explanations WHERE id=?", Long.class, newest)).isEqualTo(1);
    }
}
