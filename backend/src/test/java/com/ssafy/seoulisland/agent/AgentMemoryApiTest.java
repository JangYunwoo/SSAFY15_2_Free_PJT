package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.argThat;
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

/** 기억 분리와 정확한 회상 (로드맵 5단계) */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "app.agents.login-ids=agenttesta,agenttestb")
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AgentMemoryApiTest {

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
        String loginId = "mm" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        jdbc.update("INSERT INTO agent_cards(login_id,nickname,card) VALUES (?,?,CAST(? AS jsonb))", loginId, nickname, "{}");
        api().send("POST", "/api/v1/auth/signup", Map.of("loginId", loginId, "password", "testpassword1", "nickname", nickname), null);
        Res r = api().send("POST", "/api/v1/auth/login", Map.of("loginId", loginId, "password", "testpassword1"), null);
        assertThat(r.cookie()).isNotNull();
        return r.cookie();
    }

    private UUID player(String session) {
        return UUID.fromString((String) api().send("GET", "/api/v1/me", null, session).child("player").get("id"));
    }

    private static Map<String, Object> mem(String kind, String origin, String subject, String content, Integer importance) {
        Map<String, Object> m = new HashMap<>();
        m.put("kind", kind);
        m.put("origin", origin);
        m.put("subject", subject);
        m.put("content", content);
        if (importance != null) m.put("importance", importance);
        return m;
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> memories(Res r) {
        return (List<Map<String, Object>>) r.body().get("memories");
    }

    @Test
    @DisplayName("민감한 말은 저장하지 않고, 상대 관련 · 질문 관련 기억이 위로 오며, 사실은 원장에서 다시 읽고 다르면 stale")
    void 저장과_회상() {
        String a = agent("기억하나");
        String friendSession = api().newSession();
        String friendName = (String) api().send("GET", "/api/v1/me", null, friendSession).child("player").get("nickname");

        Res secret = api().send("POST", "/api/v1/agent/memories", mem("conversation", "claim", "chat.private", "내 번호 010-1234-5678 저장해", 2), a);
        assertThat(secret.body()).containsEntry("stored", false).containsEntry("reason", "sensitive");
        assertThat(api().send("POST", "/api/v1/agent/memories", mem("summary", "direct", "day.summary", "AI 가 쓴 요약", 3), a).status())
                .as("AI 요약은 ai 출처로만").isEqualTo(400);

        Map<String, Object> withFriend = mem("relation", "direct", "person.play", "같이 낚시를 했다", 5);
        withFriend.put("counterpartName", friendName);
        assertThat(api().send("POST", "/api/v1/agent/memories", withFriend, a).body()).containsEntry("stored", true);
        api().send("POST", "/api/v1/agent/memories", mem("episode", "direct", "racing.lost", "레이싱에서 졌다", 6), a);
        api().send("POST", "/api/v1/agent/memories", mem("episode", "rumor", "rumor.car", "누가 슈퍼카를 샀다더라", 4), a);
        Map<String, Object> fact = mem("fact", "direct", "asset.home", "집이 두 채 있다", 6);
        fact.put("facts", Map.of("homes", 2));
        api().send("POST", "/api/v1/agent/memories", fact, a);
        api().send("POST", "/api/v1/agent/memories", mem("summary", "ai", "day.summary", "오늘은 낚시를 많이 한 하루", 3), a);

        Res r = api().send("POST", "/api/v1/agent/memories/recall",
                Map.of("query", "낚시 재밌었지", "counterpartName", friendName, "limit", 5), a);
        assertThat(r.status()).isEqualTo(200);
        List<Map<String, Object>> top = memories(r);
        assertThat(top.get(0).get("content")).as("같은 상대 · 관련 있는 기억이 먼저").isEqualTo("같이 낚시를 했다");
        assertThat(top).anySatisfy(m -> {
            assertThat(m.get("content")).isEqualTo("오늘은 낚시를 많이 한 하루");
            assertThat(m.get("trust")).isEqualTo("interpretation");
        });
        assertThat(top).anySatisfy(m -> {
            assertThat(m.get("content")).isEqualTo("집이 두 채 있다");
            assertThat(m.get("trust")).as("원장에는 집이 없다").isEqualTo("stale");
        });
        assertThat(top).anySatisfy(m -> assertThat(m.get("trust")).isEqualTo("rumor"));
        assertThat(r.body()).containsKeys("facts", "procedures", "verifiedEvents");
        assertThat(jdbc.queryForObject("SELECT max(recall_count) FROM agent_memories WHERE player_id=?", Integer.class, player(a))).isEqualTo(1);

        jdbc.update("UPDATE agent_memories SET expires_at = now() - interval '1 minute' WHERE player_id=? AND kind='summary'", player(a));
        assertThat(memories(api().send("POST", "/api/v1/agent/memories/recall", Map.of("query", "낚시"), a)))
                .as("만료된 기억은 꺼내지 않는다").noneMatch(m -> "summary".equals(m.get("kind")));
    }

    @Test
    @DisplayName("절차 기억은 행동 기록에서 활동별 성공 · 실패로 계산한다")
    void 절차기억() {
        String a = agent("기억둘");
        for (String status : List.of("DONE", "DONE", "FAILED")) {
            api().send("POST", "/api/v1/agent/actions", Map.of("actionKey", UUID.randomUUID().toString(), "activity", "farming",
                    "source", "rule", "status", status, "failureCode", "FAILED".equals(status) ? "TRAVEL_FAILED" : "NONE"), a);
        }
        Res r = api().send("POST", "/api/v1/agent/memories/recall", Map.of("query", "농사", "kinds", List.of("procedure")), a);
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> procedures = (List<Map<String, Object>>) r.body().get("procedures");
        assertThat(procedures).anySatisfy(p -> {
            assertThat(p.get("activity")).isEqualTo("farming");
            assertThat(((Number) p.get("done")).intValue()).isEqualTo(2);
            assertThat(p.get("commonFailure")).isEqualTo("TRAVEL_FAILED");
        });
    }

    @Test
    @DisplayName("관리자는 기억 하나 · 특정 상대에 대한 기억 전부를 지울 수 있고, 채팅 답장은 출처를 붙인 기억을 참고한다")
    void 삭제와_채팅() {
        String a = agent("기억셋");
        UUID agentId = player(a);
        String friendSession = api().newSession();
        Map<String, Object> me = api().send("GET", "/api/v1/me", null, friendSession).child("player");
        String friendName = (String) me.get("nickname");
        UUID friendId = UUID.fromString((String) me.get("id"));
        Map<String, Object> claim = mem("conversation", "claim", "chat.claim", "자기가 어제 우승했다고 했다", 4);
        claim.put("counterpartName", friendName);
        api().send("POST", "/api/v1/agent/memories", claim, a);

        when(brain.available()).thenReturn(true);
        when(brain.think(anyString(), anyString())).thenReturn(Optional.of("{\"reply\":\"오 진짜?\"}"));
        api().send("POST", "/api/v1/agent/chat-reply", Map.of("message", "나 어제 우승한 거 기억나?", "speaker", friendName), a);
        verify(brain).think(anyString(), argThat(user -> user.contains("상대가 한 말: 자기가 어제 우승했다고 했다")));

        String admin = api().newSession();
        jdbc.update("UPDATE accounts SET role = 'ADMIN' WHERE id = (SELECT account_id FROM players WHERE id = ?)", player(admin));
        Res csrf = api().send("GET", "/api/v1/auth/csrf", null, admin);
        Map<String, String> headers = Map.of("Cookie", admin, (String) csrf.body().get("headerName"), (String) csrf.body().get("token"));
        Res list = api().sendWithHeaders("GET", "/api/v1/admin/agents/" + agentId + "/memories", null, headers);
        assertThat(memories(list)).hasSize(1);
        Res forget = api().sendWithHeaders("DELETE", "/api/v1/admin/agents/" + agentId + "/memories?counterpartId=" + friendId
                + "&reason=" + java.net.URLEncoder.encode("본인 요청으로 삭제", java.nio.charset.StandardCharsets.UTF_8), null, headers);
        assertThat(forget.status()).isEqualTo(200);
        assertThat(forget.body()).containsEntry("deleted", 1);
        assertThat(api().send("GET", "/api/v1/admin/agents/" + agentId + "/memories", null, api().newSession()).status()).isEqualTo(403);
    }
}
