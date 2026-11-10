package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;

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

/** 목표 관리자와 반응형 재계획 (로드맵 6단계) */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "app.agents.login-ids=agenttesta,agenttestb")
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AgentGoalsApiTest {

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
        String loginId = "gl" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        jdbc.update("INSERT INTO agent_cards(login_id,nickname,card) VALUES (?,?,CAST(? AS jsonb))", loginId, nickname, "{}");
        api().send("POST", "/api/v1/auth/signup", Map.of("loginId", loginId, "password", "testpassword1", "nickname", nickname), null);
        Res r = api().send("POST", "/api/v1/auth/login", Map.of("loginId", loginId, "password", "testpassword1"), null);
        return r.cookie();
    }

    private UUID player(String session) {
        return UUID.fromString((String) api().send("GET", "/api/v1/me", null, session).child("player").get("id"));
    }

    private static Map<String, Object> tree() {
        return Map.of("goals", List.of(
                Map.of("key", "long.home", "level", "long", "kind", "own_home", "title", "내 집 마련", "doneWhen", Map.of("homesAtLeast", 1), "priority", 90),
                Map.of("key", "mid.home.save.cash", "parentKey", "long.home", "level", "mid", "kind", "save_coins", "title", "현금 모으기",
                        "params", Map.of("target", 1000), "doneWhen", Map.of("coinsAtLeast", 1000), "priority", 90),
                Map.of("key", "mid.home.buy.cash", "parentKey", "long.home", "level", "mid", "kind", "buy_home", "title", "집 사기",
                        "doneWhen", Map.of("homesAtLeast", 1), "abandonWhen", Map.of("failuresAtLeast", 2), "priority", 90),
                Map.of("key", "short.earn.today", "parentKey", "mid.home.buy.cash", "level", "short", "kind", "earn_today", "title", "오늘 벌기",
                        "doneWhen", Map.of("coinsAtLeast", 99999), "priority", 90)));
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> goal(Res r, String key) {
        return ((List<Map<String, Object>>) r.body().get("goals")).stream().filter(g -> key.equals(g.get("key"))).findFirst().orElseThrow();
    }

    @Test
    @DisplayName("목표는 키로 한 번만 생기고, 바뀌지 않은 가지는 그대로 둔다 · 완료는 원장으로만 판정한다")
    void 올리기와_판정() {
        String a = agent("목표하나");
        UUID id = player(a);
        jdbc.update("UPDATE players SET coin_balance=200 WHERE id=?", id);
        Res first = api().sendWithHeaders("PUT", "/api/v1/agent/goals", tree(), Map.of("Cookie", a));
        assertThat(first.status()).isEqualTo(200);
        assertThat(first.body()).containsEntry("inserted", 4);
        Res again = api().sendWithHeaders("PUT", "/api/v1/agent/goals", tree(), Map.of("Cookie", a));
        assertThat(again.body()).containsEntry("kept", 4);

        Res g = api().send("GET", "/api/v1/agent/goals", null, a);
        assertThat(goal(g, "mid.home.save.cash")).containsEntry("status", "ACTIVE").containsEntry("progress", 0.2);
        jdbc.update("UPDATE players SET coin_balance=1500 WHERE id=?", id);
        g = api().send("GET", "/api/v1/agent/goals", null, a);
        assertThat(goal(g, "mid.home.save.cash")).as("원장 지갑이 목표를 넘으면 서버가 완료").containsEntry("status", "DONE");
        assertThat(jdbc.queryForObject("SELECT finished_at FROM agent_goals WHERE player_id=? AND goal_key='mid.home.save.cash'",
                java.sql.Timestamp.class, id)).isNotNull();
        assertThat(jdbc.queryForObject("SELECT finished_at FROM agent_goals WHERE player_id=? AND goal_key='long.home'",
                java.sql.Timestamp.class, id)).isNull();
        assertThat(goal(g, "long.home")).containsEntry("status", "ACTIVE");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM agent_events WHERE player_id=? AND type='goal.done' AND trust='fact'", Long.class, id))
                .isEqualTo(1L);
        Res noReport = api().sendWithHeaders("PUT", "/api/v1/agent/goals", Map.of("goals", List.of(Map.of("key", "long.happy", "level", "long",
                "kind", "be_happy", "title", "행복", "doneWhen", Map.of("iAmDone", true)))), Map.of("Cookie", a));
        assertThat(noReport.code()).as("실행기가 스스로 완료를 신고하는 조건은 받지 않는다").isEqualTo("UNVERIFIABLE_CONDITION");
    }

    @Test
    @DisplayName("실패는 원인으로 남고 돈 부족은 막힘, 포기 조건을 넘으면 그 가지와 하위 목표만 포기한다")
    void 실패와_포기() {
        String a = agent("목표둘");
        UUID id = player(a);
        api().sendWithHeaders("PUT", "/api/v1/agent/goals", tree(), Map.of("Cookie", a));
        Res g = api().send("GET", "/api/v1/agent/goals", null, a);
        String buy = (String) goal(g, "mid.home.buy.cash").get("id");
        Res f1 = api().send("POST", "/api/v1/agent/goals/" + buy + "/failures", Map.of("code", "INSUFFICIENT_COIN", "detail", "돈이 줄었다", "action", "buy_home"), a);
        assertThat(f1.body()).containsEntry("status", "BLOCKED").containsEntry("failures", 1);
        Res f2 = api().send("POST", "/api/v1/agent/goals/" + buy + "/failures", Map.of("code", "SERVER_ERROR"), a);
        assertThat(f2.body()).containsEntry("status", "ABANDONED");
        assertThat(jdbc.queryForObject("SELECT finished_at FROM agent_goals WHERE id=?", java.sql.Timestamp.class, UUID.fromString(buy))).isNotNull();
        g = api().send("GET", "/api/v1/agent/goals", null, a);
        assertThat(goal(g, "short.earn.today")).as("하위 목표도 포기").containsEntry("status", "ABANDONED");
        assertThat(goal(g, "long.home")).as("장기 목표는 그대로 (다른 길로 다시 계획)").containsEntry("status", "ACTIVE");
        assertThat(goal(g, "mid.home.save.cash").get("status")).isIn("ACTIVE", "DONE");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM agent_goal_failures f JOIN agent_goals g ON g.id=f.goal_id WHERE g.player_id=?",
                Long.class, id)).isEqualTo(2L);
        assertThat(api().send("POST", "/api/v1/agent/goals/" + buy + "/failures", Map.of("code", "bad code"), a).status()).isEqualTo(400);

        String admin = api().newSession();
        jdbc.update("UPDATE accounts SET role = 'ADMIN' WHERE id = (SELECT account_id FROM players WHERE id = ?)", player(admin));
        Res view = api().send("GET", "/api/v1/admin/agents/" + id + "/goals", null, admin);
        assertThat(view.status()).isEqualTo(200);
        assertThat(view.list("failures")).hasSize(2);
    }

    @Test
    @DisplayName("마감이 지난 단기 목표는 포기된다")
    void 마감() {
        String a = agent("목표셋");
        api().sendWithHeaders("PUT", "/api/v1/agent/goals", Map.of("goals", List.of(Map.of("key", "short.earn.old", "level", "short",
                "kind", "earn_today", "title", "어제 벌기", "doneWhen", Map.of("coinsAtLeast", 999999),
                "abandonWhen", Map.of("deadlineAt", "2020-01-01T00:00:00Z")))), Map.of("Cookie", a));
        assertThat(goal(api().send("GET", "/api/v1/agent/goals", null, a), "short.earn.old")).containsEntry("status", "ABANDONED");
    }
}
