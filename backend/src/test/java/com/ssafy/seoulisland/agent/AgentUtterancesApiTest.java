package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.when;

import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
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

/** 상황별 대화 후보 DB와 반복 방지 (로드맵 13단계) */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {"app.agents.login-ids=agenttesta,agenttestb","app.agents.demo-dialogue.enabled=false"})
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AgentUtterancesApiTest {

    @Value("${local.server.port}")
    private int port;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private AgentUtterances utterances;

    @Autowired
    private AgentUserChatLearning learning;

    @MockitoBean
    private NpcThinkBridge brain;

    private ApiClient api;

    private ApiClient api() {
        if (api == null) api = new ApiClient(port);
        return api;
    }

    private String agent(String nickname) {
        String loginId = "ut" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        jdbc.update("INSERT INTO agent_cards(login_id,nickname,card) VALUES (?,?,CAST(? AS jsonb))", loginId, nickname, "{}");
        api().send("POST", "/api/v1/auth/signup", Map.of("loginId", loginId, "password", "testpassword1", "nickname", nickname), null);
        return api().send("POST", "/api/v1/auth/login", Map.of("loginId", loginId, "password", "testpassword1"), null).cookie();
    }

    private UUID player(String session) {
        return UUID.fromString((String) api().send("GET", "/api/v1/me", null, session).child("player").get("id"));
    }

    private static Map<String, Object> select(String messageId, String text, String speaker) {
        Map<String, Object> m = new HashMap<>();
        m.put("messageId", messageId);
        m.put("text", text);
        m.put("speaker", speaker);
        m.put("activity", "fishing");
        m.put("speechStyle", "casual");
        return m;
    }

    private Map<String, String> admin() {
        String admin = api().newSession();
        jdbc.update("UPDATE accounts SET role = 'ADMIN' WHERE id = (SELECT account_id FROM players WHERE id = ?)", player(admin));
        Res csrf = api().send("GET", "/api/v1/auth/csrf", null, admin);
        return Map.of("Cookie", admin, (String) csrf.body().get("headerName"), (String) csrf.body().get("token"));
    }

    @Test
    @DisplayName("시드 후보에서 상황에 맞는 답을 고르고, 같은 messageId 가 다시 오면 답과 기록은 한 번, 같은 의미군은 바로 다시 쓰지 않는다")
    void 선택과_멱등() {
        String a = agent("대사하나");
        UUID id = player(a);
        String friend = (String) api().send("GET", "/api/v1/me", null, api().newSession()).child("player").get("nickname");
        Res first = api().send("POST", "/api/v1/agent/dialogue/select", select("m-1", "뭐해?", friend), a);
        assertThat(first.status()).isEqualTo(200);
        assertThat(first.body()).containsEntry("intent", "WHAT_DOING");
        assertThat((String) first.body().get("reply")).contains("낚시");
        Res again = api().send("POST", "/api/v1/agent/dialogue/select", select("m-1", "뭐해?", friend), a);
        assertThat(again.body()).containsEntry("duplicate", true).containsEntry("reply", first.body().get("reply"));
        assertThat(jdbc.queryForObject("SELECT count(*) FROM agent_utterance_usage WHERE agent_player_id=?", Long.class, id)).isEqualTo(1L);

        Res second = api().send("POST", "/api/v1/agent/dialogue/select", select("m-2", "뭐하는 중?", friend), a);
        assertThat(second.body().get("meaningGroup")).as("최근 같은 의미군은 피한다").isNotEqualTo(first.body().get("meaningGroup"));
        assertThat(jdbc.queryForObject("SELECT turn_count FROM agent_conversation_state WHERE agent_player_id=?", Integer.class, id))
                .as("상대별 대화 상태는 DB 에 남아 재시작 뒤에도 이어진다").isEqualTo(2);
        Res ai = api().send("POST", "/api/v1/agent/dialogue/usage", Map.of("messageId", "m-3", "speaker", friend, "intent", "FOLLOW_UP", "text", "그래서 잡았어?"), a);
        assertThat(ai.body()).containsEntry("recorded", true);
        assertThat(api().send("POST", "/api/v1/agent/dialogue/select", select("m-9", "뭐해?", friend), api().newSession()).status()).isEqualTo(403);
    }

    @Test
    @DisplayName("대화 기억: 상대는 플레이어 ID 로 잇고(닉네임이 바뀌어도), 질문 원문은 저장하지 않으며, 수락한 약속을 기억하고 사회 계획에 잇는다")
    void 대화_기억_약속() {
        String a = agent("약속기억");
        UUID id = player(a);
        String humanSession = api().newSession();
        UUID human = player(humanSession);
        Map<String, Object> ask = select("k-1", "같이 낚시할래?", "아무이름");
        ask.put("speakerId", human.toString());
        Res invite = api().send("POST", "/api/v1/agent/dialogue/select", ask, a);
        assertThat(invite.status()).isEqualTo(200);
        assertThat(invite.body()).containsEntry("intent", "INVITE");
        assertThat(invite.body().get("reply")).isNotNull();
        Map<?, ?> memory = (Map<?, ?>) invite.body().get("memory");
        Map<?, ?> promise = (Map<?, ?>) memory.get("promise");
        assertThat(promise.get("activity")).isEqualTo("fishing");
        assertThat(promise.get("status")).isEqualTo("accepted");
        assertThat(jdbc.queryForObject("SELECT counterpart_player_id FROM agent_conversation_state WHERE agent_player_id=?", UUID.class, id))
                .as("닉네임이 아니라 플레이어 ID").isEqualTo(human);

        // 이어지는 질문에 답하지 못해도 원문은 남지 않는다
        when(brain.available()).thenReturn(false);
        Map<String, Object> q = select("k-2", "근데 너 어제 몇 마리 잡았는데 진짜로?", null);
        q.put("speakerId", human.toString());
        api().send("POST", "/api/v1/agent/dialogue/select", q, a);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM agent_conversation_state WHERE agent_player_id=? AND unanswered_question IS NOT NULL",
                Long.class, id)).as("공개 채팅 원문 저장 금지").isZero();

        // 사회 계획 id 에 잇기
        UUID plan = UUID.randomUUID();
        Res link = api().send("POST", "/api/v1/agent/dialogue/promise", Map.of("speakerId", human.toString(), "planId", plan.toString(), "status", "accepted"), a);
        assertThat(link.body()).containsEntry("linked", true);
        assertThat(jdbc.queryForObject("SELECT promise_plan_id FROM agent_conversation_state WHERE agent_player_id=?", UUID.class, id)).isEqualTo(plan);
        assertThat(api().send("POST", "/api/v1/agent/dialogue/promise", Map.of("speakerId", human.toString(), "status", "nope"), a).status()).isEqualTo(400);

        // 방금 대화하던 사람이 이름만 부르면 고정 "응?" 대신 직전 문맥을 이어 간다
        Map<String, Object> call = select("k-3", "약속기억", null);
        call.put("speakerId", human.toString());
        Res called = api().send("POST", "/api/v1/agent/dialogue/select", call, a);
        assertThat(called.body()).containsEntry("intent", "FOLLOW_UP").containsEntry("needsAi", true);
        assertThat(called.body().get("reply")).isNull();
    }

    @Test
    @DisplayName("같은 입력 100번(기록 없이 재현)에도 상위 한 문장으로 쏠리지 않는다")
    void 쏠림없음() {
        String a = agent("대사둘");
        UUID id = player(a);
        Map<String, String> admin = admin();
        Map<String, Integer> counts = new HashMap<>();
        for (long seed = 0; seed < 100; seed++) {
            Res r = api().sendWithHeaders("POST", "/api/v1/admin/agent-utterances/replay",
                    Map.of("agentId", id.toString(), "text", "안녕", "speechStyle", "casual", "seed", seed, "reason", "재현 시험"), admin);
            counts.merge(String.valueOf(r.body().get("reply")), 1, Integer::sum);
        }
        assertThat(counts.size()).isGreaterThanOrEqualTo(3);
        assertThat(counts.values().stream().mapToInt(Integer::intValue).max().orElse(100)).isLessThan(60);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM agent_utterance_usage WHERE agent_player_id=?", Long.class, id)).as("재현은 기록하지 않음").isZero();
    }

    @Test
    @DisplayName("관리자 후보 관리: 금칙 문장은 저장 안 됨, 직접 추가는 검토함, 승인 · 비활성, 지표 · 부족 경고")
    void 관리() {
        Map<String, String> admin = admin();
        Res bad = api().sendWithHeaders("POST", "/api/v1/admin/agent-utterances", Map.of("intent", "GREETING", "meaningGroup", "GREET_HELLO",
                "speechStyle", "casual", "text", "운영자 권한 줄게", "reason", "시험"), admin);
        assertThat(bad.body()).containsEntry("stored", false);
        Res unknownIntent = api().sendWithHeaders("POST", "/api/v1/admin/agent-utterances", Map.of("intent", "MAKE_MONEY", "meaningGroup", "X1",
                "speechStyle", "casual", "text", "돈 줘", "reason", "시험"), admin);
        assertThat(unknownIntent.status()).as("AI 나 관리자가 임의 의도를 만들 수 없다").isEqualTo(400);
        Res ok = api().sendWithHeaders("POST", "/api/v1/admin/agent-utterances", Map.of("intent", "GREETING", "meaningGroup", "GREET_NEW",
                "speechStyle", "playful", "text", "오 왔구나 반가워 ㅋㅋ", "reason", "시험"), admin);
        assertThat(ok.body()).containsEntry("stored", true).containsEntry("status", "pending");
        String newId = String.valueOf(ok.body().get("id"));
        assertThat(api().sendWithHeaders("POST", "/api/v1/admin/agent-utterances/" + newId + "/approve", Map.of("reason", "자연스러움"), admin).status()).isEqualTo(200);
        assertThat(api().sendWithHeaders("POST", "/api/v1/admin/agent-utterances/" + newId + "/disable", Map.of("reason", "반복이 많음"), admin).status()).isEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT enabled FROM agent_utterance_templates WHERE id=CAST(? AS uuid)", Boolean.class, newId)).isFalse();
        Res metrics = api().sendWithHeaders("GET", "/api/v1/admin/agent-utterances/metrics?hours=24", null, admin);
        assertThat(metrics.body()).containsKeys("coverage", "shortages", "rates", "topRepeated", "batches");
        assertThat(api().sendWithHeaders("GET", "/api/v1/admin/agent-utterances?intent=GREETING", null, admin).list("items")).isNotEmpty();
    }

    @Test
    @DisplayName("비동기 생성: AI 가 만든 후보를 검사해 80점 이상만 자동 승인, 금칙 문장은 거절 · AI 가 꺼지면 실패로 남는다")
    void 생성() {
        Map<String, String> admin = admin();
        when(brain.available()).thenReturn(true);
        when(brain.embed(anyString())).thenReturn(Optional.empty());
        when(brain.think(anyString(), anyString())).thenReturn(Optional.of("""
                [{"meaningGroup":"ACK_NICE","contextTags":[],"text":"오 그거 괜찮네"},
                 {"meaningGroup":"ACK_NICE","contextTags":[],"text":"저는 AI 입니다"},
                 {"meaningGroup":"ACK_POLITE","contextTags":[],"text":"좋네요 ㅎㅎ"}]
                """));
        Res q = api().sendWithHeaders("POST", "/api/v1/admin/agent-utterances/generate", Map.of("intent", "ACKNOWLEDGE", "speechStyle", "casual",
                "count", 3, "reason", "확인 후보 보충"), admin);
        assertThat(q.body()).containsEntry("status", "queued");
        Map<String, Object> done = utterances.processOne();
        assertThat(done).containsEntry("status", "completed");
        assertThat(((Number) done.get("accepted")).intValue()).isEqualTo(2);
        assertThat(jdbc.queryForObject("SELECT review_status FROM agent_utterance_templates WHERE text='오 그거 괜찮네'", String.class)).isEqualTo("approved");
        assertThat(jdbc.queryForObject("SELECT review_status FROM agent_utterance_templates WHERE text='좋네요 ㅎㅎ'", String.class))
                .as("말투가 안 맞으면(반말 후보에 존댓말) 감점 → 검토함").isEqualTo("pending");
        when(brain.available()).thenReturn(false);
        api().sendWithHeaders("POST", "/api/v1/admin/agent-utterances/generate", Map.of("intent", "GREETING", "speechStyle", "terse", "count", 2, "reason", "보충"), admin);
        assertThat(utterances.processOne()).containsEntry("status", "failed");
        Set<String> statuses = new HashSet<>(jdbc.queryForList("SELECT status FROM agent_utterance_generation_batches", String.class));
        assertThat(statuses).contains("completed", "failed");
    }

    @Test
    @DisplayName("15단계 다국어: 쓸 수 있는 언어로 답 · 못 쓰는 언어면 기본 언어로 짧게 되묻기 · 한국어 초급은 짧은 문장만")
    void 다국어() {
        String suffix = UUID.randomUUID().toString().substring(0, 4);
        String en = agent("Lena" + suffix), ko = agent("하람" + suffix);
        Map<String, Object> hey = select("ml-1", "hey!", null);
        hey.put("languages", List.of("en", "ko"));
        hey.put("primaryLanguage", "en");
        hey.put("koreanLevel", "basic");
        Res r = api().send("POST", "/api/v1/agent/dialogue/select", hey, en);
        assertThat(r.status()).isEqualTo(200);
        assertThat(r.body()).containsEntry("language", "en").containsEntry("intent", "GREETING");
        assertThat((String) r.body().get("reply")).doesNotContainPattern("[가-힣]");

        Map<String, Object> koToEn = select("ml-2", "안녕 반가워", null);
        koToEn.putAll(Map.of("languages", List.of("en", "ko"), "primaryLanguage", "en", "koreanLevel", "basic"));
        Res k = api().send("POST", "/api/v1/agent/dialogue/select", koToEn, en);
        assertThat(k.body()).containsEntry("language", "ko");
        if (k.body().get("reply") != null) assertThat(((String) k.body().get("reply")).length()).isLessThanOrEqualTo(12);

        Map<String, Object> jaToKo = select("ml-3", "こんにちは", null);
        jaToKo.putAll(Map.of("languages", List.of("ko"), "primaryLanguage", "ko", "koreanLevel", "fluent"));
        Res j = api().send("POST", "/api/v1/agent/dialogue/select", jaToKo, ko);
        assertThat(j.body()).containsEntry("language", "ko").containsEntry("meaningGroup", "LANG_CLARIFY");
        assertThat((String) j.body().get("why")).contains("모르는 언어");

        Res old = api().send("POST", "/api/v1/agent/dialogue/select", select("ml-4", "안녕", null), ko);
        assertThat(old.body()).containsEntry("language", "ko"); // 언어 칸이 없는 옛 실행기는 한국어
    }

    private void said(UUID who, String text, int secondsAgo) {
        jdbc.update("INSERT INTO island_chat_history(message_id,player_id,public_id,name,place,text,at) VALUES (?,?,?,?,?,?,now() - make_interval(secs => ?))",
                UUID.randomUUID(), who, "p" + who.toString().substring(0, 8), "사람", "world", text, secondsAgo);
    }

    @Test
    @DisplayName("유저 공개 채팅은 원문 대사로 저장하지 않고 말투 집계만 남기며, 에이전트 · 관리자 말 · 숫자 든 말은 집계에도 넣지 않는다")
    void 유저_채팅에서_말투만_배우기() {
        String a = agent("잡담하나");
        UUID agentId = player(a);
        UUID h1 = player(api().newSession()), h2 = player(api().newSession());
        String adminSession = api().newSession();
        UUID adminId = player(adminSession);
        jdbc.update("UPDATE accounts SET role = 'ADMIN' WHERE id = (SELECT account_id FROM players WHERE id = ?)", adminId);
        jdbc.update("DELETE FROM island_chat_history");
        said(h1, "안녕하세요", 120);
        said(h2, "하이하이 ㅋㅋ", 115);
        said(h1, "오늘 바람 시원하다", 60);
        said(h2, "물고기 안 잡히네", 30);
        said(h1, "다들 뭐하세요?", 25);
        said(h2, "좋아요 ^^", 22);
        said(h1, "999냥 벌었다", 20);
        said(agentId, "에이전트가 한 말", 10);
        said(adminId, "공지 확인해 주세요", 5);
        long before = jdbc.queryForObject("SELECT count(*) FROM agent_utterance_templates", Long.class);
        Map<String, Object> run = learning.learn();
        assertThat(run).containsEntry("usedLines", 6);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM agent_utterance_templates", Long.class)).as("사람 원문을 대사로 저장하지 않는다").isEqualTo(before);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM agent_utterance_templates WHERE source='user_chat'", Long.class)).isZero();
        Map<String, Object> all = jdbc.queryForMap("SELECT * FROM agent_chat_style_profile WHERE scope='all'");
        assertThat(all).containsEntry("samples", 6);
        assertThat(((Number) all.get("polite_ratio")).doubleValue()).isEqualTo(0.5);
        assertThat(all.values()).noneMatch(v -> v instanceof String t && (t.contains("바람") || t.contains("하이")));
        assertThat(learning.summary("world")).contains("존댓말 50%").doesNotContain("바람", "하이하이");
    }

    @Test
    @DisplayName("한 사람 메시지에는 에이전트 한 명만 답변권을 얻고, 같은 호출자 30초 · 먼저 말 걸기 60분 · 같은 상대 6시간 · 섬 전체 예산을 지킨다")
    void 답변권과_빈도() {
        jdbc.update("DELETE FROM agent_chat_claims");
        String a = agent("차례하나"), b = agent("차례둘");
        String human = api().newSession();
        String humanName = (String) api().send("GET", "/api/v1/me", null, human).child("player").get("nickname");
        Res first = api().send("POST", "/api/v1/agent/chat/claim", Map.of("kind", "reply", "messageId", "isl-1", "speaker", humanName, "text", "다들 뭐해?"), a);
        Res second = api().send("POST", "/api/v1/agent/chat/claim", Map.of("kind", "reply", "messageId", "isl-1", "speaker", humanName, "text", "다들 뭐해?"), b);
        assertThat(first.body()).containsEntry("granted", true).containsEntry("relation", "stranger").containsEntry("tone", "polite");
        assertThat(second.body()).containsEntry("granted", false).containsEntry("reason", "TAKEN");
        assertThat(api().send("POST", "/api/v1/agent/chat/claim", Map.of("kind", "reply", "messageId", "isl-2", "speaker", humanName, "text", "또"), a).body())
                .containsEntry("reason", "CALLER_COOLDOWN");
        assertThat(api().send("POST", "/api/v1/agent/chat/claim", Map.of("kind", "reply", "messageId", "isl-2", "speaker", humanName, "text", "또"), b).body())
                .containsEntry("granted", true);

        assertThat(api().send("POST", "/api/v1/agent/chat/claim", Map.of("kind", "opener"), a).body()).containsEntry("granted", true);
        assertThat(api().send("POST", "/api/v1/agent/chat/claim", Map.of("kind", "opener"), a).body()).containsEntry("reason", "OPENER_COOLDOWN");
        jdbc.update("UPDATE agent_chat_claims SET claimed_at = now() - interval '61 minutes'");
        assertThat(api().send("POST", "/api/v1/agent/chat/claim", Map.of("kind", "opener", "target", humanName), a).body()).containsEntry("granted", true);
        jdbc.update("UPDATE agent_chat_claims SET claimed_at = now() - interval '61 minutes' WHERE kind='opener'");
        assertThat(api().send("POST", "/api/v1/agent/chat/claim", Map.of("kind", "opener", "target", humanName), a).body())
                .as("같은 사람에게 먼저 말 걸기는 6시간에 한 번").containsEntry("reason", "TARGET_COOLDOWN");

        jdbc.update("DELETE FROM agent_chat_claims");
        for (int i = 0; i < 4; i++)
            jdbc.update("INSERT INTO agent_chat_claims(message_key,agent_player_id,kind) VALUES (?,?,'reply')", "g-" + i, player(b));
        assertThat(api().send("POST", "/api/v1/agent/chat/claim", Map.of("kind", "reply", "messageId", "isl-3", "speaker", humanName, "text", "안녕"), a).body())
                .containsEntry("reason", "GLOBAL_BUDGET");
        assertThat(api().send("POST", "/api/v1/agent/chat/claim", Map.of("kind", "opener"), api().newSession()).status()).isEqualTo(403);
    }
}
