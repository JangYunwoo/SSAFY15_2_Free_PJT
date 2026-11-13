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
import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.AdminFixtures.Who;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

/** 숫자 꼬리 닉네임 정리 · 외국인 비율 (작업지시 5번): 미리보기는 안 바꾸고, 적용은 닉네임만 바꾸며 id · 로그인 id 는 그대로 · 감사 기록 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AgentIdentityAdminApiTest {

    @Value("${local.server.port}")
    private int port;

    @Autowired
    private JdbcTemplate jdbc;

    @MockitoBean
    private NpcThinkBridge brain;

    @Test
    @SuppressWarnings("unchecked")
    @DisplayName("미리보기 → 적용: 끝 숫자를 떼고, id · 로그인 id 그대로, 카드 닉네임도 같이, 감사 1행 · 정체성 요약")
    void 정리() {
        ApiClient api = new ApiClient(port);
        // 짧은 무작위 이름은 공유 DB 의 기존 이름과 비슷해 strip 대신 new 가 될 수 있다.
        String base = "정리회귀검증";
        List<String> existingNames = jdbc.queryForList(
                "SELECT nickname FROM players UNION SELECT nickname FROM agent_cards", String.class);
        assertThat(AgentNicknames.rejection(base, existingNames)).as("숫자를 뗀 이름은 충돌 없이 쓸 수 있어야 한다").isNull();
        String nick = base + "77";
        String loginId = "nc" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        jdbc.update("INSERT INTO agent_cards(login_id,nickname,card) VALUES (?,?,CAST(? AS jsonb))", loginId, nick, "{\"nickname\":\"" + nick + "\"}");
        api.send("POST", "/api/v1/auth/signup", Map.of("loginId", loginId, "password", "testpassword1", "nickname", nick), null);
        UUID id = jdbc.queryForObject("SELECT p.id FROM players p JOIN auth_identities ai ON ai.account_id=p.account_id WHERE ai.provider_subject=?",
                UUID.class, loginId);

        AdminFixtures fx = new AdminFixtures(api, jdbc);
        Who admin = fx.admin();
        Res preview = fx.call(admin, "GET", "/api/v1/admin/agents/nicknames/digit-tail?seed=3", null);
        Map<String, Object> mine = ((List<Map<String, Object>>) preview.body().get("items")).stream()
                .filter(x -> id.toString().equals(String.valueOf(x.get("playerId")))).findFirst().orElseThrow();
        assertThat(mine).containsEntry("rule", "strip").containsEntry("proposed", base);
        assertThat(jdbc.queryForObject("SELECT nickname FROM players WHERE id=?", String.class, id)).as("미리보기는 안 바꿈").isEqualTo(nick);

        Res applied = fx.call(admin, "POST", "/api/v1/admin/agents/nicknames/digit-tail/apply", Map.of("seed", 3, "playerIds", List.of(id.toString())));
        assertThat(applied.status()).isEqualTo(200);
        assertThat(((Number) applied.body().get("renamed")).intValue()).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT nickname FROM players WHERE id=?", String.class, id)).isEqualTo(base);
        assertThat(jdbc.queryForObject("SELECT nickname FROM agent_cards WHERE login_id=?", String.class, loginId)).isEqualTo(base);
        assertThat(jdbc.queryForObject("SELECT card->>'nickname' FROM agent_cards WHERE login_id=?", String.class, loginId)).isEqualTo(base);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM auth_identities WHERE provider_subject=?", Long.class, loginId)).as("로그인 id 그대로").isEqualTo(1L);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM admin_actions WHERE admin_player_id=? AND action='AGENT_NICKNAME_CLEANUP'", Long.class,
                admin.playerId())).isEqualTo(1L);

        Res identity = fx.call(admin, "GET", "/api/v1/admin/agents/identity", null);
        assertThat(identity.body()).containsKeys("cards", "foreign", "foreignShare", "foreignTarget", "foreignTargetCount", "nextForeignChance", "digitTail");
        assertThat(((Number) identity.body().get("foreignTarget")).doubleValue()).isEqualTo(0.30);
        assertThat(fx.call(fx.member(), "GET", "/api/v1/admin/agents/identity", null).status()).isEqualTo(403);
    }
}
