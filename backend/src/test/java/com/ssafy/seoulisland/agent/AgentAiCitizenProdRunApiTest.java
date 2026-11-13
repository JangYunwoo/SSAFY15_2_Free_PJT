package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.npc.NpcThinkBridge;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

/**
 * 운영 1회 ACTIVE 허가 (docs/agents/ai-citizen-production-one-action.md): 신일 · 낚시 · 실행 ID · 만료 · 한 번.
 * 이 컨텍스트는 격리 ACTIVE(active.enabled)를 켜지 않는다 — 운영 1회 예외만으로 열리는지 본다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {"app.agents.ai-citizen.prod-run.enabled=true"})
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AgentAiCitizenProdRunApiTest {

    @Value("${local.server.port}")
    private int port;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private JdbcClient jdbcClient;

    @Autowired
    private TransactionTemplate tx;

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
        String loginId = "pr" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        jdbc.update("INSERT INTO agent_cards(login_id,nickname,card) VALUES (?,?,CAST(? AS jsonb))", loginId, nickname, "{}");
        api().send("POST", "/api/v1/auth/signup", Map.of("loginId", loginId, "password", "testpassword1", "nickname", nickname), null);
        return api().send("POST", "/api/v1/auth/login", Map.of("loginId", loginId, "password", "testpassword1"), null).cookie();
    }

    private UUID player(String session) {
        return UUID.fromString((String) api().send("GET", "/api/v1/me", null, session).child("player").get("id"));
    }

    private static String newRunId() {
        return "t-" + UUID.randomUUID().toString().substring(0, 12);
    }

    /** 이 시험의 허가: 계정 · 실행 ID · 만료 (기본 20분 뒤) */
    private void permit(UUID player, String runId, Instant expiresAt) {
        ReflectionTestUtils.setField(prodRun, "enabled", true);
        ReflectionTestUtils.setField(prodRun, "playerId", player);
        ReflectionTestUtils.setField(prodRun, "runId", runId);
        ReflectionTestUtils.setField(prodRun, "expiresAt", expiresAt);
    }

    @AfterEach
    void off() {
        ReflectionTestUtils.setField(prodRun, "enabled", true);
        ReflectionTestUtils.setField(prodRun, "playerId", null);
        prodRun.clock(Clock.systemUTC());
        prodRun.purpose("home");
        prodRun.configure("fishing", null, null, null);
    }

    private static Map<String, Object> record(String action, Map<String, Object> args, String runId) {
        Map<String, Object> s = new LinkedHashMap<>();
        s.put("v", "ai-citizen-shadow-v1");
        s.put("correlationId", UUID.randomUUID().toString());
        s.put("goalKey", "long.home");
        s.put("worldStateVersion", 100);
        s.put("ledgerVersion", 40);
        s.put("shortfall", 4600);
        s.put("coins", 400);
        s.put("rule", Map.of("pick", "explore", "action", "OTHER", "arguments", Map.of("activity", "explore"), "source", "rule",
                "reasonCode", "RULE_SELECTED", "reasonSummary", "탐험 성향"));
        Map<String, Object> ai = new HashMap<>();
        ai.put("action", action);
        ai.put("arguments", args);
        ai.put("reasonSummary", "목표 집까지 부족한 돈 4600냥을 낚시로 번다");
        ai.put("valid", true);
        ai.put("allowed", true);
        s.put("ai", ai);
        s.put("model", "qwen3:8b");
        s.put("promptVersion", "home-planner-prompt-v8");
        s.put("fallback", Map.of("used", false));
        s.put("executedPolicy", "AI");
        s.put("aiExecuted", false);
        if (runId != null) s.put("prodRunId", runId);
        return s;
    }

    private static Map<String, Object> body(Map<String, Object> shadow) {
        Map<String, Object> b = new HashMap<>();
        b.put("candidates", List.of(Map.of("id", "work", "about", "일"), Map.of("id", "buy_property", "about", "구매"),
                Map.of("id", "move_to", "about", "이동"), Map.of("id", "report_result", "about", "보고"), Map.of("id", "other:explore", "about", "산책")));
        b.put("rulePick", "other:explore");
        b.put("ruleWhy", "탐험 성향");
        b.put("goalKey", "long.home");
        b.put("worldStateVersion", 100);
        b.put("importance", "low");
        b.put("policy", "rule");
        b.put("shadow", shadow);
        return b;
    }

    private Res fish(String session, String runId) {
        return api().send("POST", "/api/v1/agent/decide", body(record("WORK", Map.of("activity", "fishing"), runId)), session);
    }

    private long claims(String runId) {
        return jdbc.queryForObject("SELECT count(*) FROM agent_ai_prod_runs WHERE run_id=?", Long.class, runId);
    }

    @Test
    @DisplayName("허가한 신일 · 낚시 · 실행 ID: 처음 한 번은 AI 판단으로 받고 실행 ID 를 DB 에 확보, 두 번째는 409 (판단 기록도 하나)")
    void oncePerRunId() {
        String s = agent("운영하나" + UUID.randomUUID().toString().substring(0, 2));
        UUID id = player(s);
        String run = newRunId();
        permit(id, run, Instant.now().plus(Duration.ofMinutes(20)));
        Res first = fish(s, run);
        assertThat(first.status()).isEqualTo(200);
        assertThat(first.body()).containsEntry("executedPolicy", "AI");
        long decisionId = ((Number) first.body().get("id")).longValue();
        assertThat(jdbc.queryForObject("SELECT decision_id FROM agent_ai_prod_runs WHERE run_id=?", Long.class, run)).isEqualTo(decisionId);
        assertThat(jdbc.queryForObject("SELECT evidence->'shadow'->>'prodRunId' FROM agent_decisions WHERE id=?", String.class, decisionId)).isEqualTo(run);
        Res again = fish(s, run);
        assertThat(again.status()).isEqualTo(409);
        assertThat(again.code()).isEqualTo("ACTIVE_LIMIT_REACHED");
        assertThat(claims(run)).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM agent_decisions WHERE player_id=? AND evidence->'shadow'->>'executedPolicy'='AI'",
                Long.class, id)).isEqualTo(1);
    }

    @Test
    @DisplayName("거절: 다른 계정 403 · 판매 · 구매 · 다른 도구 400 · 다른 실행 ID 403 · 만료 409 · 30분 넘는 창 400 · 실행 ID 없음(기존 차단) 400 — 확보 없음")
    void refusals() {
        String s = agent("운영거절" + UUID.randomUUID().toString().substring(0, 2));
        String other = agent("운영남" + UUID.randomUUID().toString().substring(0, 2));
        UUID id = player(s);
        String run = newRunId();
        permit(id, run, Instant.now().plus(Duration.ofMinutes(20)));
        assertThat(fish(other, run).code()).isEqualTo("ACTIVE_NOT_TARGET");
        assertThat(api().send("POST", "/api/v1/agent/decide", body(record("WORK", Map.of("activity", "sell"), run)), s).code())
                .isEqualTo("ACTIVE_ACTION_NOT_ALLOWED");
        assertThat(api().send("POST", "/api/v1/agent/decide",
                body(record("BUY_PROPERTY", Map.of("propertyId", UUID.randomUUID().toString()), run)), s).code()).isEqualTo("ACTIVE_ACTION_NOT_ALLOWED");
        assertThat(fish(s, newRunId()).code()).isEqualTo("PROD_RUN_MISMATCH");
        assertThat(fish(s, null).code()).isEqualTo("SHADOW_EXECUTION_FORBIDDEN"); // 실행 ID 없으면 기존 ACTIVE 규칙 (이 컨텍스트는 꺼짐)
        permit(id, run, Instant.now().minusSeconds(1));
        assertThat(fish(s, run).code()).isEqualTo("PROD_RUN_EXPIRED");
        permit(id, run, Instant.now().plus(Duration.ofMinutes(45)));
        assertThat(fish(s, run).code()).isEqualTo("PROD_RUN_WINDOW_TOO_LONG");
        ReflectionTestUtils.setField(prodRun, "runId", null);
        assertThat(fish(s, run).code()).isEqualTo("PROD_RUN_MISCONFIGURED");
        ReflectionTestUtils.setField(prodRun, "enabled", false);
        permit(id, run, Instant.now().plus(Duration.ofMinutes(20)));
        ReflectionTestUtils.setField(prodRun, "enabled", false);
        assertThat(fish(s, run).code()).isEqualTo("SHADOW_EXECUTION_FORBIDDEN"); // 기본 꺼짐: 실행 ID 가 있어도 기존 규칙(차단)
        assertThat(claims(run)).isZero();
    }

    @Test
    @DisplayName("동시에 여러 요청: 같은 실행 ID 는 정확히 한 번만 200 (DB 기본키 · ON CONFLICT DO NOTHING)")
    void concurrentRequestsClaimOnce() throws Exception {
        String s = agent("운영동시" + UUID.randomUUID().toString().substring(0, 2));
        UUID id = player(s);
        String run = newRunId();
        permit(id, run, Instant.now().plus(Duration.ofMinutes(20)));
        ExecutorService pool = Executors.newFixedThreadPool(6);
        List<Callable<Res>> calls = new ArrayList<>();
        for (int i = 0; i < 6; i++) calls.add(() -> fish(s, run));
        List<Integer> statuses = new ArrayList<>();
        for (Future<Res> f : pool.invokeAll(calls)) statuses.add(f.get().status());
        pool.shutdown();
        assertThat(statuses.stream().filter(x -> x == 200).count()).isEqualTo(1);
        assertThat(statuses.stream().filter(x -> x == 409).count()).isEqualTo(5);
        assertThat(claims(run)).isEqualTo(1);
    }

    @Test
    @DisplayName("서버 재시작(새 인스턴스)에도 같은 실행 ID 는 다시 못 씀 — 한도는 메모리가 아니라 DB")
    void restartKeepsLimit() {
        String s = agent("운영재시" + UUID.randomUUID().toString().substring(0, 2));
        UUID id = player(s);
        String run = newRunId();
        String expires = Instant.now().plus(Duration.ofMinutes(20)).toString();
        permit(id, run, Instant.parse(expires));
        assertThat(fish(s, run).status()).isEqualTo(200);
        AgentAiCitizenProdRun fresh = new AgentAiCitizenProdRun(jdbcClient, tx, true, id.toString(), run, expires);
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> fresh.claim(id, "WORK", Map.of("activity", "fishing"), run, 0, () -> 1L))
                .isInstanceOf(com.ssafy.seoulisland.mvp.ApiProblem.class).hasMessageContaining("이미 썼습니다");
        assertThat(fresh.status()).containsEntry("used", true).containsEntry("runId", run);
    }

    @Test
    @DisplayName("이미 사는 집이 있으면 409 ACTIVE_GOAL_DONE (확보 없음) · 판단 기록 실패면 확보도 되돌려짐(한 트랜잭션)")
    void goalDoneAndRollback() {
        String s = agent("운영집" + UUID.randomUUID().toString().substring(0, 2));
        UUID id = player(s);
        String run = newRunId();
        String expires = Instant.now().plus(Duration.ofMinutes(20)).toString();
        AgentAiCitizenProdRun fresh = new AgentAiCitizenProdRun(jdbcClient, tx, true, id.toString(), run, expires);
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> fresh.claim(id, "WORK", Map.of("activity", "fishing"), run, 1, () -> 1L))
                .hasMessageContaining("이미 사는 집");
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> fresh.claim(id, "WORK", Map.of("activity", "fishing"), run, 0, () -> {
            throw new IllegalStateException("기록 실패");
        })).isInstanceOf(IllegalStateException.class);
        assertThat(claims(run)).isZero(); // 판단을 못 남겼으면 확보도 없음 (실행 전 실패)
        fresh.clock(Clock.fixed(Instant.parse(expires).plusSeconds(1), ZoneOffset.UTC));
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> fresh.claim(id, "WORK", Map.of("activity", "fishing"), run, 0, () -> 1L))
                .hasMessageContaining("시간이 지났습니다");
    }

    @Test
    @DisplayName("활동 검증은 실제 주택·완료 목표를 보존하고 무료 낚시 판단 한 번만 받는다; 집 마련 계약은 계속 거절")
    void activityTrialPreservesCompletedHomeAndClaimsOnce() {
        String session = agent("활동주택" + UUID.randomUUID().toString().substring(0, 2));
        UUID id = player(session), parcel = UUID.randomUUID(), asset = UUID.randomUUID();
        jdbc.update("INSERT INTO property_parcels(id,parcel_code,name,district,property_type,base_price,property_class) VALUES (?,?,'검증 주택','TEST','STUDIO',500,'HOME')",
                parcel, "trial-" + parcel.toString().substring(0, 12));
        jdbc.update("INSERT INTO owned_assets(id,asset_type,owner_player_id,lifecycle_status) VALUES (?,'PROPERTY',?,'ACTIVE')", asset, id);
        jdbc.update("INSERT INTO property_instances(owned_asset_id,parcel_id,property_type,purchase_price) VALUES (?,?,'STUDIO',500)", asset, parcel);
        jdbc.update("INSERT INTO agent_goals(player_id,goal_key,level,kind,title,status,progress,finished_at) VALUES (?,'long.home','long','HOME_OWNER','완료 목표','DONE',1,now())", id);
        Map<String, Object> before = jdbc.queryForMap("SELECT status,progress,finished_at FROM agent_goals WHERE player_id=? AND goal_key='long.home'", id);
        String run = newRunId();
        Instant expiry = Instant.now().plus(Duration.ofMinutes(19));
        permit(id, run, expiry);
        assertThat(fish(session, run).code()).isEqualTo("ACTIVE_GOAL_DONE");
        assertThat(claims(run)).isZero();

        prodRun.purpose("activity-trial");
        Map<String, Object> shadow = record("WORK", Map.of("activity", "fishing"), run);
        shadow.put("goalKey", "trial.fishing");
        shadow.put("inputSchema", "activity-trial-input-v1");
        Map<String, Object> request = body(shadow);
        request.put("goalKey", "trial.fishing");
        Res first = api().send("POST", "/api/v1/agent/decide", request, session);
        assertThat(first.status()).isEqualTo(200);
        assertThat(first.body()).containsEntry("executedPolicy", "AI");
        assertThat(api().send("POST", "/api/v1/agent/decide", request, session).code()).isEqualTo("ACTIVE_LIMIT_REACHED");
        assertThat(claims(run)).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT allowed->>'purpose' FROM agent_ai_prod_runs WHERE run_id=?", String.class, run)).isEqualTo("activity-trial");
        assertThat(jdbc.queryForObject("SELECT (allowed->>'maxSpend')::integer FROM agent_ai_prod_runs WHERE run_id=?", Integer.class, run)).isZero();
        assertThat(jdbc.queryForObject("SELECT (allowed->>'residentialHomesAtClaim')::integer FROM agent_ai_prod_runs WHERE run_id=?", Integer.class, run)).isEqualTo(1);
        assertThat(jdbc.queryForMap("SELECT status,progress,finished_at FROM agent_goals WHERE player_id=? AND goal_key='long.home'", id)).isEqualTo(before);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM agent_goals WHERE player_id=? AND goal_key='trial.fishing'", Long.class, id)).isZero();
        assertThat(prodRun.statusFor(id)).containsEntry("purpose", "activity-trial").containsEntry("maxSpend", 0).containsEntry("used", true);
    }

    @Test
    @DisplayName("활동 검증도 다른 계정·다른 실행 ID·판매·구매·만료를 거절하며 실행 ID를 소비하지 않는다")
    void activityTrialRejectsUnapprovedScope() {
        String session = agent("활동허가" + UUID.randomUUID().toString().substring(0, 2));
        UUID id = player(session);
        String run = newRunId();
        permit(id, run, Instant.now().plus(Duration.ofMinutes(19)));
        prodRun.purpose("activity-trial");
        // A legacy HOME runner must not consume a zero-spend activity grant, even without a home.
        assertThat(fish(session, run).code()).isEqualTo("PROD_RUN_PURPOSE_MISMATCH");
        Map<String, Object> trial = record("WORK", Map.of("activity", "fishing"), run);
        trial.put("goalKey", "trial.fishing");
        trial.put("inputSchema", "activity-trial-input-v1");
        prodRun.purpose("home");
        assertThat(api().send("POST", "/api/v1/agent/decide", body(trial), session).code()).isEqualTo("PROD_RUN_PURPOSE_MISMATCH");
        prodRun.purpose("activity-trial");
        assertThat(fish(agent("다른활동" + UUID.randomUUID().toString().substring(0, 2)), run).code()).isEqualTo("ACTIVE_NOT_TARGET");
        assertThat(fish(session, newRunId()).code()).isEqualTo("PROD_RUN_MISMATCH");
        assertThat(api().send("POST", "/api/v1/agent/decide", body(record("WORK", Map.of("activity", "sell"), run)), session).code()).isEqualTo("ACTIVE_ACTION_NOT_ALLOWED");
        assertThat(api().send("POST", "/api/v1/agent/decide", body(record("BUY_PROPERTY", Map.of("propertyId", UUID.randomUUID().toString()), run)), session).code()).isEqualTo("ACTIVE_ACTION_NOT_ALLOWED");
        permit(id, run, Instant.now().minusSeconds(1));
        assertThat(fish(session, run).code()).isEqualTo("PROD_RUN_EXPIRED");
        assertThat(claims(run)).isZero();
    }

    @Test
    @DisplayName("활동 검증은 20분·낚시만 허용; 잘못된 목적을 집 마련으로 조용히 바꾸지 않는다")
    void activityTrialRejectsMisconfiguration() {
        String session = agent("활동설정" + UUID.randomUUID().toString().substring(0, 2));
        UUID id = player(session);
        String run = newRunId();
        permit(id, run, Instant.now().plus(Duration.ofMinutes(21)));
        prodRun.purpose("activity-trial");
        assertThat(fish(session, run).code()).isEqualTo("PROD_RUN_MISCONFIGURED");
        permit(id, run, Instant.now().plus(Duration.ofMinutes(19)));
        prodRun.configure("sell", null, null, null);
        assertThat(fish(session, run).code()).isEqualTo("PROD_RUN_MISCONFIGURED");
        prodRun.configure("fishing", null, null, null);
        prodRun.purpose("unknown");
        assertThat(fish(session, run).code()).isEqualTo("PROD_RUN_MISCONFIGURED");
        prodRun.purpose(null);
        assertThat(fish(session, run).code()).isEqualTo("PROD_RUN_MISCONFIGURED");
        assertThat(claims(run)).isZero();
    }
}
