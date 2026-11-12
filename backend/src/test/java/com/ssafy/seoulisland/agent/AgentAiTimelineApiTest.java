package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Timestamp;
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

/**
 * AI 시민 판단 · 행동 타임라인 API (7단계 docs/agents/ai-citizen-decision-timeline.md):
 * 관리자만 · 지정 계정만 · ID 로만 연결 · 정렬 · 쪽 · 건수 제한 · 미연결 · 부분 기록 · 재계획 연결 · 구매 키 확인 · 결과 사실 저장.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = "app.agents.login-ids=agenttesta,agenttestb")
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AgentAiTimelineApiTest {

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
        String loginId = "tl" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        jdbc.update("INSERT INTO agent_cards(login_id,nickname,card) VALUES (?,?,CAST(? AS jsonb))", loginId, nickname, "{}");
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

    /** AI 시민 판단 한 줄 (evidence.shadow). extra 는 shadow 에 덧붙일 칸 */
    private long decision(UUID player, String policy, Instant at, String shadowExtra) {
        return decision(player, policy, at, shadowExtra, UUID.randomUUID());
    }

    private long decision(UUID player, String policy, Instant at, String shadowExtra, UUID correlationId) {
        String shadow = "{\"v\":\"ai-citizen-shadow-v1\",\"correlationId\":\"" + correlationId + "\",\"executedPolicy\":\"" + policy
                + "\",\"aiExecuted\":false,\"coins\":1500,\"shortfall\":500,\"ledgerVersion\":2,\"worldStateVersion\":3,\"model\":\"qwen3:8b\","
                + "\"promptVersion\":\"home-planner-prompt-v7\",\"rule\":{\"pick\":\"fishing\",\"action\":\"WORK\"},"
                + "\"ai\":{\"action\":\"WORK\",\"arguments\":{\"activity\":\"fishing\"},\"reasonSummary\":\"부족한 돈 500을 번다\",\"valid\":true}"
                + (shadowExtra == null ? "" : "," + shadowExtra) + "}";
        return jdbc.queryForObject("""
                INSERT INTO agent_decisions(player_id,candidates,picked,reason,evidence,decided_by,created_at,goal_key,reason_summary)
                VALUES (?,'[]'::jsonb,'work','r',jsonb_build_object('shadow', CAST(? AS jsonb)),'rule',?,'long.home','이유') RETURNING id
                """, Long.class, player, shadow, Timestamp.from(at));
    }

    private UUID run(UUID player, Long decisionId, String activity, String status, Instant start, Instant end) {
        return run(player, decisionId, activity, status, start, end, null, "ai");
    }

    private UUID run(UUID player, Long decisionId, String activity, String status, Instant start, Instant end, UUID correlationId, String source) {
        UUID key = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO agent_action_runs(player_id,action_key,activity,source,status,decision_id,selected_at,started_at,finished_at,correlation_id)
                VALUES (?,?,?,?,?,?,?,?,?,?)
                """, player, key, activity, source, status, decisionId, Timestamp.from(start), Timestamp.from(start), end == null ? null : Timestamp.from(end),
                correlationId);
        return key;
    }

    /** 이 시험만 쓰는 매물을 만들어 소유 (HOME · FARM · SMALL_GARAGE) */
    private void own(UUID player, String propertyClass, String exterior) {
        UUID parcel = UUID.randomUUID();
        String code = "T7-" + propertyClass.charAt(0) + "-" + parcel.toString().substring(0, 8).toUpperCase();
        jdbc.update("""
                INSERT INTO property_parcels(id,parcel_code,name,district,property_type,base_price,sale_status,property_class,development_stage,exterior_style)
                VALUES (?,?,?,'시험','STUDIO',500,'AVAILABLE',?,'BUILT',?)
                """, parcel, code, code, propertyClass, exterior);
        UUID asset = UUID.randomUUID();
        jdbc.update("INSERT INTO owned_assets(id,asset_type,owner_player_id,lifecycle_status) VALUES (?,'PROPERTY',?,'ACTIVE')", asset, player);
        jdbc.update("INSERT INTO property_instances(owned_asset_id,parcel_id,property_type,purchase_price) VALUES (?,?,'STUDIO',500)", asset, parcel);
    }

    private void goal(UUID player, String status) {
        jdbc.update("""
                INSERT INTO agent_goals(player_id,goal_key,level,kind,title,done_when,status,progress,finished_at)
                VALUES (?,'long.home','long','HOME_OWNER','내 집 마련','{"homesAtLeast":1}'::jsonb,?,?,?)
                """, player, status, "DONE".equals(status) ? 1 : 0, "DONE".equals(status) ? Timestamp.from(Instant.now()) : null);   // DONE 이면 끝난 시각 필수 (ck_agent_goal_finished)
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> goalFact(UUID id) {
        return (Map<String, Object>) ((Map<String, Object>) get(id, "", admin()).body().get("current")).get("goalFact");
    }

    private void coin(UUID player, long amount, String reason, Instant at) {
        jdbc.update("UPDATE players SET coin_balance = coin_balance + ? WHERE id=?", Math.max(amount, 0) + 5000, player);
        long bal = jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, player);
        jdbc.update("INSERT INTO coin_transactions(player_id,amount,balance_after,reason_type,created_at) VALUES (?,?,?,?,?)", player, amount, bal, reason,
                Timestamp.from(at));
    }

    @SuppressWarnings("unchecked")
    private List<Map<String, Object>> items(Res r) {
        return (List<Map<String, Object>>) r.body().get("items");
    }

    private Res get(UUID id, String query, Map<String, String> admin) {
        return api().sendWithHeaders("GET", "/api/v1/admin/agents/" + id + "/ai-timeline" + query, null, admin);
    }

    @Test
    @DisplayName("로컬 Qwen 연결: 판단 기록의 모델 연결 상태(link)가 정해진 칸만 저장되고 타임라인 modelLink 로 보인다 · 옛 기록은 null")
    @SuppressWarnings("unchecked")
    void 모델_연결_상태() {
        String a = agent("타임모델");
        UUID id = player(a);
        Map<String, Object> body = new java.util.LinkedHashMap<>(Map.of("v", "ai-citizen-shadow-v1", "correlationId", UUID.randomUUID().toString(),
                "executedPolicy", "RULE", "aiExecuted", false, "coins", 1500, "shortfall", 500, "worldStateVersion", 19,
                "rule", Map.of("pick", "fishing", "action", "WORK"),
                "ai", Map.of("action", "WORK", "arguments", Map.of("activity", "fishing"), "reasonSummary", "부족한 돈 500을 번다", "valid", true)));
        body.put("link", Map.of("transport", "RELAY", "state", "AVAILABLE", "resumed", true, "downMs", 560340, "skippedWhileDown", 5,
                "staleDiscarded", 0, "secret", "버린다"));
        Map<String, Object> clean = AgentShadowRecord.sanitize(body);
        assertThat((Map<String, Object>) clean.get("link")).containsEntry("transport", "RELAY").containsEntry("state", "AVAILABLE")
                .containsEntry("resumed", true).containsEntry("downMs", 560340L).containsEntry("skippedWhileDown", 5L).doesNotContainKey("secret");
        String json = "\"link\":{\"transport\":\"RELAY\",\"state\":\"AVAILABLE\",\"resumed\":true,\"downMs\":560340,\"skippedWhileDown\":5,\"failureCode\":null,\"staleDiscarded\":0}";
        decision(id, "RULE", Instant.now().minusSeconds(60), json);
        decision(id, "RULE", Instant.now().minusSeconds(120), null);
        List<Map<String, Object>> list = items(get(id, "?order=desc", admin()));
        assertThat((Map<String, Object>) list.get(0).get("modelLink")).containsEntry("state", "AVAILABLE").containsEntry("resumed", true)
                .containsEntry("skippedWhileDown", 5);
        assertThat(list.get(1).get("modelLink")).isNull();
    }

    @Test
    @DisplayName("관리자만 · 에이전트만 · 정해진 값만: 비관리자 403, 에이전트 아님 404, 잘못된 필터 400")
    void 권한과_검증() {
        String a = agent("타임권한");
        UUID id = player(a);
        Map<String, String> admin = admin();
        assertThat(get(id, "", admin).status()).isEqualTo(200);
        assertThat(api().send("GET", "/api/v1/admin/agents/" + id + "/ai-timeline", null, a).status()).isEqualTo(403);
        assertThat(get(UUID.randomUUID(), "", admin).status()).isEqualTo(404);
        assertThat(get(id, "?order=sideways", admin).status()).isEqualTo(400);
        assertThat(get(id, "?policy=BOTH", admin).status()).isEqualTo(400);
        assertThat(get(id, "?outcome=won", admin).status()).isEqualTo(400);
        Res empty = get(id, "", admin);
        assertThat(empty.body()).containsEntry("total", 0).containsEntry("dataSource", "SERVER_RECORDS");
        assertThat((Map<String, Object>) empty.body().get("mode")).containsEntry("state", "NO_RECORD").containsEntry("activeAllowed", false);
    }

    @Test
    @DisplayName("ID 로만 연결: decision_id 행동 = LINKED, 둘이면 AMBIGUOUS, 없으면 NONE (시간이 가까운 행동은 잇지 않음) · 다른 계정 기록은 섞이지 않음")
    @SuppressWarnings("unchecked")
    void 아이디_연결과_범위() {
        String a = agent("타임연결");
        String b = agent("타임남");
        UUID id = player(a), other = player(b);
        Instant t = Instant.parse("2026-11-11T07:00:00Z");
        long d1 = decision(id, "AI", t, null);
        long d2 = decision(id, "AI", t.plusSeconds(60), null);
        long d3 = decision(id, "RULE", t.plusSeconds(120), null);
        run(id, d1, "fishing", "DONE", t.plusSeconds(1), t.plusSeconds(50));
        run(id, d2, "sell", "DONE", t.plusSeconds(61), t.plusSeconds(70));
        run(id, d2, "sell", "FAILED", t.plusSeconds(71), t.plusSeconds(72));
        run(id, null, "fishing", "DONE", t.plusSeconds(121), t.plusSeconds(130));      // d3 바로 뒤지만 ID 없음 → 잇지 않음
        run(other, d3, "fishing", "DONE", t.plusSeconds(121), t.plusSeconds(130));     // 다른 계정이 d3 를 가리켜도 잇지 않음
        decision(other, "AI", t.plusSeconds(10), null);                                  // 다른 계정 판단은 목록에 없음
        // 원장: d1 행동 안의 도감 보상 · d1 밖의 판매 대금
        coin(id, 475, "FISH_COLLECTION_REWARD", t.plusSeconds(30));
        coin(id, 935, "FISH_SALE", t.plusSeconds(55));

        Res r = get(id, "", admin());
        assertThat(r.status()).isEqualTo(200);
        List<Map<String, Object>> items = items(r);
        assertThat(items).extracting(m -> ((Number) m.get("decisionId")).longValue()).containsExactly(d1, d2, d3);
        assertThat(items.get(0)).containsEntry("link", "LINKED").containsEntry("mode", "ACTIVE");
        List<Map<String, Object>> acts = (List<Map<String, Object>>) items.get(0).get("actions");
        assertThat((Map<String, Object>) acts.get(0).get("ledger")).containsEntry("FISH_COLLECTION_REWARD", 475).doesNotContainKey("FISH_SALE");
        assertThat(items.get(1)).containsEntry("link", "AMBIGUOUS");
        assertThat(items.get(2)).containsEntry("link", "NONE").containsEntry("mode", "SHADOW").containsEntry("executedPolicy", "RULE");
        assertThat((List<?>) items.get(2).get("actions")).isEmpty();
        assertThat(((Map<String, Object>) items.get(0).get("atDecision")).get("home")).as("옛 기록: 판단 당시 집 사실 없음 → null").isNull();
        assertThat(r.body().get("total")).isEqualTo(3);
    }

    @Test
    @DisplayName("SHADOW · 폴백(규칙 실행) 판단 ↔ 같은 correlationId 의 규칙 행동 (CORRELATION). AI 정책 판단 · AI 실행 행동 · 다른 AI 시민 판단에 묶인 행동 · 다른 계정은 잇지 않음. 다시 읽어도 같음")
    @SuppressWarnings("unchecked")
    void 실행_묶음_연결() {
        String a = agent("타임묶음");
        String b = agent("타임묶음남");
        UUID id = player(a), other = player(b);
        Instant t = Instant.parse("2026-11-11T09:00:00Z");
        UUID corr = UUID.randomUUID(), corrAi = UUID.randomUUID(), corrOld = UUID.randomUUID();
        // SHADOW: AI 는 구매를 추천했지만 실제 실행은 규칙 낚시
        long shadow = decision(id, "RULE", t, "\"ai\":{\"action\":\"BUY_PROPERTY\",\"arguments\":{\"propertyId\":\"p-a\"},\"valid\":true}", corr);
        run(id, null, "fishing", "DONE", t.plusSeconds(1), t.plusSeconds(30), corr, "rule");
        run(other, null, "farming", "DONE", t.plusSeconds(1), t.plusSeconds(30), corr, "rule");     // 다른 계정이 같은 묶음 id 여도 안 이음
        run(id, null, "explore", "DONE", t.plusSeconds(2), t.plusSeconds(5), corr, "ai");          // AI 실행 행동은 규칙 판단에 안 이음
        // ACTIVE 재계획 두 판단이 같은 묶음 + 그 묶음의 폴백 판단
        long ai1 = decision(id, "AI", t.plusSeconds(60), null, corrAi);
        long ai2 = decision(id, "AI", t.plusSeconds(61), null, corrAi);
        run(id, ai2, "fishing", "DONE", t.plusSeconds(62), t.plusSeconds(90), corrAi, "rule");
        long fallback = decision(id, "RULE", t.plusSeconds(100), "\"fallback\":{\"used\":true,\"code\":\"MODEL_TIMEOUT\"}", corrAi);
        // 과거 기록: 묶음이 맞는 행동이 없으면 그대로 미연결
        long old = decision(id, "RULE", t.plusSeconds(200), null, corrOld);
        run(id, null, "fishing", "DONE", t.plusSeconds(201), t.plusSeconds(230));                    // 묶음 id 없는 행동 (시간만 가까움)

        for (int round = 0; round < 2; round++) {                                                   // 다시 읽어도 같은 결과 · 중복 없음
            Map<Long, Map<String, Object>> by = new HashMap<>();
            for (Map<String, Object> m : items(get(id, "", admin()))) by.put(((Number) m.get("decisionId")).longValue(), m);
            assertThat(by.get(shadow)).containsEntry("link", "LINKED").containsEntry("linkBy", "CORRELATION").containsEntry("mode", "SHADOW");
            List<Map<String, Object>> acts = (List<Map<String, Object>>) by.get(shadow).get("actions");
            assertThat(acts).hasSize(1);
            assertThat(acts.get(0)).containsEntry("activity", "fishing").containsEntry("source", "rule");
            assertThat(by.get(shadow).get("purchase")).as("SHADOW 구매 추천에는 결제 기록을 붙이지 않음").isNull();
            assertThat(by.get(ai1)).as("AI 정책 판단은 묶음 id 로 잇지 않음").containsEntry("link", "NONE");
            assertThat(by.get(ai2)).containsEntry("link", "LINKED").containsEntry("linkBy", "DECISION");
            assertThat(by.get(fallback)).as("다른 AI 시민 판단(ai2)에 묶인 행동은 같은 묶음이어도 안 이음").containsEntry("link", "NONE")
                    .containsEntry("mode", "FALLBACK");
            assertThat(by.get(old)).as("과거 미연결 기록은 그대로").containsEntry("link", "NONE");
        }
    }

    @Test
    @DisplayName("목표 표시: 저장된 목표 상태 ↔ 지금 사는 집(기존 판정, 텃밭 · 차고 제외)을 나란히, 조회는 목표 원장을 바꾸지 않음")
    @SuppressWarnings("unchecked")
    void 목표_상태와_소유_사실() {
        // ACTIVE + 사는 집 1채 → 조건 충족 · 갱신 대기
        String a = agent("타임목표일");
        UUID ida = player(a);
        goal(ida, "ACTIVE");
        own(ida, "HOME", "HANOK");
        String before = jdbc.queryForObject("SELECT status || '|' || progress || '|' || updated_at FROM agent_goals WHERE player_id=?", String.class, ida);
        long events = jdbc.queryForObject("SELECT count(*) FROM agent_events WHERE player_id=?", Long.class, ida);
        assertThat(goalFact(ida)).containsEntry("storedStatus", "ACTIVE").containsEntry("residentialHomes", 1).containsEntry("conditionMet", true)
                .containsEntry("code", "CONDITION_MET_PENDING_UPDATE");
        assertThat(goalFact(ida)).containsEntry("code", "CONDITION_MET_PENDING_UPDATE");   // 새로고침해도 같음
        assertThat(jdbc.queryForObject("SELECT status || '|' || progress || '|' || updated_at FROM agent_goals WHERE player_id=?", String.class, ida))
                .as("조회는 목표 원장을 바꾸지 않음").isEqualTo(before);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM agent_events WHERE player_id=?", Long.class, ida)).as("목표 이벤트도 안 남김").isEqualTo(events);
        Map<String, Object> cur = (Map<String, Object>) get(ida, "", admin()).body().get("current");
        assertThat(cur).containsEntry("shortfall", null);
        assertThat((Map<String, Object>) cur.get("goal")).containsEntry("status", "ACTIVE");

        // DONE + 1채
        String b = agent("타임목표이");
        UUID idb = player(b);
        goal(idb, "DONE");
        own(idb, "HOME", "HANOK");
        assertThat(goalFact(idb)).containsEntry("code", "DONE_AND_OWNED");

        // ACTIVE + 0채
        String c = agent("타임목표삼");
        UUID idc = player(c);
        goal(idc, "ACTIVE");
        assertThat(goalFact(idc)).containsEntry("code", "IN_PROGRESS").containsEntry("residentialHomes", 0);

        // 텃밭 · 차고만 → 집 아님
        String d = agent("타임목표사");
        UUID idd = player(d);
        goal(idd, "ACTIVE");
        own(idd, "FARM", "FARM");
        own(idd, "SMALL_GARAGE", "GARAGE");
        assertThat(goalFact(idd)).containsEntry("code", "IN_PROGRESS").containsEntry("residentialHomes", 0);

        // 과거 DONE + 지금 0채 → 과거 완료는 그대로, 지금 소유 없음을 따로
        String e = agent("타임목표오");
        UUID ide = player(e);
        goal(ide, "DONE");
        assertThat(goalFact(ide)).containsEntry("storedStatus", "DONE").containsEntry("code", "DONE_BUT_NOT_OWNED_NOW");
        assertThat(jdbc.queryForObject("SELECT status FROM agent_goals WHERE player_id=?", String.class, ide)).isEqualTo("DONE");

        // 과거 판단 카드에는 지금 소유 정보를 채우지 않음 (판단 당시 칸은 기록된 값만)
        decision(ida, "AI", Instant.parse("2026-11-11T08:00:00Z"), null);
        Map<String, Object> card = items(get(ida, "", admin())).get(0);
        assertThat((Map<String, Object>) card.get("atDecision")).doesNotContainKey("residentialHomes").containsEntry("home", null);
    }

    @Test
    @DisplayName("정렬 · 쪽 · 건수 제한 (같은 시각이면 id 순) · 정책 · 재계획 필터 · 재계획 연결(replacedBy)")
    @SuppressWarnings("unchecked")
    void 정렬과_재계획() {
        String a = agent("타임정렬");
        UUID id = player(a);
        Instant t = Instant.parse("2026-11-11T08:00:00Z");
        long d1 = decision(id, "AI", t, null);
        long d2 = decision(id, "AI", t, "\"replan\":{\"fromDecisionId\":" + d1 + ",\"cause\":\"PRICE_CHANGED\",\"changes\":[{\"propertyId\":\"p-a\",\"field\":\"price\",\"from\":2000,\"to\":2600}],"
                + "\"before\":{\"shortfall\":500,\"targetPrice\":2000},\"after\":{\"shortfall\":1100,\"targetPrice\":2600}}");
        long d3 = decision(id, "RULE", t.plusSeconds(5), null);
        Map<String, String> admin = admin();
        assertThat(items(get(id, "?order=desc", admin))).extracting(m -> ((Number) m.get("decisionId")).longValue()).containsExactly(d3, d2, d1);
        Res p1 = get(id, "?size=2&page=1", admin);
        assertThat(items(p1)).extracting(m -> ((Number) m.get("decisionId")).longValue()).containsExactly(d3);
        assertThat(get(id, "?size=999", admin).body()).containsEntry("size", 50);
        assertThat(items(get(id, "?policy=RULE", admin))).hasSize(1);
        List<Map<String, Object>> rp = items(get(id, "?outcome=replan", admin));
        assertThat(rp).hasSize(1);
        Map<String, Object> replan = (Map<String, Object>) rp.get(0).get("replan");
        assertThat(replan).containsEntry("cause", "PRICE_CHANGED");
        assertThat(((Map<String, Object>) replan.get("after"))).containsEntry("shortfall", 1100);
        Map<String, Object> first = items(get(id, "", admin)).get(0);
        assertThat(((Number) first.get("replacedBy")).longValue()).isEqualTo(d2);
        assertThat(items(get(id, "?from=2026-11-11T08:00:01Z", admin))).hasSize(1);
    }

    @Test
    @DisplayName("결과 사실(facts)은 AI 시민 판단에만 정해진 칸으로 저장 · 추론 키는 400 · 구매는 멱등 키 ai-home-{판단} 업무와 원장으로 확인")
    @SuppressWarnings("unchecked")
    void 결과_사실과_구매() {
        String a = agent("타임구매");
        UUID id = player(a);
        long d = decision(id, "AI", Instant.now().minusSeconds(30), "\"ai\":{\"action\":\"BUY_PROPERTY\",\"arguments\":{\"propertyId\":\"x\"},\"valid\":true},"
                + "\"home\":{\"target\":{\"propertyId\":\"p-a\",\"name\":\"정원 주택\",\"price\":2000,\"status\":\"AVAILABLE\"},\"alternatives\":[],\"buyCandidateIds\":[\"p-a\"]}");
        Map<String, Object> facts = new HashMap<>();
        facts.put("check", Map.of("verdict", "READY", "price", 2000, "priceRevision", 62, "secretPrompt", "x"));
        facts.put("coinsBefore", 2100);
        facts.put("coinsAfter", 2100);
        facts.put("coinCauses", Map.of("FISH_SALE", 149, "bad key", 5));
        facts.put("homesBefore", 0);
        facts.put("homesAfter", 0);
        facts.put("apiCode", "PRICE_CHANGED");
        facts.put("unknown", "버림");
        Res ok = api().send("POST", "/api/v1/agent/decisions/" + d + "/result", Map.of("result", "AI 집 구매 실패(PRICE_CHANGED)", "outcome", "failure",
                "failureCode", "CONFLICT", "facts", facts), a);
        assertThat(ok.status()).isEqualTo(200);
        String stored = jdbc.queryForObject("SELECT evidence->'shadow'->'outcome' FROM agent_decisions WHERE id=?", String.class, d);
        assertThat(stored).contains("\"apiCode\": \"PRICE_CHANGED\"", "\"FISH_SALE\": 149", "\"price\": 2000").doesNotContain("secretPrompt", "unknown", "bad key");
        Res bad = api().send("POST", "/api/v1/agent/decisions/" + d + "/result", Map.of("result", "x", "facts", Map.of("reasoning", "숨은 생각")), a);
        assertThat(bad.status()).isEqualTo(400);
        // AI 시민이 아닌 판단에는 붙지 않음
        long plain = jdbc.queryForObject("INSERT INTO agent_decisions(player_id,candidates,picked,reason,decided_by) VALUES (?,'[]'::jsonb,'x','r','rule') RETURNING id",
                Long.class, id);
        api().send("POST", "/api/v1/agent/decisions/" + plain + "/result", Map.of("result", "끝", "facts", Map.of("coinsAfter", 1)), a);
        assertThat(jdbc.queryForObject("SELECT evidence::text FROM agent_decisions WHERE id=?", String.class, plain)).doesNotContain("outcome");

        // 구매: 업무 기록 없음 = 서버에 결제가 남지 않음
        Map<String, Object> card = items(get(id, "", admin())).get(0);
        assertThat((Map<String, Object>) card.get("purchase")).containsEntry("recorded", false);
        assertThat(((Map<String, Object>) ((Map<String, Object>) card.get("atDecision")).get("home"))).containsKey("target");
        assertThat((Map<String, Object>) ((Map<String, Object>) card.get("result")).get("facts")).containsEntry("apiCode", "PRICE_CHANGED");
        assertThat((Map<String, Object>) card.get("result")).containsEntry("outcome", null);   // 설명 표가 없는 직접 넣은 판단 → 결과 분류 없음

        // 실제 구매 API 로 같은 키 결제 → 업무 · 원장 연결
        UUID parcel = UUID.randomUUID();
        String code = "T7-" + parcel.toString().substring(0, 8).toUpperCase();
        jdbc.update("""
                INSERT INTO property_parcels(id,parcel_code,name,district,property_type,base_price,sale_status,property_class,development_stage,exterior_style)
                VALUES (?,?,?,'시험','STUDIO',800,'AVAILABLE','HOME','BUILT','HANOK')
                """, parcel, code, code);
        jdbc.update("UPDATE players SET coin_balance = 5000 WHERE id=?", id);
        Res buy = api().sendWithHeaders("POST", "/api/v1/property-parcels/" + parcel + "/purchase?expectedPrice=800", null,
                Map.of("Cookie", a, "Idempotency-Key", "ai-home-" + d));
        assertThat(buy.status()).isEqualTo(201);
        Map<String, Object> after = items(get(id, "", admin())).get(0);
        assertThat((Map<String, Object>) after.get("purchase")).containsEntry("recorded", true).containsEntry("status", "COMMITTED")
                .containsEntry("ledgerAmount", -800);
        Map<String, Object> cur = (Map<String, Object>) get(id, "", admin()).body().get("current");
        assertThat(cur).containsEntry("residentialHomes", 1).containsEntry("shortfall", null);
        assertThat((Map<String, Object>) cur.get("target")).as("마지막 판단의 목표 집 id (p-a) 는 매물이 아님 → null").isNull();
    }
}
