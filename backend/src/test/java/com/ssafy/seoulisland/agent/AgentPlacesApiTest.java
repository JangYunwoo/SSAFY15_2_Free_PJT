package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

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

/** 장소 레지스트리 · 실내 자리 예약 · 관리자 장소 읽기 모델 (터미널 3) */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "app.agents.login-ids=agenttesta,agenttestb")
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AgentPlacesApiTest {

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
        String loginId = "pl" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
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

    private Map<String, String> admin() {
        String admin = api().newSession();
        jdbc.update("UPDATE accounts SET role = 'ADMIN' WHERE id = (SELECT account_id FROM players WHERE id = ?)", player(admin));
        Res csrf = api().send("GET", "/api/v1/auth/csrf", null, admin);
        return Map.of("Cookie", admin, (String) csrf.body().get("headerName"), (String) csrf.body().get("token"));
    }

    private static String suffix() {
        return UUID.randomUUID().toString().substring(0, 4);
    }

    private Map<String, Object> slotRequest() {
        return Map.of("activity", "casino_slot", "place", "shop:casino", "near", Map.of("x", -15.6, "z", -8.5),
                "correlationId", UUID.randomUUID().toString(), "leaseSeconds", 120);
    }

    @Test
    @DisplayName("바다 상주 낚시는 전용 6자리만 예약하고 일반 낚시 자리와 섞이지 않는다")
    void 바다_상주_낚시_자리() {
        jdbc.update("DELETE FROM world_spot_reservations WHERE spot_id ~ '^fish_[01]_[0-2]$'");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM activity_spots WHERE activity='sea_fishing'", Integer.class)).isEqualTo(6);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM activity_spots WHERE activity='fishing' AND id ~ '^fish_[01]_[0-2]$'", Integer.class)).isZero();

        String resident = agent("바다낚시" + suffix());
        Map<String, Object> request = Map.of("activity", "sea_fishing", "near", Map.of("x", -97.5, "z", -13.5),
                "correlationId", UUID.randomUUID().toString(), "leaseSeconds", 120);
        Res reserved = api().send("POST", "/api/v1/agent/spots/reserve", request, resident);
        assertThat(reserved.status()).isEqualTo(200);
        assertThat(reserved.body()).containsEntry("reserved", true);
        assertThat(String.valueOf(reserved.body().get("spotId"))).matches("fish_[01]_[0-2]");
    }

    @Test
    @DisplayName("장소 목록: 에이전트만 · 카지노 수용/권장/자리 · 등록 장소가 모두 보인다")
    void 장소목록() {
        String a = agent("장소가" + suffix());
        Res r = api().send("GET", "/api/v1/agent/places", null, a);
        assertThat(r.status()).isEqualTo(200);
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> places = (List<Map<String, Object>>) (List<?>) r.list("places");
        Map<String, Object> casino = places.stream().filter(p -> "shop:casino".equals(p.get("placeId"))).findFirst().orElseThrow();
        assertThat(casino).containsEntry("type", "casino").containsEntry("capacity", 16).containsEntry("humanReserve", 4);
        assertThat(((Number) casino.get("slots")).intValue()).isGreaterThanOrEqualTo(7); // 슬롯 3 + 로비 4
        assertThat(places).extracting(p -> p.get("placeId")).contains("shop:furniture", "mini:karaoke", "world");
        assertThat(api().send("GET", "/api/v1/agent/places", null, api().newSession()).status()).isEqualTo(403);
    }

    @Test
    @DisplayName("카지노 슬롯 3자리에 5명이 동시에: 3명만 서로 다른 자리 · 나머지는 실패 · 재전송은 같은 자리 · 모두 반납 뒤 다시 받음")
    void 동시예약() throws Exception {
        jdbc.update("DELETE FROM world_spot_reservations WHERE spot_id LIKE 'casino_slot_%'");
        String s = suffix();
        List<String> agents = new ArrayList<>();
        for (int i = 0; i < 5; i++) agents.add(agent("슬롯" + i + s));
        ExecutorService pool = Executors.newFixedThreadPool(5);
        List<Future<Res>> futures = new ArrayList<>();
        try {
            for (String a : agents) futures.add(pool.submit((Callable<Res>) () -> api().send("POST", "/api/v1/agent/spots/reserve", slotRequest(), a)));
            Set<Object> spots = new HashSet<>();
            int reserved = 0;
            for (Future<Res> f : futures) {
                Res r = f.get();
                assertThat(r.status()).isEqualTo(200);
                if (Boolean.TRUE.equals(r.body().get("reserved"))) {
                    reserved++;
                    assertThat(spots.add(r.body().get("spotId"))).as("같은 자리를 두 명이 받지 않음").isTrue();
                }
            }
            assertThat(reserved).isEqualTo(3);
        } finally {
            pool.shutdownNow();
        }
        // 같은 correlationId 재전송은 같은 자리
        Map<String, Object> req = slotRequest();
        String extra = agent("재전송" + s);
        jdbc.update("DELETE FROM world_spot_reservations WHERE spot_id='casino_slot_1'");
        Res first = api().send("POST", "/api/v1/agent/spots/reserve", req, extra);
        Res again = api().send("POST", "/api/v1/agent/spots/reserve", req, extra);
        assertThat(again.body().get("spotId")).isEqualTo(first.body().get("spotId"));
        assertThat(again.body()).containsEntry("replay", true);
        // 실행기 재시작: 모두 반납하면 다른 에이전트가 그 자리를 받는다
        Res released = api().send("DELETE", "/api/v1/agent/spots", null, extra);
        assertThat(((Number) released.body().get("released")).intValue()).isEqualTo(1);
        Res next = api().send("POST", "/api/v1/agent/spots/reserve", slotRequest(), agent("다음" + s));
        assertThat(next.body()).containsEntry("reserved", true);
        jdbc.update("DELETE FROM world_spot_reservations WHERE spot_id LIKE 'casino_slot_%'");
    }

    @Test
    @DisplayName("lease 가 끝난 자리는 다른 에이전트가 받는다 (연결 끊김 · 서버 재시작 뒤 회수)")
    void 만료회수() {
        jdbc.update("DELETE FROM world_spot_reservations WHERE spot_id LIKE 'furniture_counter_%'");
        String s = suffix();
        String a = agent("만료가" + s), b = agent("만료나" + s);
        Map<String, Object> req = Map.of("activity", "shop_counter", "place", "shop:furniture", "correlationId", UUID.randomUUID().toString());
        assertThat(api().send("POST", "/api/v1/agent/spots/reserve", req, a).body()).containsEntry("reserved", true);
        Map<String, Object> other = Map.of("activity", "shop_counter", "place", "shop:furniture", "correlationId", UUID.randomUUID().toString());
        assertThat(api().send("POST", "/api/v1/agent/spots/reserve", other, b).body()).containsEntry("reserved", false);
        jdbc.update("UPDATE world_spot_reservations SET lease_until = now() - interval '1 second' WHERE spot_id='furniture_counter_1'");
        Map<String, Object> retry = Map.of("activity", "shop_counter", "place", "shop:furniture", "correlationId", UUID.randomUUID().toString());
        assertThat(api().send("POST", "/api/v1/agent/spots/reserve", retry, b).body()).containsEntry("reserved", true);
        jdbc.update("DELETE FROM world_spot_reservations WHERE spot_id LIKE 'furniture_counter_%'");
    }

    @Test
    @DisplayName("관리자 장소 읽기 모델: 장소 · 콘텐츠 선택/시작/완료/실패 · 화면 증거 경고 · 카지노 손익 · 소유/사용")
    void 관리자읽기() {
        String a = agent("관리읽기" + suffix());
        UUID id = player(a);
        UUID done = UUID.randomUUID(), stuck = UUID.randomUUID();
        api().send("POST", "/api/v1/agent/actions", Map.of("actionKey", done.toString(), "activity", "casino", "source", "rule", "status", "SELECTED"), a);
        api().send("POST", "/api/v1/agent/actions", Map.of("actionKey", done.toString(), "activity", "casino", "source", "rule", "status", "DONE"), a);
        api().send("POST", "/api/v1/agent/actions", Map.of("actionKey", stuck.toString(), "activity", "minigame", "source", "rule", "status", "SELECTED"), a);
        jdbc.update("UPDATE agent_action_runs SET selected_at = now() - interval '20 minutes' WHERE action_key=?", stuck);
        Res view = api().sendWithHeaders("GET", "/api/v1/admin/agents/places?hours=1", null, admin());
        assertThat(view.status()).isEqualTo(200);
        assertThat(view.body()).containsKeys("places", "content", "casino", "ownership", "placeHistory", "warnings");
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> content = (List<Map<String, Object>>) (List<?>) view.list("content");
        Map<String, Object> casino = content.stream().filter(c -> "casino".equals(c.get("activity"))).findFirst().orElseThrow();
        assertThat(((Number) casino.get("done")).longValue()).isGreaterThanOrEqualTo(1);
        assertThat(((Number) casino.get("doneButInvisible")).longValue()).as("화면 증거 없이 완료 = 경고 재료").isGreaterThanOrEqualTo(1);
        Map<String, Object> mini = content.stream().filter(c -> "minigame".equals(c.get("activity"))).findFirst().orElseThrow();
        assertThat(((Number) mini.get("selectedNotStarted")).longValue()).isGreaterThanOrEqualTo(1);
        assertThat(view.list("warnings").toString()).contains("SELECTED_NOT_STARTED");
        assertThat(api().send("GET", "/api/v1/admin/agents/places", null, a).status()).isEqualTo(403);
        assertThat(id).isNotNull();
    }

    @Test
    @DisplayName("상태 보고: 같은 장소는 20초 간격, 장소가 바뀌면 바로 남는다")
    void 상태보고() {
        String a = agent("장소보고" + suffix());
        UUID id = player(a);
        Map<String, Object> world = Map.of("activity", "walk", "state", "free", "place", "world");
        Map<String, Object> casino = Map.of("activity", "casino", "state", "casino", "place", "shop:casino");
        assertThat(api().send("POST", "/api/v1/agent/heartbeat", world, a).body()).containsEntry("stored", true);
        assertThat(api().send("POST", "/api/v1/agent/heartbeat", world, a).body()).containsEntry("stored", false);
        assertThat(api().send("POST", "/api/v1/agent/heartbeat", casino, a).body()).containsEntry("stored", true);
        assertThat(jdbc.queryForObject("SELECT place FROM agent_heartbeats WHERE player_id=? ORDER BY at DESC LIMIT 1", String.class, id))
                .isEqualTo("shop:casino");
    }
}
