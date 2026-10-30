package com.ssafy.seoulisland.admin.session;

import static org.assertj.core.api.Assertions.assertThat;

import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;
import java.net.URI;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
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
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.handler.TextWebSocketHandler;
import tools.jackson.databind.json.JsonMapper;

/** 섬 접속 기록: 들어옴 · 장소 이동 · 나감이 세션과 방문으로 남고, 빠진 기록은 보정된다. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class SessionRecorderTest {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    @Value("${local.server.port}")
    int port;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    SessionRecorder recorder;

    private final List<WebSocketSession> sockets = new ArrayList<>();

    @AfterEach
    void close() throws Exception {
        for (WebSocketSession s : sockets) {
            if (s.isOpen()) {
                s.sendMessage(new TextMessage("{\"t\":\"bye\"}")); // 직접 나감: 퇴장 유예 없이
                s.close();
            }
        }
    }

    private WebSocketSession open(String cookie, Map<String, Object> hello) throws Exception {
        WebSocketHttpHeaders headers = new WebSocketHttpHeaders();
        if (cookie != null) {
            headers.add("Cookie", cookie);
        }
        WebSocketSession s = new StandardWebSocketClient()
                .execute(new TextWebSocketHandler(), headers, URI.create("ws://localhost:" + port + "/ws/island"))
                .get(5, TimeUnit.SECONDS);
        sockets.add(s);
        send(s, hello);
        return s;
    }

    private static void send(WebSocketSession s, Map<String, Object> m) throws Exception {
        s.sendMessage(new TextMessage(JSON.writeValueAsString(m)));
    }

    /** 섬은 메시지를 다른 스레드에서 처리하므로, 기록이 큐에 들어갈 때까지 조금 기다리며 비운다. */
    private void flushUntil(String sql, Object arg, long expected) throws Exception {
        long until = System.currentTimeMillis() + 5_000;
        while (System.currentTimeMillis() < until) {
            recorder.flush();
            Long n = jdbc.queryForObject(sql, Long.class, arg);
            if (n != null && n >= expected) {
                return;
            }
            Thread.sleep(100);
        }
        throw new AssertionError("기록이 쌓이지 않았어요: " + sql);
    }

    @Test
    @DisplayName("회원: 들어옴 → 가게로 이동 → 나감 이 세션 1개 · 방문 2개로 남는다")
    void 회원_세션과_방문() throws Exception {
        AdminFixtures.Who me = new AdminFixtures(new ApiClient(port), jdbc).member();
        WebSocketSession s = open(me.cookie(), Map.of("t", "hello", "look", Map.of(), "x", 0, "z", 0, "pl", "world"));
        flushUntil("SELECT count(*) FROM play_sessions WHERE player_id = ?", me.playerId(), 1);

        send(s, Map.of("t", "move", "x", 1, "y", 0, "z", 1, "yaw", 0, "a", "walk", "pl", "shop:casino"));
        flushUntil("SELECT count(*) FROM place_visits WHERE player_id = ?", me.playerId(), 2);
        s.close();
        flushUntil("SELECT count(*) FROM play_sessions WHERE player_id = ? AND ended_at IS NOT NULL", me.playerId(), 1);

        Map<String, Object> session = jdbc.queryForMap(
                "SELECT end_reason, guest_key FROM play_sessions WHERE player_id = ?", me.playerId());
        assertThat(session.get("end_reason")).isEqualTo("CLOSE");
        assertThat(session.get("guest_key")).isNull();
        List<Map<String, Object>> visits = jdbc.queryForList("""
                SELECT place_kind, place_ref, left_at FROM place_visits WHERE player_id = ? ORDER BY entered_at
                """, me.playerId());
        assertThat(visits).extracting(v -> v.get("place_kind")).containsExactly("WORLD", "SHOP");
        assertThat(visits.get(1).get("place_ref")).isEqualTo("casino");
        assertThat(visits).allSatisfy(v -> assertThat(v.get("left_at")).isNotNull());
    }

    @Test
    @DisplayName("손님: 보낸 guest key 로 남고, UUID 가 아니면 버린다")
    void 손님_키() throws Exception {
        UUID key = UUID.randomUUID();
        open(null, Map.of("t", "hello", "name", "손님", "look", Map.of(), "pl", "world", "gk", key.toString()));
        flushUntil("SELECT count(*) FROM play_sessions WHERE guest_key = ?", key, 1);
        assertThat(jdbc.queryForObject("SELECT player_id FROM play_sessions WHERE guest_key = ?", UUID.class, key)).isNull();
    }

    @Test
    @DisplayName("같은 회원이 두 번째 창을 열면 예전 창은 KICK 으로 끝난다")
    void 두번째_창() throws Exception {
        AdminFixtures.Who me = new AdminFixtures(new ApiClient(port), jdbc).member();
        open(me.cookie(), Map.of("t", "hello", "look", Map.of(), "pl", "world"));
        flushUntil("SELECT count(*) FROM play_sessions WHERE player_id = ?", me.playerId(), 1);
        open(me.cookie(), Map.of("t", "hello", "look", Map.of(), "pl", "world"));
        flushUntil("SELECT count(*) FROM play_sessions WHERE player_id = ? AND end_reason = 'KICK'", me.playerId(), 1);
        // 예전 창의 KICK 이 먼저 기록될 수 있다. 새 창 세션이 쌓일 때까지 기다린다 (느린 CI 에서 0 으로 실패)
        flushUntil("SELECT count(*) FROM play_sessions WHERE player_id = ? AND ended_at IS NULL", me.playerId(), 1);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM play_sessions WHERE player_id = ? AND ended_at IS NULL",
                Long.class, me.playerId())).isEqualTo(1);
    }

    @Test
    @DisplayName("기록이 빠져 열린 채 남은 세션은 1분 대조에서 닫힌다")
    void 고아_세션_보정() {
        UUID orphan = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO play_sessions (id, instance_id, guest_key, started_at, last_seen_at) VALUES (?, ?, ?, now() - interval '5 minutes', now() - interval '4 minutes')
                """, orphan, recorder.instance(), UUID.randomUUID());
        jdbc.update("INSERT INTO place_visits (session_id, place_kind, entered_at) VALUES (?, 'WORLD', now() - interval '5 minutes')", orphan);

        recorder.minute();

        Map<String, Object> row = jdbc.queryForMap("SELECT end_reason, ended_at = last_seen_at AS at_last_seen FROM play_sessions WHERE id = ?", orphan);
        assertThat(row.get("end_reason")).isEqualTo("RECONCILED");
        assertThat(row.get("at_last_seen")).isEqualTo(true);
        assertThat(jdbc.queryForObject("SELECT left_at IS NOT NULL FROM place_visits WHERE session_id = ?", Boolean.class, orphan)).isTrue();
    }

    @Test
    @DisplayName("다른(죽은) 프로세스가 남긴 세션은 2분 넘게 갱신이 없으면 닫고, 갱신 중이면 그대로 둔다")
    void 재시작_전_세션() {
        UUID stale = UUID.randomUUID();
        UUID fresh = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO play_sessions (id, instance_id, guest_key, started_at, last_seen_at)
                VALUES (?, ?, ?, now() - interval '10 minutes', now() - interval '3 minutes'),
                       (?, ?, ?, now() - interval '10 minutes', now() - interval '30 seconds')
                """, stale, UUID.randomUUID(), UUID.randomUUID(), fresh, UUID.randomUUID(), UUID.randomUUID());

        recorder.minute();

        assertThat(jdbc.queryForObject("SELECT end_reason FROM play_sessions WHERE id = ?", String.class, stale)).isEqualTo("SERVER_STOP");
        assertThat(jdbc.queryForObject("SELECT ended_at IS NULL FROM play_sessions WHERE id = ?", Boolean.class, fresh)).isTrue();
        jdbc.update("UPDATE play_sessions SET ended_at = now(), end_reason = 'CLOSE' WHERE id = ?", fresh);
    }

    @Test
    @DisplayName("1분 스냅샷이 지금 접속자 수를 남긴다")
    void 스냅샷() throws Exception {
        AdminFixtures.Who me = new AdminFixtures(new ApiClient(port), jdbc).member();
        open(me.cookie(), Map.of("t", "hello", "look", Map.of(), "pl", "world"));
        flushUntil("SELECT count(*) FROM play_sessions WHERE player_id = ?", me.playerId(), 1);
        recorder.minute();
        Map<String, Object> snap = jdbc.queryForMap("SELECT online, members, by_place::text AS places FROM presence_snapshots ORDER BY at DESC LIMIT 1");
        assertThat(((Number) snap.get("online")).intValue()).isGreaterThanOrEqualTo(1);
        assertThat(((Number) snap.get("members")).intValue()).isGreaterThanOrEqualTo(1);
        assertThat((String) snap.get("places")).contains("WORLD");
    }

    @Test
    @DisplayName("누적 플레이 시간: 1분 안에 다시 더하지 않음 · 접속 전 시간은 세지 않음 · 새 창으로 바꿔도 겹치지 않음 · 나가면 남은 시간까지 · /me 에 보임")
    void 누적_플레이_시간() throws Exception {
        // 전체 테스트 도중 minute()가 먼저 집계하면 60초 중복 방지로 수동 집계가 생략된다.
        // 운영 스케줄러는 그대로 두고 이 테스트의 수동 집계 시나리오만 같은 잠금으로 보호한다.
        synchronized (java.util.Objects.requireNonNull(ReflectionTestUtils.getField(recorder, "writing"))) {
            AdminFixtures.Who me = new AdminFixtures(new ApiClient(port), jdbc).member();
            String sql = "SELECT play_seconds FROM players WHERE id = ?";
            assertThat(jdbc.queryForObject(sql, Long.class, me.playerId())).isZero();
            open(me.cookie(), Map.of("t", "hello", "look", Map.of(), "x", 0, "z", 0, "pl", "world"));
            flushUntil("SELECT count(*) FROM play_sessions WHERE player_id = ?", me.playerId(), 1);
            Thread.sleep(2_200);

            recorder.creditPlaying();
            long first = jdbc.queryForObject(sql, Long.class, me.playerId());
            assertThat(first).as("접속한 지 2초쯤").isBetween(2L, 5L);
            recorder.creditPlaying();
            assertThat(jdbc.queryForObject(sql, Long.class, me.playerId())).as("1분 안에 다시 더하지 않음").isEqualTo(first);

            // 마지막으로 더한 지 오래됐어도 이번 접속 전 시간은 세지 않음 (재접속 · 서버 재시작 때 부풀지 않게)
            jdbc.update("UPDATE players SET play_credited_at = now() - interval '10 minutes' WHERE id = ?", me.playerId());
            recorder.creditPlaying();
            long second = jdbc.queryForObject(sql, Long.class, me.playerId());
            assertThat(second - first).isBetween(2L, 6L);

            // 같은 회원이 새 창을 열면 예전 창은 끊김 (새로고침 · 다른 탭) → 이어서 새 창이 셈, 겹쳐 더하지 않음
            WebSocketSession b = open(me.cookie(), Map.of("t", "hello", "look", Map.of(), "x", 0, "z", 0, "pl", "world"));
            flushUntil("SELECT count(*) FROM play_sessions WHERE player_id = ?", me.playerId(), 2);
            Thread.sleep(1_200);
            b.close();
            flushUntil("SELECT count(*) FROM play_sessions WHERE player_id = ? AND ended_at IS NOT NULL", me.playerId(), 2);
            long last = jdbc.queryForObject(sql, Long.class, me.playerId());
            assertThat(last - second).as("새 창에서 논 1초 남짓만 더해짐").isBetween(1L, 4L);

            Object playSeconds = ((Map<?, ?>) new ApiClient(port).send("GET", "/api/v1/me", null, me.cookie()).body().get("player")).get("playSeconds");
            assertThat(((Number) playSeconds).longValue()).isEqualTo(last);
        }
    }
}
