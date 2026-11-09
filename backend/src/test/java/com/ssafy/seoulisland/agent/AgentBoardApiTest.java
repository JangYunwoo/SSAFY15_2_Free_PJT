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

/** 관리자 운영 화면 (로드맵 11단계): 표 · 행동 누락 감시 · 상세 · 전체 카드 생성 · 명령 모드 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "app.agents.login-ids=agenttesta,agenttestb")
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AgentBoardApiTest {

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

    private String agent(String nickname, String card) {
        String loginId = "bd" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        jdbc.update("INSERT INTO agent_cards(login_id,nickname,card) VALUES (?,?,CAST(? AS jsonb))", loginId, nickname, card);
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

    private static Map<String, Object> report(String activity, String status, String failure) {
        return failure == null ? Map.of("actionKey", UUID.randomUUID().toString(), "activity", activity, "source", "rule", "status", status)
                : Map.of("actionKey", UUID.randomUUID().toString(), "activity", activity, "source", "rule", "status", status, "failureCode", failure);
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> row(Res board, String nickname) {
        return ((List<Map<String, Object>>) board.body().get("agents")).stream().filter(x -> nickname.equals(x.get("nickname"))).findFirst().orElseThrow();
    }

    @Test
    @SuppressWarnings("unchecked")
    @DisplayName("표는 한국어 활동 이름 · 자산 · 콘텐츠 참여를 보여 주고, 반복 실패 · 한 콘텐츠만 · 생활인데 농사 안 함 · 선택만 함 · 안 보임을 경고한다")
    void 표와_경고() {
        String a = agent("보드하나", "{\"stats\":{\"life\":80},\"wish\":\"맛집\"}");
        for (int i = 0; i < 6; i++) api().send("POST", "/api/v1/agent/actions", report("fishing", "DONE", null), a);
        for (int i = 0; i < 3; i++) api().send("POST", "/api/v1/agent/actions", report("fishing", "FAILED", "TRAVEL_FAILED"), a);
        UUID stuck = UUID.randomUUID();
        api().send("POST", "/api/v1/agent/actions", Map.of("actionKey", stuck.toString(), "activity", "minigame", "source", "rule", "status", "SELECTED"), a);
        jdbc.update("UPDATE agent_action_runs SET selected_at = now() - interval '20 minutes' WHERE action_key=?", stuck);
        api().send("POST", "/api/v1/agent/heartbeat", Map.of("activity", "fishing", "state", "fishing", "place", "world", "progress", 1), a);

        Map<String, String> admin = admin();
        Res board = api().sendWithHeaders("GET", "/api/v1/admin/agents/board", null, admin);
        assertThat(board.status()).isEqualTo(200);
        Map<String, Object> me = row(board, "보드하나");
        assertThat(me.get("doing")).isEqualTo("낚시");
        assertThat(me.get("status")).isEqualTo("접속 중");
        assertThat(me).containsKeys("longGoal", "nextGoal", "blocked", "assets", "coverage", "warnings");
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> warnings = (List<Map<String, Object>>) me.get("warnings");
        assertThat(warnings).extracting(w -> w.get("code"))
                .contains("ONE_CONTENT_ONLY", "REPEATED_FAILURE", "LIFE_NO_FARMING", "SELECTED_NOT_STARTED", "DONE_BUT_INVISIBLE", "OUTFIT_STALE");
        assertThat(warnings).allSatisfy(w -> assertThat(w).containsKeys("label", "cause", "recommend"));
        @SuppressWarnings("unchecked")
        Map<String, Object> coverage = (Map<String, Object>) me.get("coverage");
        assertThat((List<Object>) coverage.get("day")).containsExactly("낚시");
        assertThat((List<Object>) coverage.get("never")).contains("농사", "미니게임");

        Res detail = api().sendWithHeaders("GET", "/api/v1/admin/agents/" + player(a) + "/detail", null, admin);
        assertThat(detail.status()).isEqualTo(200);
        assertThat(detail.body()).containsKeys("timeline", "week", "goals", "story", "memories", "relations", "interventions", "assets");
        assertThat(api().send("GET", "/api/v1/admin/agents/board", null, api().newSession()).status()).isEqualTo(403);
    }

    @Test
    @SuppressWarnings("unchecked")
    @DisplayName("목록 서버 페이지: 6칸 요약(접속 · 출근 · 목표 · 진행률 · 문제 수 · 심각도) · 이름 검색 · 문제 필터 · 쪽 크기 · 관리자만")
    void 목록_페이지() {
        String a = agent("쪽보드둘", "{\"stats\":{\"life\":80},\"wish\":\"맛집\"}");
        for (int i = 0; i < 3; i++) api().send("POST", "/api/v1/agent/actions", report("fishing", "FAILED", "TRAVEL_FAILED"), a);
        api().send("POST", "/api/v1/agent/heartbeat", Map.of("activity", "fishing", "state", "fishing", "place", "world", "progress", 1), a);
        Map<String, String> admin = admin();
        Res page = api().sendWithHeaders("GET", "/api/v1/admin/agents/board/page?q=" + "쪽보드" + "&size=5", null, admin);
        assertThat(page.status()).isEqualTo(200);
        assertThat(page.body()).containsKeys("agents", "page", "size", "total", "totalPages", "allAgents", "places", "statusCounts", "fast");
        assertThat(page.body()).containsEntry("size", 5).containsEntry("page", 1);
        Map<String, Object> me = row(page, "쪽보드둘");
        assertThat(me).containsKeys("status", "onDuty", "doing", "goalSummary", "goalProgress", "problems", "severity", "problemLabels");
        assertThat(((Number) me.get("problems")).intValue()).isGreaterThan(0);
        assertThat(me.get("severity")).isEqualTo("high");
        Res none = api().sendWithHeaders("GET", "/api/v1/admin/agents/board/page?q=쪽보드&problem=none", null, admin);
        assertThat((List<Object>) none.body().get("agents")).noneMatch(x -> "쪽보드둘".equals(((Map<String, Object>) x).get("nickname")));
        Res empty = api().sendWithHeaders("GET", "/api/v1/admin/agents/board/page?q=없는이름없는이름", null, admin);
        assertThat(empty.body()).containsEntry("total", 0);
        Res active = api().sendWithHeaders("GET", "/api/v1/admin/agents/board/page?q=쪽보드&status=active&sort=name", null, admin);
        assertThat(row(active, "쪽보드둘")).containsEntry("status", "접속 중");
        assertThat(api().send("GET", "/api/v1/admin/agents/board/page", null, api().newSession()).status()).isEqualTo(403);
    }

    @Test
    @SuppressWarnings("unchecked")
    @DisplayName("이동 관측: 표에 수단 · 목적지 · 막힘, 10초 넘게 막히면 '이동 막힘' 경고, 이동 요약에 막힌 순 · 붐비는 칸 · 관리자만")
    void 이동_관측() {
        String moving = agent("이동보드가", "{}");
        String stuck = agent("이동보드나", "{}");
        String gone = agent("이동보드다", "{}");
        api().send("POST", "/api/v1/agent/heartbeat", Map.of("activity", "explore", "state", "free", "place", "world", "x", 3.0, "z", 3.0,
                "travelMode", "subway", "travelPhase", "riding", "destPlace", "coex", "destX", 50.0, "destZ", 60.0), moving);
        api().send("POST", "/api/v1/agent/heartbeat", Map.of("activity", "fishing", "state", "fishing", "place", "world", "x", 4.0, "z", 4.0,
                "travelMode", "walk", "destPlace", "fish:hangang", "stuckReason", "blocked", "stuckSeconds", 15), stuck);
        api().send("POST", "/api/v1/agent/heartbeat", Map.of("activity", "explore", "state", "free", "place", "world",
                "travelMode", "walk", "stuckReason", "blocked", "stuckSeconds", 30), gone);
        jdbc.update("UPDATE agent_heartbeats SET at = now() - interval '10 minutes' WHERE player_id=?", player(gone));

        Map<String, String> admin = admin();
        Res board = api().sendWithHeaders("GET", "/api/v1/admin/agents/board", null, admin);
        Map<String, Object> m = row(board, "이동보드가");
        assertThat(m.get("travel")).isEqualTo("지하철 (타는 중)");
        assertThat(m.get("destination")).isEqualTo("coex");
        assertThat(m.get("stuck")).isNull();
        Map<String, Object> s = row(board, "이동보드나");
        assertThat((Map<String, Object>) s.get("stuck")).containsEntry("reason", "길이 막힘");
        assertThat(((Number) ((Map<String, Object>) s.get("stuck")).get("seconds")).longValue()).isGreaterThanOrEqualTo(15L);
        assertThat((List<Map<String, Object>>) s.get("warnings")).extracting(w -> w.get("code")).contains("STUCK_NOW");
        assertThat((List<Map<String, Object>>) m.get("warnings")).extracting(w -> w.get("code")).doesNotContain("STUCK_NOW");
        Map<String, Object> g = row(board, "이동보드다");
        assertThat(g.get("stuck")).as("접속이 끊긴 에이전트의 옛 막힘은 지금 상태가 아님").isNull();
        assertThat((List<Map<String, Object>>) g.get("warnings")).extracting(w -> w.get("code")).doesNotContain("STUCK_NOW");

        Res page = api().sendWithHeaders("GET", "/api/v1/admin/agents/board/page?q=이동보드나", null, admin);
        assertThat(row(page, "이동보드나")).containsEntry("severity", "high");

        Res mv = api().sendWithHeaders("GET", "/api/v1/admin/agents/movement", null, admin);
        assertThat(mv.status()).isEqualTo(200);
        assertThat(mv.body()).containsKeys("online", "moving", "resting", "byMode", "stuckCount", "stuckLong", "stuck", "crowded");
        List<Map<String, Object>> stuckList = (List<Map<String, Object>>) mv.body().get("stuck");
        assertThat(stuckList).extracting(x -> x.get("nickname")).contains("이동보드나").doesNotContain("이동보드다", "이동보드가");
        Map<String, Object> one = stuckList.stream().filter(x -> "이동보드나".equals(x.get("nickname"))).findFirst().orElseThrow();
        assertThat(one).containsEntry("destination", "fish:hangang").containsEntry("reason", "길이 막힘");
        assertThat((Map<String, Object>) mv.body().get("byMode")).containsKeys("지하철", "걷기");
        assertThat((List<Map<String, Object>>) mv.body().get("crowded")).anySatisfy(c -> assertThat(((Number) c.get("stuck")).intValue()).isPositive());
        assertThat(api().send("GET", "/api/v1/admin/agents/movement", null, api().newSession()).status()).isEqualTo(403);
    }

    @Test
    @DisplayName("전체 카드로 만들기: 서버 검사를 통과해야 저장, 게임에 없는 콘텐츠는 거절")
    void 생성() {
        Map<String, String> admin = admin();
        Map<String, Object> card = new java.util.HashMap<>(AgentCardRulesTest.valid());
        card.put("nickname", "보드생성");
        Res ok = api().sendWithHeaders("POST", "/api/v1/admin/agents/full", Map.of("card", card, "reason", "생활형 에이전트 추가"), admin);
        assertThat(ok.status()).isEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT card->>'wish' FROM agent_cards WHERE nickname='보드생성'", String.class)).isEqualTo("포근한 집");
        card.put("nickname", "보드실패");
        card.put("likes", List.of("skydiving"));
        assertThat(api().sendWithHeaders("POST", "/api/v1/admin/agents/full", Map.of("card", card, "reason", "검사"), admin).code())
                .isEqualTo("UNKNOWN_CONTENT");
    }

    @Test
    @DisplayName("명령 모드: 지금 한 번 · 당분간 우선 · 강제 지시 해제 · 완전 자율")
    void 명령모드() {
        String a = agent("보드명령", "{}");
        UUID id = player(a);
        Map<String, String> admin = admin();
        api().sendWithHeaders("PUT", "/api/v1/admin/agents/workforce", Map.of("mode", "all_out", "reason", "자동 출근 시험 준비"), admin);
        Res once = api().sendWithHeaders("POST", "/api/v1/admin/agents/command-mode", Map.of("playerIds", List.of(id), "mode", "once", "activity", "fishing", "reason", "시험"), admin);
        assertThat(once.body()).containsEntry("clockedIn", 1);
        assertThat(jdbc.queryForObject("SELECT settings->>'forceDuty' FROM agent_runtime_controls WHERE player_id=?", String.class, id)).isEqualTo("true");
        assertThat(jdbc.queryForObject("SELECT forced_activity FROM agent_runtime_controls WHERE player_id=?", String.class, id)).isEqualTo("fishing");
        Res prefer = api().sendWithHeaders("POST", "/api/v1/admin/agents/command-mode",
                Map.of("playerIds", List.of(id), "mode", "prefer", "activity", "farming", "hours", 3, "reason", "농사 우선"), admin);
        assertThat(prefer.status()).isEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT settings->'priority'->>'activity' FROM agent_runtime_controls WHERE player_id=?", String.class, id))
                .isEqualTo("farming");
        api().sendWithHeaders("POST", "/api/v1/admin/agents/command-mode", Map.of("playerIds", List.of(id), "mode", "clear", "reason", "해제"), admin);
        assertThat(jdbc.queryForObject("SELECT forced_activity FROM agent_runtime_controls WHERE player_id=?", String.class, id)).isNull();
        assertThat(jdbc.queryForObject("SELECT settings->>'priority' FROM agent_runtime_controls WHERE player_id=?", String.class, id)).isNull();
        jdbc.update("UPDATE agent_runtime_controls SET stats='{\"life\":10}'::jsonb WHERE player_id=?", id);
        api().sendWithHeaders("POST", "/api/v1/admin/agents/command-mode", Map.of("playerIds", List.of(id), "mode", "autonomous", "reason", "자율"), admin);
        assertThat(jdbc.queryForObject("SELECT stats::text FROM agent_runtime_controls WHERE player_id=?", String.class, id)).isEqualTo("{}");
        assertThat(api().sendWithHeaders("POST", "/api/v1/admin/agents/command-mode",
                Map.of("playerIds", List.of(id), "mode", "prefer", "activity", "hacking", "reason", "x"), admin).status()).isEqualTo(400);
        api().sendWithHeaders("PUT", "/api/v1/admin/agents/workforce", Map.of("mode", "auto", "targetOnline", 30, "reason", "기본값으로"), admin);
    }

    @Test
    @DisplayName("에이전트 목록에서 이름을 함께 바꾸고 소프트 삭제한다")
    void 이름변경_삭제() {
        String a = agent("바꾸기전", "{}");
        UUID id = player(a);
        Map<String, String> admin = admin();
        Res renamed = api().sendWithHeaders("PATCH", "/api/v1/admin/agents/" + id,
                Map.of("nickname", "바꾼이름", "reason", "운영 정리"), admin);
        assertThat(renamed.status()).isEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT nickname FROM players WHERE id=?", String.class, id)).isEqualTo("바꾼이름");
        assertThat(jdbc.queryForObject("SELECT card->>'nickname' FROM agent_cards WHERE login_id=(SELECT provider_subject FROM auth_identities ai JOIN players p ON p.account_id=ai.account_id WHERE p.id=? AND ai.provider='LOCAL')", String.class, id)).isEqualTo("바꾼이름");
        Res deleted = api().sendWithHeaders("DELETE", "/api/v1/admin/agents/" + id, Map.of("reason", "운영 삭제"), admin);
        assertThat(deleted.body()).containsEntry("deleted", true);
        assertThat(jdbc.queryForObject("SELECT status FROM accounts a JOIN players p ON p.account_id=a.id WHERE p.id=?", String.class, id)).isEqualTo("DELETED");
        assertThat(jdbc.queryForObject("SELECT enabled FROM agent_cards WHERE nickname='바꾼이름'", Boolean.class)).isFalse();
        assertThat(api().sendWithHeaders("GET", "/api/v1/admin/agents/board/page?q=바꾼이름", null, admin).body())
                .containsEntry("total", 0);
    }
}
