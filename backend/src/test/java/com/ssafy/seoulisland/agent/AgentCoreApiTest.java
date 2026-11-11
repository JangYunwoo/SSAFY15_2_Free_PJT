package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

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
 * 핵심 두뇌 공통 계약 API (docs/agents/core-contract.md): lease · fencing, 증거 분리, 실패 분류 · 복구, 판단 기록 v2,
 * 세계 상태 v2 · 실행 직전 재검사, 관리자 관측 API, 목표 변경 이력.
 * 컨텍스트는 {@link AgentEvaluationApiTest} 와 같은 설정이라 재사용된다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "app.agents.login-ids=agenttesta,agenttestb")
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AgentCoreApiTest {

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
        String loginId = "co" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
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

    private static Map<String, Object> report(UUID key, String activity, String status, String failure) {
        Map<String, Object> m = new HashMap<>();
        m.put("actionKey", key.toString());
        m.put("activity", activity);
        m.put("source", "rule");
        m.put("status", status);
        if (failure != null) m.put("failureCode", failure);
        return m;
    }

    private static Map<String, Object> with(Map<String, Object> base, Object... kv) {
        Map<String, Object> m = new HashMap<>(base);
        for (int i = 0; i < kv.length; i += 2) m.put((String) kv[i], kv[i + 1]);
        return m;
    }

    @Test
    @DisplayName("lease: 같은 실행기는 갱신, 다른 실행기는 만료 뒤에만 인계(token+1), 오래된 token 의 기록 · 저장은 409")
    void lease와_fencing() {
        String a = agent("코어하나");
        UUID id = player(a);
        Res first = api().send("POST", "/api/v1/agent/lease", Map.of("holder", "runner-1"), a);
        assertThat(first.status()).isEqualTo(200);
        assertThat(first.body()).containsEntry("token", 1).containsEntry("takenOver", false);
        assertThat(api().send("POST", "/api/v1/agent/lease", Map.of("holder", "runner-1", "ttlSeconds", 60), a).body())
                .as("같은 실행기 갱신은 token 그대로").containsEntry("token", 1);
        Res held = api().send("POST", "/api/v1/agent/lease", Map.of("holder", "runner-2"), a);
        assertThat(held.status()).isEqualTo(409);
        assertThat(held.code()).isEqualTo("LEASE_HELD");

        jdbc.update("UPDATE agent_leases SET expires_at = now() - interval '1 minute' WHERE player_id=?", id);
        Res taken = api().send("POST", "/api/v1/agent/lease", Map.of("holder", "runner-2"), a);
        assertThat(taken.body()).containsEntry("token", 2).containsEntry("takenOver", true);

        Res stale = api().send("POST", "/api/v1/agent/actions", with(report(UUID.randomUUID(), "fishing", "SELECTED", null), "fencingToken", 1), a);
        assertThat(stale.status()).isEqualTo(409);
        assertThat(stale.code()).isEqualTo("STALE_LEASE");
        assertThat(api().send("POST", "/api/v1/agent/actions", with(report(UUID.randomUUID(), "fishing", "SELECTED", null), "fencingToken", 2), a)
                .status()).isEqualTo(200);
        assertThat(api().send("POST", "/api/v1/agent/actions", report(UUID.randomUUID(), "fishing", "SELECTED", null), a).status())
                .as("token 없는 옛 실행기 보고는 받는다").isEqualTo(200);

        Res oldSave = api().send("PUT", "/api/v1/agent/runtime-state", Map.of("version", 5, "state", Map.of("a", 1), "fencingToken", 1), a);
        assertThat(oldSave.status()).isEqualTo(409);
        assertThat(api().send("PUT", "/api/v1/agent/runtime-state", Map.of("version", 5, "state", Map.of("a", 1), "fencingToken", 2), a).body())
                .containsEntry("saved", true);

        assertThat(api().send("POST", "/api/v1/agent/lease/release", Map.of("holder", "runner-1", "token", 1), a).body())
                .as("늦게 온 옛 실행기의 놓기는 새 주인 lease 를 지우지 않는다").containsEntry("released", false);
        assertThat(api().send("POST", "/api/v1/agent/lease/release", Map.of("holder", "runner-2", "token", 2), a).body())
                .containsEntry("released", true);
        assertThat(api().send("POST", "/api/v1/agent/lease", Map.of("holder", "bad holder!"), a).status()).isEqualTo(400);
        assertThat(api().send("POST", "/api/v1/agent/lease", Map.of("holder", "x"), api().newSession()).status()).isEqualTo(403);
    }

    @Test
    @DisplayName("성공 증거: SUCCEEDED 는 서버 원장 증거와 월드 증거가 모두 있어야 하고, DONE 만으로는 확인된 성공이 아니다")
    void 증거분리() {
        String a = agent("코어둘");
        Res noProof = api().send("POST", "/api/v1/agent/actions", report(UUID.randomUUID(), "shopping", "SUCCEEDED", null), a);
        assertThat(noProof.status()).isEqualTo(400);
        assertThat(noProof.code()).isEqualTo("EVIDENCE_REQUIRED");
        UUID only = UUID.randomUUID();
        api().send("POST", "/api/v1/agent/actions", with(report(only, "shopping", "SUCCEEDED", null), "serverProof", Map.of("orderId", "o1")), a);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM agent_action_runs WHERE action_key=?", Long.class, only)).isZero();

        UUID both = UUID.randomUUID();
        Res ok = api().send("POST", "/api/v1/agent/actions", with(report(both, "shopping", "SUCCEEDED", null),
                "serverProof", Map.of("orderId", "o1"), "worldProof", Map.of("equipped", "hat01")), a);
        assertThat(ok.body()).containsEntry("status", "DONE");
        assertThat(jdbc.queryForObject("SELECT evidence_level FROM agent_action_runs WHERE action_key=?", String.class, both)).isEqualTo("both");

        UUID world = UUID.randomUUID();
        api().send("POST", "/api/v1/agent/actions", report(world, "fishing", "STARTED", null), a);
        api().send("POST", "/api/v1/agent/actions", with(report(world, "fishing", "DONE", null), "worldProof", Map.of("fishInHand", 1)), a);
        assertThat(jdbc.queryForObject("SELECT evidence_level FROM agent_action_runs WHERE action_key=?", String.class, world)).isEqualTo("world");

        assertThat(api().send("POST", "/api/v1/agent/actions", with(report(UUID.randomUUID(), "fishing", "DONE", null),
                "worldProof", Map.of("reasoning", "속마음")), a).code()).isEqualTo("REASONING_NOT_STORED");
        assertThat(api().send("POST", "/api/v1/agent/actions", with(report(UUID.randomUUID(), "fishing", "DONE", null),
                "worldProof", Map.of("x", "가".repeat(1200))), a).status()).isEqualTo(400);
    }

    @Test
    @DisplayName("실패 분류 · 복구: 일시 오류 재시도 → 같은 원인 3번 재계획 → 5번 주의, 영구 오류는 포기, 재전송은 기존 실행 그대로")
    void 실패와_복구() {
        String a = agent("코어셋");
        UUID last = null;
        List<String> recoveries = new java.util.ArrayList<>();
        for (int i = 0; i < 5; i++) {
            last = UUID.randomUUID();
            Res r = api().send("POST", "/api/v1/agent/actions", report(last, "casino", "FAILED", i % 2 == 0 ? "TIMEOUT" : "NETWORK"), a);
            assertThat(r.body()).containsEntry("failureClass", "TRANSIENT_NETWORK").containsEntry("failureVersion", "failure-v1");
            recoveries.add((String) r.body().get("recovery"));
            if (i == 1) api().send("POST", "/api/v1/agent/actions", report(UUID.randomUUID(), "casino", "CANCELLED", "PREEMPTED"), a);
            assertThat(r.body()).containsEntry("streak", i + 1).containsEntry("attention", i >= 4);
        }
        assertThat(recoveries).containsExactly("RETRY", "RETRY", "REPLAN", "REPLAN", "REPLAN");
        Res replay = api().send("POST", "/api/v1/agent/actions", report(last, "casino", "FAILED", "TIMEOUT"), a);
        assertThat(replay.body()).containsEntry("changed", false).containsEntry("status", "FAILED");
        assertThat(jdbc.queryForObject("SELECT replays FROM agent_action_runs WHERE action_key=?", Integer.class, last)).isEqualTo(1);

        UUID recovered = UUID.randomUUID();
        api().send("POST", "/api/v1/agent/actions", with(report(recovered, "fishing", "SELECTED", null), "recoveredFrom", last.toString()), a);
        assertThat(jdbc.queryForObject("SELECT recovered_from FROM agent_action_runs WHERE action_key=?", UUID.class, recovered)).isEqualTo(last);
        assertThat(jdbc.queryForObject("SELECT status FROM agent_action_runs WHERE action_key=?", String.class, last))
                .as("복구가 기존 실패를 성공으로 덮지 않는다").isEqualTo("FAILED");
        UUID unlinked = UUID.randomUUID();
        api().send("POST", "/api/v1/agent/actions", with(report(unlinked, "fishing", "SELECTED", null), "recoveredFrom", UUID.randomUUID().toString()), a);
        assertThat(jdbc.queryForObject("SELECT recovered_from FROM agent_action_runs WHERE action_key=?", UUID.class, unlinked)).isNull();

        Res permanent = api().send("POST", "/api/v1/agent/actions", report(UUID.randomUUID(), "shopping", "FAILED", "ALREADY_OWNED"), a);
        assertThat(permanent.body()).containsEntry("failureClass", "PERMANENT_INVALID").containsEntry("recovery", "ABANDON");
        Res unknown = api().send("POST", "/api/v1/agent/actions", report(UUID.randomUUID(), "minigame", "FAILED", "BRAND_NEW_CODE"), a);
        assertThat(unknown.body()).containsEntry("failureClass", "UNCLASSIFIED");
    }

    @SuppressWarnings("unchecked")
    @Test
    @DisplayName("판단 기록 v2: 후보 점수 · 거절 · 확인한 조건 · 이유 코드 · 예상 비용을 남기고 행동과 잇는다, 원문 개인정보는 가린다")
    void 판단기록() {
        String a = agent("코어넷");
        String b = agent("코어닷");
        Map<String, Object> body = new HashMap<>();
        body.put("candidates", List.of(Map.of("id", "fishing", "about", "낚시"), Map.of("id", "casino", "about", "카지노")));
        body.put("rulePick", "fishing");
        body.put("ruleWhy", "친구 a.b@test.com 과 19:00 낚시 약속");
        body.put("scores", List.of(Map.of("action", "fishing", "score", 0.9, "allowed", true),
                Map.of("action", "casino", "score", 0.7, "allowed", false, "rejectionCode", "INSUFFICIENT_FUNDS")));
        body.put("reasonCode", "PROMISE_DUE");
        body.put("constraintsChecked", List.of("COINS_CHECKED", "PROMISE_TIME"));
        body.put("expectedCost", 0);
        body.put("expectedDurationSec", 600);
        body.put("worldStateVersion", 3);
        body.put("goalKey", "short.fish");
        when(brain.available()).thenReturn(true);
        when(brain.think(anyString(), anyString())).thenReturn(Optional.of("{\"pick\": \"casino\", \"why\": \"한 판\"}"));
        Res d = api().send("POST", "/api/v1/agent/decide", body, a);
        assertThat(d.status()).isEqualTo(200);
        assertThat(d.body()).as("제약에 걸린 후보는 AI 가 골라도 받지 않는다").containsEntry("pick", "fishing").containsEntry("policySource", "rule")
                .containsEntry("reasonCode", "PROMISE_DUE");
        assertThat((String) d.body().get("reasonSummary")).contains("[가림]").doesNotContain("@test.com");
        long decisionId = ((Number) d.body().get("id")).longValue();
        Map<String, Object> row = jdbc.queryForMap("""
                SELECT reason, reason_summary, reason_code, policy_source, scored::text AS scored, constraints_checked::text AS cc, expected_cost,
                       expected_duration_s, world_state_version, goal_key, difficulty FROM agent_decisions WHERE id=?
                """, decisionId);
        assertThat((String) row.get("reason")).doesNotContain("@test.com");
        assertThat((String) row.get("scored")).contains("INSUFFICIENT_FUNDS");
        assertThat((String) row.get("cc")).contains("PROMISE_TIME");
        assertThat(row).containsEntry("expected_duration_s", 600).containsEntry("world_state_version", 3L)
                .containsEntry("goal_key", "short.fish").containsEntry("difficulty", "NORMAL");

        UUID key = UUID.randomUUID();
        assertThat(api().send("POST", "/api/v1/agent/actions", with(report(key, "fishing", "SELECTED", null), "decisionId", decisionId,
                "worldStateVersion", 3), a).status()).isEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT action_key FROM agent_decisions WHERE id=?", UUID.class, decisionId)).isEqualTo(key);
        assertThat(jdbc.queryForObject("SELECT decision_id FROM agent_action_runs WHERE action_key=?", Long.class, key)).isEqualTo(decisionId);
        Res foreign = api().send("POST", "/api/v1/agent/actions", with(report(UUID.randomUUID(), "fishing", "SELECTED", null), "decisionId", decisionId), b);
        assertThat(foreign.code()).as("다른 에이전트의 판단에 행동을 붙이지 못한다").isEqualTo("INVALID_DECISION");

        Map<String, Object> blocked = new HashMap<>(body);
        blocked.put("rulePick", "casino");
        assertThat(api().send("POST", "/api/v1/agent/decide", blocked, a).status()).isEqualTo(400);
    }

    @Test
    @DisplayName("관리자 지시 판단은 AI 를 부르지 않고 정책 출처 admin 으로 남는다")
    void 관리자정책() {
        String a = agent("코어여섯");
        when(brain.available()).thenReturn(true);
        Res d = api().send("POST", "/api/v1/agent/decide", Map.of("candidates", List.of(Map.of("id", "fishing", "about", "낚시")),
                "rulePick", "fishing", "ruleWhy", "관리자 지시", "policy", "admin"), a);
        assertThat(d.body()).containsEntry("policySource", "admin").containsEntry("reasonCode", "ADMIN_DIRECTED").containsEntry("by", "rule");
        verify(brain, never()).think(anyString(), anyString());
    }

    @Test
    @DisplayName("세계 상태 v2: residentialHomes 는 사는 집(HOME · APARTMENT · OFFICETEL)만 센다 — 텃밭은 homes 에만 (AI 시민 3B 관찰)")
    void 세계상태_사는집() {
        String a = agent("코어사는집");
        UUID id = player(a);
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        UUID farm = parcel("T3B-F-" + tag, "FARM", "FARM");
        UUID house = parcel("T3B-H-" + tag, "HOME", "HANOK");
        own(id, farm);
        Res s = api().send("GET", "/api/v1/agent/world-snapshot", null, a);
        assertThat(s.status()).isEqualTo(200);
        assertThat(((Number) s.child("economy").get("homes")).longValue()).as("부동산 전체").isEqualTo(1L);
        assertThat(((Number) s.child("economy").get("residentialHomes")).longValue()).as("텃밭은 사는 집이 아니다").isZero();
        own(id, house);
        Res after = api().send("GET", "/api/v1/agent/world-snapshot", null, a);
        assertThat(((Number) after.child("economy").get("homes")).longValue()).isEqualTo(2L);
        assertThat(((Number) after.child("economy").get("residentialHomes")).longValue()).isEqualTo(1L);
    }

    private UUID parcel(String code, String propertyClass, String exterior) {
        UUID p = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO property_parcels(id,parcel_code,name,district,property_type,base_price,sale_status,property_class,development_stage,exterior_style)
                VALUES (?,?,?,'시험','STUDIO',500,'DISABLED',?,'BUILT',?)
                """, p, code, code, propertyClass, exterior);
        return p;
    }

    private void own(UUID playerId, UUID parcelId) {
        UUID asset = UUID.randomUUID();
        jdbc.update("INSERT INTO owned_assets(id,asset_type,owner_player_id,lifecycle_status) VALUES (?,'PROPERTY',?,'ACTIVE')", asset, playerId);
        jdbc.update("INSERT INTO property_instances(owned_asset_id,parcel_id,property_type,purchase_price) VALUES (?,?,'STUDIO',500)", asset, parcelId);
    }

    @SuppressWarnings("unchecked")
    @Test
    @DisplayName("세계 상태 v2: 칸마다 출처, 원장이 바뀌면 버전이 오르고 옛 버전으로 고른 위험한 실행은 서버가 직전에 막는다")
    void 세계상태와_재검사() {
        String a = agent("코어다섯");
        UUID id = player(a);
        jdbc.update("UPDATE players SET coin_balance=100 WHERE id=?", id);
        Res s = api().send("GET", "/api/v1/agent/world-snapshot", null, a);
        assertThat(s.status()).isEqualTo(200);
        assertThat(s.body()).containsEntry("schema", "world-state-v2").containsKeys("identity", "presence", "economy", "appearance", "social",
                "content", "goals", "runtime", "sourceVersions", "version", "observedAt");
        assertThat(s.child("economy")).containsEntry("trust", "fact").containsEntry("coins", 100);
        assertThat(s.child("presence")).containsEntry("trust", "observation").containsEntry("online", false);
        assertThat(s.child("runtime")).containsKey("aiAvailability");
        long ledger = ((Number) s.child("sourceVersions").get("ledger")).longValue();
        long version = ((Number) s.body().get("version")).longValue();
        assertThat(ledger).isPositive();

        Map<String, Object> ready = api().send("POST", "/api/v1/agent/actions/precheck",
                Map.of("activity", "shopping", "ledgerVersion", ledger, "cost", 50), a).body();
        assertThat(ready).containsEntry("verdict", "READY");

        jdbc.update("UPDATE players SET coin_balance=5100 WHERE id=?", id);
        Map<String, Object> stale = api().send("POST", "/api/v1/agent/actions/precheck",
                Map.of("activity", "shopping", "ledgerVersion", ledger, "cost", 50), a).body();
        assertThat(stale).containsEntry("verdict", "BLOCKED").containsEntry("code", "STALE_WORLD_STATE");
        long fresh = ((Number) stale.get("ledgerVersion")).longValue();
        assertThat(fresh).isGreaterThan(ledger);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM agent_events WHERE player_id=? AND type='coins.changed' AND trust='fact'", Long.class, id))
                .as("재검사가 원장 변화를 사실 이벤트로 남긴다 (다음 세계 상태 읽기에서 잃지 않음)").isEqualTo(1L);
        assertThat(api().send("POST", "/api/v1/agent/actions/precheck", Map.of("activity", "shopping", "ledgerVersion", fresh, "cost", 999_999), a)
                .body()).containsEntry("verdict", "BLOCKED").containsEntry("code", "INSUFFICIENT_FUNDS");

        UUID owned = UUID.randomUUID();
        api().send("POST", "/api/v1/agent/actions", with(report(owned, "shopping", "DONE", null), "dedupeKey", "buy_style:hat01"), a);
        assertThat(api().send("POST", "/api/v1/agent/actions/precheck", Map.of("activity", "shopping", "dedupeKey", "buy_style:hat01"), a).body())
                .as("이미 산 것은 다시 사지 않는다").containsEntry("verdict", "INVALID").containsEntry("code", "ALREADY_DONE");
        jdbc.update("INSERT INTO agent_leases(player_id,holder,token,expires_at) VALUES (?,?,?, now() + interval '5 minutes')", id, "other", 5L);
        assertThat(api().send("POST", "/api/v1/agent/actions/precheck", Map.of("activity", "shopping", "fencingToken", 4), a).body())
                .containsEntry("verdict", "INVALID").containsEntry("code", "STALE_LEASE");
        assertThat(api().send("POST", "/api/v1/agent/actions/precheck", Map.of("activity", "Bad Activity"), a).status()).isEqualTo(400);

        Res after = api().send("GET", "/api/v1/agent/world-snapshot", null, a);
        long v2 = ((Number) after.body().get("version")).longValue();
        assertThat(v2).as("원장이 바뀌면 세계 상태 버전이 오른다").isGreaterThan(version);
        api().send("PUT", "/api/v1/agent/runtime-state", Map.of("version", System.currentTimeMillis(), "state", Map.of("locale", "ko")), a);
        long v3 = ((Number) api().send("GET", "/api/v1/agent/world-snapshot", null, a).body().get("version")).longValue();
        assertThat(v3).as("실행기 상태가 저장되면 버전이 오른다").isEqualTo(v2 + 1);
        assertThat(api().send("GET", "/api/v1/agent/world-snapshot", null, api().newSession()).status()).isEqualTo(403);

        Map<String, String> admin = admin();
        Res adminView = api().sendWithHeaders("GET", "/api/v1/admin/agents/" + id + "/world-snapshot", null, admin);
        assertThat(adminView.status()).isEqualTo(200);
        assertThat(((Number) adminView.body().get("version")).longValue()).isEqualTo(v3);
    }

    @SuppressWarnings("unchecked")
    @Test
    @DisplayName("관리자 관측 API: 목록 페이지 · 검색 · 필터 · 정렬, 상세(현재 → 이유 → 다음), 행동 · 판단 기록, 주의 목록, AI 모드")
    void 관리자관측() {
        String nick = "관측" + UUID.randomUUID().toString().substring(0, 4);
        String a = agent(nick);
        UUID id = player(a);
        for (int i = 0; i < 5; i++) api().send("POST", "/api/v1/agent/actions", report(UUID.randomUUID(), "casino", "FAILED", "TABLE_FULL"), a);
        Res d = api().send("POST", "/api/v1/agent/decide", Map.of("candidates", List.of(Map.of("id", "fishing", "about", "낚시")),
                "rulePick", "fishing", "ruleWhy", "돈을 벌어야 함", "reasonCode", "EARN_INCOME"), a);
        long decisionId = ((Number) d.body().get("id")).longValue();
        UUID running = UUID.randomUUID();
        api().send("POST", "/api/v1/agent/actions", with(report(running, "fishing", "RUNNING", null), "decisionId", decisionId), a);
        api().send("POST", "/api/v1/agent/heartbeat", Map.of("activity", "fishing", "state", "fishing", "progress", 1), a);
        api().send("PUT", "/api/v1/agent/runtime-state", Map.of("version", System.currentTimeMillis(),
                "state", Map.of("agenda", List.of(Map.of("kind", "sell", "priority", 5)))), a);

        Map<String, String> admin = admin();
        Res list = api().sendWithHeaders("GET", "/api/v1/admin/agents/observability?q=" + nick + "&size=5", null, admin);
        assertThat(list.status()).isEqualTo(200);
        assertThat(list.body()).containsEntry("total", 1).containsEntry("page", 0).containsEntry("size", 5);
        Map<String, Object> item = (Map<String, Object>) list.list("items").get(0);
        assertThat(item).containsEntry("nickname", nick).containsEntry("online", true);
        assertThat((Map<String, Object>) item.get("currentAction")).containsEntry("activity", "fishing").containsEntry("status", "RUNNING");
        assertThat((Map<String, Object>) item.get("problems")).containsEntry("attention", true).containsEntry("failed", 5);

        Res attentionList = api().sendWithHeaders("GET", "/api/v1/admin/agents/observability?filter=attention&sort=problems&size=100", null, admin);
        assertThat(attentionList.list("items")).anySatisfy(x -> assertThat((Map<String, Object>) x).containsEntry("nickname", nick));
        Res page = api().sendWithHeaders("GET", "/api/v1/admin/agents/observability?size=1&page=0&sort=updated", null, admin);
        assertThat(page.list("items")).hasSize(1);
        assertThat(api().sendWithHeaders("GET", "/api/v1/admin/agents/observability?filter=nope", null, admin).status()).isEqualTo(400);

        Res detail = api().sendWithHeaders("GET", "/api/v1/admin/agents/" + id + "/observability", null, admin);
        assertThat(detail.status()).isEqualTo(200);
        assertThat(detail.child("why")).containsEntry("reasonCode", "EARN_INCOME").containsEntry("decisionId", (int) decisionId);
        assertThat(detail.child("next")).containsEntry("source", "agenda").containsEntry("activity", "sell");
        assertThat((String) detail.body().get("story")).isEqualTo("fishing(RUNNING) → 돈을 벌어야 함 → sell");
        assertThat(detail.list("recentFailures")).hasSize(5);

        Res actions = api().sendWithHeaders("GET", "/api/v1/admin/agents/" + id + "/actions?status=FAILED&size=2", null, admin);
        assertThat(actions.body()).containsEntry("total", 5);
        assertThat(actions.list("items")).hasSize(2).allSatisfy(x -> assertThat((Map<String, Object>) x)
                .containsEntry("failureClass", "VENUE_FULL").containsEntry("outcome", "FAILED").containsKey("lifecycle").containsKey("evidence"));
        assertThat(api().sendWithHeaders("GET", "/api/v1/admin/agents/" + id + "/actions?status=WON", null, admin).status()).isEqualTo(400);
        Res decisions = api().sendWithHeaders("GET", "/api/v1/admin/agents/" + id + "/decisions", null, admin);
        assertThat(decisions.body()).containsEntry("total", 1);
        assertThat((Map<String, Object>) decisions.list("items").get(0)).containsEntry("resultingActionKey", running.toString());

        Res attention = api().sendWithHeaders("GET", "/api/v1/admin/agents/attention", null, admin);
        assertThat(attention.list("items")).anySatisfy(x -> assertThat((Map<String, Object>) x).containsEntry("nickname", nick));
        Res ai = api().sendWithHeaders("GET", "/api/v1/admin/agents/ai-status", null, admin);
        assertThat(ai.body()).containsEntry("relayOnline", false).containsEntry("mode", "RULE").containsEntry("reason", "relay_offline");
        assertThat(api().send("GET", "/api/v1/agent/ai-status", null, a).status()).isEqualTo(200);
        assertThat(api().send("GET", "/api/v1/agent/ai-status", null, api().newSession()).status()).isEqualTo(403);

        Res evaluation = api().sendWithHeaders("GET", "/api/v1/admin/agents/evaluation?hours=1", null, admin);
        assertThat(evaluation.body()).containsEntry("formulaVersion", "eval-v2").containsEntry("failureVersion", "failure-v1");

        String person = api().newSession();
        assertThat(api().send("GET", "/api/v1/admin/agents/observability", null, person).status()).isEqualTo(403);
        assertThat(api().sendWithHeaders("GET", "/api/v1/admin/agents/" + UUID.randomUUID() + "/observability", null, admin).status())
                .isEqualTo(404);
    }

    @Test
    @DisplayName("목표: 돈 부족으로 막히면 다음 단계는 수입 확보, 상태 변경은 이전 값과 이유를 사실 이벤트로 남긴다")
    void 목표변경이력() {
        String a = agent("코어목표");
        UUID id = player(a);
        Map<String, Object> tree = Map.of("goals", List.of(Map.of("key", "mid.car", "level", "mid", "kind", "buy_vehicle", "title", "차 사기",
                "doneWhen", Map.of("vehiclesAtLeast", 1), "priority", 70)));
        api().sendWithHeaders("PUT", "/api/v1/agent/goals", tree, Map.of("Cookie", a));
        @SuppressWarnings("unchecked")
        String goalId = (String) ((List<Map<String, Object>>) api().send("GET", "/api/v1/agent/goals", null, a).body().get("goals")).get(0).get("id");
        Res f = api().send("POST", "/api/v1/agent/goals/" + goalId + "/failures", Map.of("code", "INSUFFICIENT_COIN", "detail", "돈 부족"), a);
        assertThat(f.body()).containsEntry("status", "BLOCKED").containsEntry("nextStep", "EARN_INCOME")
                .containsEntry("failureClass", "INSUFFICIENT_FUNDS");
        assertThat(jdbc.queryForObject("""
                SELECT payload->>'reason' FROM agent_events WHERE player_id=? AND type='goal.changed' AND payload->>'to'='BLOCKED'
                """, String.class, id)).isEqualTo("INSUFFICIENT_COIN");
        api().send("POST", "/api/v1/agent/goals/" + goalId + "/unblock", null, a);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM agent_events WHERE player_id=? AND type='goal.changed' AND payload->>'reason'='UNBLOCKED'",
                Long.class, id)).isEqualTo(1L);
        Map<String, Object> renamed = Map.of("goals", List.of(Map.of("key", "mid.car", "level", "mid", "kind", "buy_vehicle", "title", "중고차 사기",
                "doneWhen", Map.of("vehiclesAtLeast", 1), "priority", 70)));
        api().sendWithHeaders("PUT", "/api/v1/agent/goals", renamed, Map.of("Cookie", a));
        assertThat(jdbc.queryForObject("""
                SELECT payload->>'from' FROM agent_events WHERE player_id=? AND type='goal.changed' AND payload->>'reason'='REPLANNED'
                """, String.class, id)).as("이전 목표를 보존").isEqualTo("차 사기");
        Res locked = api().send("POST", "/api/v1/agent/goals/" + goalId + "/failures", Map.of("code", "LICENSE_REQUIRED"), a);
        assertThat(locked.body()).containsEntry("status", "BLOCKED").containsEntry("nextStep", "UNLOCK_REQUIREMENT");
    }
}
