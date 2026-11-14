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

/** 다중 에이전트 사회와 경제 (로드맵 8단계): 관계 · 경제 한도 · 유저 장터 금지 · 공개 랭킹 제외 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "app.agents.login-ids=agenttesta,agenttestb")
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AgentSocietyApiTest {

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
        String loginId = "so" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        jdbc.update("INSERT INTO agent_cards(login_id,nickname,card) VALUES (?,?,CAST(? AS jsonb))", loginId, nickname, "{}");
        api().send("POST", "/api/v1/auth/signup", Map.of("loginId", loginId, "password", "testpassword1", "nickname", nickname), null);
        return api().send("POST", "/api/v1/auth/login", Map.of("loginId", loginId, "password", "testpassword1"), null).cookie();
    }

    private UUID player(String session) {
        return UUID.fromString((String) api().send("GET", "/api/v1/me", null, session).child("player").get("id"));
    }

    @Test
    @DisplayName("같이 놀기 · 대화가 쌓이면 단골, 경쟁이 쌓이면 라이벌, 같이 놀기 5번이면 팀")
    void 관계() {
        String a = agent("사회하나");
        agent("사회둘");
        for (int i = 0; i < 3; i++) api().send("POST", "/api/v1/agent/relations/interactions", Map.of("otherName", "사회둘", "kind", "compete", "outcome", i == 0 ? "win" : "lose"), a);
        Res r = null;
        for (int i = 0; i < 5; i++) r = api().send("POST", "/api/v1/agent/relations/interactions", Map.of("otherName", "사회둘", "kind", "together"), a);
        assertThat(r.status()).isEqualTo(200);
        // AI끼리는 친구 목록 대신 같이 논 기록이 friend 단계 (3묶음 13-a: 아는 사이)
        assertThat(r.list("kinds")).containsExactlyInAnyOrder("friend", "regular", "rival", "team");
        Res promise = api().send("POST", "/api/v1/agent/relations/interactions",
                Map.of("otherName", "사회둘", "kind", "promise", "outcome", "completed"), a);
        assertThat(promise.status()).isEqualTo(200);
        Res relations = api().send("GET", "/api/v1/agent/relations", null, a);
        assertThat(relations.list("relations")).hasSize(1);
        Map<?, ?> relation = (Map<?, ?>) relations.list("relations").getFirst();
        assertThat(relation.get("trust")).isEqualTo(55);
        Map<?, ?> outcomes = (Map<?, ?>) relation.get("promiseOutcomes");
        assertThat(((Number) outcomes.get("completed")).intValue()).isEqualTo(1);
        assertThat(api().send("POST", "/api/v1/agent/relations/interactions", Map.of("otherName", "없는사람", "kind", "chat"), a).status()).isEqualTo(404);
        assertThat(api().send("POST", "/api/v1/agent/relations/interactions", Map.of("otherName", "사회둘", "kind", "trade"), a).status()).isEqualTo(400);
    }

    @Test
    @DisplayName("경제 한도: 오늘 번 돈 · 쓴 돈 · 큰 구매를 원장에서 세고 남은 한도를 준다")
    void 경제한도() {
        String a = agent("사회셋");
        UUID id = player(a);
        jdbc.update("INSERT INTO coin_transactions(player_id,amount,balance_after,reason_type) VALUES (?,?,?,?)", id, 5000, 5000, "FISH_SALE");
        jdbc.update("INSERT INTO coin_transactions(player_id,amount,balance_after,reason_type) VALUES (?,?,?,?)", id, -1200, 3800, "SHOP_PURCHASE");
        Res b = api().send("GET", "/api/v1/agent/economy/budget", null, a);
        assertThat(b.status()).isEqualTo(200);
        assertThat(((Number) b.body().get("earnedToday")).longValue()).isEqualTo(5000L);
        assertThat(((Number) b.body().get("earnLeftToday")).longValue()).isEqualTo(7000L);
        assertThat(((Number) b.body().get("spentToday")).longValue()).isEqualTo(1200L);
        assertThat(b.body()).containsEntry("userMarket", false);
        assertThat(api().send("GET", "/api/v1/agent/economy/budget", null, api().newSession()).status()).isEqualTo(403);
    }

    private Map<String, String> headers(String session) {
        Res csrf = api().send("GET", "/api/v1/auth/csrf", null, session);
        return Map.of("Cookie", session, (String) csrf.body().get("headerName"), (String) csrf.body().get("token"),
                "Idempotency-Key", UUID.randomUUID().toString());
    }

    @Test
    @DisplayName("에이전트는 디자인 장터에 못 올리고, 차량 거래소는 자기 차를 한 번에 한 대만 (작업지시 4번), 사람은 이 검사에 걸리지 않는다")
    void 장터금지() {
        String a = agent("사회넷");
        Res design = api().sendWithHeaders("POST", "/api/v1/market/listings", Map.of("price", 100), headers(a));
        assertThat(design.status()).isEqualTo(403);
        assertThat(design.code()).isEqualTo("AGENT_MARKET_FORBIDDEN");
        Res car = api().sendWithHeaders("POST", "/api/v1/market/vehicle-listings", Map.of("price", 100), headers(a));
        assertThat(car.code()).as("차량 거래소 판매는 정책 통과 → 거래소 규칙으로 판단").isNotIn("AGENT_MARKET_FORBIDDEN", "AGENT_VEHICLE_POLICY");
        Res person = api().sendWithHeaders("POST", "/api/v1/market/vehicle-listings", Map.of("price", 100), headers(api().newSession()));
        assertThat(person.code()).isNotEqualTo("AGENT_MARKET_FORBIDDEN");
    }

    @Test
    @DisplayName("에이전트는 공개 미니게임 랭킹에서 빠진다")
    void 랭킹제외() {
        String a = agent("랭킹봇");
        UUID id = player(a);
        jdbc.update("""
                INSERT INTO minigame_runs(id,player_id,game_id,seed,started_at,status,submitted_at,score)
                VALUES (?,?,'karaoke',1,now(),'ACCEPTED',now(),999999)
                """, UUID.randomUUID(), id);
        Res ranking = api().send("GET", "/api/v1/games/karaoke/rankings?size=50", null, api().newSession());
        assertThat(ranking.status()).isEqualTo(200);
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> items = (List<Map<String, Object>>) ranking.body().get("items");
        assertThat(items).noneMatch(x -> "랭킹봇".equals(x.get("nickname")));
    }
}
