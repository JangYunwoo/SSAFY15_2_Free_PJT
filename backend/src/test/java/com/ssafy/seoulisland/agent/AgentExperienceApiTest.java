package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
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
 * AI 시민 경험 읽기 GET /api/v1/agent/experiences (docs/agents/ai-citizen-experience-resume.md 2절).
 * 자기 계정 · 끝난 행동만 · 진행 중/취소는 건수만 · 보상은 행동 시간 안 그 활동 사유만 · 24시간 밖 제외 · 에이전트만.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "app.agents.login-ids=agenttesta,agenttestb")
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AgentExperienceApiTest {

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
        String loginId = "ex" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        jdbc.update("INSERT INTO agent_cards(login_id,nickname,card) VALUES (?,?,CAST(? AS jsonb))", loginId, nickname, "{}");
        api().send("POST", "/api/v1/auth/signup", Map.of("loginId", loginId, "password", "testpassword1", "nickname", nickname), null);
        Res r = api().send("POST", "/api/v1/auth/login", Map.of("loginId", loginId, "password", "testpassword1"), null);
        assertThat(r.cookie()).isNotNull();
        return r.cookie();
    }

    private UUID player(String session) {
        return UUID.fromString((String) api().send("GET", "/api/v1/me", null, session).child("player").get("id"));
    }

    /** 행동 하나를 끝 상태까지 보고하고 시각을 minutesAgo 로 옮긴다 (실행 2분) */
    private UUID action(String session, String activity, String source, String status, String failure, long minutesAgo) {
        UUID key = UUID.randomUUID();
        Map<String, Object> body = new HashMap<>();
        body.put("actionKey", key.toString());
        body.put("activity", activity);
        body.put("source", source);
        body.put("status", status);
        if (failure != null) body.put("failureCode", failure);
        assertThat(api().send("POST", "/api/v1/agent/actions", body, session).status()).isEqualTo(200);
        Instant end = Instant.now().minus(minutesAgo, ChronoUnit.MINUTES);
        boolean finished = List.of("DONE", "FAILED", "CANCELLED").contains(status);
        jdbc.update("UPDATE agent_action_runs SET selected_at=?, started_at=?, finished_at=?, updated_at=? WHERE action_key=?",
                Timestamp.from(end.minus(3, ChronoUnit.MINUTES)), Timestamp.from(end.minus(2, ChronoUnit.MINUTES)),
                finished ? Timestamp.from(end) : null, Timestamp.from(end), key);
        return key;
    }

    private void coin(UUID player, long amount, String reason, Instant at) {
        jdbc.update("INSERT INTO coin_transactions(player_id,amount,balance_after,reason_type,created_at) VALUES (?,?,?,?,?)",
                player, amount, 100_000, reason, Timestamp.from(at));
    }

    @Test
    @DisplayName("자기 계정의 끝난 행동만 · 진행 중/취소는 건수만 · 보상은 행동 시간 안 그 활동 사유만 (판매 대금 · 도감 보상 따로)")
    @SuppressWarnings("unchecked")
    void ownFinishedActionsWithRewards() {
        String a = agent("경험시민");
        String b = agent("다른시민");
        UUID me = player(a), other = player(b);
        UUID fish = action(a, "fishing", "rule", "DONE", null, 30);
        UUID sell = action(a, "sell", "ai", "DONE", null, 10);
        UUID rod = action(a, "fishing", "ai", "FAILED", "FISH_ROD_WORN", 5);
        action(a, "fishing", "rule", "RUNNING", null, 1);
        action(a, "explore", "rule", "CANCELLED", "PREEMPTED", 2);
        action(a, "fishing", "rule", "DONE", null, 25 * 60);           // 24시간 밖
        action(b, "fishing", "rule", "FAILED", "FISH_ROD_WORN", 3);    // 다른 시민
        Instant now = Instant.now();
        coin(me, 392, "FISH_COLLECTION_REWARD", now.minus(31, ChronoUnit.MINUTES)); // 낚시 시간 안
        coin(me, 7, "QUEST_REWARD", now.minus(31, ChronoUnit.MINUTES));             // 같은 시간 다른 사유 → otherCoins
        coin(me, 1107, "FISH_SALE", now.minus(11, ChronoUnit.MINUTES));             // 판매 시간 안
        coin(me, 500, "FISH_SALE", now.minus(8, ChronoUnit.MINUTES));               // 판매가 끝난 뒤 → 어느 행동 보상도 아님
        coin(other, 999, "FISH_SALE", now.minus(11, ChronoUnit.MINUTES));           // 다른 시민 원장

        Res r = api().send("GET", "/api/v1/agent/experiences", null, a);
        assertThat(r.status()).isEqualTo(200);
        assertThat(r.body()).containsEntry("schema", "agent-experience-v2").containsEntry("playerId", me.toString())
                .containsEntry("openActions", 1).containsEntry("cancelledActions", 1);
        List<Map<String, Object>> items = (List<Map<String, Object>>) r.body().get("items");
        assertThat(items).extracting(i -> i.get("actionKey")).containsExactly(rod.toString(), sell.toString(), fish.toString());
        Map<String, Object> failed = items.get(0);
        assertThat(failed).containsEntry("policy", "AI").containsEntry("status", "FAILED").containsEntry("failureCode", "FISH_ROD_WORN")
                .containsEntry("failureClass", "UNCLASSIFIED");
        assertThat((Map<String, Object>) items.get(1).get("rewards")).containsExactly(Map.entry("FISH_SALE", 1107));
        assertThat(items.get(1)).containsEntry("otherCoins", 0);
        assertThat((Map<String, Object>) items.get(2).get("rewards")).containsExactly(Map.entry("FISH_COLLECTION_REWARD", 392));
        assertThat(items.get(2)).containsEntry("policy", "RULE").containsEntry("otherCoins", 7);
        assertThat(items).allSatisfy(i -> assertThat(i).doesNotContainKeys("detail", "coins"));
    }

    @Test
    @DisplayName("한도: hours 는 1~24, limit 은 1~40 으로 자른다 · 에이전트가 아니면 403")
    @SuppressWarnings("unchecked")
    void limitsAndAgentOnly() {
        String a = agent("한도시민");
        for (int i = 0; i < 3; i++) action(a, "fishing", "rule", "DONE", null, 30L + 60L * i); // 30 · 90 · 150분 전
        Res one = api().send("GET", "/api/v1/agent/experiences?hours=1&limit=999", null, a);
        assertThat(one.body()).containsEntry("windowHours", 1);
        assertThat((List<Object>) one.body().get("items")).hasSize(1);
        Res capped = api().send("GET", "/api/v1/agent/experiences?hours=999&limit=2", null, a);
        assertThat(capped.body()).containsEntry("windowHours", 24);
        assertThat((List<Object>) capped.body().get("items")).hasSize(2);
        String person = api().newSession();
        assertThat(api().send("GET", "/api/v1/agent/experiences", null, person).status()).isEqualTo(403);
    }

    /** 행동 기록 한 줄을 바로 넣는다 (많은 행동을 빠르게) */
    private UUID run(UUID player, String activity, String source, String status, String failure, Instant end) {
        UUID key = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO agent_action_runs(player_id,action_key,activity,source,status,failure_code,failure_class,selected_at,started_at,finished_at,updated_at)
                VALUES (?,?,?,?,?,?,?,?,?,?,?)
                """, player, key, activity, source, status, failure, failure == null ? null : "UNCLASSIFIED",
                Timestamp.from(end.minusSeconds(120)), Timestamp.from(end.minusSeconds(60)), Timestamp.from(end), Timestamp.from(end));
        return key;
    }

    @Test
    @DisplayName("v2: 하루 180건 넘게 움직인 시민도 최근 40건 밖(3시간 전)의 낚시 실패를 찾는다 · 24시간 밖 · 다른 시민 제외 · 스캔 정보")
    @SuppressWarnings("unchecked")
    void findsOlderRelevantFailureForBusyCitizen() {
        String a = agent("바쁜시민");
        String b = agent("옆시민");
        UUID me = player(a), other = player(b);
        Instant now = Instant.now();
        UUID rod = run(me, "fishing", "ai", "FAILED", "FISH_ROD_WORN", now.minus(3, ChronoUnit.HOURS));
        UUID oldDone = run(me, "fishing", "rule", "DONE", null, now.minus(4, ChronoUnit.HOURS));
        run(me, "fishing", "rule", "FAILED", "FISH_ROD_WORN", now.minus(25, ChronoUnit.HOURS)); // 24시간 밖
        run(other, "fishing", "rule", "FAILED", "OTHER_FAIL", now.minus(1, ChronoUnit.HOURS));  // 다른 시민
        for (int i = 0; i < 180; i++) run(me, "farming", "rule", "DONE", null, now.minus(30L * (i + 1), ChronoUnit.SECONDS));

        List<Map<String, Object>> recentOnly = (List<Map<String, Object>>) api().send("GET", "/api/v1/agent/experiences", null, a).body().get("items");
        assertThat(recentOnly).hasSize(20).allSatisfy(i -> assertThat(i).containsEntry("activity", "farming"));

        Res r = api().send("GET", "/api/v1/agent/experiences?activities=fishing,sell,ai_buy_home&goalKey=long.home", null, a);
        assertThat(r.body()).containsEntry("schema", "agent-experience-v2");
        List<Map<String, Object>> items = (List<Map<String, Object>>) r.body().get("items");
        assertThat(items).extracting(i -> i.get("actionKey")).contains(rod.toString(), oldDone.toString());
        assertThat(items).filteredOn(i -> "fishing".equals(i.get("activity"))).hasSize(2);
        assertThat(items.size()).isLessThanOrEqualTo(60);
        Map<String, Object> scan = (Map<String, Object>) r.body().get("scan");
        assertThat(((Number) scan.get("rows")).longValue()).isEqualTo(182);
        assertThat(scan).containsEntry("capped", false);
        assertThat((List<String>) scan.get("activities")).containsExactly("fishing", "sell", "ai_buy_home");
        // 정렬: 끝난 시각 최신순
        List<String> ends = items.stream().map(i -> (String) i.get("finishedAt")).toList();
        assertThat(ends).isSortedAccordingTo(java.util.Comparator.reverseOrder());
        // 형식이 틀린 활동 · 목표는 무시 (SQL 에 들어가지 않음)
        Res weird = api().send("GET", "/api/v1/agent/experiences?activities=fishing');DROP%20TABLE%20x;--,FISHING&goalKey=X%27", null, a);
        assertThat(weird.status()).isEqualTo(200);
        assertThat((List<String>) ((Map<String, Object>) weird.body().get("scan")).get("activities")).isEmpty();
    }
}
