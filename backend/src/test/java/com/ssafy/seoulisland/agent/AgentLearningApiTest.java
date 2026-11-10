package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;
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

/** 제한된 경험 학습 (로드맵 9단계) */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "app.agents.login-ids=agenttesta,agenttestb")
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AgentLearningApiTest {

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
        String loginId = "le" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        jdbc.update("INSERT INTO agent_cards(login_id,nickname,card) VALUES (?,?,CAST(? AS jsonb))", loginId, nickname, "{}");
        api().send("POST", "/api/v1/auth/signup", Map.of("loginId", loginId, "password", "testpassword1", "nickname", nickname), null);
        return api().send("POST", "/api/v1/auth/login", Map.of("loginId", loginId, "password", "testpassword1"), null).cookie();
    }

    private UUID player(String session) {
        return UUID.fromString((String) api().send("GET", "/api/v1/me", null, session).child("player").get("id"));
    }

    @Test
    @DisplayName("허용된 값만 이동 평균으로 배우고, 한도 · 프롬프트 같은 키는 거절하며, 관리자가 잘못 배운 값을 지운다")
    void 학습() {
        String a = agent("학습하나");
        UUID id = player(a);
        agent("학습친구");
        Res first = api().send("POST", "/api/v1/agent/learning/observations", Map.of("observations", List.of(
                Map.of("key", "success.fishing", "value", 1.0),
                Map.of("key", "strategy.minigame.karaoke", "value", 400.0),
                Map.of("key", "partner.name", "partnerName", "학습친구", "value", 0.8))), a);
        assertThat(first.status()).isEqualTo(200);
        api().send("POST", "/api/v1/agent/learning/observations", Map.of("observations", List.of(
                Map.of("key", "success.fishing", "value", 0.0, "weight", 0.2))), a);
        Res params = api().send("GET", "/api/v1/agent/learning", null, a);
        @SuppressWarnings("unchecked")
        Map<String, Map<String, Object>> p = (Map<String, Map<String, Object>>) params.body().get("params");
        assertThat(p.get("success.fishing")).containsEntry("value", 0.8).containsEntry("samples", 2);
        assertThat(p.values()).anySatisfy(x -> assertThat(x).containsEntry("nickname", "학습친구"));

        assertThat(api().send("POST", "/api/v1/agent/learning/observations", Map.of("observations", List.of(
                Map.of("key", "income.daily_cap", "value", 99999.0))), a).code()).isEqualTo("FORBIDDEN_LEARNING_KEY");
        assertThat(api().send("POST", "/api/v1/agent/learning/observations", Map.of("observations", List.of(
                Map.of("key", "interest.system_prompt", "value", 1.0))), a).code()).isEqualTo("FORBIDDEN_LEARNING_KEY");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM agent_learned_params WHERE player_id=?", Long.class, id)).isEqualTo(3L);

        String admin = api().newSession();
        jdbc.update("UPDATE accounts SET role = 'ADMIN' WHERE id = (SELECT account_id FROM players WHERE id = ?)", player(admin));
        Res csrf = api().send("GET", "/api/v1/auth/csrf", null, admin);
        Map<String, String> headers = Map.of("Cookie", admin, (String) csrf.body().get("headerName"), (String) csrf.body().get("token"));
        Res reset = api().sendWithHeaders("DELETE", "/api/v1/admin/agents/" + id + "/learning?namespace=strategy&reason="
                + java.net.URLEncoder.encode("잘못 배움", java.nio.charset.StandardCharsets.UTF_8), null, headers);
        assertThat(reset.body()).containsEntry("deleted", 1);
        assertThat(api().send("POST", "/api/v1/agent/learning/observations", Map.of("observations", List.of(
                Map.of("key", "success.fishing", "value", 1.0))), api().newSession()).status()).isEqualTo(403);
    }
}
