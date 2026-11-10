package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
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

/** 대규모 실행 (로드맵 10단계): 중요하지 않은 판단은 규칙 · 같은 판단은 캐시 · 에이전트별 AI 비용 관찰 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "app.agents.login-ids=agenttesta,agenttestb")
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AgentScaleApiTest {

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
        String loginId = "sc" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        jdbc.update("INSERT INTO agent_cards(login_id,nickname,card) VALUES (?,?,CAST(? AS jsonb))", loginId, nickname, "{}");
        api().send("POST", "/api/v1/auth/signup", Map.of("loginId", loginId, "password", "testpassword1", "nickname", nickname), null);
        return api().send("POST", "/api/v1/auth/login", Map.of("loginId", loginId, "password", "testpassword1"), null).cookie();
    }

    private static Map<String, Object> decide(String importance) {
        return Map.of("candidates", List.of(Map.of("id", "fishing", "about", "낚시"), Map.of("id", "explore", "about", "산책")),
                "rulePick", "fishing", "ruleWhy", "규칙", "importance", importance);
    }

    @Test
    @DisplayName("low 판단은 AI 를 부르지 않고 규칙, normal 같은 판단은 5분 캐시, 관리자는 에이전트별 AI 비용 · 캐시를 본다")
    void 규칙과_캐시() {
        String a = agent("규모하나");
        when(brain.available()).thenReturn(true);
        when(brain.think(anyString(), anyString())).thenReturn(Optional.of("{\"pick\": \"explore\", \"why\": \"쉬자\"}"));
        Res low = api().send("POST", "/api/v1/agent/decide", decide("low"), a);
        assertThat(low.body()).containsEntry("by", "rule").containsEntry("pick", "fishing");
        verify(brain, never()).think(anyString(), anyString());

        Res first = api().send("POST", "/api/v1/agent/decide", decide("normal"), a);
        Res second = api().send("POST", "/api/v1/agent/decide", decide("normal"), a);
        assertThat(first.body()).containsEntry("by", "ai");
        assertThat(second.body()).containsEntry("by", "ai");
        verify(brain, times(1)).think(anyString(), anyString());

        when(brain.think(anyString(), anyString())).thenReturn(Optional.empty());
        Res failed = api().send("POST", "/api/v1/agent/decide", decide("high"), a);
        assertThat(failed.body()).containsEntry("by", "rule").containsEntry("pick", "fishing");
        verify(brain, times(3)).think(anyString(), anyString()); // 성공 1회 + 실패 자동 재시도 2회

        String admin = api().newSession();
        UUID adminId = UUID.fromString((String) api().send("GET", "/api/v1/me", null, admin).child("player").get("id"));
        jdbc.update("UPDATE accounts SET role = 'ADMIN' WHERE id = (SELECT account_id FROM players WHERE id = ?)", adminId);
        Res usage = api().send("GET", "/api/v1/admin/agents/ai-usage?hours=1", null, admin);
        assertThat(usage.status()).isEqualTo(200);
        @SuppressWarnings("unchecked")
        Map<String, Object> summary = (Map<String, Object>) usage.body().get("summary");
        assertThat(summary).containsKeys("successRate", "failureRate", "avgLatencyMs", "p95LatencyMs", "stuckAgents", "stuckLong");
        assertThat(((Number) summary.get("failureRate")).doubleValue()).isPositive();
        @SuppressWarnings("unchecked")
        Map<String, Object> gate = (Map<String, Object>) usage.body().get("gate");
        assertThat(gate).containsKeys("mode", "active", "waiting", "waitingByPriority", "maxConcurrent", "retries", "fallbacks");
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> failures = (List<Map<String, Object>>) usage.body().get("failures");
        assertThat(failures).anySatisfy(f -> {
            assertThat(f).containsEntry("reason", "no_answer");
            assertThat(((Number) f.get("count")).longValue()).isPositive();
        });
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> rows = (List<Map<String, Object>>) usage.body().get("agents");
        assertThat(rows).anySatisfy(r -> {
            assertThat(r.get("nickname")).isEqualTo("규모하나");
            assertThat(((Number) r.get("cacheHits")).longValue()).isEqualTo(1L);
            assertThat(((Number) r.get("promptChars")).longValue()).isPositive();
        });
        assertThat(api().send("GET", "/api/v1/admin/agents/ai-usage", null, api().newSession()).status()).isEqualTo(403);
    }
}
