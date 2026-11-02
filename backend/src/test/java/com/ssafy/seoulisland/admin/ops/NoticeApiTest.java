package com.ssafy.seoulisland.admin.ops;

import static org.assertj.core.api.Assertions.assertThat;

import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.AdminFixtures.Who;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;
import java.net.URI;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.handler.TextWebSocketHandler;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 공지(TOAST · BANNER) 와 점검 모드: 방송 · 공개 상태 · 요청 차단 · 섬 입장 차단 · 관리자 통과. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class NoticeApiTest {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    @Value("${local.server.port}")
    int port;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    NoticeService notices;

    @Autowired
    MaintenanceGate gate;

    private final List<WebSocketSession> sockets = new ArrayList<>();

    @AfterEach
    void cleanup() throws Exception {
        for (WebSocketSession s : sockets) {
            if (s.isOpen()) {
                s.sendMessage(new TextMessage("{\"t\":\"bye\"}")); // 직접 나감: 퇴장 유예 없이
                s.close();
            }
        }
        // 다른 테스트가 점검에 막히지 않게
        jdbc.update("UPDATE maintenance_windows SET ended_at = now() WHERE ended_at IS NULL");
        jdbc.update("UPDATE announcements SET cancelled_at = now() WHERE cancelled_at IS NULL");
        gate.refresh();
    }

    private ApiClient api() {
        return new ApiClient(port);
    }

    private AdminFixtures fx() {
        return new AdminFixtures(api(), jdbc);
    }

    /** 섬 접속 하나: 받은 메시지를 모은다 */
    private final class Listener extends TextWebSocketHandler {
        final BlockingQueue<JsonNode> inbox = new LinkedBlockingQueue<>();
        WebSocketSession session;

        Listener open(String cookie) throws Exception {
            WebSocketHttpHeaders headers = new WebSocketHttpHeaders();
            if (cookie != null) {
                headers.add("Cookie", cookie);
            }
            session = new StandardWebSocketClient().execute(this, headers, URI.create("ws://localhost:" + port + "/ws/island"))
                    .get(5, TimeUnit.SECONDS);
            sockets.add(session);
            session.sendMessage(new TextMessage(JSON.writeValueAsString(Map.of("t", "hello", "name", "손님", "look", Map.of(), "pl", "world"))));
            return this;
        }

        JsonNode await(String type) throws Exception {
            long until = System.currentTimeMillis() + 8_000;
            while (System.currentTimeMillis() < until) {
                JsonNode m = inbox.poll(100, TimeUnit.MILLISECONDS);
                if (m != null && type.equals(m.path("t").asString())) {
                    return m;
                }
            }
            throw new AssertionError(type + " 메시지가 오지 않았어요");
        }

        @Override
        protected void handleTextMessage(WebSocketSession s, TextMessage message) {
            inbox.add(JSON.readTree(message.getPayload()));
        }
    }

    @Test
    @DisplayName("TOAST 공지는 지금 섬에 있는 모두에게 가고 감사 로그에 남는다")
    void 토스트() throws Exception {
        Who admin = fx().admin();
        Listener guest = new Listener().open(null);
        guest.await("welcome");

        Res res = fx().call(admin, "POST", "/api/v1/admin/announcements", Map.of("kind", "TOAST", "title", "5분 뒤 재시작", "body", "잠깐만요"));
        assertThat(res.status()).isEqualTo(200);
        JsonNode m = guest.await("announce");
        assertThat(m.path("title").asString()).isEqualTo("5분 뒤 재시작");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM admin_actions WHERE admin_player_id = ? AND action = 'ANNOUNCE'",
                Long.class, admin.playerId())).isEqualTo(1);
    }

    @Test
    @DisplayName("BANNER 는 로그인 없이 상태에서 보이고, 새 배너가 예전 배너를 내리고, 내리면 사라진다")
    void 배너() throws Exception {
        Who admin = fx().admin();
        Res first = fx().call(admin, "POST", "/api/v1/admin/announcements", Map.of("kind", "BANNER", "title", "첫 배너", "body", ""));
        Res second = fx().call(admin, "POST", "/api/v1/admin/announcements",
                Map.of("kind", "BANNER", "title", "주말 레이스", "body", "토요일 8시", "endsAt", Instant.now().plus(1, ChronoUnit.DAYS).toString()));
        assertThat(second.status()).isEqualTo(200);

        Res status = api().send("GET", "/api/v1/status", null, null);
        assertThat(status.status()).isEqualTo(200);
        assertThat(status.child("banner").get("title")).isEqualTo("주말 레이스");
        assertThat(jdbc.queryForObject("SELECT cancelled_at IS NOT NULL FROM announcements WHERE id = ?::uuid", Boolean.class,
                first.body().get("id"))).isTrue();

        fx().call(admin, "POST", "/api/v1/admin/announcements/" + second.body().get("id") + "/cancel", Map.of("reason", "배너 내림"));
        assertThat(api().send("GET", "/api/v1/status", null, null).body().get("banner")).isNull();
    }

    @Test
    @DisplayName("점검: 일반 유저는 내보내지고 API 는 503, 관리자는 통과, 끝내면 풀린다")
    void 점검() throws Exception {
        Who admin = fx().admin();
        Who member = fx().member();
        Listener inIsland = new Listener().open(member.cookie());
        inIsland.await("welcome");

        Res scheduled = fx().call(admin, "POST", "/api/v1/admin/maintenance",
                Map.of("endsAt", Instant.now().plus(1, ChronoUnit.HOURS).toString(), "message", "서버 점검 중이에요"));
        assertThat(scheduled.status()).isEqualTo(200);
        gate.refresh();
        notices.tick();

        JsonNode bye = inIsland.await("bye");
        assertThat(bye.path("reason").asString()).isEqualTo("maintenance");
        Res blocked = api().send("GET", "/api/v1/me/mail", null, member.cookie());
        assertThat(blocked.status()).isEqualTo(503);
        assertThat(blocked.code()).isEqualTo("MAINTENANCE");
        assertThat(api().send("GET", "/api/v1/me/mail", null, admin.cookie()).status()).isEqualTo(200);
        assertThat(api().send("GET", "/api/v1/status", null, null).child("maintenance").get("active")).isEqualTo(true);

        // 점검 중 새로 들어오려는 유저도 막힌다. 관리자는 들어올 수 있다
        new Listener().open(member.cookie()).await("bye");
        new Listener().open(admin.cookie()).await("welcome");

        // 두 번째 점검 예약은 거절
        assertThat(fx().call(admin, "POST", "/api/v1/admin/maintenance",
                Map.of("endsAt", Instant.now().plus(2, ChronoUnit.HOURS).toString(), "message", "또")).code()).isEqualTo("MAINTENANCE_EXISTS");

        Res ended = fx().call(admin, "POST", "/api/v1/admin/maintenance/" + scheduled.body().get("id") + "/end", Map.of("reason", "점검 완료"));
        assertThat(ended.status()).isEqualTo(200);
        gate.refresh();
        assertThat(api().send("GET", "/api/v1/me/mail", null, member.cookie()).status()).isEqualTo(200);
        assertThat(api().send("GET", "/api/v1/status", null, null).body().get("maintenance")).isNull();
        assertThat(jdbc.queryForList("SELECT action FROM admin_actions WHERE admin_player_id = ? ORDER BY created_at", String.class,
                admin.playerId())).containsExactly("MAINTENANCE_SCHEDULE", "MAINTENANCE_END");
    }

    @Test
    @DisplayName("예정된 점검은 미리 알리고(한 단계에 한 번), 시작 전에는 막지 않는다")
    void 점검_예고() throws Exception {
        Who admin = fx().admin();
        Listener guest = new Listener().open(null);
        guest.await("welcome");
        fx().call(admin, "POST", "/api/v1/admin/maintenance", Map.of("startsAt", Instant.now().plus(5, ChronoUnit.MINUTES).toString(),
                "endsAt", Instant.now().plus(1, ChronoUnit.HOURS).toString(), "message", "곧 점검"));
        gate.refresh();
        notices.tick();
        assertThat(guest.await("announce").path("title").asString()).contains("분 뒤 점검");
        assertThat(jdbc.queryForObject("SELECT warned_until FROM maintenance_windows WHERE ended_at IS NULL", Integer.class)).isEqualTo(10);
        notices.tick();
        assertThat(guest.inbox.stream().filter(m -> "announce".equals(m.path("t").asString()))).isEmpty();
        assertThat(gate.active()).isEmpty();
        assertThat(api().send("GET", "/api/v1/status", null, null).child("maintenance").get("active")).isEqualTo(false);
    }
}
