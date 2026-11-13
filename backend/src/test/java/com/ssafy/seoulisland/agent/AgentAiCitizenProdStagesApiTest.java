package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.AfterEach;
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
 * 운영 단계별 허가 (docs/agents/ai-citizen-experience-home-production.md): 낚시 → 이번 낚시 물고기 판매 → 승인 주택 구매.
 * 격리 ACTIVE(active.enabled)는 켜지 않는다 — 운영 단계 예외만으로 열리는지, 범위 밖은 서버가 막는지 본다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {"app.agents.ai-citizen.prod-run.enabled=true"})
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AgentAiCitizenProdStagesApiTest {

    @Value("${local.server.port}")
    private int port;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private AgentAiCitizenProdRun prodRun;

    @MockitoBean
    private NpcThinkBridge brain;

    private ApiClient api;

    private ApiClient api() {
        if (api == null) api = new ApiClient(port);
        return api;
    }

    private String agent(String nickname) {
        String loginId = "ps" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        jdbc.update("INSERT INTO agent_cards(login_id,nickname,card) VALUES (?,?,CAST(? AS jsonb))", loginId, nickname, "{}");
        api().send("POST", "/api/v1/auth/signup", Map.of("loginId", loginId, "password", "testpassword1", "nickname", nickname), null);
        return api().send("POST", "/api/v1/auth/login", Map.of("loginId", loginId, "password", "testpassword1"), null).cookie();
    }

    private UUID player(String session) {
        return UUID.fromString((String) api().send("GET", "/api/v1/me", null, session).child("player").get("id"));
    }

    private static String runId() {
        return "s-" + UUID.randomUUID().toString().substring(0, 12);
    }

    private void permit(UUID player, String run, String stage, String afterRunId, String propertyId, Long maxSpend) {
        ReflectionTestUtils.setField(prodRun, "enabled", true);
        ReflectionTestUtils.setField(prodRun, "playerId", player);
        ReflectionTestUtils.setField(prodRun, "runId", run);
        ReflectionTestUtils.setField(prodRun, "expiresAt", Instant.now().plus(Duration.ofMinutes(20)));
        prodRun.configure(stage, afterRunId, propertyId, maxSpend);
    }

    @AfterEach
    void off() {
        ReflectionTestUtils.setField(prodRun, "playerId", null);
        prodRun.configure("fishing", null, null, null);
        prodRun.clock(Clock.systemUTC());
    }

    private static Map<String, Object> body(String action, Map<String, Object> args, String run) {
        Map<String, Object> s = new LinkedHashMap<>();
        s.put("v", "ai-citizen-shadow-v1");
        s.put("correlationId", UUID.randomUUID().toString());
        s.put("goalKey", "long.home");
        s.put("worldStateVersion", 100);
        s.put("ledgerVersion", 40);
        s.put("rule", Map.of("pick", "explore", "action", "OTHER", "arguments", Map.of("activity", "explore"), "source", "rule",
                "reasonCode", "RULE_SELECTED", "reasonSummary", "탐험 성향"));
        Map<String, Object> ai = new HashMap<>();
        ai.put("action", action);
        ai.put("arguments", args);
        ai.put("reasonSummary", "목표 집에 다가간다");
        ai.put("valid", true);
        ai.put("allowed", true);
        s.put("ai", ai);
        s.put("fallback", Map.of("used", false));
        s.put("executedPolicy", "AI");
        s.put("aiExecuted", false);
        s.put("prodRunId", run);
        Map<String, Object> b = new HashMap<>();
        b.put("candidates", List.of(Map.of("id", "work", "about", "일"), Map.of("id", "buy_property", "about", "구매"),
                Map.of("id", "report_result", "about", "보고"), Map.of("id", "other:explore", "about", "산책")));
        b.put("rulePick", "other:explore");
        b.put("ruleWhy", "탐험 성향");
        b.put("goalKey", "long.home");
        b.put("importance", "low");
        b.put("policy", "rule");
        b.put("shadow", s);
        return b;
    }

    private Res decide(String session, String action, Map<String, Object> args, String run) {
        return api().send("POST", "/api/v1/agent/decide", body(action, args, run), session);
    }

    private UUID fish(UUID player, Instant caughtAt, String status) {
        UUID id = UUID.randomUUID();
        String species = jdbc.queryForObject("SELECT code FROM fish_species ORDER BY code LIMIT 1", String.class);
        if ("SOLD".equals(status)) {
            jdbc.update("INSERT INTO sea_fish_catches(id,player_id,species_code,length_cm,status,caught_at,sold_at,sold_price) VALUES (?,?,?,10,'SOLD',?,?,5)",
                    id, player, species, Timestamp.from(caughtAt), Timestamp.from(caughtAt.plusSeconds(1)));
        } else {
            jdbc.update("INSERT INTO sea_fish_catches(id,player_id,species_code,length_cm,status,caught_at) VALUES (?,?,?,10,'OWNED',?)",
                    id, player, species, Timestamp.from(caughtAt));
        }
        return id;
    }

    /** 낚시 단계를 쓰고(판단 확보) 그 판단에 붙은 낚시 행동 기록을 start ~ end 로 남긴다 */
    private String fishedRun(String session, UUID me, Instant start, Instant end) {
        String fishing = runId();
        permit(me, fishing, "fishing", null, null, null);
        Res d = decide(session, "WORK", Map.of("activity", "fishing"), fishing);
        assertThat(d.status()).as(String.valueOf(d.body())).isEqualTo(200);
        long decisionId = ((Number) d.body().get("id")).longValue();
        UUID key = UUID.randomUUID();
        for (String st : List.of("SELECTED", "STARTED", "DONE"))
            api().send("POST", "/api/v1/agent/actions", Map.of("actionKey", key.toString(), "activity", "fishing", "source", "ai", "status", st,
                    "decisionId", decisionId), session);
        jdbc.update("UPDATE agent_action_runs SET started_at=?, finished_at=? WHERE action_key=?", Timestamp.from(start), Timestamp.from(end), key);
        return fishing;
    }

    @Test
    @DisplayName("판매 단계: 이번 낚시 시간 안에 잡아 지금 가진 물고기만 허용 · 한 번만 · precheck 는 그 밖 물고기 거절 · 판매 단계에서 낚시는 거절")
    @SuppressWarnings("unchecked")
    void sellStageOnlySessionFish() {
        String s = agent("판매시민");
        UUID me = player(s);
        Instant start = Instant.now().minus(20, ChronoUnit.MINUTES), end = Instant.now().minus(5, ChronoUnit.MINUTES);
        UUID old = fish(me, start.minus(1, ChronoUnit.HOURS), "OWNED");           // 낚시 전부터 가진 물고기
        UUID a = fish(me, start.plus(2, ChronoUnit.MINUTES), "OWNED");
        UUID b = fish(me, start.plus(9, ChronoUnit.MINUTES), "OWNED");
        fish(me, start.plus(5, ChronoUnit.MINUTES), "SOLD");                      // 이번에 잡았지만 이미 팜
        fish(me, end.plus(2, ChronoUnit.MINUTES), "OWNED");                       // 낚시가 끝난 뒤 (규칙 등)
        String fishing = fishedRun(s, me, start, end);

        String sell = runId();
        permit(me, sell, "sell", fishing, null, null);
        Map<String, Object> st = api().send("GET", "/api/v1/agent/ai-citizen/prod-run", null, s).body();
        assertThat(st).containsEntry("enabled", true).containsEntry("stage", "sell").containsEntry("used", false);
        assertThat((List<String>) st.get("fishIds")).containsExactly(a.toString(), b.toString());

        assertThat(decide(s, "WORK", Map.of("activity", "fishing"), sell).body()).containsEntry("code", "ACTIVE_ACTION_NOT_ALLOWED");
        Res first = decide(s, "WORK", Map.of("activity", "sell"), sell);
        assertThat(first.status()).isEqualTo(200);
        assertThat(decide(s, "WORK", Map.of("activity", "sell"), sell).body()).containsEntry("code", "ACTIVE_LIMIT_REACHED");
        String allowed = jdbc.queryForObject("SELECT allowed::text FROM agent_ai_prod_runs WHERE run_id=?", String.class, sell);
        assertThat(allowed).contains(a.toString()).contains(b.toString()).doesNotContain(old.toString());

        Map<String, Object> ok = new HashMap<>(Map.of("activity", "sell", "fishIds", List.of(a.toString(), b.toString())));
        assertThat(api().send("POST", "/api/v1/agent/actions/precheck", ok, s).body()).containsEntry("verdict", "READY");
        Map<String, Object> bad = new HashMap<>(Map.of("activity", "sell", "fishIds", List.of(a.toString(), old.toString())));
        assertThat(api().send("POST", "/api/v1/agent/actions/precheck", bad, s).body()).containsEntry("code", "PROD_RUN_FISH_NOT_ALLOWED");
        // 이미 판 물고기 (중복 판매 시도) → FISH_NOT_OWNED
        jdbc.update("UPDATE sea_fish_catches SET status='SOLD', sold_at=now(), sold_price=5 WHERE id=?", a);
        assertThat(api().send("POST", "/api/v1/agent/actions/precheck", ok, s).body()).containsEntry("code", "FISH_NOT_OWNED");
    }

    @Test
    @DisplayName("판매 단계: 이번 낚시에서 남은 물고기가 없으면 판단 거절 (PROD_RUN_NO_SESSION_FISH) · 앞선 낚시 실행 ID 없으면 설정 오류 · 다른 계정은 enabled=false")
    void sellStageNeedsSessionFish() {
        String s = agent("빈손시민");
        UUID me = player(s);
        Instant start = Instant.now().minus(20, ChronoUnit.MINUTES);
        String fishing = fishedRun(s, me, start, start.plus(10, ChronoUnit.MINUTES));
        String sell = runId();
        permit(me, sell, "sell", fishing, null, null);
        assertThat(decide(s, "WORK", Map.of("activity", "sell"), sell).body()).containsEntry("code", "PROD_RUN_NO_SESSION_FISH");
        permit(me, runId(), "sell", null, null, null);
        assertThat(decide(s, "WORK", Map.of("activity", "sell"), (String) ReflectionTestUtils.getField(prodRun, "runId")).body())
                .containsEntry("code", "PROD_RUN_MISCONFIGURED");
        String other = agent("남의시민");
        assertThat(api().send("GET", "/api/v1/agent/ai-citizen/prod-run", null, other).body()).containsEntry("enabled", false);
    }

    @Test
    @DisplayName("구매 단계: 승인 주택 · 최대 지출만 · 실행 전 멈춘 판단 뒤 한 번 더 (최대 2) · 실행된 구매 뒤에는 다시 없음 · precheck 도 서버 가격으로 한도 확인")
    void buyStageApprovedHomeAndSpend() {
        String s = agent("구매시민");
        UUID me = player(s);
        List<Map<String, Object>> homes = jdbc.queryForList("""
                SELECT pp.id::text AS id, pp.base_price AS price FROM property_parcels pp
                WHERE pp.sale_status='AVAILABLE' AND pp.property_class IN ('HOME','APARTMENT','OFFICETEL')
                  AND NOT EXISTS (SELECT 1 FROM property_instances pi WHERE pi.parcel_id=pp.id AND pi.released_at IS NULL)
                ORDER BY pp.base_price, pp.id LIMIT 2
                """);
        assertThat(homes).hasSize(2);
        String home = (String) homes.get(0).get("id");
        long price = ((Number) homes.get(0).get("price")).longValue();
        String run = runId();

        permit(me, run, "buy", null, home, price - 1);
        assertThat(decide(s, "BUY_PROPERTY", Map.of("propertyId", home), run).body()).containsEntry("code", "PROD_RUN_SPEND_LIMIT");
        permit(me, run, "buy", null, home, price + 100);
        assertThat(decide(s, "BUY_PROPERTY", Map.of("propertyId", homes.get(1).get("id")), run).body()).containsEntry("code", "ACTIVE_PROPERTY_NOT_ALLOWED");
        assertThat(decide(s, "WORK", Map.of("activity", "fishing"), run).body()).containsEntry("code", "ACTIVE_ACTION_NOT_ALLOWED");
        Res first = decide(s, "BUY_PROPERTY", Map.of("propertyId", home), run);
        assertThat(first.status()).as(String.valueOf(first.body())).isEqualTo(200);
        // 실행 전에 멈춤(예: 가격 변경 precheck) → 같은 승인 범위에서 최신 상태로 한 번 더
        Res second = decide(s, "BUY_PROPERTY", Map.of("propertyId", home), run);
        assertThat(second.status()).isEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT attempts FROM agent_ai_prod_runs WHERE run_id=?", Integer.class, run)).isEqualTo(2);
        assertThat(decide(s, "BUY_PROPERTY", Map.of("propertyId", home), run).body()).containsEntry("code", "ACTIVE_LIMIT_REACHED");

        // 실행된 구매가 있으면 재판단 없음 (새 실행 ID 라도 attempts 1 에서 실행 기록이 붙으면 끝)
        String run2 = runId();
        permit(me, run2, "buy", null, home, price + 100);
        long d = ((Number) decide(s, "BUY_PROPERTY", Map.of("propertyId", home), run2).body().get("id")).longValue();
        UUID key = UUID.randomUUID();
        api().send("POST", "/api/v1/agent/actions", Map.of("actionKey", key.toString(), "activity", "ai_buy_home", "source", "ai", "status", "SELECTED",
                "decisionId", d), s);
        assertThat(decide(s, "BUY_PROPERTY", Map.of("propertyId", home), run2).body()).containsEntry("code", "ACTIVE_LIMIT_REACHED");

        jdbc.update("UPDATE players SET coin_balance=? WHERE id=?", price + 1000, me); // 돈 부족이 먼저 걸리지 않게
        Map<String, Object> pre = new HashMap<>(Map.of("activity", "buy_home", "propertyId", home, "cost", (int) price));
        permit(me, runId(), "buy", null, home, price - 1);
        assertThat(api().send("POST", "/api/v1/agent/actions/precheck", pre, s).body()).containsEntry("code", "PROD_RUN_SPEND_LIMIT");
        permit(me, runId(), "buy", null, (String) homes.get(1).get("id"), price + 100_000);
        assertThat(api().send("POST", "/api/v1/agent/actions/precheck", pre, s).body()).containsEntry("code", "ACTIVE_PROPERTY_NOT_ALLOWED");
    }
}
