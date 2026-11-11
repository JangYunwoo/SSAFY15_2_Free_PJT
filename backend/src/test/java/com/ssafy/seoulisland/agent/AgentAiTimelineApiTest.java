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
        String shadow = "{\"v\":\"ai-citizen-shadow-v1\",\"correlationId\":\"" + UUID.randomUUID() + "\",\"executedPolicy\":\"" + policy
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
        UUID key = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO agent_action_runs(player_id,action_key,activity,source,status,decision_id,selected_at,started_at,finished_at)
                VALUES (?,?,?,'ai',?,?,?,?,?)
                """, player, key, activity, status, decisionId, Timestamp.from(start), Timestamp.from(start), end == null ? null : Timestamp.from(end));
        return key;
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
