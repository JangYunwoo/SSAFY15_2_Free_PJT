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

/** 대화로 시작하는 사회 약속 · 자리 겹침 방지 (로드맵 14단계) */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "app.agents.login-ids=agenttesta,agenttestb")
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AgentSocialPlansApiTest {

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
        String loginId = "sp" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        jdbc.update("INSERT INTO agent_cards(login_id,nickname,card) VALUES (?,?,CAST(? AS jsonb))", loginId, nickname, "{}");
        Res signup = api().send("POST", "/api/v1/auth/signup", Map.of("loginId", loginId, "password", "testpassword1", "nickname", nickname), null);
        assertThat(signup.status()).as("signup %s", signup.body()).isEqualTo(201);
        Res login = api().send("POST", "/api/v1/auth/login", Map.of("loginId", loginId, "password", "testpassword1"), null);
        assertThat(login.status()).as("login %s", login.body()).isEqualTo(200);
        assertThat(login.cookie()).isNotNull();
        return login.cookie();
    }

    private UUID player(String session) {
        return UUID.fromString((String) api().send("GET", "/api/v1/me", null, session).child("player").get("id"));
    }

    private static String suffix() {
        return UUID.randomUUID().toString().substring(0, 5);
    }

    private Map<String, Object> propose(UUID correlationId, String place, List<String> invitees) {
        return Map.of("correlationId", correlationId.toString(), "activity", "explore", "place", place, "invitees", invitees);
    }

    @Test
    @DisplayName("약속: 같은 correlationId 는 한 번만 · 수락 · 겹치는 약속 409 · 상태는 앞으로만 · 끝나면 내 약속에서 빠짐")
    void 약속() {
        String s = suffix();
        String a = agent("약속가" + s), b = agent("약속나" + s), c = agent("약속다" + s);
        UUID corr = UUID.randomUUID();
        Res first = api().send("POST", "/api/v1/agent/social-plans", propose(corr, "coex", List.of("약속나" + s)), a);
        assertThat(first.status()).isEqualTo(200);
        Res again = api().send("POST", "/api/v1/agent/social-plans", propose(corr, "coex", List.of("약속나" + s)), a);
        assertThat(again.body().get("id")).isEqualTo(first.body().get("id"));
        String id = (String) first.body().get("id");
        assertThat(first.body()).containsEntry("status", "PROPOSED").containsEntry("creatorName", "약속가" + s)
                .containsEntry("replanCount", 0);

        Res accepted = api().send("POST", "/api/v1/agent/social-plans/" + id + "/respond", Map.of("response", "ACCEPTED"), b);
        assertThat(accepted.body()).containsEntry("status", "ACCEPTED");
        assertThat(api().send("POST", "/api/v1/agent/social-plans/" + id + "/respond", Map.of("response", "ACCEPTED"), c).status()).isEqualTo(404);

        // b 는 이미 같은 시간 약속을 수락했다: c 가 b 를 초대해도 b 는 수락하지 못한다
        Res other = api().send("POST", "/api/v1/agent/social-plans", propose(UUID.randomUUID(), "namsan", List.of("약속나" + s)), c);
        Res conflict = api().send("POST", "/api/v1/agent/social-plans/" + other.body().get("id") + "/respond", Map.of("response", "ACCEPTED"), b);
        assertThat(conflict.status()).isEqualTo(409);
        assertThat(conflict.code()).isEqualTo("PLAN_CONFLICT");
        // a 도 같은 시간에 새 약속을 만들지 못한다
        assertThat(api().send("POST", "/api/v1/agent/social-plans", propose(UUID.randomUUID(), "b63", List.of("약속다" + s)), a).code())
                .isEqualTo("PLAN_CONFLICT");

        Res meeting = api().send("POST", "/api/v1/agent/social-plans/" + id + "/status", Map.of("status", "MEETING"), b);
        assertThat(meeting.body()).containsEntry("status", "MEETING");
        assertThat(api().send("POST", "/api/v1/agent/social-plans/" + id + "/status", Map.of("status", "PROPOSED"), a).code())
                .isEqualTo("INVALID_TRANSITION");
        assertThat(api().send("POST", "/api/v1/agent/social-plans/" + id + "/status", Map.of("status", "ACTIVE"), c).status()).isEqualTo(403);
        api().send("POST", "/api/v1/agent/social-plans/" + id + "/status", Map.of("status", "ACTIVE"), a);
        assertThat(api().send("GET", "/api/v1/agent/social-plans/mine", null, b).list("plans").toString()).contains(id);
        Res done = api().send("POST", "/api/v1/agent/social-plans/" + id + "/status", Map.of("status", "DONE"), a);
        assertThat(done.body()).containsEntry("status", "DONE");
        assertThat(api().send("POST", "/api/v1/agent/social-plans/" + id + "/status", Map.of("status", "ACTIVE"), a).code())
                .isEqualTo("INVALID_TRANSITION");
        assertThat(api().send("GET", "/api/v1/agent/social-plans/mine", null, b).list("plans").toString()).doesNotContain(id); // 끝난 약속은 빠짐 (c 의 초대는 남음)
        assertThat(api().send("GET", "/api/v1/agent/social-plans/mine", null, api().newSession()).status()).isEqualTo(403);
    }

    @Test
    @DisplayName("모두 거절하면 DECLINED · 만료된 제안은 내 약속을 읽을 때 취소로 정리")
    void 거절과만료() {
        String s = suffix();
        String a = agent("거절가" + s), b = agent("거절나" + s);
        Res p = api().send("POST", "/api/v1/agent/social-plans", propose(UUID.randomUUID(), "coex", List.of("거절나" + s)), a);
        Res declined = api().send("POST", "/api/v1/agent/social-plans/" + p.body().get("id") + "/respond", Map.of("response", "DECLINED"), b);
        assertThat(declined.body()).containsEntry("status", "DECLINED");

        Res q = api().send("POST", "/api/v1/agent/social-plans", propose(UUID.randomUUID(), "coex", List.of("거절나" + s)), a);
        jdbc.update("UPDATE agent_social_plans SET expires_at = now() - interval '1 minute' WHERE id = CAST(? AS uuid)", q.body().get("id"));
        assertThat(api().send("GET", "/api/v1/agent/social-plans/mine", null, a).list("plans")).isEmpty();
        assertThat(jdbc.queryForObject("SELECT status FROM agent_social_plans WHERE id = CAST(? AS uuid)", String.class, q.body().get("id")))
                .isEqualTo("CANCELLED");
    }

    @Test
    @DisplayName("자리 예약: 같은 자리는 한 명만 · 재전송은 같은 자리 · 사람 가까운 자리는 피함 · 모두 차면 예약 없음 · lease 가 끝나면 다시 씀")
    void 자리() {
        String s = suffix();
        String act = "t" + s.replace("-", "");
        jdbc.update("INSERT INTO activity_spots(id,place,activity,x,z,min_distance) VALUES (?,?,?,0,0,1.5),(?,?,?,10,0,1.5)",
                act + "_a", "test", act, act + "_b", "test", act);
        String a = agent("자리가" + s), b = agent("자리나" + s), c = agent("자리다" + s), d = agent("자리라" + s);
        UUID corr = UUID.randomUUID();
        Map<String, Object> near0 = Map.of("activity", act, "near", Map.of("x", 0, "z", 0), "correlationId", corr.toString());
        Res ra = api().send("POST", "/api/v1/agent/spots/reserve", near0, a);
        assertThat(ra.body()).containsEntry("reserved", true).containsEntry("spotId", act + "_a");
        Res replay = api().send("POST", "/api/v1/agent/spots/reserve", near0, a);
        assertThat(replay.body()).containsEntry("spotId", act + "_a").containsEntry("replay", true);

        Res rb = api().send("POST", "/api/v1/agent/spots/reserve", Map.of("activity", act, "near", Map.of("x", 0, "z", 0), "correlationId", UUID.randomUUID().toString()), b);
        assertThat(rb.body()).containsEntry("spotId", act + "_b");
        Res rc = api().send("POST", "/api/v1/agent/spots/reserve", Map.of("activity", act, "correlationId", UUID.randomUUID().toString()), c);
        assertThat(rc.body()).containsEntry("reserved", false);

        assertThat(api().send("DELETE", "/api/v1/agent/spots/" + act + "_a", null, b).body()).containsEntry("released", false);
        assertThat(api().send("DELETE", "/api/v1/agent/spots/" + act + "_a", null, a).body()).containsEntry("released", true);
        Res crowded = api().send("POST", "/api/v1/agent/spots/reserve", Map.of("activity", act, "avoid", List.of(Map.of("x", 0.5, "z", 0)),
                "correlationId", UUID.randomUUID().toString()), c);
        assertThat(crowded.body()).containsEntry("reserved", false);
        Res free = api().send("POST", "/api/v1/agent/spots/reserve", Map.of("activity", act, "correlationId", UUID.randomUUID().toString()), c);
        assertThat(free.body()).containsEntry("spotId", act + "_a");
        assertThat(api().send("POST", "/api/v1/agent/spots/" + act + "_a/renew?leaseSeconds=600", null, c).body()).containsEntry("renewed", true);

        jdbc.update("UPDATE world_spot_reservations SET lease_until = now() - interval '1 second' WHERE spot_id = ?", act + "_b");
        Res expired = api().send("POST", "/api/v1/agent/spots/reserve", Map.of("activity", act, "correlationId", UUID.randomUUID().toString()), d);
        assertThat(expired.body()).containsEntry("spotId", act + "_b");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM world_spot_reservations WHERE spot_id LIKE ?", Integer.class, act + "%")).isEqualTo(2);
        assertThat(api().send("POST", "/api/v1/agent/spots/reserve", near0, api().newSession()).status()).isEqualTo(403);
    }

    @Test
    @DisplayName("관리자 사회 지표: 약속 수락 · 거절 · 실패율과 감정표현 지표 · 자리 사용률")
    void 지표() {
        String admin = api().newSession();
        jdbc.update("UPDATE accounts SET role = 'ADMIN' WHERE id = (SELECT account_id FROM players WHERE id = ?)", player(admin));
        Res csrf = api().send("GET", "/api/v1/auth/csrf", null, admin);
        Map<String, String> headers = Map.of("Cookie", admin, (String) csrf.body().get("headerName"), (String) csrf.body().get("token"));
        Res m = api().sendWithHeaders("GET", "/api/v1/admin/agents/social-metrics?hours=24", null, headers);
        assertThat(m.status()).isEqualTo(200);
        assertThat(m.body()).containsKeys("plans", "emotes", "idleMinutes", "spots");
        assertThat(m.child("plans")).containsKeys("proposals", "acceptRate", "declineRate", "failRate", "toActivityRate", "noShowRate");
        assertThat(m.child("emotes")).containsKeys("spontaneousPerHour", "reactionRate", "repeatRate", "chains");
        assertThat(api().send("GET", "/api/v1/admin/agents/social-metrics", null, api().newSession()).status()).isEqualTo(403);
    }
}
