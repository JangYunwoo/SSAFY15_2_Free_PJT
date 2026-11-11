package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.util.ReflectionTestUtils;

import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.npc.NpcThinkBridge;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

/**
 * AI 시민 ACTIVE 서버 허가 (4단계 docs/agents/ai-citizen-active-one-action.md · 5단계 docs/agents/ai-citizen-home-purchase.md)
 * 와 5단계 구매 검증(precheck 매물 확인 · 구매 expectedPrice · 같은 키 재전송).
 * 이 컨텍스트만 ACTIVE 를 켠다 (기본 · 운영은 꺼짐 → {@link AgentShadowDecideApiTest} 의 거절 그대로).
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "app.agents.login-ids=agenttesta,agenttestb",
        "app.agents.ai-citizen.active.enabled=true",
        "app.agents.ai-citizen.active.activities=fishing,sell,farming",
        "app.agents.ai-citizen.active.actions=WORK,BUY_PROPERTY,REPORT_RESULT,MOVE_TO",
        "app.agents.ai-citizen.active.max-runs=25"})
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AgentAiCitizenActiveApiTest {

    @Value("${local.server.port}")
    private int port;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private AgentAiCitizenActive active;

    @MockitoBean
    private NpcThinkBridge brain;

    private ApiClient api;

    private ApiClient api() {
        if (api == null) api = new ApiClient(port);
        return api;
    }

    private String agent(String nickname) {
        String loginId = "ac" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        jdbc.update("INSERT INTO agent_cards(login_id,nickname,card) VALUES (?,?,CAST(? AS jsonb))", loginId, nickname, "{}");
        api().send("POST", "/api/v1/auth/signup", Map.of("loginId", loginId, "password", "testpassword1", "nickname", nickname), null);
        return api().send("POST", "/api/v1/auth/login", Map.of("loginId", loginId, "password", "testpassword1"), null).cookie();
    }

    private UUID player(String session) {
        return UUID.fromString((String) api().send("GET", "/api/v1/me", null, session).child("player").get("id"));
    }

    /** 이 시험만 쓰는 매물 (다른 시험과 겹치지 않게 새 parcel) */
    private UUID parcel(String propertyClass, String exterior, long price, String status) {
        UUID p = UUID.randomUUID();
        String code = "T5-" + propertyClass.charAt(0) + "-" + p.toString().substring(0, 8).toUpperCase();
        jdbc.update("""
                INSERT INTO property_parcels(id,parcel_code,name,district,property_type,base_price,sale_status,property_class,development_stage,exterior_style)
                VALUES (?,?,?,'시험','STUDIO',?,?,?,'BUILT',?)
                """, p, code, code, price, status, propertyClass, exterior);
        return p;
    }

    private void own(UUID playerId, UUID parcelId) {
        UUID asset = UUID.randomUUID();
        jdbc.update("INSERT INTO owned_assets(id,asset_type,owner_player_id,lifecycle_status) VALUES (?,'PROPERTY',?,'ACTIVE')", asset, playerId);
        jdbc.update("INSERT INTO property_instances(owned_asset_id,parcel_id,property_type,purchase_price) VALUES (?,?,'STUDIO',500)", asset, parcelId);
    }

    private void target(UUID playerId, UUID parcelId, int maxRuns) {
        ReflectionTestUtils.setField(active, "playerId", playerId);
        ReflectionTestUtils.setField(active, "targetPropertyId", parcelId == null ? null : parcelId.toString());
        ReflectionTestUtils.setField(active, "alternativePropertyIds", java.util.Set.of());
        ReflectionTestUtils.setField(active, "maxRuns", maxRuns);
        ReflectionTestUtils.setField(active, "citizens", Map.of());   // 8단계 추가 시민은 그 시험에서만
    }

    // ---------- 6단계 ----------

    @Test
    @DisplayName("6단계: 재계획 연결(replan) · 목표 변경(targetSwitch)을 정해진 칸만 저장, 허락한 대안 집 구매는 통과 · 그 밖의 집은 거절")
    @SuppressWarnings("unchecked")
    void 재계획_기록과_대안_집() {
        String a = agent("재계획하나");
        UUID id = player(a);
        UUID home = parcel("HOME", "HANOK", 2600, "AVAILABLE");
        UUID alt = parcel("HOME", "HANOK", 2200, "AVAILABLE");
        UUID other = parcel("HOME", "HANOK", 2100, "AVAILABLE");
        target(id, home, 20);
        ReflectionTestUtils.setField(active, "alternativePropertyIds", java.util.Set.of(alt.toString()));

        Map<String, Object> work = record("WORK", Map.of("activity", "fishing"), true);
        work.put("replan", Map.of("fromDecisionId", 41, "cause", "PRICE_CHANGED", "secret", "버린다",
                "changes", List.of(Map.of("propertyId", home.toString(), "field", "price", "from", 2000, "to", 2600, "code", "PRICE_CHANGED")),
                "before", Map.of("targetPropertyId", home.toString(), "targetPrice", 2000, "targetStatus", "AVAILABLE", "shortfall", 500, "coins", 1500, "ledgerVersion", 3),
                "after", Map.of("targetPropertyId", home.toString(), "targetPrice", 2600, "targetStatus", "AVAILABLE", "shortfall", 1100, "coins", 1500, "ledgerVersion", 3)));
        Res r = api().send("POST", "/api/v1/agent/decide", body(work), a);
        assertThat(r.status()).isEqualTo(200);
        Map<String, Object> saved = jdbc.queryForMap("SELECT evidence->'shadow'->'replan' AS replan FROM agent_decisions WHERE id=?", ((Number) r.body().get("id")).longValue());
        String replan = String.valueOf(saved.get("replan"));
        assertThat(replan).contains("\"fromDecisionId\": 41", "\"cause\": \"PRICE_CHANGED\"", "\"shortfall\": 500", "\"shortfall\": 1100", "\"targetPrice\": 2600",
                "\"from\": 2000", "\"to\": 2600").doesNotContain("secret");

        Map<String, Object> buyAlt = record("BUY_PROPERTY", Map.of("propertyId", alt.toString()), true);
        buyAlt.put("targetSwitch", Map.of("fromPropertyId", home.toString(), "toPropertyId", alt.toString(), "fromPrice", 2600, "toPrice", 2200,
                "fromShortfall", 300, "toShortfall", 0, "reasonSummary", "목표 집이 올라 대안 집을 산다"));
        Res ok = api().send("POST", "/api/v1/agent/decide", body(buyAlt), a);
        assertThat(ok.status()).as("허락한 대안 집").isEqualTo(200);
        String sw = String.valueOf(jdbc.queryForMap("SELECT evidence->'shadow'->'targetSwitch' AS s FROM agent_decisions WHERE id=?",
                ((Number) ok.body().get("id")).longValue()).get("s"));
        assertThat(sw).contains("\"toPrice\": 2200", "\"fromShortfall\": 300", alt.toString());
        assertThat(decide(a, "BUY_PROPERTY", Map.of("propertyId", other.toString())).code()).as("허락 안 한 집").isEqualTo("ACTIVE_ACTION_NOT_ALLOWED");
    }

    @Test
    @DisplayName("6단계 precheck: 가격 버전(가격 이력 id)은 집값이 바뀌면 오르고, 판단 가격과 다르면 PRICE_CHANGED · 원장 version 은 그대로")
    void 가격_버전() {
        String a = agent("재계획둘");
        UUID id = player(a);
        jdbc.update("UPDATE players SET coin_balance=3000 WHERE id=?", id);
        UUID home = parcel("HOME", "HANOK", 2000, "AVAILABLE");
        Res first = precheck(a, Map.of("activity", "buy_home", "cost", 2000, "propertyId", home.toString()));
        long rev1 = ((Number) first.child("property").get("priceRevision")).longValue();
        long ledger1 = ((Number) first.body().get("ledgerVersion")).longValue();
        jdbc.update("UPDATE property_parcels SET base_price=2600 WHERE id=?", home);
        Res second = precheck(a, Map.of("activity", "buy_home", "cost", 2000, "propertyId", home.toString()));
        assertThat(second.body()).containsEntry("verdict", "BLOCKED").containsEntry("code", "PRICE_CHANGED");
        assertThat(((Number) second.child("property").get("priceRevision")).longValue()).isGreaterThan(rev1);
        assertThat(second.child("property")).containsEntry("price", 2600);
        assertThat(((Number) second.body().get("ledgerVersion")).longValue()).as("집값은 신일 원장이 아니다").isEqualTo(ledger1);
    }

    /** 실행기 active.mjs 가 보내는 모양: 규칙 산책 vs AI 선택 (검증 통과) · 실행 정책 AI */
    private static Map<String, Object> record(String action, Map<String, Object> args, boolean valid) {
        Map<String, Object> s = new LinkedHashMap<>();
        s.put("v", "ai-citizen-shadow-v1");
        s.put("correlationId", UUID.randomUUID().toString());
        s.put("goalKey", "long.home");
        s.put("worldStateVersion", 100);
        s.put("ledgerVersion", 40);
        s.put("shortfall", 500);
        s.put("coins", 1500);
        s.put("rule", Map.of("pick", "explore", "action", "OTHER", "arguments", Map.of("activity", "explore"), "source", "rule",
                "reasonCode", "RULE_SELECTED", "reasonSummary", "탐험 성향"));
        Map<String, Object> ai = new HashMap<>();
        ai.put("action", action);
        ai.put("arguments", args);
        ai.put("reasonSummary", "목표 집까지 부족한 돈 500냥을 번다");
        ai.put("valid", valid);
        ai.put("allowed", valid);
        s.put("ai", ai);
        s.put("model", "qwen3:8b");
        s.put("promptVersion", "home-planner-prompt-v7");
        s.put("fallback", Map.of("used", false));
        s.put("executedPolicy", "AI");
        s.put("aiExecuted", false);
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

    private Res decide(String session, String action, Map<String, Object> args) {
        return api().send("POST", "/api/v1/agent/decide", body(record(action, args, true)), session);
    }

    private long aiDecisions(UUID id) {
        return jdbc.queryForObject("SELECT count(*) FROM agent_decisions WHERE player_id=? AND evidence->'shadow'->>'executedPolicy'='AI'", Long.class, id);
    }

    private Res precheck(String session, Map<String, Object> req) {
        return api().send("POST", "/api/v1/agent/actions/precheck", req, session);
    }

    private Res purchase(String session, UUID parcelId, Long expectedPrice, String key) {
        String q = expectedPrice == null ? "" : "?expectedPrice=" + expectedPrice;
        return api().sendWithHeaders("POST", "/api/v1/property-parcels/" + parcelId + "/purchase" + q, null,
                Map.of("Cookie", session, "Idempotency-Key", key));
    }

    // ---------- 4단계 ----------

    @Test
    @DisplayName("4단계: 허락된 계정 · 낚시 · 검증 통과 → AI 정책 판단 (pick work · by ai · 서버 AI 안 부름) · 한도 1 이면 두 번째 409")
    void 한번_허가() {
        String a = agent("액티브하나");
        UUID id = player(a);
        target(id, null, 1);
        Res ok = decide(a, "WORK", Map.of("activity", "fishing"));
        assertThat(ok.status()).isEqualTo(200);
        assertThat(ok.body()).containsEntry("pick", "work").containsEntry("by", "ai").containsEntry("executedPolicy", "AI")
                .containsEntry("reasonCode", "AI_SELECTED");
        Map<String, Object> row = jdbc.queryForMap("""
                SELECT picked, decided_by, policy_source, evidence->'shadow'->>'executedPolicy' AS policy,
                       evidence->'shadow'->'rule'->>'pick' AS rule_pick, evidence->'shadow'->>'aiExecuted' AS executed
                FROM agent_decisions WHERE id=?""", ((Number) ok.body().get("id")).longValue());
        assertThat(row).containsEntry("picked", "work").containsEntry("decided_by", "ai").containsEntry("policy_source", "ai")
                .containsEntry("policy", "AI").containsEntry("rule_pick", "explore").containsEntry("executed", "false");
        verify(brain, never()).think(anyString(), anyString());

        Res again = decide(a, "WORK", Map.of("activity", "fishing"));
        assertThat(again.status()).isEqualTo(409);
        assertThat(again.code()).isEqualTo("ACTIVE_LIMIT_REACHED");
        assertThat(aiDecisions(id)).as("한도를 넘은 판단은 남지 않는다").isEqualTo(1L);
        Map<String, Object> rule = record("WORK", Map.of("activity", "fishing"), true);
        rule.put("executedPolicy", "RULE");
        assertThat(api().send("POST", "/api/v1/agent/decide", body(rule), a).status()).as("Shadow 기록은 한도와 상관없이").isEqualTo(200);
    }

    @Test
    @DisplayName("거절: 다른 계정 403 · 코드 상한 밖 활동(농사) · 코드 상한 밖 도구(이동) · 검증 실패 · aiExecuted=true → 판단도 남지 않음")
    void 거절() {
        String target = agent("액티브둘");
        String other = agent("액티브셋");
        UUID targetId = player(target);
        target(targetId, null, 20);
        Res notTarget = decide(other, "WORK", Map.of("activity", "fishing"));
        assertThat(notTarget.status()).isEqualTo(403);
        assertThat(notTarget.code()).isEqualTo("ACTIVE_NOT_TARGET");
        assertThat(aiDecisions(player(other))).isZero();
        assertThat(decide(target, "WORK", Map.of("activity", "farming")).code()).isEqualTo("ACTIVE_ACTION_NOT_ALLOWED");
        assertThat(decide(target, "MOVE_TO", Map.of("placeId", "hangang")).code()).as("설정에 있어도 코드 상한 밖").isEqualTo("ACTIVE_ACTION_NOT_ALLOWED");
        assertThat(api().send("POST", "/api/v1/agent/decide", body(record("WORK", Map.of("activity", "fishing"), false)), target).code())
                .isEqualTo("SHADOW_EXECUTION_FORBIDDEN");
        Map<String, Object> executed = record("WORK", Map.of("activity", "fishing"), true);
        executed.put("aiExecuted", true);
        assertThat(api().send("POST", "/api/v1/agent/decide", body(executed), target).code()).isEqualTo("SHADOW_EXECUTION_FORBIDDEN");
        assertThat(aiDecisions(targetId)).isZero();
    }

    // ---------- 5단계 ----------

    @Test
    @DisplayName("5단계: 판매(WORK sell) · 목표 집 구매 허가, 다른 집 · 텃밭 · 차고 목표는 거절, 실행된 구매가 있으면 두 번째 구매 409")
    void 집_구매_허가() {
        String a = agent("집마련하나");
        UUID id = player(a);
        UUID home = parcel("HOME", "HANOK", 2000, "AVAILABLE");
        UUID otherHome = parcel("HOME", "HANOK", 2200, "AVAILABLE");
        target(id, home, 20);
        assertThat(decide(a, "WORK", Map.of("activity", "sell")).status()).isEqualTo(200);
        assertThat(decide(a, "BUY_PROPERTY", Map.of("propertyId", otherHome.toString())).code()).isEqualTo("ACTIVE_ACTION_NOT_ALLOWED");
        Res buy = decide(a, "BUY_PROPERTY", Map.of("propertyId", home.toString()));
        assertThat(buy.status()).isEqualTo(200);
        assertThat(buy.body()).containsEntry("pick", "buy_property").containsEntry("executedPolicy", "AI");
        // 실행기가 그 구매를 실제로 시작했다 (행동 기록 ai_buy_home) → 두 번째 구매 판단은 409
        jdbc.update("""
                INSERT INTO agent_action_runs(player_id,action_key,activity,source,status) VALUES (?,?, 'ai_buy_home','ai','FAILED')
                """, id, UUID.randomUUID());
        assertThat(decide(a, "BUY_PROPERTY", Map.of("propertyId", home.toString())).code()).isEqualTo("ACTIVE_PURCHASE_LIMIT");

        // 6단계: 결제 순간 낡은 상태로 거절된 시도(STALE_WORLD_STATE, 돈 · 소유 변화 없음)는 구매로 세지 않는다 — 2번까지만
        String b = agent("낡은구매거절");
        UUID idB = player(b);
        target(idB, home, 20);
        String stale = "INSERT INTO agent_action_runs(player_id,action_key,activity,source,status,failure_code,failure_class) VALUES (?,?, 'ai_buy_home','ai','FAILED','CONFLICT','STALE_WORLD_STATE')";
        jdbc.update(stale, idB, UUID.randomUUID());
        assertThat(decide(b, "BUY_PROPERTY", Map.of("propertyId", home.toString())).status()).as("거절 1번 뒤 새 구매 판단").isEqualTo(200);
        jdbc.update(stale, idB, UUID.randomUUID());
        assertThat(decide(b, "BUY_PROPERTY", Map.of("propertyId", home.toString())).code()).as("거절 2번이면 그만").isEqualTo("ACTIVE_PURCHASE_LIMIT");
        // 결과를 모르는 시도(시간 초과)는 구매로 센다
        String c = agent("구매결과모름");
        UUID idC = player(c);
        target(idC, home, 20);
        jdbc.update("INSERT INTO agent_action_runs(player_id,action_key,activity,source,status,failure_code,failure_class) VALUES (?,?, 'ai_buy_home','ai','FAILED','TIMEOUT','TRANSIENT_NETWORK')",
                idC, UUID.randomUUID());
        assertThat(decide(c, "BUY_PROPERTY", Map.of("propertyId", home.toString())).code()).isEqualTo("ACTIVE_PURCHASE_LIMIT");
        target(id, home, 20);

        for (String[] cls : new String[][] {{"FARM", "FARM"}, {"SMALL_GARAGE", "GARAGE"}}) {
            UUID notHome = parcel(cls[0], cls[1], 500, "AVAILABLE");
            target(id, notHome, 20);
            assertThat(decide(a, "BUY_PROPERTY", Map.of("propertyId", notHome.toString())).code()).as(cls[0] + " 는 집이 아님")
                    .isEqualTo("ACTIVE_ACTION_NOT_ALLOWED");
        }
    }

    @Test
    @DisplayName("5단계: 사는 집이 생기면 WORK · BUY 는 409 ACTIVE_GOAL_DONE (텃밭만 있으면 아직 아님) — 실행기를 다시 켜도 서버 소유권 기준")
    void 목표_완료_뒤_거절() {
        String a = agent("집마련둘");
        UUID id = player(a);
        UUID home = parcel("HOME", "HANOK", 2000, "AVAILABLE");
        target(id, home, 20);
        own(id, parcel("FARM", "FARM", 500, "DISABLED"));
        assertThat(decide(a, "WORK", Map.of("activity", "fishing")).status()).as("텃밭은 집이 아니다").isEqualTo(200);
        own(id, parcel("HOME", "COTTAGE", 3000, "DISABLED")); // 사는 집 (아파트 · 오피스텔은 동 · 호수가 있어야 해서 HOME 으로)
        assertThat(decide(a, "WORK", Map.of("activity", "fishing")).code()).isEqualTo("ACTIVE_GOAL_DONE");
        assertThat(decide(a, "BUY_PROPERTY", Map.of("propertyId", home.toString())).code()).isEqualTo("ACTIVE_GOAL_DONE");
    }

    @Test
    @DisplayName("5단계 precheck: 매물을 서버가 다시 본다 — READY · 가격 변경 · 주거용 아님 · 판매 중 아님 · 다른 사람 소유 · 내 소유 · 잔액 부족")
    void 구매_precheck() {
        String a = agent("집마련셋");
        UUID id = player(a);
        jdbc.update("UPDATE players SET coin_balance=2100 WHERE id=?", id);
        UUID home = parcel("HOME", "HANOK", 2000, "AVAILABLE");
        Res ready = precheck(a, Map.of("activity", "buy_home", "cost", 2000, "propertyId", home.toString()));
        assertThat(ready.body()).containsEntry("verdict", "READY");
        assertThat(ready.child("property")).containsEntry("price", 2000).containsEntry("status", "AVAILABLE").containsEntry("owner", "NONE")
                .containsEntry("residential", true);
        assertThat(precheck(a, Map.of("activity", "buy_home", "cost", 1800, "propertyId", home.toString())).body()).containsEntry("code", "PRICE_CHANGED");
        UUID farm = parcel("FARM", "FARM", 500, "AVAILABLE");
        assertThat(precheck(a, Map.of("activity", "buy_home", "cost", 500, "propertyId", farm.toString())).body()).containsEntry("code", "PROPERTY_NOT_RESIDENTIAL");
        UUID closed = parcel("HOME", "HANOK", 2000, "DISABLED");
        assertThat(precheck(a, Map.of("activity", "buy_home", "cost", 2000, "propertyId", closed.toString())).body()).containsEntry("code", "PROPERTY_UNAVAILABLE");
        UUID sold = parcel("HOME", "HANOK", 2000, "AVAILABLE");
        own(player(agent("집마련넷")), sold);
        assertThat(precheck(a, Map.of("activity", "buy_home", "cost", 2000, "propertyId", sold.toString())).body()).containsEntry("code", "PROPERTY_SOLD");
        UUID pricey = parcel("HOME", "HANOK", 2600, "AVAILABLE");
        assertThat(precheck(a, Map.of("activity", "buy_home", "cost", 2600, "propertyId", pricey.toString())).body()).containsEntry("code", "INSUFFICIENT_FUNDS");
        assertThat(precheck(a, Map.of("activity", "buy_home", "propertyId", "not-a-uuid")).status()).isEqualTo(400);
        UUID mine = parcel("HOME", "HANOK", 2000, "AVAILABLE");
        own(id, mine);
        assertThat(precheck(a, Map.of("activity", "buy_home", "cost", 2000, "propertyId", mine.toString())).body()).containsEntry("code", "ALREADY_OWNED");
    }

    @Test
    @DisplayName("5단계 구매 API: expectedPrice 가 다르면 409 PRICE_CHANGED · 돈 그대로, 맞으면 정확히 그만큼 차감 · 사는 집 0→1 · 같은 키 재전송은 한 번만 결제")
    void 구매_가격과_멱등() {
        String a = agent("집마련다섯");
        UUID id = player(a);
        jdbc.update("UPDATE players SET coin_balance=2300 WHERE id=?", id);
        UUID home = parcel("HOME", "HANOK", 2000, "AVAILABLE");
        Res changed = purchase(a, home, 1900L, "t5-" + UUID.randomUUID());
        assertThat(changed.status()).isEqualTo(409);
        assertThat(changed.code()).isEqualTo("PRICE_CHANGED");
        assertThat(jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, id)).isEqualTo(2300L);

        String key = "t5-" + UUID.randomUUID();
        Res bought = purchase(a, home, 2000L, key);
        assertThat(bought.status()).isEqualTo(201);
        assertThat(bought.body()).containsEntry("price", 2000).containsEntry("coinBalance", 300);
        Res replay = purchase(a, home, 2000L, key);
        assertThat(replay.status()).as("같은 키는 처음 결과 그대로").isEqualTo(201);
        assertThat(replay.body().get("propertyId")).isEqualTo(bought.body().get("propertyId"));
        assertThat(jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, id)).isEqualTo(300L);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='PROPERTY_BUY'", Long.class, id)).isEqualTo(1L);
        Res other = purchase(a, home, 2000L, "t5-" + UUID.randomUUID());
        assertThat(other.code()).as("새 키로 다시 사도 이미 가진 집").isEqualTo("ALREADY_OWNED");
        Res snap = api().send("GET", "/api/v1/agent/world-snapshot", null, a);
        assertThat(((Number) snap.child("economy").get("residentialHomes")).longValue()).isEqualTo(1L);
    }

    @Test
    @DisplayName("운영(prod) 프로필 · 꺼짐 · 계정 미설정이면 켜져 있어도 거절, 설정의 활동 · 도구 · 횟수는 코드 상한(낚시 · 판매 / WORK · BUY · REPORT / 20)으로 잘린다")
    void 환경_거절() {
        UUID id = UUID.randomUUID();
        MockEnvironment prod = new MockEnvironment();
        prod.setActiveProfiles("prod");
        assertThatThrownBy(() -> new AgentAiCitizenActive(null, prod, true, id.toString(), "fishing", 1).check(id, "WORK", "fishing"))
                .isInstanceOf(ApiProblem.class).extracting(e -> ((ApiProblem) e).code()).isEqualTo("SHADOW_EXECUTION_FORBIDDEN");
        assertThatThrownBy(() -> new AgentAiCitizenActive(null, new MockEnvironment(), false, id.toString(), "fishing", 1).check(id, "WORK", "fishing"))
                .extracting(e -> ((ApiProblem) e).code()).isEqualTo("SHADOW_EXECUTION_FORBIDDEN");
        assertThatThrownBy(() -> new AgentAiCitizenActive(null, new MockEnvironment(), true, "", "fishing", 1).check(id, "WORK", "fishing"))
                .extracting(e -> ((ApiProblem) e).code()).isEqualTo("ACTIVE_NOT_TARGET");
        AgentAiCitizenActive local = new AgentAiCitizenActive(null, new MockEnvironment(), true, id.toString(), "fishing,sell,farming,buy", 99,
                "WORK,MOVE_TO,TAKE_LOAN", "", "");
        local.check(id, "WORK", "fishing");
        local.check(id, "WORK", "sell");
        assertThatThrownBy(() -> local.check(id, "WORK", "farming")).extracting(e -> ((ApiProblem) e).code()).isEqualTo("ACTIVE_ACTION_NOT_ALLOWED");
        assertThatThrownBy(() -> local.check(id, "MOVE_TO", Map.of())).extracting(e -> ((ApiProblem) e).code()).isEqualTo("ACTIVE_ACTION_NOT_ALLOWED");
        assertThatThrownBy(() -> local.check(id, "TAKE_LOAN", Map.of())).extracting(e -> ((ApiProblem) e).code()).isEqualTo("ACTIVE_ACTION_NOT_ALLOWED");
        assertThat(ReflectionTestUtils.getField(local, "maxRuns")).isEqualTo(20);
        AgentAiCitizenActive fourth = new AgentAiCitizenActive(null, new MockEnvironment(), true, id.toString(), "fishing", 1);
        assertThatThrownBy(() -> fourth.check(id, "BUY_PROPERTY", Map.of("propertyId", UUID.randomUUID().toString())))
                .as("4단계 기본 설정은 구매 도구가 없다").extracting(e -> ((ApiProblem) e).code()).isEqualTo("ACTIVE_ACTION_NOT_ALLOWED");
    }

    @Test
    @DisplayName("목표 long.home(homesAtLeast) 는 사는 집만: 텃밭 · 차고만 있으면 0, 사는 집이 있으면 완료, 예전 사실(칸 없음)은 homes")
    void 텃밭은_집이_아님() {
        Map<String, Object> want = Map.of("homesAtLeast", 1);
        assertThat(AgentGoals.progress(want, Map.of("homes", 1L, "residentialHomes", 0L))).isZero();
        assertThat(AgentGoals.progress(want, Map.of("homes", 2L, "residentialHomes", 1L))).isEqualTo(1.0);
        assertThat(AgentGoals.progress(want, Map.of("homes", 1L))).isEqualTo(1.0);
    }

    // ---------- 8단계: 세 시민 ----------

    @Test
    @DisplayName("8단계: 추가 시민 목록의 계정만 ACTIVE · 자기 목표 집만 구매 · 판단 횟수 · 구매는 계정별 · 목록 밖은 403")
    void 세_시민_허가() {
        String shinil = agent("팔단계신일");
        String seyeon = agent("팔단계세연");
        String jinwoo = agent("팔단계진우");
        String stranger = agent("팔단계남");
        UUID idA = player(shinil), idS = player(seyeon), idJ = player(jinwoo);
        UUID homeA = parcel("HOME", "HANOK", 2000, "AVAILABLE");
        UUID homeS = parcel("HOME", "HANOK", 2000, "AVAILABLE");
        UUID homeJ = parcel("HOME", "HANOK", 2000, "AVAILABLE");
        target(idA, homeA, 2);
        ReflectionTestUtils.setField(active, "citizens", AgentAiCitizenActive.parseCitizens(idS + "=" + homeS + "," + idJ + "=" + homeJ));
        // 각자 자기 일 · 자기 집은 허가
        assertThat(decide(seyeon, "WORK", Map.of("activity", "fishing")).status()).isEqualTo(200);
        assertThat(decide(jinwoo, "WORK", Map.of("activity", "fishing")).status()).isEqualTo(200);
        assertThat(decide(shinil, "WORK", Map.of("activity", "fishing")).status()).isEqualTo(200);
        // 다른 시민의 목표 집은 거절
        assertThat(decide(seyeon, "BUY_PROPERTY", Map.of("propertyId", homeJ.toString())).code()).isEqualTo("ACTIVE_ACTION_NOT_ALLOWED");
        assertThat(decide(jinwoo, "BUY_PROPERTY", Map.of("propertyId", homeA.toString())).code()).isEqualTo("ACTIVE_ACTION_NOT_ALLOWED");
        assertThat(decide(seyeon, "BUY_PROPERTY", Map.of("propertyId", homeS.toString())).status()).isEqualTo(200);
        // 목록 밖 계정은 그대로 403 (규칙만)
        assertThat(decide(stranger, "WORK", Map.of("activity", "fishing")).code()).isEqualTo("ACTIVE_NOT_TARGET");
        // 판단 횟수는 계정별: 신일(한도 2)이 다 써도 세연 · 진우는 그대로
        assertThat(decide(shinil, "WORK", Map.of("activity", "fishing")).status()).isEqualTo(200);
        assertThat(decide(shinil, "WORK", Map.of("activity", "fishing")).code()).isEqualTo("ACTIVE_LIMIT_REACHED");
        assertThat(decide(jinwoo, "WORK", Map.of("activity", "fishing")).status()).isEqualTo(200);
        assertThat(aiDecisions(idS)).isEqualTo(2);
        assertThat(aiDecisions(idJ)).isEqualTo(2);
        // 구매 한도도 계정별: 세연의 구매 시도 기록은 진우를 막지 않는다 (판단 수 한도는 넉넉히)
        target(idA, homeA, 20);
        ReflectionTestUtils.setField(active, "citizens", AgentAiCitizenActive.parseCitizens(idS + "=" + homeS + "," + idJ + "=" + homeJ));
        jdbc.update("INSERT INTO agent_action_runs(player_id,action_key,activity,source,status) VALUES (?,?, 'ai_buy_home','ai','DONE')", idS, UUID.randomUUID());
        assertThat(decide(seyeon, "BUY_PROPERTY", Map.of("propertyId", homeS.toString())).code()).isEqualTo("ACTIVE_PURCHASE_LIMIT");
        assertThat(decide(jinwoo, "BUY_PROPERTY", Map.of("propertyId", homeJ.toString())).status()).isEqualTo(200);
        // 상태 조회도 계정별
        assertThat(active.statusFor(idJ)).containsEntry("activeAllowed", true).containsEntry("targetPropertyId", homeJ.toString());
        assertThat(active.statusFor(player(stranger))).containsEntry("activeAllowed", false).containsEntry("targetPropertyId", null);
    }

    @Test
    @DisplayName("8단계: 추가 시민 목록 읽기 (UUID 아님 · 목표 없음은 버림) · 운영 프로필이면 추가 시민도 거절 · 기본은 아무도 없음")
    void 시민_목록과_운영_차단() {
        UUID s = UUID.randomUUID(), home = UUID.randomUUID(), alt = UUID.randomUUID();
        var parsed = AgentAiCitizenActive.parseCitizens(s + "=" + home + "|" + alt + ",x=" + home + "," + UUID.randomUUID() + "=nope,");
        assertThat(parsed).containsOnlyKeys(s);
        assertThat(parsed.get(s).targetPropertyId()).isEqualTo(home.toString());
        assertThat(parsed.get(s).alternativePropertyIds()).containsExactly(alt.toString());
        assertThat(AgentAiCitizenActive.parseCitizens("")).isEmpty();
        assertThat(AgentAiCitizenActive.parseCitizens(null)).isEmpty();
        MockEnvironment prod = new MockEnvironment();
        prod.setActiveProfiles("prod");
        assertThatThrownBy(() -> new AgentAiCitizenActive(null, prod, true, "", "fishing", 1, "WORK", "", "", s + "=" + home).check(s, "WORK", Map.of("activity", "fishing")))
                .isInstanceOf(ApiProblem.class).extracting(e -> ((ApiProblem) e).code()).isEqualTo("SHADOW_EXECUTION_FORBIDDEN");
        MockEnvironment local = new MockEnvironment();
        assertThatThrownBy(() -> new AgentAiCitizenActive(null, local, false, "", "fishing", 1, "WORK", "", "", s + "=" + home).check(s, "WORK", Map.of("activity", "fishing")))
                .as("기본 꺼짐이면 목록이 있어도 거절").isInstanceOf(ApiProblem.class).extracting(e -> ((ApiProblem) e).code()).isEqualTo("SHADOW_EXECUTION_FORBIDDEN");
    }
}
