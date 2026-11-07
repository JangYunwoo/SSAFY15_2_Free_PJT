package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.when;

import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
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

import com.ssafy.seoulisland.npc.NpcThinkBridge;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

/** 교대 출근 (2026-11-07) */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "app.agents.login-ids=agenttesta,agenttestb")
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AgentRosterApiTest {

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
        String loginId = "ut" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        jdbc.update("INSERT INTO agent_cards(login_id,nickname,card) VALUES (?,?,CAST(? AS jsonb))", loginId, nickname, "{}");
        api().send("POST", "/api/v1/auth/signup", Map.of("loginId", loginId, "password", "testpassword1", "nickname", nickname), null);
        return api().send("POST", "/api/v1/auth/login", Map.of("loginId", loginId, "password", "testpassword1"), null).cookie();
    }

    private UUID player(String session) {
        return UUID.fromString((String) api().send("GET", "/api/v1/me", null, session).child("player").get("id"));
    }

    private static Map<String, Object> select(String messageId, String text, String speaker) {
        Map<String, Object> m = new HashMap<>();
        m.put("messageId", messageId);
        m.put("text", text);
        m.put("speaker", speaker);
        m.put("activity", "fishing");
        m.put("speechStyle", "casual");
        return m;
    }

    private Map<String, String> admin() {
        String admin = api().newSession();
        jdbc.update("UPDATE accounts SET role = 'ADMIN' WHERE id = (SELECT account_id FROM players WHERE id = ?)", player(admin));
        Res csrf = api().send("GET", "/api/v1/auth/csrf", null, admin);
        return Map.of("Cookie", admin, (String) csrf.body().get("headerName"), (String) csrf.body().get("token"));
    }

    @Test
    @DisplayName("에이전트는 자기 출근 여부를 읽고, 관리자가 모두 퇴근 · 모두 출근 · 교대 자동으로 바꾸면 바로 따른다")
    void 출퇴근() {
        String a = agent("교대하나");
        Map<String, String> admin = admin();
        api().sendWithHeaders("PUT", "/api/v1/admin/agents/workforce", Map.of("mode", "all_in", "reason", "시험 시작"), admin);
        Res duty = api().send("GET", "/api/v1/agent/duty", null, a);
        assertThat(duty.status()).isEqualTo(200);
        assertThat(duty.body()).containsEntry("onDuty", true);
        Res out = api().sendWithHeaders("PUT", "/api/v1/admin/agents/workforce", Map.of("mode", "all_out", "reason", "주말 점검"), admin);
        assertThat(out.status()).isEqualTo(200);
        assertThat(out.body()).containsEntry("mode", "all_out").containsEntry("onDutyNow", 0);
        assertThat(api().send("GET", "/api/v1/agent/duty", null, a).body()).containsEntry("onDuty", false);
        Res in = api().sendWithHeaders("PUT", "/api/v1/admin/agents/workforce", Map.of("mode", "auto", "targetOnline", 500, "shiftHours", 2, "reason", "다시 교대"), admin);
        assertThat(in.body()).containsEntry("mode", "auto").containsEntry("shiftHours", 2);
        assertThat(api().send("GET", "/api/v1/agent/duty", null, a).body()).containsEntry("onDuty", true);
        assertThat(api().sendWithHeaders("PUT", "/api/v1/admin/agents/workforce", Map.of("targetOnline", 9999, "reason", "잘못"), admin).status()).isEqualTo(400);
        assertThat(api().send("GET", "/api/v1/agent/duty", null, api().newSession()).status()).isEqualTo(403);
        api().sendWithHeaders("PUT", "/api/v1/admin/agents/workforce", Map.of("mode", "auto", "targetOnline", 30, "shiftHours", 3, "reason", "기본값으로"), admin);
    }
}
