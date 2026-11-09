package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.when;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.verify;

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
 * AI 에이전트 유저의 일기 · 판단 기록 (설계 docs/designs/ai-agent-users.md 4단계).
 * LLM 은 가짜({@link NpcThinkBridge} 목)로 바꿔 AI 선택 · 후보 밖 대답 · 꺼짐을 확인한다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {"app.agents.login-ids=agenttesta,agenttestb",
                "app.agents.ai.per-agent-per-minute=0"})
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
// Functional reply checks exceed the production per-minute budget; AgentAiGateTest covers the budget separately.
class AgentApiTest {

    @Value("${local.server.port}")
    private int port;

    @Autowired
    private JdbcTemplate jdbc;

    @MockitoBean
    private NpcThinkBridge brain;

    private ApiClient api;

    private ApiClient api() {
        if (api == null) {
            api = new ApiClient(port);
        }
        return api;
    }

    private String login(String loginId) {
        return login(loginId, loginId.endsWith("a") ? "에이전트A" : "에이전트B");
    }

    private String login(String loginId, String nickname) {
        api().send("POST", "/api/v1/auth/signup", Map.of("loginId", loginId, "password", "testpassword1",
                "nickname", nickname), null);
        Res r = api().send("POST", "/api/v1/auth/login", Map.of("loginId", loginId, "password", "testpassword1"), null);
        assertThat(r.cookie()).isNotNull();
        return r.cookie();
    }

    private static Map<String, Object> decideBody() {
        return Map.of(
                "candidates", List.of(Map.of("id", "fishing", "about", "한강에서 낚시"), Map.of("id", "sightsee", "about", "명소 구경")),
                "rulePick", "fishing", "ruleWhy", "낚시 좋아함",
                "state", Map.of("fish", 2),
                "persona", Map.of("summary", "시끄러운 단골", "risk", 90, "saving", 20, "likes", List.of("fishing"), "wish", "슈퍼카"));
    }

    @Test
    @DisplayName("에이전트가 아니면 일기 · 판단을 쓸 수 없다")
    void 에이전트만() {
        String person = api().newSession();
        assertThat(api().send("POST", "/api/v1/agent/journal",
                Map.of("kind", "did", "activity", "fishing", "summary", "x"), person).status()).isEqualTo(403);
        assertThat(api().send("POST", "/api/v1/agent/decide", decideBody(), person).status()).isEqualTo(403);
        assertThat(api().send("GET", "/api/v1/agent/required-activities", null, person).status()).isEqualTo(403);
    }

    @Test
    @DisplayName("모든 에이전트는 실제 면허 원장과 게임 플레이 기록이 생길 때까지 필수 활동으로 안내된다")
    void 필수_면허와_게임() {
        String agent = login("agenttesta");
        UUID player = player(agent);
        Res before = api().send("GET", "/api/v1/agent/required-activities", null, agent);
        assertThat(before.status()).isEqualTo(200);
        assertThat(before.body()).containsEntry("drivingLicense", false).containsEntry("gamePlayed", false).containsEntry("complete", false);

        jdbc.update("INSERT INTO player_driving_licenses(player_id) VALUES (?)", player);
        jdbc.update("""
                INSERT INTO minigame_runs(id,player_id,game_id,seed,started_at,status,submitted_at,score)
                VALUES (?,?, 'karaoke',1,now()-interval '2 minutes','ACCEPTED',now(),100)
                """, UUID.randomUUID(), player);

        assertThat(api().send("GET", "/api/v1/agent/required-activities", null, agent).body())
                .containsEntry("drivingLicense", true).containsEntry("gamePlayed", true).containsEntry("complete", true);
    }

