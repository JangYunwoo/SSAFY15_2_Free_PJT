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

/** 에이전트 카드 관리 (2026-11-09): 이름 목록 · 카드 보기 · 수정 · 삭제 · 여러 장 만들기 · 상세 한 줄 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "app.agents.login-ids=agenttesta,agenttestb")
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AgentCardAdminApiTest {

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

    private UUID player(String session) {
        return UUID.fromString((String) api().send("GET", "/api/v1/me", null, session).child("player").get("id"));
    }

    private Map<String, String> admin() {
        String admin = api().newSession();
        jdbc.update("UPDATE accounts SET role = 'ADMIN' WHERE id = (SELECT account_id FROM players WHERE id = ?)", player(admin));
        Res csrf = api().send("GET", "/api/v1/auth/csrf", null, admin);
        return Map.of("Cookie", admin, (String) csrf.body().get("headerName"), (String) csrf.body().get("token"));
    }

    private static Map<String, Object> card(String nickname) {
        return Map.of("nickname", nickname, "gender", "f", "summary", "차분한 낚시꾼", "speech", "부드러운 존댓말",
                "stats", Map.of("life", 70, "story", 40, "minigame", 30, "social", 40, "explore", 50),
                "likes", List.of("fishing"), "casino", "rarely", "wish", "포근한 집");
    }

    private static String nick(String prefix) {
        return prefix + (char) ('가' + (int) (Math.random() * 500)) + (char) ('나' + (int) (Math.random() * 500));
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> named(Res names, String nickname) {
        return ((List<Map<String, Object>>) names.body().get("agents")).stream().filter(x -> nickname.equals(x.get("nickname"))).findFirst().orElse(null);
    }

    @Test
    @SuppressWarnings("unchecked")
    @DisplayName("여러 장 만들기: 맞는 카드는 만들고 틀린 카드만 이유와 함께 빠진다 → 이름 목록에 보인다")
    void 여러_장_만들기와_이름_목록() {
        Map<String, String> admin = admin();
        String good = nick("가져");
        Res made = api().sendWithHeaders("POST", "/api/v1/admin/agents/import",
                Map.of("cards", List.of(card(good), Map.of("nickname", nick("틀림"))), "reason", "붙여넣기 시험"), admin);
        assertThat(made.status()).isEqualTo(200);
        assertThat(made.body().get("created")).isEqualTo(1);
        assertThat(made.body().get("failed")).isEqualTo(1);
        Map<String, Object> bad = ((List<Map<String, Object>>) made.body().get("results")).get(1);
        assertThat(bad.get("ok")).isEqualTo(false);
        assertThat((String) bad.get("error")).isNotBlank();

        Res names = api().sendWithHeaders("GET", "/api/v1/admin/agents/names", null, admin);
        assertThat(names.status()).isEqualTo(200);
        Map<String, Object> row = named(names, good);
        assertThat(row).isNotNull();
        assertThat(row.get("enabled")).isEqualTo(true);
        assertThat(row.get("playerId")).isNull();

        Res empty = api().sendWithHeaders("POST", "/api/v1/admin/agents/import", Map.of("cards", List.of(), "reason", "빈 목록"), admin);
        assertThat(empty.status()).isEqualTo(400);
    }

    @Test
    @SuppressWarnings("unchecked")
    @DisplayName("카드 수정은 로그인 id 를 그대로 두고, 닉네임이 바뀌면 게임 속 이름도 바꾼다. 틀린 값은 막는다")
    void 카드_수정() {
        Map<String, String> admin = admin();
        String before = nick("수정");
        Map<String, Object> made = (Map<String, Object>) ((List<Object>) api().sendWithHeaders("POST", "/api/v1/admin/agents/import",
                Map.of("cards", List.of(card(before)), "reason", "수정 시험"), admin).body().get("results")).get(0);
        String loginId = (String) made.get("loginId");
        api().send("POST", "/api/v1/auth/signup", Map.of("loginId", loginId, "password", "testpassword1", "nickname", before), null);

        Res got = api().sendWithHeaders("GET", "/api/v1/admin/agents/cards/" + loginId, null, admin);
        assertThat(got.status()).isEqualTo(200);
        assertThat(((Map<String, Object>) got.body().get("card")).get("summary")).isEqualTo("차분한 낚시꾼");
        UUID playerId = UUID.fromString(String.valueOf(got.body().get("playerId")));

        String after = nick("바뀜");
        Map<String, Object> edited = new java.util.LinkedHashMap<>(card(after));
        edited.put("summary", "바뀐 설명");
        Res put = api().sendWithHeaders("PUT", "/api/v1/admin/agents/cards/" + loginId, Map.of("card", edited, "reason", "수정 시험"), admin);
        assertThat(put.status()).isEqualTo(200);
        assertThat(put.body().get("renamed")).isEqualTo(true);
        assertThat(jdbc.queryForObject("SELECT card->>'summary' FROM agent_cards WHERE login_id=?", String.class, loginId)).isEqualTo("바뀐 설명");
        assertThat(jdbc.queryForObject("SELECT card->>'loginId' FROM agent_cards WHERE login_id=?", String.class, loginId)).isEqualTo(loginId);
        assertThat(jdbc.queryForObject("SELECT nickname FROM players WHERE id=?", String.class, playerId)).isEqualTo(after);

        Res row = api().sendWithHeaders("GET", "/api/v1/admin/agents/" + playerId + "/row", null, admin);
        assertThat(row.status()).isEqualTo(200);
        assertThat(row.body().get("nickname")).isEqualTo(after);

        Res invalid = api().sendWithHeaders("PUT", "/api/v1/admin/agents/cards/" + loginId,
                Map.of("card", Map.of("nickname", after), "reason", "틀린 값"), admin);
        assertThat(invalid.status()).isEqualTo(400);
        Res missing = api().sendWithHeaders("PUT", "/api/v1/admin/agents/cards/nobody0000", Map.of("card", card(nick("없음")), "reason", "없음"), admin);
        assertThat(missing.status()).isEqualTo(404);
    }

    @Test
    @DisplayName("삭제는 카드를 지우고 가입한 계정을 닫는다 (이름 목록에서 빠짐) · 사유가 없으면 막는다 · 관리자만")
    void 카드_삭제() {
        Map<String, String> admin = admin();
        String name = nick("삭제");
        @SuppressWarnings("unchecked")
        Map<String, Object> made = (Map<String, Object>) ((List<Object>) api().sendWithHeaders("POST", "/api/v1/admin/agents/import",
                Map.of("cards", List.of(card(name)), "reason", "삭제 시험"), admin).body().get("results")).get(0);
        String loginId = (String) made.get("loginId");
        api().send("POST", "/api/v1/auth/signup", Map.of("loginId", loginId, "password", "testpassword1", "nickname", name), null);

        assertThat(api().sendWithHeaders("DELETE", "/api/v1/admin/agents/cards/" + loginId, null, admin).status()).isEqualTo(400);
        String user = api().newSession();
        assertThat(api().send("GET", "/api/v1/admin/agents/names", null, user).status()).isEqualTo(403);

        Res del = api().sendWithHeaders("DELETE", "/api/v1/admin/agents/cards/" + loginId + "?reason=delete-test", null, admin);
        assertThat(del.status()).isEqualTo(200);
        assertThat(del.body().get("accountClosed")).isEqualTo(true);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM agent_cards WHERE login_id=?", Integer.class, loginId)).isZero();
        assertThat(jdbc.queryForObject("""
                SELECT a.status FROM accounts a JOIN auth_identities ai ON ai.account_id=a.id WHERE ai.provider='LOCAL' AND ai.provider_subject=?
                """, String.class, loginId)).isEqualTo("DELETED");
        assertThat(named(api().sendWithHeaders("GET", "/api/v1/admin/agents/names", null, admin), name)).isNull();
    }
}
