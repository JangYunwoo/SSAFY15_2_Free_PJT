package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.when;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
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
 * 평가기 API (로드맵 1단계): 행동 보고 멱등성 · 상태 순서 · 하트비트 · 의도적으로 만든 멈춤과 중복 실행 탐지 · 스냅샷 비교.
 * 컨텍스트는 {@link AgentApiTest} 와 같은 설정을 써서 재사용하고, 에이전트는 테스트마다 새 카드로 만든다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "app.agents.login-ids=agenttesta,agenttestb")
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AgentEvaluationApiTest {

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

    /** 새 에이전트 카드 + 가입 + 로그인 */
    private String agent(String nickname) {
        String loginId = "ev" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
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

    private static Map<String, Object> report(UUID key, String activity, String status, String failure, String dedupe) {
        Map<String, Object> m = new HashMap<>();
        m.put("actionKey", key.toString());
        m.put("activity", activity);
        m.put("source", "rule");
        m.put("status", status);
        if (failure != null) m.put("failureCode", failure);
        if (dedupe != null) m.put("dedupeKey", dedupe);
        return m;
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> mine(Res evaluation, String nickname) {
        return ((List<Map<String, Object>>) evaluation.body().get("agents")).stream()
                .filter(x -> nickname.equals(x.get("nickname"))).findFirst().orElseThrow();
    }

    @Test
    @DisplayName("같은 행동 키는 한 행만 생기고, 상태는 앞으로만 가며, 끝난 뒤 다시 온 보고는 재전송으로만 센다")
    void 행동_보고_멱등() {
        String a = agent("평가하나");
        UUID key = UUID.randomUUID();
        assertThat(api().send("POST", "/api/v1/agent/actions", report(key, "fishing", "SELECTED", null, null), a).status()).isEqualTo(200);
        assertThat(api().send("POST", "/api/v1/agent/actions", report(key, "fishing", "STARTED", null, null), a).body())
                .containsEntry("changed", true);
        assertThat(api().send("POST", "/api/v1/agent/actions", report(key, "fishing", "DONE", null, null), a).body())
                .containsEntry("status", "DONE");
        Res again = api().send("POST", "/api/v1/agent/actions", report(key, "fishing", "DONE", null, null), a);
        assertThat(again.body()).containsEntry("changed", false);
        Res back = api().send("POST", "/api/v1/agent/actions", report(key, "fishing", "FAILED", "SERVER_ERROR", null), a);
        assertThat(back.body()).as("끝난 행동은 다른 끝으로 바뀌지 않는다").containsEntry("status", "DONE");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM agent_action_runs WHERE action_key=?", Long.class, key)).isEqualTo(1L);
        assertThat(jdbc.queryForObject("SELECT replays FROM agent_action_runs WHERE action_key=?", Integer.class, key)).isEqualTo(2);
        assertThat(jdbc.queryForObject("SELECT started_at IS NOT NULL AND finished_at IS NOT NULL FROM agent_action_runs WHERE action_key=?",
                Boolean.class, key)).isTrue();

        String b = agent("평가둘");
        assertThat(api().send("POST", "/api/v1/agent/actions", report(key, "fishing", "DONE", null, null), b).status())
                .as("다른 에이전트가 같은 키를 쓰면 거절").isEqualTo(409);
        String person = api().newSession();
        assertThat(api().send("POST", "/api/v1/agent/actions", report(UUID.randomUUID(), "fishing", "DONE", null, null), person).status())
                .isEqualTo(403);
        assertThat(api().send("POST", "/api/v1/agent/actions", report(UUID.randomUUID(), "fishing", "BOGUS", null, null), a).status())
                .isEqualTo(400);
    }

    @Test
    @DisplayName("하트비트는 원장 지갑을 같이 남기고 20초 안의 재전송은 저장하지 않는다")
    void 하트비트() {
        String a = agent("평가셋");
        UUID id = player(a);
        jdbc.update("UPDATE players SET coin_balance=1234 WHERE id=?", id);
        Map<String, Object> body = new HashMap<>(Map.of("activity", "fishing", "state", "fishing", "progress", 3,
                "beliefCoins", 1000, "beliefFish", 0, "x", 1.5, "z", 2.5));
        assertThat(api().send("POST", "/api/v1/agent/heartbeat", body, a).body()).containsEntry("stored", true);
        assertThat(api().send("POST", "/api/v1/agent/heartbeat", body, a).body()).containsEntry("stored", false);
        Map<String, Object> row = jdbc.queryForMap("SELECT belief_coins, actual_coins, actual_fish FROM agent_heartbeats WHERE player_id=?", id);
        assertThat(((Number) row.get("actual_coins")).longValue()).isEqualTo(1234L);
        assertThat(((Number) row.get("belief_coins")).longValue()).isEqualTo(1000L);
        assertThat(((Number) row.get("actual_fish")).intValue()).isZero();
        body.put("activity","explore");body.put("state","free");
        assertThat(api().send("POST", "/api/v1/agent/heartbeat", body, a).body()).as("same-place activity changes are immediately observed").containsEntry("stored",true);
        body.put("state", "bad state!");
        assertThat(api().send("POST", "/api/v1/agent/heartbeat", body, a).status()).isEqualTo(400);
    }

    @Test void heartbeatFromPreviousLeaseCannotOverrideCurrentRunnerObservation(){
        String a=agent("관측세대");UUID id=player(a);
        var old=api().send("POST","/api/v1/agent/lease",Map.of("holder","old","ttlSeconds",30),a);
        long token=((Number)old.body().get("token")).longValue();
        Map<String,Object> beat=new HashMap<>(Map.of("activity","fishing","state","fishing","place","world","fencingToken",token));
        assertThat(api().send("POST","/api/v1/agent/heartbeat",beat,a).body()).containsEntry("stored",true);
        jdbc.update("UPDATE agent_leases SET expires_at=now()-interval '1 second' WHERE player_id=?",id);
        var next=api().send("POST","/api/v1/agent/lease",Map.of("holder","new","ttlSeconds",30),a);
        assertThat(api().send("POST","/api/v1/agent/heartbeat",beat,a).status()).isEqualTo(409);
        beat.put("fencingToken",next.body().get("token"));
        assertThat(api().send("POST","/api/v1/agent/heartbeat",beat,a).body()).containsEntry("stored",true);
        assertThat(jdbc.queryForObject("SELECT fencing_token FROM agent_heartbeats WHERE player_id=? ORDER BY at DESC,id DESC LIMIT 1",Long.class,id))
                .isEqualTo(((Number)next.body().get("token")).longValue());
    }

    @Test
    @DisplayName("이동 관측: 수단 · 목적지 · 막힘을 남기고, 막힘이 생기거나 풀리면 20초 안이어도 남기며, 형식이 틀리면 400")
    void 하트비트_이동() {
        String a = agent("이동하나");
        UUID id = player(a);
        Map<String, Object> body = new HashMap<>(Map.of("activity", "explore", "state", "free", "place", "world", "x", 1.0, "z", 2.0,
                "travelMode", "car", "destPlace", "coex", "destX", 120.5, "destZ", -40.0));
        assertThat(api().send("POST", "/api/v1/agent/heartbeat", body, a).body()).containsEntry("stored", true);
        Map<String, Object> row = jdbc.queryForMap("""
                SELECT travel_mode, dest_place, dest_x, stuck_reason, stuck_seconds FROM agent_heartbeats WHERE player_id=? ORDER BY at DESC LIMIT 1""", id);
        assertThat(row.get("travel_mode")).isEqualTo("car");
        assertThat(row.get("dest_place")).isEqualTo("coex");
        assertThat(((Number) row.get("dest_x")).doubleValue()).isEqualTo(120.5);
        assertThat(row.get("stuck_reason")).isNull();
        assertThat(((Number) row.get("stuck_seconds")).intValue()).isZero();

        body.put("stuckReason", "blocked");
        body.put("stuckSeconds", 6);
        assertThat(api().send("POST", "/api/v1/agent/heartbeat", body, a).body()).as("막힘이 생김 → 바로 저장").containsEntry("stored", true);
        assertThat(api().send("POST", "/api/v1/agent/heartbeat", body, a).body()).as("같은 막힘 반복 → 20초 간격").containsEntry("stored", false);
        body.remove("stuckReason");
        body.remove("stuckSeconds");
        assertThat(api().send("POST", "/api/v1/agent/heartbeat", body, a).body()).as("막힘이 풀림 → 바로 저장").containsEntry("stored", true);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM agent_heartbeats WHERE player_id=? AND stuck_reason='blocked' AND stuck_seconds=6",
                Long.class, id)).isEqualTo(1L);

        Map<String, Object> plain = Map.of("activity", "explore", "state", "free", "place", "shop:x");
        assertThat(api().send("POST", "/api/v1/agent/heartbeat", plain, a).body()).as("옛 실행기 보고(이동 칸 없음)도 그대로").containsEntry("stored", true);

        for (Map<String, Object> bad : List.<Map<String, Object>>of(
                Map.of("activity", "explore", "state", "free", "travelMode", "fly"),
                Map.of("activity", "explore", "state", "free", "travelPhase", "Riding Now"),
                Map.of("activity", "explore", "state", "free", "stuckReason", "blocked", "stuckSeconds", -1),
                Map.of("activity", "explore", "state", "free", "stuckReason", "blocked", "stuckSeconds", 90_000),
                Map.of("activity", "explore", "state", "free", "destX", 1.0),
                Map.of("activity", "explore", "state", "free", "destX", 1e9, "destZ", 0.0))) {
            assertThat(api().send("POST", "/api/v1/agent/heartbeat", bad, a).status()).as(bad.toString()).isEqualTo(400);
        }
    }

    @Test
    @DisplayName("의도적으로 만든 멈춤 · 중복 실행 · 무한 반복 · 기억 오류 · AI 호출을 평가에서 찾아내고 스냅샷으로 전후를 비교한다")
    void 평가와_스냅샷() {
        String a = agent("평가넷");
        UUID id = player(a);
        Instant now = Instant.now().truncatedTo(ChronoUnit.SECONDS);
        for (int m = 30; m >= 15; m--) { // 15분 동안 낚시 상태 · 진행 그대로 = 멈춤
            jdbc.update("""
                    INSERT INTO agent_heartbeats(player_id,at,activity,state,x,z,progress,belief_coins,actual_coins)
                    VALUES (?,?,?,?,?,?,?,?,?)
                    """, id, Timestamp.from(now.minus(m, ChronoUnit.MINUTES)), "fishing", "fishing", 3f, 4f, 7L, 50L, 80L);
        }
        for (String dedupe : List.of("buy:hat", "buy:hat")) {
            UUID key = UUID.randomUUID();
            api().send("POST", "/api/v1/agent/actions", report(key, "buy_style", "DONE", null, dedupe), a);
        }
        for (int i = 0; i < 3; i++) {
            api().send("POST", "/api/v1/agent/actions", report(UUID.randomUUID(), "farming", "FAILED", "TRAVEL_FAILED", null), a);
        }
        when(brain.available()).thenReturn(true);
        when(brain.think(anyString(), anyString())).thenReturn(Optional.of("{\"pick\": \"fishing\", \"why\": \"좋아서\"}"));
        api().send("POST", "/api/v1/agent/decide", Map.of(
                "candidates", List.of(Map.of("id", "fishing", "about", "낚시")), "rulePick", "fishing", "ruleWhy", "규칙"), a);

        Map<String, String> admin = admin();
        Res before = api().sendWithHeaders("POST", "/api/v1/admin/agents/evaluation/snapshots",
                Map.of("label", "1단계 기준", "hours", 24, "reason", "평가기 기준선"), admin);
        assertThat(before.status()).isEqualTo(200);

        Res e = api().sendWithHeaders("GET", "/api/v1/admin/agents/evaluation?hours=24", null, admin);
        assertThat(e.status()).isEqualTo(200);
        Map<String, Object> me = mine(e, "평가넷");
        assertThat((List<?>) me.get("stalls")).as("의도적인 멈춤").hasSize(1);
        assertThat(me.get("duplicateRate")).as("같은 물건 두 번 구매").isEqualTo(0.5);
        assertThat((List<?>) me.get("loops")).as("같은 이유로 3번 실패").hasSize(1);
        @SuppressWarnings("unchecked")
        Map<String, Object> memory = (Map<String, Object>) me.get("memory");
        assertThat(memory.get("errorRate")).isEqualTo(1.0);
        @SuppressWarnings("unchecked")
        Map<String, Object> ai = (Map<String, Object>) me.get("ai");
        assertThat(((Number) ai.get("calls")).longValue()).isEqualTo(1L);

        api().send("POST", "/api/v1/agent/actions", report(UUID.randomUUID(), "fishing", "DONE", null, null), a);
        Res after = api().sendWithHeaders("POST", "/api/v1/admin/agents/evaluation/snapshots",
                Map.of("label", "1단계 이후", "hours", 24, "reason", "변경 뒤 측정"), admin);
        long fromId = ((Number) before.body().get("id")).longValue(), toId = ((Number) after.body().get("id")).longValue();
        Res cmp = api().sendWithHeaders("GET", "/api/v1/admin/agents/evaluation/compare?from=" + fromId + "&to=" + toId, null, admin);
        assertThat(cmp.status()).isEqualTo(200);
        @SuppressWarnings("unchecked")
        Map<String, Object> totals = (Map<String, Object>) cmp.body().get("totals");
        assertThat(((Number) totals.get("done")).doubleValue()).isEqualTo(1.0);
        assertThat(api().sendWithHeaders("GET", "/api/v1/admin/agents/evaluation/snapshots", null, admin).list("snapshots")).hasSizeGreaterThanOrEqualTo(2);

        String person = api().newSession();
        assertThat(api().send("GET", "/api/v1/admin/agents/evaluation", null, person).status()).isEqualTo(403);
    }
}