    @Test
    @DisplayName("AI 가 켜져 있으면 후보 안의 AI 선택 · 이유가 남고, 근거에 일기 숫자가 들어간다. 결과를 붙일 수 있다")
    void AI_선택과_근거() {
        String agent = login("agenttesta");
        Res j1 = api().send("POST", "/api/v1/agent/journal",
                Map.of("kind", "did", "activity", "fishing", "coins", 300, "count", 4, "summary", "낚시 4마리 300냥"), agent);
        assertThat(j1.status()).isEqualTo(200);
        api().send("POST", "/api/v1/agent/journal",
                Map.of("kind", "did", "activity", "fishing", "coins", 100, "summary", "낚시 1마리 100냥"), agent);

        when(brain.available()).thenReturn(true);
        when(brain.think(anyString(), anyString())).thenReturn(Optional.of(
                "{\"pick\": \"sightsee\", \"why\": \"낚시는 어제 많이 했으니 구경도 해 보자\", \"evidence\": \"낚시 평균 200냥\"}"));
        Res d = api().send("POST", "/api/v1/agent/decide", decideBody(), agent);
        assertThat(d.status()).isEqualTo(200);
        assertThat(d.body()).containsEntry("pick", "sightsee").containsEntry("by", "ai");
        assertThat(d.body().get("why")).asString().contains("구경");

        long id = ((Number) d.body().get("id")).longValue();
        String evidence = jdbc.queryForObject("SELECT evidence::text FROM agent_decisions WHERE id = ?", String.class, id);
        assertThat(evidence).contains("\"activity\": \"fishing\"").contains("\"avgCoins\": 200").contains("낚시 평균 200냥");

        Res r = api().send("POST", "/api/v1/agent/decisions/" + id + "/result", Map.of("result", "명소 3곳 구경"), agent);
        assertThat(r.status()).isEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT result FROM agent_decisions WHERE id = ?", String.class, id)).isEqualTo("명소 3곳 구경");
    }

    @Test
    @DisplayName("AI 가 후보 밖을 고르거나 꺼져 있으면 규칙의 선택이 남는다 (누가 골랐는지 rule)")
    void 규칙으로_대신() {
        String agent = login("agenttestb");
        when(brain.available()).thenReturn(true);
        when(brain.think(anyString(), anyString())).thenReturn(Optional.of("{\"pick\": \"casino\", \"why\": \"한탕\"}"));
        Res outside = api().send("POST", "/api/v1/agent/decide", decideBody(), agent);
        assertThat(outside.body()).containsEntry("pick", "fishing").containsEntry("by", "rule").containsEntry("why", "낚시 좋아함");

        when(brain.available()).thenReturn(false);
        Res off = api().send("POST", "/api/v1/agent/decide", decideBody(), agent);
        assertThat(off.body()).containsEntry("pick", "fishing").containsEntry("by", "rule");
        long id = ((Number) off.body().get("id")).longValue();
        assertThat(jdbc.queryForObject("SELECT evidence::text FROM agent_decisions WHERE id = ?", String.class, id)).contains("offline");
    }

    @Test
    @DisplayName("잘못된 후보 · 규칙 선택이 후보 밖이면 400, 다른 에이전트의 판단에는 결과를 못 붙인다")
    void 검사() {
        String a = login("agenttesta");
        when(brain.available()).thenReturn(false);
        assertThat(api().send("POST", "/api/v1/agent/decide",
                Map.of("candidates", List.of(Map.of("id", "fishing")), "rulePick", "casino"), a).status()).isEqualTo(400);
        assertThat(api().send("POST", "/api/v1/agent/decide",
                Map.of("candidates", List.of(Map.of("id", "Bad Id!")), "rulePick", "Bad Id!"), a).status()).isEqualTo(400);
        long id = ((Number) api().send("POST", "/api/v1/agent/decide", decideBody(), a).body().get("id")).longValue();
        String b = login("agenttestb");
        assertThat(api().send("POST", "/api/v1/agent/decisions/" + id + "/result", Map.of("result", "x"), b).status()).isEqualTo(404);
    }

