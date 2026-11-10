package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.HashMap;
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

/** 통합 세계 상태 · 이벤트 공통 형식 (로드맵 2단계): 중복 처리 금지 · 사실/해석 구분 · 재시작 뒤 마지막 확정 상태 복원 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "app.agents.login-ids=agenttesta,agenttestb")
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AgentWorldStateApiTest {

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
        String loginId = "ws" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        jdbc.update("INSERT INTO agent_cards(login_id,nickname,card) VALUES (?,?,CAST(? AS jsonb))", loginId, nickname, "{}");
        api().send("POST", "/api/v1/auth/signup", Map.of("loginId", loginId, "password", "testpassword1", "nickname", nickname), null);
        Res r = api().send("POST", "/api/v1/auth/login", Map.of("loginId", loginId, "password", "testpassword1"), null);
        assertThat(r.cookie()).isNotNull();
        return r.cookie();
    }

    private UUID player(String session) {
        return UUID.fromString((String) api().send("GET", "/api/v1/me", null, session).child("player").get("id"));
    }

    private static Map<String, Object> event(UUID id, String type, String source) {
        Map<String, Object> e = new HashMap<>();
        e.put("eventId", id.toString());
        e.put("type", type);
        e.put("source", source);
        e.put("occurredAt", Instant.now().toString());
        e.put("participants", List.of("친구A"));
        e.put("place", "hangang");
        e.put("payload", Map.of("fish", 1));
        e.put("result", "ok");
        return e;
    }

    @Test
    @DisplayName("같은 eventId 는 한 번만 저장하고, 실행기는 server 사실을 만들 수 없으며, AI 추론 원문은 거절한다")
    void 이벤트_멱등과_출처() {
        String a = agent("세계하나");
        UUID id = UUID.randomUUID();
        Res first = api().send("POST", "/api/v1/agent/events", Map.of("events", List.of(event(id, "fishing.caught", "runner"))), a);
        assertThat(first.status()).isEqualTo(200);
        assertThat(first.body()).containsEntry("accepted", 1).containsEntry("duplicates", 0);
        Res again = api().send("POST", "/api/v1/agent/events", Map.of("events", List.of(event(id, "fishing.caught", "runner"))), a);
        assertThat(again.body()).containsEntry("accepted", 0).containsEntry("duplicates", 1);
        assertThat(jdbc.queryForObject("SELECT trust FROM agent_events WHERE event_id=?", String.class, id)).isEqualTo("observation");

        UUID ai = UUID.randomUUID();
        api().send("POST", "/api/v1/agent/events", Map.of("events", List.of(event(ai, "summary.day", "ai"))), a);
        assertThat(jdbc.queryForObject("SELECT trust FROM agent_events WHERE event_id=?", String.class, ai)).isEqualTo("interpretation");

        assertThat(api().send("POST", "/api/v1/agent/events", Map.of("events", List.of(event(UUID.randomUUID(), "coins.changed", "server"))), a)
                .status()).as("실행기가 사실을 주장할 수 없다").isEqualTo(400);
        Map<String, Object> reasoning = event(UUID.randomUUID(), "plan.made", "ai");
        reasoning.put("payload", Map.of("reasoning", "나는 이렇게 생각했다"));
        assertThat(api().send("POST", "/api/v1/agent/events", Map.of("events", List.of(reasoning)), a).code()).isEqualTo("REASONING_NOT_STORED");
        Map<String, Object> future = event(UUID.randomUUID(), "x.y", "runner");
        future.put("occurredAt", Instant.now().plusSeconds(3600).toString());
        assertThat(api().send("POST", "/api/v1/agent/events", Map.of("events", List.of(future)), a).status()).isEqualTo(400);
        assertThat(api().send("POST", "/api/v1/agent/events", Map.of("events", List.of(event(UUID.randomUUID(), "x.y", "runner"))),
                api().newSession()).status()).isEqualTo(403);
    }

    @Test
    @DisplayName("실행기 상태는 더 새 version 만 저장되어 재시작 뒤 마지막 확정 상태로 복원된다")
    void 재시작_복원() {
        String a = agent("세계둘");
        Res saved = api().sendWithHeaders("PUT", "/api/v1/agent/runtime-state",
                Map.of("version", 5, "state", Map.of("plan", List.of("fishing", "sell"), "place", "world")), Map.of("Cookie", a));
        assertThat(saved.status()).isEqualTo(200);
        assertThat(saved.body()).containsEntry("saved", true);
        Res stale = api().sendWithHeaders("PUT", "/api/v1/agent/runtime-state",
                Map.of("version", 4, "state", Map.of("plan", List.of("explore"))), Map.of("Cookie", a));
        assertThat(stale.body()).as("늦게 온 옛 상태").containsEntry("saved", false);
        assertThat(((Number) stale.body().get("version")).longValue()).isEqualTo(5L);

        Res restored = api().send("GET", "/api/v1/agent/runtime-state", null, a);
        assertThat(restored.child("state").get("plan")).isEqualTo(List.of("fishing", "sell"));
        assertThat(api().sendWithHeaders("PUT", "/api/v1/agent/runtime-state",
                Map.of("version", 6, "state", Map.of("thought", "x")), Map.of("Cookie", a)).status()).isEqualTo(400);
    }

    @Test
    @DisplayName("세계 상태는 원장 사실과 실행기 상태를 나눠 보여 주고, 원장이 바뀌면 서버 사실 이벤트를 한 번 남긴다")
    void 세계상태와_사실이벤트() {
        String a = agent("세계셋");
        UUID id = player(a);
        jdbc.update("UPDATE players SET coin_balance=100 WHERE id=?", id);
        Res first = api().send("GET", "/api/v1/agent/world-state", null, a);
        assertThat(first.status()).isEqualTo(200);
        assertThat(first.child("facts").get("money")).isEqualTo(Map.of("coins", 100));
        assertThat(first.child("facts")).containsKeys("debt", "assets", "fish", "friends", "quests", "story", "minigames");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM agent_events WHERE player_id=? AND source='server'", Long.class, id))
                .as("처음엔 기준선만").isZero();

        jdbc.update("UPDATE players SET coin_balance=5100 WHERE id=?", id);
        api().send("GET", "/api/v1/agent/world-state", null, a);
        api().send("GET", "/api/v1/agent/world-state", null, a);
        assertThat(jdbc.queryForObject("""
                SELECT count(*) FROM agent_events WHERE player_id=? AND source='server' AND trust='fact' AND type='coins.changed'
                """, Long.class, id)).as("같은 변화는 한 번").isEqualTo(1L);

        String admin = api().newSession();
        jdbc.update("UPDATE accounts SET role = 'ADMIN' WHERE id = (SELECT account_id FROM players WHERE id = ?)", player(admin));
        Res view = api().send("GET", "/api/v1/admin/agents/" + id + "/world-state", null, admin);
        assertThat(view.status()).isEqualTo(200);
        assertThat(view.body()).containsKeys("facts", "runner", "recentEvents");
        assertThat(api().send("GET", "/api/v1/admin/agents/" + id + "/world-state", null, api().newSession()).status()).isEqualTo(403);
    }
}
