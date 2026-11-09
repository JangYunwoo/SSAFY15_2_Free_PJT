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

/** 메인스토리 에이전트 계획 (로드맵 7단계): 원장 증거로만 진행 · 못 하는 단계는 막힘 · 실행 상태와 묶음 이벤트 · 관리자 제어 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "app.agents.login-ids=agenttesta,agenttestb")
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AgentStoryPlanApiTest {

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
        String loginId = "st" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        jdbc.update("INSERT INTO agent_cards(login_id,nickname,card) VALUES (?,?,CAST(? AS jsonb))", loginId, nickname, "{}");
        api().send("POST", "/api/v1/auth/signup", Map.of("loginId", loginId, "password", "testpassword1", "nickname", nickname), null);
        return api().send("POST", "/api/v1/auth/login", Map.of("loginId", loginId, "password", "testpassword1"), null).cookie();
    }

    private UUID player(String session) {
        return UUID.fromString((String) api().send("GET", "/api/v1/me", null, session).child("player").get("id"));
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> objective(Res r) {
        return (Map<String, Object>) r.body().get("objective");
    }

    private long rows(String sql, UUID playerId) {
        Long n = jdbc.queryForObject(sql, Long.class, playerId);
        return n == null ? 0 : n;
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> passedCodes(Res r) {
        Map<String, Object> out = new java.util.LinkedHashMap<>();
        for (Map<String, Object> b : (List<Map<String, Object>>) r.body().get("passedObjectives")) out.put((String) b.get("objective"), b.get("code"));
        return out;
    }

    @Test
    @DisplayName("원장 증거가 생기는 만큼만 다음 목표로 가고, 화면 전용 단계는 건너뛰고, 못 하는 단계 · 계속 실패한 단계는 건너뛴다")
    void 증거로만_진행() {
        String a = agent("이야기하나");
        UUID id = player(a);
        jdbc.update("INSERT INTO player_place_discoveries(player_id,place_code,discovery_source) VALUES (?,?,'VISIT') ON CONFLICT DO NOTHING", id, "gyeongbok");
        jdbc.update("INSERT INTO player_place_discoveries(player_id,place_code,discovery_source) VALUES (?,?,'VISIT') ON CONFLICT DO NOTHING", id, "hongdaepark");
        Res first = api().send("GET", "/api/v1/me/main-story/agent-plan", null, a);
        assertThat(first.status()).isEqualTo(200);
        assertThat(objective(first)).containsEntry("code", "TALK_TO_LOCAL").containsEntry("kind", "NPC_CHAT");
        assertThat(first.list("skippedObjectives")).contains("MEET_KIMSSAFY", "OPEN_MAP");
        assertThat(first.list("completedObjectives")).contains("TOUR_GWANGHWAMUN", "WALK_TO_HONGDAE");

        jdbc.update("INSERT INTO npc_bonds(player_id,npc_code,met_count) VALUES (?,?,1)", id, "rangi");
        Res second = api().send("GET", "/api/v1/me/main-story/agent-plan", null, a);
        assertThat(objective(second)).containsEntry("code", "GET_DRIVING_LICENSE").containsEntry("place", "license");
        assertThat(objective(second).get("allowedActions")).asList().contains("LICENSE_TEST");

        jdbc.update("INSERT INTO driving_license_tests(id,player_id,status,finished_at) VALUES (?,?, 'PASSED', now())", UUID.randomUUID(), id);
        long coinsBefore = rows("SELECT count(*) FROM coin_transactions WHERE player_id=?", id);
        Res third = api().send("GET", "/api/v1/me/main-story/agent-plan", null, a);
        // ACT1 의 남은 단계(차 그리기 · 첫 레이스)는 실행기가 못 하므로 건너뛰고 실제 다음 막 ACT2 로 간다
        assertThat(third.body()).containsEntry("act", "ACT2").containsEntry("status", "ACTIVE");
        assertThat(objective(third)).containsEntry("code", "RIDE_TO_BORI").containsEntry("npcCode", "bori").containsEntry("act", "ACT2");
        Map<String, Object> passed = passedCodes(third);
        assertThat(passed).containsEntry("CREATE_STARTER_VEHICLE", "AGENT_UNSUPPORTED").containsEntry("COMPLETE_FIRST_RACE", "AGENT_UNSUPPORTED")
                .doesNotContainKey("BATTLE_ROYALE"); // 배틀 상주로 실제 경기를 하므로 건너뛰지 않음 (작업지시 3번)
        assertThat(passed.values()).allMatch("AGENT_UNSUPPORTED"::equals);
        // 건너뛰기는 완료가 아니다: 완료 목록 · 완료 기록 · 보상이 생기지 않는다
        assertThat(third.list("completedObjectives")).doesNotContain("CREATE_STARTER_VEHICLE", "COMPLETE_FIRST_RACE", "BATTLE_ROYALE");
        assertThat(rows("SELECT count(*) FROM main_story_step_completions WHERE player_id=? AND step_code IN ('CREATE_STARTER_VEHICLE','COMPLETE_FIRST_RACE','BATTLE_ROYALE')", id)).isZero();
        assertThat(rows("SELECT count(*) FROM drawn_vehicles WHERE owner_player_id=?", id)).isZero();
        assertThat(rows("SELECT count(*) FROM racing_results WHERE player_id=?", id)).isZero();
        assertThat(rows("SELECT count(*) FROM coin_transactions WHERE player_id=?", id)).as("건너뛰기 보상 없음").isEqualTo(coinsBefore);

        // 실행기가 5번 실패해 막힘으로 저장한 단계는 다시 할 시각까지 AGENT_FAILED_REPEATEDLY 로 건너뛰고 다음 단계가 나온다
        api().sendWithHeaders("PUT", "/api/v1/agent/story/execution", Map.of("act", "ACT2", "objectiveCode", "RIDE_TO_BORI",
                "taskKind", "NPC_CHAT", "status", "BLOCKED", "attempts", 5, "blockerCode", "NPC_BUSY",
                "nextRetryAt", java.time.Instant.now().plusSeconds(3600).toString()), Map.of("Cookie", a));
        Res fourth = api().send("GET", "/api/v1/me/main-story/agent-plan", null, a);
        assertThat(objective(fourth)).containsEntry("code", "TRY_DELIVERY");
        assertThat(fourth.body()).containsEntry("status", "ACTIVE");
        assertThat(passedCodes(fourth)).containsEntry("RIDE_TO_BORI", "AGENT_FAILED_REPEATEDLY").containsEntry("CREATE_STARTER_VEHICLE", "AGENT_UNSUPPORTED");
        assertThat(fourth.list("completedObjectives")).doesNotContain("RIDE_TO_BORI");
        assertThat(rows("SELECT count(*) FROM coin_transactions WHERE player_id=?", id)).isEqualTo(coinsBefore);

        // 다시 할 시각이 지나면 그 단계가 다시 계획 대상이 된다
        jdbc.update("UPDATE agent_story_execution SET next_retry_at = now() - interval '1 minute' WHERE player_id=?", id);
        Res fifth = api().send("GET", "/api/v1/me/main-story/agent-plan", null, a);
        assertThat(objective(fifth)).containsEntry("code", "RIDE_TO_BORI");
        assertThat(passedCodes(fifth)).doesNotContainKey("RIDE_TO_BORI");
        assertThat(api().send("GET", "/api/v1/me/main-story/agent-plan", null, api().newSession()).status()).isEqualTo(403);
    }

    @Test
    @DisplayName("실행 상태는 재시작 뒤 이어 읽히고, 묶음 이벤트는 같은 단계를 두 번 저장하지 않으며, 관리자는 멈추기만 할 수 있다")
    void 실행상태와_관리자() {
        String a = agent("이야기둘");
        UUID id = player(a);
        Res saved = api().sendWithHeaders("PUT", "/api/v1/agent/story/execution", Map.of("act", "PROLOGUE", "objectiveCode", "TALK_TO_LOCAL",
                "taskKind", "NPC_CHAT", "status", "WAITING", "attempts", 2, "blockerCode", "NPC_BUSY",
                "nextRetryAt", java.time.Instant.now().plusSeconds(600).toString()), Map.of("Cookie", a));
        assertThat(saved.status()).isEqualTo(200);
        assertThat(saved.body()).containsEntry("status", "WAITING").containsEntry("blockerCode", "NPC_BUSY");

        UUID corr = UUID.randomUUID();
        Map<String, Object> event = Map.of("correlationId", corr.toString(), "act", "PROLOGUE", "objectiveCode", "TALK_TO_LOCAL",
                "eventType", "npc.chat", "npcCode", "rangi", "result", "ok", "detail", Map.of("intent", "greet"));
        assertThat(api().send("POST", "/api/v1/agent/story/events", Map.of("events", List.of(event)), a).body()).containsEntry("accepted", 1);
        assertThat(api().send("POST", "/api/v1/agent/story/events", Map.of("events", List.of(event)), a).body()).containsEntry("duplicates", 1);
        Map<String, Object> thought = Map.of("correlationId", corr.toString(), "act", "PROLOGUE", "objectiveCode", "TALK_TO_LOCAL",
                "eventType", "npc.think", "result", "ok", "detail", Map.of("reasoning", "..."));
        assertThat(api().send("POST", "/api/v1/agent/story/events", Map.of("events", List.of(thought)), a).code()).isEqualTo("REASONING_NOT_STORED");

        String admin = api().newSession();
        jdbc.update("UPDATE accounts SET role = 'ADMIN' WHERE id = (SELECT account_id FROM players WHERE id = ?)", player(admin));
        Res csrf = api().send("GET", "/api/v1/auth/csrf", null, admin);
        Map<String, String> headers = Map.of("Cookie", admin, (String) csrf.body().get("headerName"), (String) csrf.body().get("token"));
        Res view = api().sendWithHeaders("GET", "/api/v1/admin/agents/" + id + "/story", null, headers);
        assertThat(view.status()).isEqualTo(200);
        assertThat(view.list("recentEvents")).hasSize(1);
        Res paused = api().sendWithHeaders("POST", "/api/v1/admin/agents/" + id + "/story/control", Map.of("command", "pause", "reason", "점검"), headers);
        assertThat(paused.child("execution")).containsEntry("paused", true);
        assertThat(api().sendWithHeaders("POST", "/api/v1/admin/agents/" + id + "/story/control", Map.of("command", "complete", "reason", "건너뛰기"), headers)
                .status()).as("스토리를 완료시키는 명령은 없다").isEqualTo(400);
        Res retried = api().sendWithHeaders("POST", "/api/v1/admin/agents/" + id + "/story/control", Map.of("command", "retry_once", "reason", "다시"), headers);
        assertThat(retried.child("execution")).containsEntry("status", "PLANNED");
        assertThat(retried.child("execution").get("nextRetryAt")).isNull();
    }
}