    @Test
    @DisplayName("관리자는 에이전트별 판단(고른 것 · 이유 · 근거 · 결과)과 일기를 본다. 일반 회원은 못 본다")
    void 관리자_화면() {
        String a = login("agenttesta");
        when(brain.available()).thenReturn(false);
        api().send("POST", "/api/v1/agent/decide", decideBody(), a);

        String person = api().newSession();
        assertThat(api().send("GET", "/api/v1/admin/agents", null, person).status()).isEqualTo(403);

        String admin = api().newSession();
        UUID adminPlayer = UUID.fromString((String) api().send("GET", "/api/v1/me", null, admin).child("player").get("id"));
        jdbc.update("UPDATE accounts SET role = 'ADMIN' WHERE id = (SELECT account_id FROM players WHERE id = ?)", adminPlayer);
        Res o = api().send("GET", "/api/v1/admin/agents", null, admin);
        assertThat(o.status()).isEqualTo(200);
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> agents = (List<Map<String, Object>>) o.body().get("agents");
        Map<String, Object> mine = agents.stream().filter(x -> "에이전트A".equals(x.get("nickname"))).findFirst().orElseThrow();
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> decisions = (List<Map<String, Object>>) mine.get("decisions");
        assertThat(decisions).isNotEmpty();
        assertThat(decisions.get(0)).containsKeys("picked", "reason", "evidence", "by", "result");
        assertThat(mine.get("wish")).as("판단 때 남긴 꿈을 관리자 화면에 보여 준다").isEqualTo("슈퍼카");

        Res metrics = api().send("GET", "/api/v1/admin/agents/metrics?hours=24", null, admin);
        assertThat(metrics.status()).isEqualTo(200);
        assertThat(metrics.body()).containsKeys("windowHours", "humanBaseline", "agents");
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> measured = (List<Map<String, Object>>) metrics.body().get("agents");
        assertThat(measured).anySatisfy(x -> assertThat(x).containsKeys("humanLikeScore", "chat", "decisions", "activity"));

        UUID agentPlayer = player(a);
        Res csrf = api().send("GET", "/api/v1/auth/csrf", null, admin);
        Map<String, String> adminHeaders = Map.of("Cookie", admin,
                (String) csrf.body().get("headerName"), (String) csrf.body().get("token"));
        Res feedback = api().sendWithHeaders("POST", "/api/v1/admin/agents/" + agentPlayer + "/chat-feedback",
                Map.of("text", "그건 좀 웃기다 ㅋㅋ", "positive", true, "reason", "자연스러운 말투"), adminHeaders);
        assertThat(feedback.status()).isEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT positive FROM agent_chat_feedback WHERE agent_player_id=? AND text=?",
                Boolean.class, agentPlayer, "그건 좀 웃기다 ㅋㅋ")).isTrue();
        assertThat(api().send("POST", "/api/v1/admin/agents/" + agentPlayer + "/chat-feedback",
                Map.of("text", "몰라", "positive", false, "reason", "시험"), person).status()).isEqualTo(403);
        Res created = api().sendWithHeaders("POST", "/api/v1/admin/agents",
                Map.of("nickname", "새봇", "gender", "f", "personality", "lively", "reason", "새 생활 에이전트 시험"), adminHeaders);
        assertThat(created.status()).isEqualTo(200);
        assertThat(created.body().get("loginId").toString()).matches("agent[a-f0-9]{12}");
        assertThat(api().sendWithHeaders("POST", "/api/v1/admin/agents",
                Map.of("nickname", "새봇", "gender", "m", "personality", "steady", "reason", "중복 닉네임 시험"), adminHeaders).status()).isEqualTo(409);
        Res cards = api().send("GET", "/api/v1/agent/cards", null, a);
        assertThat(cards.status()).isEqualTo(200);
        assertThat(cards.list("cards").toString()).contains("새봇", "활발한 수다쟁이");
        assertThat(api().send("GET", "/api/v1/agent/cards", null, person).status()).isEqualTo(403);
        Res set = api().sendWithHeaders("POST", "/api/v1/admin/agents/" + agentPlayer + "/control",
                Map.of("activity", "explore", "stats", Map.of("life", 25, "story", 50, "minigame", 30, "social", 40, "explore", 70),
                        "reason", "자연스러운 행동 시험"), adminHeaders);
        assertThat(set.status()).isEqualTo(200);
        Res control = api().send("GET", "/api/v1/agent/control", null, a);
        assertThat(control.body()).containsEntry("activity", "explore");
        assertThat(api().send("GET", "/api/v1/agent/control", null, a).body().get("activity")).isNull();
        for (String more : List.of("farming", "minigame")) {
            assertThat(api().sendWithHeaders("POST", "/api/v1/admin/agents/" + agentPlayer + "/control",
                    Map.of("activity", more, "reason", "새 활동 지시"), adminHeaders).status()).as(more).isEqualTo(200);
            assertThat(api().send("GET", "/api/v1/agent/control", null, a).body()).containsEntry("activity", more);
        }
        assertThat(api().sendWithHeaders("POST", "/api/v1/admin/agents/" + agentPlayer + "/control",
                Map.of("activity", "invalid", "reason", "잘못된 행동 시험"), adminHeaders).status()).isEqualTo(400);

        Res place = api().sendWithHeaders("POST", "/api/v1/admin/agents/" + agentPlayer + "/control",
                Map.of("place", "coex", "reason", "장소 이동 시험"), adminHeaders);
        assertThat(place.status()).isEqualTo(200);
        assertThat(api().send("GET", "/api/v1/agent/control", null, a).body()).containsEntry("activity", "place:coex");
        assertThat(api().sendWithHeaders("POST", "/api/v1/admin/agents/" + agentPlayer + "/control",
                Map.of("place", "unknown", "reason", "잘못된 장소 시험"), adminHeaders).status()).isEqualTo(400);

        Res bulk = api().sendWithHeaders("POST", "/api/v1/admin/agents/control",
                Map.of("playerIds", List.of(agentPlayer), "activity", "fishing", "reason", "일괄 지시 시험"), adminHeaders);
        assertThat(bulk.status()).isEqualTo(200);
        assertThat(bulk.body()).containsEntry("count", 1);
        assertThat(api().send("GET", "/api/v1/agent/control", null, a).body()).containsEntry("activity", "fishing");

        assertThat(api().sendWithHeaders("POST", "/api/v1/admin/agents/command",
                Map.of("playerIds", List.of(agentPlayer), "text", "코엑스로 가", "reason", "자연어 시험"), adminHeaders).status()).isEqualTo(503);
        when(brain.available()).thenReturn(true);
        when(brain.think(anyString(), anyString())).thenReturn(Optional.of("{\"place\":\"coex\"}"));
        Res command = api().sendWithHeaders("POST", "/api/v1/admin/agents/command",
                Map.of("playerIds", List.of(agentPlayer), "text", "코엑스로 가", "reason", "자연어 시험"), adminHeaders);
        assertThat(command.status()).isEqualTo(200);
        assertThat(api().send("GET", "/api/v1/agent/control", null, a).body()).containsEntry("activity", "place:coex");

        // 실행기 설정 (출퇴근 · 켜기/끄기): 저장하면 실행기가 control 로 받고, 지시는 건드리지 않는다
        assertThat(api().sendWithHeaders("POST", "/api/v1/admin/agents/" + agentPlayer + "/control",
                Map.of("activity", "fishing", "reason", "설정 시험 전 지시"), adminHeaders).status()).isEqualTo(200);
        Res saved = api().sendWithHeaders("POST", "/api/v1/admin/agents/" + agentPlayer + "/control",
                Map.of("settings", Map.of("commute", Map.of("mode", "fixed", "minute", 30, "backMinutes", 5)), "reason", "출퇴근 시험"), adminHeaders);
        assertThat(saved.status()).isEqualTo(200);
        @SuppressWarnings("unchecked")
        Map<String, Object> got = (Map<String, Object>) api().send("GET", "/api/v1/agent/control", null, a).body();
        assertThat(got).containsEntry("activity", "fishing");
        @SuppressWarnings("unchecked")
        Map<String, Object> commute = (Map<String, Object>) ((Map<String, Object>) got.get("settings")).get("commute");
        assertThat(commute).containsEntry("mode", "fixed").containsEntry("minute", 30).containsEntry("backMinutes", 5);
        assertThat(api().sendWithHeaders("POST", "/api/v1/admin/agents/" + agentPlayer + "/control",
                Map.of("settings", Map.of("enabled", false), "reason", "끄기 시험"), adminHeaders).status()).isEqualTo(200);
        @SuppressWarnings("unchecked")
        Map<String, Object> merged = (Map<String, Object>) ((Map<String, Object>) api().send("GET", "/api/v1/agent/control", null, a).body()).get("settings");
        assertThat(merged).containsEntry("enabled", false).containsKey("commute");
        assertThat(api().sendWithHeaders("POST", "/api/v1/admin/agents/" + agentPlayer + "/control",
                Map.of("settings", Map.of("commute", Map.of("mode", "fixed", "minute", 99)), "reason", "잘못된 설정"), adminHeaders).status()).isEqualTo(400);
        assertThat(api().sendWithHeaders("POST", "/api/v1/admin/agents/" + agentPlayer + "/control",
                Map.of("settings", Map.of("weird", 1), "reason", "모르는 설정"), adminHeaders).status()).isEqualTo(400);
    }

    @Test
    @DisplayName("에이전트 답변: 사람 원문 대신 말투 집계만 참고, 친구는 반말 · 낯선 사람은 존댓말 또는 침묵, 신고한 사람 · LLM 꺼짐 · 실패 · 중복이면 침묵")
    void 공개채팅_말투_답변() {
        String agent = login("agenttesta");
        UUID agentPlayer = player(agent);
        String human = api().newSession();
        UUID humanPlayer = player(human);
        String humanName = (String) api().send("GET", "/api/v1/me", null, human).child("player").get("nickname");
        jdbc.update("""
                INSERT INTO island_chat_history(message_id,player_id,public_id,name,place,text,at)
                VALUES (?,?,?,'일반유저','world','아 그건 좀 웃기네 ㅋㅋ',now())
                """, UUID.randomUUID(), humanPlayer, "p" + UUID.randomUUID());
        jdbc.update("INSERT INTO agent_chat_feedback(agent_player_id,text,positive,created_by) VALUES (?,?,?,?),(?,?,?,?)",
                agentPlayer, "그건 좀 웃기다 ㅋㅋ", true, humanPlayer,
                agentPlayer, "정해진 답만 할게", false, humanPlayer);
        jdbc.update("DELETE FROM agent_utterance_usage"); // 다른 시험이 남긴 최근 에이전트 말과 겹치지 않게

        // LLM 꺼짐: 고정 문장 없이 침묵, 이유만
        when(brain.available()).thenReturn(false);
        Res off = api().send("POST", "/api/v1/agent/chat-reply", Map.of("message", "에이전트A 뭐해?", "speaker", humanName), agent);
        assertThat(off.body()).containsEntry("reason", "LLM_UNAVAILABLE").containsEntry("by", "rule");
        assertThat(off.body().get("reply")).isNull();

        // 친구가 아님 (낯선 사람): 반말 답은 버리고, 존댓말 답만
        when(brain.available()).thenReturn(true);
        when(brain.think(anyString(), anyString())).thenReturn(Optional.of("{\"reply\":\"그건 좀 웃기다 ㅋㅋ\"}"));
        Res stranger = api().send("POST", "/api/v1/agent/chat-reply",
                Map.of("message", "이거 봤어?", "speaker", humanName, "recentReplies", List.of(),
                        "persona", Map.of("summary", "시끄러운 단골", "speech", "짧은 반말")), agent);
        assertThat(stranger.body()).containsEntry("relation", "stranger").containsEntry("tone", "polite").containsEntry("reason", "TONE_MISMATCH");
        verify(brain, atLeastOnce()).think(argThat(system -> system.contains("반드시 존댓말")), argThat(prompt -> prompt.contains("말투 집계")
                && !prompt.contains("아 그건 좀 웃기네 ㅋㅋ") && prompt.contains("사람이 좋아한") && prompt.contains("정해진 답만 할게")));
        when(brain.think(anyString(), anyString())).thenReturn(Optional.of("{\"reply\":\"그거 좀 웃기네요 ㅎㅎ\"}"));
        assertThat(api().send("POST", "/api/v1/agent/chat-reply", Map.of("message", "이거 봤어?", "speaker", humanName), agent).body())
                .containsEntry("reply", "그거 좀 웃기네요 ㅎㅎ").containsEntry("by", "ai");

        // 친한 친구: 반말
        jdbc.update("INSERT INTO friendships(requester_id,addressee_id,status,accepted_at) VALUES (?,?,'ACCEPTED',now())", agentPlayer, humanPlayer);
        when(brain.think(anyString(), anyString())).thenReturn(Optional.of("{\"reply\":\"그건 좀 웃기다 ㅋㅋ\"}"));
        Res friend = api().send("POST", "/api/v1/agent/chat-reply", Map.of("message", "이거 봤어?", "speaker", humanName), agent);
        assertThat(friend.body()).containsEntry("relation", "friend").containsEntry("tone", "casual").containsEntry("reply", "그건 좀 웃기다 ㅋㅋ");

        // 다른 에이전트가 최근 2시간 안에 한 말과 같으면 침묵
        api().send("POST", "/api/v1/agent/dialogue/usage", Map.of("intent", "SMALL_TALK", "text", "오늘 물고기 잘 잡히네"), login("agenttestb"));
        when(brain.think(anyString(), anyString())).thenReturn(Optional.of("{\"reply\":\"오늘 물고기 잘 잡히네 ㅋㅋ\"}"));
        assertThat(api().send("POST", "/api/v1/agent/chat-reply", Map.of("message", "뭐해", "speaker", humanName), agent).body())
                .containsEntry("reason", "DUPLICATE");

        // 싫어한 말 · 직원 말투 · LLM 실패
        when(brain.think(anyString(), anyString())).thenReturn(Optional.of("{\"reply\":\"정해진 답만 할게\"}"));
        assertThat(api().send("POST", "/api/v1/agent/chat-reply", Map.of("message", "대답해", "speaker", humanName), agent).body().get("reply")).isNull();
        when(brain.think(anyString(), anyString())).thenReturn(Optional.of("{\"reply\":\"궁금하신 점 있으면 말씀해 주세요\"}"));
        assertThat(api().send("POST", "/api/v1/agent/chat-reply", Map.of("message", "고쳐줘", "speaker", humanName), agent).body())
                .containsEntry("reason", "SERVICE_TONE");
        when(brain.think(anyString(), anyString())).thenReturn(Optional.empty());
        assertThat(api().send("POST", "/api/v1/agent/chat-reply", Map.of("message", "뭐해", "speaker", humanName), agent).body())
                .containsEntry("reason", "LLM_FAILED");

        // 그 사람이 이 에이전트를 신고했으면 답하지 않는다
        jdbc.update("INSERT INTO player_reports(reporter_player_id,target_player_id,type) VALUES (?,?,'CHAT')", humanPlayer, agentPlayer);
        assertThat(api().send("POST", "/api/v1/agent/chat-reply", Map.of("message", "뭐해", "speaker", humanName), agent).body())
                .containsEntry("relation", "blocked").containsEntry("reason", "BLOCKED");

        // 먼저 거는 말: 메시지 없이 LLM 한마디
        when(brain.think(anyString(), anyString())).thenReturn(Optional.of("{\"reply\":\"바람 좋다\"}"));
        assertThat(api().send("POST", "/api/v1/agent/chat-reply", Map.of("opener", true, "activity", "fishing", "place", "world"), agent).body())
                .containsEntry("reply", "바람 좋다");

        when(brain.think(anyString(), anyString())).thenReturn(Optional.of(
                "{\"a1\":\"오늘 뭐 하지\",\"b1\":\"코엑스나 갈까\",\"a2\":\"ㅇㅋ 가보자\"}"));
        Res dialogue = api().send("POST", "/api/v1/agent/dialogue",
                Map.of("self", Map.of("summary", "활발함", "speech", "반말"),
                        "partner", Map.of("summary", "차분함", "speech", "반말"), "recent", List.of()), agent);
        assertThat(dialogue.status()).isEqualTo(200);
        assertThat(dialogue.body()).containsEntry("by", "ai");
        assertThat(dialogue.list("script")).hasSize(3);
    }

    @Test
    @DisplayName("관리자 · 에이전트 · 실험 봇은 계정 유형으로 제외하고 오래 플레이한 실제 유저 가중 5개 스탯을 만든다")
    void 실제_유저_행동패턴() {
        String admin = api().newSession();
        UUID adminPlayer = player(admin);
        jdbc.update("UPDATE accounts SET role='ADMIN' WHERE id=(SELECT account_id FROM players WHERE id=?)", adminPlayer);
        long before = number(api().send("GET", "/api/v1/admin/agents/human-patterns?days=30", null, admin), "eligibleUsers");

        String humanCookie = api().newSession();
        UUID human = player(humanCookie);
        String agentCookie = login("agenttesta");
        UUID agent = player(agentCookie);
        String botCookie = login("botr9876", "botr9876");
        UUID bot = player(botCookie);
        addSessions(adminPlayer, false);
        addSessions(human, true);
        addSessions(agent, false);
        addSessions(bot, false);

        Res response = api().send("GET", "/api/v1/admin/agents/human-patterns?days=30", null, admin);
        assertThat(response.status()).isEqualTo(200);
        assertThat(response.body()).containsKeys("windowDays", "sample", "session", "schedules", "behaviorSignals",
                "learnedStats", "favoritePlaces", "minigames", "transitions", "privacy");
        assertThat(number(response, "eligibleUsers")).isEqualTo(before + 1); // 관리자도 학습 표본에서 뺀다 (계정 유형 REAL_USER 만)
        assertThat(response.child("sample")).containsEntry("highPlayWeight", 3);
        assertThat(response.child("privacy")).containsEntry("identifiersReturned", false)
                .containsEntry("chatTextRead", false).containsEntry("agentAccountsExcluded", true)
                .containsEntry("experimentAccountsExcluded", true).containsEntry("adminAccountsIncluded", false);
        assertThat(response.body().toString()).doesNotContain(human.toString()).doesNotContain(agent.toString()).doesNotContain(bot.toString());
        assertThat(response.list("learnedStats")).hasSize(5);
        assertThat(response.list("learnedStats").toString()).contains("life", "story", "minigame", "social", "explore", "randomMin", "randomMax");
        assertThat(response.list("behaviorSignals").toString()).contains("minigame").contains("social");
        assertThat(response.list("favoritePlaces").toString()).contains("WORLD").contains("MINI:kart");
        assertThat(response.list("transitions").toString()).contains("WORLD").contains("MINI:kart");
    }

    private UUID player(String cookie) {
        return UUID.fromString((String) api().send("GET", "/api/v1/me", null, cookie).child("player").get("id"));
    }

    private static long number(Res response, String sampleKey) {
        @SuppressWarnings("unchecked")
        Map<String, Object> sample = (Map<String, Object>) response.body().get("sample");
        return ((Number) sample.get(sampleKey)).longValue();
    }

    private void addSessions(UUID player, boolean activity) {
        for (int i = 0; i < 2; i++) {
            UUID session = UUID.randomUUID();
            jdbc.update("""
                    INSERT INTO play_sessions(id,instance_id,player_id,started_at,last_seen_at,ended_at,end_reason)
                    VALUES (?,?,?,now()-make_interval(hours=>?),now()-make_interval(hours=>?)+interval '10 minutes',
                            now()-make_interval(hours=>?)+interval '10 minutes','CLOSE')
                    """, session, UUID.randomUUID(), player, i + 2, i + 2, i + 2);
            jdbc.update("""
                    INSERT INTO place_visits(session_id,player_id,place_kind,place_ref,entered_at,left_at)
                    VALUES (?,?,'WORLD',null,now()-make_interval(hours=>?),now()-make_interval(hours=>?)+interval '5 minutes'),
                           (?,?,'MINI','kart',now()-make_interval(hours=>?)+interval '5 minutes',now()-make_interval(hours=>?)+interval '10 minutes')
                    """, session, player, i + 2, i + 2, session, player, i + 2, i + 2);
        }
        if (!activity) return;
        for (int i = 0; i < 2; i++) {
            jdbc.update("""
                    INSERT INTO minigame_runs(id,player_id,game_id,seed,started_at,status,submitted_at,score)
                    VALUES (?,?, 'kart',1,now()-interval '1 hour','ACCEPTED',now()-interval '59 minutes',100)
                    """, UUID.randomUUID(), player);
        }
        for (int i = 0; i < 5; i++) {
            jdbc.update("""
                    INSERT INTO island_chat_history(message_id,player_id,public_id,name,place,text,at)
                    VALUES (?,?,?,'테스트','world','원문은 분석하지 않음',now()-interval '1 hour')
                    """, UUID.randomUUID(), player, "p" + UUID.randomUUID());
        }
    }
}
