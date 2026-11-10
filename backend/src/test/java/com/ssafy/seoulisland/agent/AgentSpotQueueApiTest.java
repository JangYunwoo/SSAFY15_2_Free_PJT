package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.HashMap;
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

/** 좁은 자리 대기열 (작업지시 1번): 자리가 차면 줄에 서고, 빈자리는 줄 맨 앞부터 · 새치기 없음 · 줄에서 나가기 · 재시작 반납 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AgentSpotQueueApiTest {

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
        String loginId = "sq" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        jdbc.update("INSERT INTO agent_cards(login_id,nickname,card) VALUES (?,?,CAST('{}' AS jsonb))", loginId, nickname);
        api().send("POST", "/api/v1/auth/signup", Map.of("loginId", loginId, "password", "testpassword1", "nickname", nickname), null);
        return api().send("POST", "/api/v1/auth/login", Map.of("loginId", loginId, "password", "testpassword1"), null).cookie();
    }

    private Res reserve(String who, String place, boolean queue) {
        Map<String, Object> body = new HashMap<>(Map.of("activity", "shop_counter", "place", place, "correlationId", UUID.randomUUID().toString(),
                "leaseSeconds", 60));
        if (queue) body.put("queue", true);
        return api().send("POST", "/api/v1/agent/spots/reserve", body, who);
    }

    @Test
    @DisplayName("계산대 한 자리: 첫 손님이 받고, 둘째 · 셋째는 1 · 2번째로 줄 (설 자리는 계산대 뒤로 한 칸씩), 빈자리는 줄 맨 앞만")
    void 줄() {
        String place = "shop:q" + UUID.randomUUID().toString().substring(0, 6);
        jdbc.update("INSERT INTO activity_spots(id, place, activity, x, z, face_x, face_z, min_distance) VALUES (?, ?, 'shop_counter', 0, 0, 0, -2, 0.5)",
                place + "_counter", place);
        String a = agent("줄가" + UUID.randomUUID().toString().substring(0, 3));
        String b = agent("줄나" + UUID.randomUUID().toString().substring(0, 3));
        String c = agent("줄다" + UUID.randomUUID().toString().substring(0, 3));

        Res first = reserve(a, place, true);
        assertThat(first.body()).containsEntry("reserved", true);
        Res second = reserve(b, place, true);
        assertThat(second.body()).containsEntry("reserved", false).containsEntry("queued", true).containsEntry("position", 1);
        @SuppressWarnings("unchecked")
        Map<String, Object> stand = (Map<String, Object>) second.body().get("standAt");
        assertThat(((Number) stand.get("z")).doubleValue()).as("계산대(z=0)가 -z 를 보므로 줄은 +z 쪽").isEqualTo(1.0);
        Res third = reserve(c, place, true);
        assertThat(third.body()).containsEntry("position", 2);
        assertThat(reserve(b, place, true).body()).as("다시 물어도 순서 그대로").containsEntry("position", 1);

        String spotId = (String) first.body().get("spotId");
        assertThat(api().send("DELETE", "/api/v1/agent/spots/" + spotId, null, a).body()).containsEntry("released", true);
        assertThat(reserve(c, place, true).body()).as("빈자리가 나도 줄 맨 앞(둘째)이 아니면 못 받음").containsEntry("reserved", false).containsEntry("position", 2);
        assertThat(reserve(b, place, true).body()).as("줄 맨 앞이 받음").containsEntry("reserved", true);
        assertThat(reserve(c, place, true).body()).as("앞사람이 받아 나가면 1번째").containsEntry("position", 1);

        assertThat(api().send("DELETE", "/api/v1/agent/spots/queue?place=" + place + "&activity=shop_counter", null, c).body()).containsEntry("left", true);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM agent_spot_queue WHERE place=?", Long.class, place)).isZero();
    }

    @Test
    @DisplayName("줄 없이 물으면 예전처럼 거절만 · 줄 lease 가 끝난 사람은 앞에 있어도 무시 · 재시작 반납은 줄에서도 빠짐")
    void 예전_방식과_만료() {
        String place = "shop:q" + UUID.randomUUID().toString().substring(0, 6);
        jdbc.update("INSERT INTO activity_spots(id, place, activity, x, z, min_distance) VALUES (?, ?, 'shop_counter', 0, 0, 0.5)", place + "_counter", place);
        String a = agent("만료가" + UUID.randomUUID().toString().substring(0, 3));
        String b = agent("만료나" + UUID.randomUUID().toString().substring(0, 3));
        String c = agent("만료다" + UUID.randomUUID().toString().substring(0, 3));
        assertThat(reserve(a, place, false).body()).containsEntry("reserved", true);
        Res plain = reserve(b, place, false);
        assertThat(plain.body()).containsEntry("reserved", false).doesNotContainKey("queued");

        assertThat(reserve(b, place, true).body()).containsEntry("position", 1);
        assertThat(reserve(c, place, true).body()).containsEntry("position", 2);
        jdbc.update("UPDATE agent_spot_queue SET lease_until = now() - interval '1 second' WHERE place=? AND joined_at = (SELECT min(joined_at) FROM agent_spot_queue WHERE place=?)",
                place, place);
        assertThat(reserve(c, place, true).body()).as("끊긴 앞사람은 빠짐").containsEntry("position", 1);

        assertThat(api().send("DELETE", "/api/v1/agent/spots", null, c).status()).isEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM agent_spot_queue WHERE place=? AND lease_until > now()", Long.class, place)).isZero();
    }
}
