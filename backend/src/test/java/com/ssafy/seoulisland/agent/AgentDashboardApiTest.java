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

/** 관리자 대시보드 "에이전트 · 운영" (작업지시 6번): 원장에서 센 값 · 외국인 비율 · 숫자 닉네임 · 진행 · 실패 · 서버 CPU/전송 실패 · 목록 유형/최근 실패 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AgentDashboardApiTest {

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
        String loginId = "dz" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        jdbc.update("INSERT INTO agent_cards(login_id,nickname,card) VALUES (?,?,CAST(? AS jsonb))", loginId, nickname, card);
        api().send("POST", "/api/v1/auth/signup", Map.of("loginId", loginId, "password", "testpassword1", "nickname", nickname), null);
        return api().send("POST", "/api/v1/auth/login", Map.of("loginId", loginId, "password", "testpassword1"), null).cookie();
    }

    @Test
    @SuppressWarnings("unchecked")
    @DisplayName("대시보드: 에이전트 한도 · 카드 · 외국인 비율(목표 30%) · 숫자 꼬리 닉네임 · 최근 실패 · 진행 · 서버 CPU · 전송 실패")
    void 대시보드() {
        String tag = UUID.randomUUID().toString().substring(0, 3);
        agent("대시한" + tag, "{\"locale\":\"ko-KR\",\"stats\":{\"life\":70,\"minigame\":20}}");
        String foreign = agent("Dash" + tag + "7", "{\"locale\":\"en-US\",\"stats\":{\"life\":10,\"minigame\":80}}");
        assertThat(api().send("POST", "/api/v1/agent/actions", Map.of("actionKey", UUID.randomUUID().toString(), "activity", "farming", "source", "rule",
                "status", "FAILED", "failureCode", "TRAVEL_FAILED"), foreign).status()).isBetween(200, 299);

        Who admin = new AdminFixtures(api(), jdbc).admin();
        Res res = new AdminFixtures(api(), jdbc).call(admin, "GET", "/api/v1/admin/dashboard", null);
        assertThat(res.status()).isEqualTo(200);
        Map<String, Object> ops = (Map<String, Object>) res.body().get("agentOps");
        assertThat(ops).containsKeys("online", "agents", "content", "movement", "progress", "failures");
        assertThat((Map<String, Object>) ops.get("online")).containsKeys("humans", "agents", "admins", "test", "guests");

        Map<String, Object> agents = (Map<String, Object>) ops.get("agents");
        long cards = jdbc.queryForObject("SELECT count(*) FROM agent_cards WHERE enabled", Long.class);
        long foreignCards = jdbc.queryForObject("SELECT count(*) FROM agent_cards WHERE enabled AND coalesce(card->>'locale','ko-KR') <> 'ko-KR'", Long.class);
        assertThat(((Number) agents.get("cards")).longValue()).isEqualTo(cards);
        assertThat(((Number) agents.get("foreign")).longValue()).isEqualTo(foreignCards).isPositive();
        assertThat(((Number) agents.get("foreignTarget")).doubleValue()).isEqualTo(0.30);
        assertThat(((Number) agents.get("digitSuffixNicknames")).longValue()).as("Dash…7 은 숫자 꼬리").isPositive();
        assertThat(((Number) agents.get("capMax")).intValue()).isEqualTo(150);

        Map<String, Object> failures = (Map<String, Object>) ops.get("failures");
        assertThat(((Number) failures.get("lastHour")).longValue()).isPositive();
        // 다른 클래스도 같은 DB 에 실패를 남긴다. 방금 만든 1건이 전체 상위 5개라는 보장은 없다.
        // 이 에이전트의 TRAVEL_FAILED 는 아래 board 의 lastFailure 로 별도 검증한다.
        assertThat((List<Map<String, Object>>) failures.get("top")).isNotEmpty().hasSizeLessThanOrEqualTo(5)
                .allSatisfy(t -> {
                    assertThat(t).containsKeys("activity", "failure", "count");
                    assertThat(((Number) t.get("count")).longValue()).isPositive();
                });
        assertThat((Map<String, Object>) ops.get("progress")).containsKeys("licensed", "homeOwners", "carOwners", "listedCars", "storyChapters");

        Map<String, Object> server = (Map<String, Object>) res.body().get("server");
        assertThat(server).containsKeys("cpu", "wsSendFailed");
        assertThat(((Map<String, Object>) server.get("cpu"))).containsKey("cores");

        Res board = new AdminFixtures(api(), jdbc).call(admin, "GET", "/api/v1/admin/agents/board/page?q=Dash" + tag, null);
        Map<String, Object> row = ((List<Map<String, Object>>) board.body().get("agents")).get(0);
        assertThat(row).containsEntry("type", "게임형 · en");
        assertThat((Map<String, Object>) row.get("lastFailure")).containsEntry("failure", "TRAVEL_FAILED").containsEntry("activity", "농사");
    }
}
