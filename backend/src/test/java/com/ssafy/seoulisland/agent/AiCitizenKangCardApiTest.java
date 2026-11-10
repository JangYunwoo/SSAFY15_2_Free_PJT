package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.file.Files;
import java.nio.file.Path;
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

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * AI 시민 자율계획 프로토타입 0단계 (docs/agents/ai-citizen-kang-baseline.md):
 * 저장소의 강신일 카드(agents/prototype/ai-citizen/kangsinil.card.json)를 기존 관리자 가져오기로 넣으면
 * 새 전용 계정이 생기고, 성격 · 표시 목표가 그대로 남고, 기존 HOME_OWNER 계약(long.home / own_home)으로 목표 원장에 오른다.
 * 다른 사용자 데이터는 바뀌지 않는다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AiCitizenKangCardApiTest {

    private static final JsonMapper JSON = JsonMapper.builder().build();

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

    private static Map<String, Object> kangCard() throws Exception {
        return JSON.readValue(Files.readString(Path.of("../agents/prototype/ai-citizen/kangsinil.card.json")), new TypeReference<>() {
        });
    }

    @Test
    @DisplayName("저장소 카드 그대로 서버 카드 검사를 통과한다: 성격 · 표시 목표 · HOME_OWNER 유지, BUY_HOME 없음")
    @SuppressWarnings("unchecked")
    void 카드_검사() throws Exception {
        Map<String, Object> card = AgentCardRules.normalize(kangCard());
        assertThat(card).containsEntry("nickname", "강신일")
                .containsEntry("personalityType", "CURIOUS")
                .containsEntry("wish", "스스로 집을 마련해")
                .containsEntry("firstGoal", "스스로 집을 마련해")
                .containsEntry("goalTypes", List.of("HOME_OWNER"))
                .containsEntry("casino", "never")
                .containsEntry("loanOk", true);
        assertThat((String) card.get("summary")).contains("탐구적", "독립적", "책임감");
        assertThat(((Map<String, Object>) card.get("stats"))).containsEntry("explore", 80).containsEntry("social", 30);
        assertThat(AgentGoalTypes.CODES).as("같은 뜻의 새 목표 종류를 만들지 않는다").doesNotContain("BUY_HOME").contains("HOME_OWNER");
    }

    @Test
    @DisplayName("관리자 가져오기 → 새 전용 계정 · 다른 사용자 지갑 그대로 → 로그인하면 에이전트 → long.home 목표가 원장에 생긴다")
    @SuppressWarnings("unchecked")
    void 가져오기와_목표() throws Exception {
        Map<String, String> admin = admin();
        // 다시 돌려도 닉네임이 겹치지 않게 이 시험이 만든 것만 지운다
        jdbc.update("DELETE FROM agent_cards WHERE nickname = '강신일'");
        String someone = api().newSession();
        UUID other = player(someone);
        jdbc.update("UPDATE players SET coin_balance = 4321 WHERE id = ?", other);
        Long playersBefore = jdbc.queryForObject("SELECT count(*) FROM players", Long.class);
        Long otherVersion = jdbc.queryForObject("SELECT row_version FROM players WHERE id = ?", Long.class, other);

        Res made = api().sendWithHeaders("POST", "/api/v1/admin/agents/import",
                Map.of("cards", List.of(kangCard()), "reason", "AI 시민 프로토타입 0단계 시험"), admin);
        assertThat(made.status()).isEqualTo(200);
        assertThat(made.body()).containsEntry("created", 1);
        String loginId = (String) ((List<Map<String, Object>>) made.body().get("results")).get(0).get("loginId");
        assertThat(loginId).as("서버가 새 로그인 id 를 만든다").startsWith("agent");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM auth_identities WHERE provider_subject = ?", Long.class, loginId))
                .as("가져오기 전에는 그 아이디의 계정이 없다 (기존 계정 재사용 아님)").isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM players", Long.class)).as("가져오기만으로는 사용자가 늘거나 바뀌지 않는다")
                .isEqualTo(playersBefore);
        assertThat(jdbc.queryForObject("SELECT card->>'wish' FROM agent_cards WHERE login_id = ?", String.class, loginId))
                .isEqualTo("스스로 집을 마련해");

        api().send("POST", "/api/v1/auth/signup", Map.of("loginId", loginId, "password", "testpassword1", "nickname", "강신일"), null);
        String kang = api().send("POST", "/api/v1/auth/login", Map.of("loginId", loginId, "password", "testpassword1"), null).cookie();
        UUID kangId = player(kang);
        assertThat(kangId).isNotEqualTo(other);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM agent_cards WHERE nickname = '강신일'", Long.class)).isEqualTo(1L);

        // 실행기 planner.mjs 가 HOME_OWNER 로 만드는 목표 나무 (GOAL_TYPE_LONGS.HOME_OWNER + expand 의 현금 모으기)
        Map<String, Object> tree = Map.of("goals", List.of(
                Map.of("key", "long.home", "level", "long", "kind", "own_home", "title", "내 집 마련", "doneWhen", Map.of("homesAtLeast", 1), "priority", 90),
                Map.of("key", "mid.home.save.cash", "parentKey", "long.home", "level", "mid", "kind", "save_coins", "title", "데모 주택 현금 2353냥 모으기",
                        "params", Map.of("target", 2353), "doneWhen", Map.of("coinsAtLeast", 2353), "priority", 90)));
        Res put = api().sendWithHeaders("PUT", "/api/v1/agent/goals", tree, Map.of("Cookie", kang));
        assertThat(put.status()).as("강신일 계정은 에이전트로 인정된다").isEqualTo(200);
        Res goals = api().send("GET", "/api/v1/agent/goals", null, kang);
        Map<String, Object> home = ((List<Map<String, Object>>) goals.body().get("goals")).stream()
                .filter(g -> "long.home".equals(g.get("key"))).findFirst().orElseThrow();
        assertThat(home).containsEntry("kind", "own_home").containsEntry("status", "ACTIVE");

        assertThat(jdbc.queryForObject("SELECT coin_balance FROM players WHERE id = ?", Long.class, other)).isEqualTo(4321L);
        assertThat(jdbc.queryForObject("SELECT row_version FROM players WHERE id = ?", Long.class, other)).isEqualTo(otherVersion);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM agent_goals WHERE player_id = ?", Long.class, other)).isZero();
    }

    @Test
    @DisplayName("일반 사용자는 에이전트 목표 API 를 쓸 수 없다 (실패 경로)")
    void 일반_사용자는_목표_불가() {
        String someone = api().newSession();
        Res put = api().sendWithHeaders("PUT", "/api/v1/agent/goals", Map.of("goals", List.of(
                Map.of("key", "long.home", "level", "long", "kind", "own_home", "title", "내 집 마련", "doneWhen", Map.of("homesAtLeast", 1), "priority", 90))),
                Map.of("Cookie", someone));
        assertThat(put.status()).isIn(403, 404);
    }
}
