package com.ssafy.seoulisland.admin;

import static org.assertj.core.api.Assertions.assertThat;

import com.ssafy.seoulisland.agent.AgentAccounts;
import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.AdminFixtures.Who;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;
import java.util.List;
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

/** 관리자 [접속 중] API: 권한 · 응답 모양 · 에이전트 판정은 서버 원장(에이전트 카드)으로. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AdminOnlineApiTest {

    @Value("${local.server.port}")
    int port;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    AgentAccounts agents;

    private AdminFixtures fx() {
        return new AdminFixtures(new ApiClient(port), jdbc);
    }

    @Test
    @DisplayName("관리자가 아니면 403, 관리자는 전체 · 사용자 · 에이전트 · 손님 수를 받는다")
    void 권한과_모양() {
        Who member = fx().member();
        Who admin = fx().admin();
        ApiClient api = new ApiClient(port);

        assertThat(api.send("GET", "/api/v1/admin/online", null, member.cookie()).status()).isEqualTo(403);
        assertThat(api.send("GET", "/api/v1/admin/online", null, null).status()).isIn(401, 403);

        Res ok = api.send("GET", "/api/v1/admin/online", null, admin.cookie());
        assertThat(ok.status()).isEqualTo(200);
        assertThat(ok.body()).containsKeys("count", "connections", "max", "humans", "members", "guests", "agents", "players");
    }

    @Test
    @DisplayName("에이전트 판정: 카드가 있는 계정만 (꺼 둔 카드도 에이전트), 일반 회원은 아니다")
    void 에이전트_판정() {
        Who human = fx().member();
        Who agent = fx().member();
        Who disabled = fx().member();
        jdbc.update("INSERT INTO agent_cards(login_id,nickname,card) VALUES (?,?,CAST('{}' AS jsonb))",
                agent.loginId(), "온" + agent.loginId().substring(0, 4));
        jdbc.update("INSERT INTO agent_cards(login_id,nickname,card,enabled) VALUES (?,?,CAST('{}' AS jsonb),false)",
                disabled.loginId(), "끔" + disabled.loginId().substring(0, 4));

        Set<UUID> found = agents.agentIdsAmong(List.of(human.playerId(), agent.playerId(), disabled.playerId()));

        assertThat(found).containsExactlyInAnyOrder(agent.playerId(), disabled.playerId());
        assertThat(agents.agentIdsAmong(List.of())).isEmpty();
    }
}
