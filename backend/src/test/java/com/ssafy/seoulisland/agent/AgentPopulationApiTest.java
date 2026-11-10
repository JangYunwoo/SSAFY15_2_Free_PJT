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

/** 사람 집단 패턴 · 생활(집 · 차) API (로드맵 15단계) */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "app.agents.login-ids=agenttesta,agenttestb")
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AgentPopulationApiTest {

    @Value("${local.server.port}")
    private int port;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private AgentPopulation population;

    @MockitoBean
    private NpcThinkBridge brain;

    private ApiClient api;

    private ApiClient api() {
        if (api == null) api = new ApiClient(port);
        return api;
    }

    private String agent(String nickname) {
        String loginId = "pp" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        jdbc.update("INSERT INTO agent_cards(login_id,nickname,card) VALUES (?,?,CAST(? AS jsonb))", loginId, nickname,
                "{\"wish\":\"슈퍼카\",\"profile\":{\"carGoal\":{\"final\":\"super\",\"intermediate\":true},\"homeGoal\":{\"type\":\"any\",\"tier\":\"starter\"}}}");
        api().send("POST", "/api/v1/auth/signup", Map.of("loginId", loginId, "password", "testpassword1", "nickname", nickname), null);
        return api().send("POST", "/api/v1/auth/login", Map.of("loginId", loginId, "password", "testpassword1"), null).cookie();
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

    private void sessions(UUID player, int hour) {
        for (int i = 0; i < 2; i++) {
            UUID session = UUID.randomUUID();
            jdbc.update("""
                    INSERT INTO play_sessions(id,instance_id,player_id,started_at,last_seen_at,ended_at,end_reason)
                    VALUES (?,?,?,date_trunc('day', now()) - make_interval(days=>?) + make_interval(hours=>?),
                            date_trunc('day', now()) - make_interval(days=>?) + make_interval(hours=>?) + interval '20 minutes',
                            date_trunc('day', now()) - make_interval(days=>?) + make_interval(hours=>?) + interval '20 minutes','CLOSE')
                    """, session, UUID.randomUUID(), player, i + 1, hour, i + 1, hour, i + 1, hour);
        }
    }

    @Test
    @DisplayName("사람 20명 미만이면 패턴을 만들지 않고, 20명 이상이면 익명 집계(개인 id 없음)를 주 단위로 저장해 에이전트에 준다")
    void 집단패턴() {
        String a = agent("집단봇" + UUID.randomUUID().toString().substring(0, 3));
        jdbc.update("DELETE FROM agent_population_patterns");
        assertThat(api().send("GET", "/api/v1/agent/population-patterns", null, a).body()).containsEntry("usable", false);
        assertThat(api().send("GET", "/api/v1/agent/population-patterns", null, api().newSession()).status()).isEqualTo(403);

        List<UUID> humans = new java.util.ArrayList<>();
        for (int i = 0; i < 22; i++) {
            UUID h = player(api().newSession());
            humans.add(h);
            sessions(h, 21);
        }
        Map<String, Object> stored = population.refresh(true);
        assertThat(stored).containsEntry("stored", true);
        Res pat = api().send("GET", "/api/v1/agent/population-patterns", null, a);
        assertThat(pat.body()).containsEntry("usable", true).containsKeys("hourly", "activityMix", "sessionMinutes", "transitions");
        assertThat(pat.list("hourly")).hasSize(24);
        String body = pat.body().toString();
        for (UUID h : humans) assertThat(body).doesNotContain(h.toString());

        Map<String, String> admin = admin();
        Res view = api().sendWithHeaders("GET", "/api/v1/admin/agents/population", null, admin);
        assertThat(view.status()).isEqualTo(200);
        assertThat(view.body()).containsKeys("population", "agentMix", "distance", "agents");
        assertThat(api().sendWithHeaders("POST", "/api/v1/admin/agents/population/refresh", Map.of("reason", ""), admin).status()).isEqualTo(400);
        assertThat(api().sendWithHeaders("POST", "/api/v1/admin/agents/population/refresh", Map.of("reason", "주간 갱신 확인"), admin).body())
                .containsEntry("stored", true).containsEntry("blendedWithPrevious", false);
        assertThat(api().send("GET", "/api/v1/admin/agents/population", null, api().newSession()).status()).isEqualTo(403);
    }

    @Test
    @DisplayName("생활: 내 차 · 집 · 차종을 읽고, 산 차를 탄 기록은 하루 한 번 · 관리자 집/차 진행과 경고")
    @SuppressWarnings("unchecked")
    void 생활() {
        String name = "생활봇" + UUID.randomUUID().toString().substring(0, 3);
        String a = agent(name);
        Res life = api().send("GET", "/api/v1/agent/lifestyle", null, a);
        assertThat(life.status()).isEqualTo(200);
        assertThat(life.body()).containsKeys("activeVehicleId", "models", "homes");
        assertThat(api().send("POST", "/api/v1/agent/lifestyle/vehicle-used", null, a).body()).containsEntry("recorded", true);
        assertThat(api().send("POST", "/api/v1/agent/lifestyle/vehicle-used", null, a).body()).containsEntry("recorded", false);
        Res hc = api().sendWithHeaders("GET", "/api/v1/admin/agents/home-car", null, admin());
        assertThat(hc.status()).isEqualTo(200);
        List<Map<String, Object>> rows = (List<Map<String, Object>>) hc.body().get("agents");
        assertThat(rows).isNotEmpty();
        assertThat(hc.body()).containsKey("carCounts");
        assertThat(api().send("GET", "/api/v1/agent/lifestyle", null, api().newSession()).status()).isEqualTo(403);
    }

    @Test
    @DisplayName("생활: 거래소에서 산 그린 차를 소환해 두면 내 차로 읽힌다 · 숨겨지거나 남의 차가 되면 빠진다")
    void 그린차() {
        String a = agent("그린봇" + UUID.randomUUID().toString().substring(0, 3));
        UUID me = player(a);
        assertThat(api().send("GET", "/api/v1/agent/lifestyle", null, a).body()).containsEntry("activeDrawnVehicleId", null);
        UUID op = UUID.randomUUID();
        jdbc.update("INSERT INTO business_operations(id, actor_player_id, operation_type, idempotency_key, request_hash, status) VALUES (?, ?, 'SEED', ?, ?, 'COMMITTED')",
                op, me, "seed-" + op, "0".repeat(64));
        UUID drawn = UUID.randomUUID();
        jdbc.update("INSERT INTO drawn_vehicles(id, owner_player_id, name, generator_version, mesh_json, look_json, model_code, business_operation_id) VALUES (?, ?, '산 차', 1, '{}', '{}', 'open-common', ?)",
                drawn, me, op);
        assertThat(api().send("PUT", "/api/v1/me/drawn-vehicles/" + drawn + "/active", null, a).status()).as("에이전트가 쓰는 소환 선택 API").isEqualTo(200);
        assertThat(api().send("GET", "/api/v1/agent/lifestyle", null, a).body()).containsEntry("activeDrawnVehicleId", drawn.toString());
        jdbc.update("UPDATE drawn_vehicles SET hidden_at = now() WHERE id = ?", drawn);
        assertThat(api().send("GET", "/api/v1/agent/lifestyle", null, a).body()).as("관리자가 숨긴 차는 탈 수 없음").containsEntry("activeDrawnVehicleId", null);
    }
}
