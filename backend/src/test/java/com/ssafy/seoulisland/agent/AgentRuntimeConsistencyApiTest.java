package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HashMap;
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
 * 신일 운영 구매 검증에서 발견한 문제 (docs/agents/ai-citizen-runtime-consistency.md).
 * B: 팔린 집(주인 있음 · sale_status 는 AVAILABLE 그대로)을 매물 목록 · precheck · 운영 구매 허가 · 구매 API 가 모두 "살 수 없음" 으로 본다.
 * C: 경험 조회 통계 (24시간 끝난 행동 수 · 돌려준 수 · 상한) · 판단 기록에 통계 칸 · 없는 기록은 null.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {"app.agents.ai-citizen.prod-run.enabled=true"})
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AgentRuntimeConsistencyApiTest {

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
        String loginId = "rc" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        jdbc.update("INSERT INTO agent_cards(login_id,nickname,card) VALUES (?,?,CAST(? AS jsonb))", loginId, nickname, "{}");
        api().send("POST", "/api/v1/auth/signup", Map.of("loginId", loginId, "password", "testpassword1", "nickname", nickname), null);
        return api().send("POST", "/api/v1/auth/login", Map.of("loginId", loginId, "password", "testpassword1"), null).cookie();
    }

    private UUID player(String session) {
        return UUID.fromString((String) api().send("GET", "/api/v1/me", null, session).child("player").get("id"));
    }

    private Res buy(String session, String parcel, Long expectedPrice) {
        String q = expectedPrice == null ? "" : "?expectedPrice=" + expectedPrice;
        return api().sendWithHeaders("POST", "/api/v1/property-parcels/" + parcel + "/purchase" + q, null,
                Map.of("Cookie", session, "Idempotency-Key", UUID.randomUUID().toString()));
    }

    /** 아직 아무도 안 가진 가장 싼 판매 중 주거 매물 두 개 */
    private List<Map<String, Object>> freeHomes() {
        return jdbc.queryForList("""
                SELECT pp.id::text AS id, pp.base_price AS price FROM property_parcels pp
                WHERE pp.sale_status='AVAILABLE' AND pp.property_class IN ('HOME','APARTMENT','OFFICETEL')
                  AND pp.parcel_code NOT LIKE 'HOMESITE-%'
                  AND NOT EXISTS (SELECT 1 FROM property_instances pi WHERE pi.parcel_id=pp.id AND pi.released_at IS NULL)
                ORDER BY pp.base_price, pp.id LIMIT 2
                """);
    }

    @AfterEach
    void off() {
        ReflectionTestUtils.setField(prodRun, "playerId", null);
        prodRun.configure("fishing", null, null, null);
    }

    @Test
    @DisplayName("상태 규칙: 주인이 있으면 sale_status 와 상관없이 SOLD(남) · MINE(나), 주인 없으면 AVAILABLE 만 판매 중")
    void parcelStatusRule() {
        UUID me = UUID.randomUUID(), other = UUID.randomUUID();
        assertThat(AgentParcelStatus.of("AVAILABLE", null, me)).isEqualTo("AVAILABLE");
        assertThat(AgentParcelStatus.of("AVAILABLE", other, me)).isEqualTo("SOLD");
        assertThat(AgentParcelStatus.of("AVAILABLE", me, me)).isEqualTo("MINE");
        assertThat(AgentParcelStatus.of("DISABLED", null, me)).isEqualTo("UNAVAILABLE");
        assertThat(AgentParcelStatus.of(null, null, me)).isEqualTo("UNAVAILABLE");
    }

    @Test
    @DisplayName("B: 후보를 본 뒤 다른 주민이 사면 — 목록 SOLD · precheck PROPERTY_SOLD(상태 SOLD, 저장 칸 AVAILABLE) · 운영 구매 허가 거절 · 구매 API PARCEL_SOLD")
    @SuppressWarnings("unchecked")
    void soldHomeIsNotACandidateAnywhere() {
        String shinil = agent("일관시민");
        UUID me = player(shinil);
        String buyer = api().newSession();
        List<Map<String, Object>> homes = freeHomes();
        String parcel = (String) homes.get(0).get("id");
        long price = ((Number) homes.get(0).get("price")).longValue();
        jdbc.update("UPDATE players SET coin_balance=? WHERE id IN (?,?)", price * 3, me, player(buyer));

        // 처음: 판매 중 · 주인 없음 → 구매 후보
        Map<String, Object> pre = new HashMap<>(Map.of("activity", "buy_home", "propertyId", parcel, "cost", (int) price));
        assertThat(api().send("POST", "/api/v1/agent/actions/precheck", pre, shinil).body()).containsEntry("verdict", "READY");

        // 다른 주민이 먼저 산다
        assertThat(buy(buyer, parcel, price).status()).isEqualTo(201);
        assertThat(jdbc.queryForObject("SELECT sale_status FROM property_parcels WHERE id=CAST(? AS uuid)", String.class, parcel))
                .as("저장된 판매 상태 칸은 그대로 (근거 없이 고치지 않는다)").isEqualTo("AVAILABLE");

        List<Map<String, Object>> items = (List<Map<String, Object>>) api().send("GET", "/api/v1/properties", null, shinil).body().get("items");
        assertThat(items).filteredOn(i -> parcel.equals(String.valueOf(i.get("parcelId")))).singleElement()
                .satisfies(i -> assertThat(i).containsEntry("status", "SOLD"));

        Map<String, Object> after = api().send("POST", "/api/v1/agent/actions/precheck", pre, shinil).body();
        assertThat(after).containsEntry("verdict", "BLOCKED").containsEntry("code", "PROPERTY_SOLD");
        assertThat((Map<String, Object>) after.get("property")).containsEntry("status", "SOLD").containsEntry("saleStatus", "AVAILABLE")
                .containsEntry("owner", "OTHER");

        // 운영 구매 단계 허가도 주인 있는 집은 거절 · 상태 API 도 SOLD
        ReflectionTestUtils.setField(prodRun, "enabled", true);
        ReflectionTestUtils.setField(prodRun, "playerId", me);
        ReflectionTestUtils.setField(prodRun, "runId", "rc-" + UUID.randomUUID().toString().substring(0, 12));
        ReflectionTestUtils.setField(prodRun, "expiresAt", Instant.now().plus(Duration.ofMinutes(20)));
        prodRun.configure("buy", null, parcel, price);
        Map<String, Object> st = api().send("GET", "/api/v1/agent/ai-citizen/prod-run", null, shinil).body();
        assertThat((Map<String, Object>) st.get("property")).containsEntry("status", "SOLD").containsEntry("owner", "OTHER");

        // 최종 구매 API 도 거절 (돈 · 소유 변화 없음)
        long coinsBefore = jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, me);
        Res late = buy(shinil, parcel, price);
        assertThat(late.status()).isEqualTo(409);
        assertThat(late.body()).containsEntry("code", "PARCEL_SOLD");
        assertThat(jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, me)).isEqualTo(coinsBefore);
    }

    @Test
    @DisplayName("B: 가격이 바뀌면 기존 expectedPrice 검증 그대로 (PRICE_CHANGED, 결제 없음) · 판매 중 아니면 precheck PROPERTY_UNAVAILABLE")
    void priceAndNotForSaleStillChecked() {
        String shinil = agent("가격시민");
        UUID me = player(shinil);
        String parcel = (String) freeHomes().get(1).get("id");
        long price = jdbc.queryForObject("SELECT base_price FROM property_parcels WHERE id=CAST(? AS uuid)", Long.class, parcel);
        jdbc.update("UPDATE players SET coin_balance=? WHERE id=?", price * 3, me);
        Res changed = buy(shinil, parcel, price + 1);
        assertThat(changed.status()).isEqualTo(409);
        assertThat(changed.body()).containsEntry("code", "PRICE_CHANGED");
        jdbc.update("UPDATE property_parcels SET sale_status='RESERVED' WHERE id=CAST(? AS uuid)", parcel);
        try {
            Map<String, Object> pre = new HashMap<>(Map.of("activity", "buy_home", "propertyId", parcel, "cost", (int) price));
            assertThat(api().send("POST", "/api/v1/agent/actions/precheck", pre, shinil).body()).containsEntry("code", "PROPERTY_UNAVAILABLE");
        } finally {
            jdbc.update("UPDATE property_parcels SET sale_status='AVAILABLE' WHERE id=CAST(? AS uuid)", parcel);
        }
    }

    @Test
    @DisplayName("C: 경험 조회 통계 — 24시간 끝난 행동 수(진행 중 · 24시간 밖 · 다른 시민 제외) · 돌려준 수 · 응답 상한 도달")
    @SuppressWarnings("unchecked")
    void experienceStats() {
        String a = agent("통계시민");
        String b = agent("남통계시민");
        UUID me = player(a), other = player(b);
        Instant now = Instant.now();
        for (int i = 0; i < 5; i++) run(me, "fishing", "DONE", now.minus(10L + i, ChronoUnit.MINUTES));
        run(me, "fishing", "RUNNING", now.minus(1, ChronoUnit.MINUTES));
        run(me, "fishing", "DONE", now.minus(25, ChronoUnit.HOURS));
        run(other, "fishing", "DONE", now.minus(5, ChronoUnit.MINUTES));
        Map<String, Object> body = api().send("GET", "/api/v1/agent/experiences?limit=3", null, a).body();
        Map<String, Object> stats = (Map<String, Object>) body.get("stats");
        assertThat(stats).containsEntry("windowHours", 24).containsEntry("finishedInWindow", 5).containsEntry("capped", false)
                .containsEntry("returned", 3).containsEntry("limit", 3).containsEntry("limitReached", true);
        Map<String, Object> all = (Map<String, Object>) api().send("GET", "/api/v1/agent/experiences", null, a).body().get("stats");
        assertThat(all).containsEntry("returned", 5).containsEntry("limitReached", false);
        Map<String, Object> empty = (Map<String, Object>) api().send("GET", "/api/v1/agent/experiences", null, agent("빈통계시민")).body().get("stats");
        assertThat(empty).containsEntry("finishedInWindow", 0).containsEntry("returned", 0);
    }

    private void run(UUID player, String activity, String status, Instant end) {
        boolean done = !"RUNNING".equals(status);
        jdbc.update("""
                INSERT INTO agent_action_runs(player_id,action_key,activity,source,status,selected_at,started_at,finished_at,updated_at)
                VALUES (?,?,?,?,?,?,?,?,?)
                """, player, UUID.randomUUID(), activity, "rule", status, Timestamp.from(end.minusSeconds(120)), Timestamp.from(end.minusSeconds(60)),
                done ? Timestamp.from(end) : null, Timestamp.from(end));
    }

    @Test
    @DisplayName("C: 판단 기록 experience 통계 칸 — 있으면 그대로, 없는 예전 기록은 null (0 아님)")
    @SuppressWarnings("unchecked")
    void recordStatsOrAbsent() {
        Map<String, Object> base = new HashMap<>();
        base.put("v", AgentShadowRecord.VERSION);
        base.put("correlationId", UUID.randomUUID().toString());
        base.put("executedPolicy", "RULE");
        base.put("aiExecuted", false);
        base.put("rule", Map.of("pick", "fishing", "action", "WORK", "arguments", Map.of("activity", "fishing"), "source", "rule"));
        base.put("ai", Map.of("valid", false, "code", "NO_VALID_ACTION"));
        Map<String, Object> withStats = new HashMap<>(base);
        withStats.put("experience", Map.ofEntries(Map.entry("v", "ai-citizen-experience-v1"), Map.entry("source", "SERVER"), Map.entry("provided", 3),
                Map.entry("chars", 410), Map.entry("windowHours", 24), Map.entry("serverFinished", 182), Map.entry("serverReturned", 37),
                Map.entry("fetched", 37), Map.entry("relevant", 6), Map.entry("capped", false), Map.entry("limitReached", false)));
        Map<String, Object> e = (Map<String, Object>) AgentShadowRecord.sanitize(withStats).get("experience");
        assertThat(e).containsEntry("windowHours", 24L).containsEntry("serverFinished", 182L).containsEntry("serverReturned", 37L)
                .containsEntry("fetched", 37L).containsEntry("relevant", 6L).containsEntry("provided", 3L).containsEntry("chars", 410L)
                .containsEntry("capped", false).containsEntry("limitReached", false);
        Map<String, Object> old = new HashMap<>(base);
        old.put("experience", Map.of("v", "ai-citizen-experience-v1", "source", "SERVER", "provided", 2));
        Map<String, Object> o = (Map<String, Object>) AgentShadowRecord.sanitize(old).get("experience");
        assertThat(o).containsEntry("provided", 2L);
        assertThat(o.get("serverFinished")).isNull();
        assertThat(o.get("fetched")).isNull();
        assertThat(o.get("capped")).isNull();
    }

    @Test
    @DisplayName("A(시연 마무리): long.home(homesAtLeast 1) 을 올리면 구매 전 ACTIVE · 실제 주거 매물 구매 뒤 GET 목표 한 번으로 DONE 저장 (실행기 재시작 없이)")
    @SuppressWarnings("unchecked")
    void homeGoalCompletesAfterPurchase() {
        String s = agent("목표시민");
        UUID me = player(s);
        Map<String, Object> goal = new HashMap<>();
        goal.put("key", "long.home");
        goal.put("level", "long");
        goal.put("kind", "own_home");
        goal.put("title", "내 집 마련");
        goal.put("params", Map.of());
        goal.put("doneWhen", Map.of("homesAtLeast", 1));
        goal.put("abandonWhen", Map.of());
        assertThat(api().send("PUT", "/api/v1/agent/goals", Map.of("goals", List.of(goal)), s).status()).isEqualTo(200);
        java.util.function.Supplier<Map<String, Object>> home = () -> ((List<Map<String, Object>>) api().send("GET", "/api/v1/agent/goals", null, s).body().get("goals"))
                .stream().filter(g -> "long.home".equals(g.get("key"))).findFirst().orElseThrow();
        assertThat(home.get()).containsEntry("status", "ACTIVE");
        String parcel = (String) freeHomes().get(0).get("id");
        long price = jdbc.queryForObject("SELECT base_price FROM property_parcels WHERE id=CAST(? AS uuid)", Long.class, parcel);
        jdbc.update("UPDATE players SET coin_balance=? WHERE id=?", price + 10, me);
        assertThat(jdbc.queryForObject("SELECT status FROM agent_goals WHERE player_id=? AND goal_key='long.home'", String.class, me)).isEqualTo("ACTIVE");
        assertThat(buy(s, parcel, price).status()).isEqualTo(201);
        assertThat(jdbc.queryForObject("SELECT status FROM agent_goals WHERE player_id=? AND goal_key='long.home'", String.class, me))
                .as("구매만으로는 저장된 목표가 아직 그대로 (판정 전)").isEqualTo("ACTIVE");
        assertThat(home.get()).containsEntry("status", "DONE");
        assertThat(jdbc.queryForObject("SELECT status FROM agent_goals WHERE player_id=? AND goal_key='long.home'", String.class, me)).isEqualTo("DONE");
    }
}
