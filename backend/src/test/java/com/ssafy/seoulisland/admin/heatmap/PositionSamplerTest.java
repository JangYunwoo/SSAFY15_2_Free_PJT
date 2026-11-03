package com.ssafy.seoulisland.admin.heatmap;

import static org.assertj.core.api.Assertions.assertThat;

import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;
import java.net.URI;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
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
import tools.jackson.databind.json.JsonMapper;

/** 관리자 섬 지도: 섬 바깥 좌표만 익명 표본으로 남고, 칸으로 묶여 관리자에게만 보이며, 30일 지나면 지워진다. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class PositionSamplerTest {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    @Value("${local.server.port}")
    int port;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    PositionSampler sampler;

    private final List<WebSocketSession> sockets = new ArrayList<>();

    @AfterEach
    void close() throws Exception {
        for (WebSocketSession s : sockets) {
            if (s.isOpen()) {
                s.sendMessage(new TextMessage("{\"t\":\"bye\"}"));
                s.close();
            }
        }
        jdbc.update("DELETE FROM position_samples");
    }

    private WebSocketSession open(String cookie, Map<String, Object> hello) throws Exception {
        WebSocketHttpHeaders headers = new WebSocketHttpHeaders();
        if (cookie != null) headers.add("Cookie", cookie);
        WebSocketSession s = new StandardWebSocketClient()
                .execute(new TextWebSocketHandler(), headers, URI.create("ws://localhost:" + port + "/ws/island"))
                .get(5, TimeUnit.SECONDS);
        sockets.add(s);
        s.sendMessage(new TextMessage(JSON.writeValueAsString(hello)));
        return s;
    }

    /** 섬은 메시지를 다른 스레드에서 처리하므로, 표본이 원하는 수가 될 때까지 다시 뜬다 */
    private void sampleUntil(String sql, long expected) throws Exception {
        long until = System.currentTimeMillis() + 5_000;
        while (System.currentTimeMillis() < until) {
            jdbc.update("DELETE FROM position_samples");
            sampler.sampleNow();
            Long n = jdbc.queryForObject(sql, Long.class);
            if (n != null && n >= expected) return;
            Thread.sleep(100);
        }
        throw new AssertionError("표본이 쌓이지 않았어요: " + sql);
    }

    @Test
    @DisplayName("섬 바깥(world)에 있는 사람 좌표만 남고, 가게 안 사람은 남지 않으며, 누구인지는 남기지 않는다")
    void 바깥만_익명으로() throws Exception {
        AdminFixtures.Who a = new AdminFixtures(new ApiClient(port), jdbc).member();
        AdminFixtures.Who b = new AdminFixtures(new ApiClient(port), jdbc).member();
        open(a.cookie(), Map.of("t", "hello", "look", Map.of(), "x", 12, "z", -7, "pl", "world"));
        open(b.cookie(), Map.of("t", "hello", "look", Map.of(), "x", 40, "z", 40, "pl", "shop:casino"));

        sampleUntil("SELECT count(*) FROM position_samples WHERE abs(x - 12) < 0.01 AND abs(z + 7) < 0.01", 1);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM position_samples WHERE abs(x - 40) < 0.01", Long.class)).isZero();
        assertThat(jdbc.queryForList(
                "SELECT column_name FROM information_schema.columns WHERE table_name = 'position_samples'", String.class))
                .containsExactlyInAnyOrder("id", "at", "x", "z");
    }

    @Test
    @DisplayName("관리자만 칸 개수를 본다 (회원 403 · 기간 1~30일 밖은 400), 같은 2칸 안 표본은 한 칸으로 묶인다")
    void 관리자_칸_묶음() {
        AdminFixtures fx = new AdminFixtures(new ApiClient(port), jdbc);
        Timestamp now = Timestamp.from(Instant.now());
        // 다른 테스트의 접속자를 10초마다 기록하는 예약 작업이 같이 돌아도 겹치지 않게, 아무도 갈 수 없는 먼 좌표를 쓴다
        jdbc.update("INSERT INTO position_samples (at, x, z) VALUES (?, 9010.2, 9004.9), (?, 9011.9, 9005.5), (?, -9003.0, 9000.5)", now, now, now);

        assertThat(fx.call(fx.member(), "GET", "/api/v1/admin/heatmap", null).status()).isEqualTo(403);
        assertThat(fx.call(fx.admin(), "GET", "/api/v1/admin/heatmap?days=0", null).status()).isEqualTo(400);
        assertThat(fx.call(fx.admin(), "GET", "/api/v1/admin/heatmap?days=31", null).status()).isEqualTo(400);

        ApiClient.Res res = fx.call(fx.admin(), "GET", "/api/v1/admin/heatmap?days=7", null);
        assertThat(res.status()).isEqualTo(200);
        assertThat(((Number) res.body().get("samples")).intValue()).isGreaterThanOrEqualTo(3);
        assertThat(res.body().get("cell")).isEqualTo(2);
        @SuppressWarnings("unchecked")
        List<List<Integer>> cells = (List<List<Integer>>) res.body().get("cells");
        assertThat(cells).contains(List.of(4505, 4502, 2), List.of(-4502, 4500, 1));
    }

    @Test
    @DisplayName("30일 지난 표본은 지우고, 기간 밖 표본은 지도에 세지 않는다")
    void 보관_30일() {
        Timestamp old = Timestamp.from(Instant.now().minus(Duration.ofDays(31)));
        Timestamp week = Timestamp.from(Instant.now().minus(Duration.ofDays(8)));
        Timestamp now = Timestamp.from(Instant.now());
        // 먼 좌표 세 칸 (31일 전 · 8일 전 · 지금): 다른 테스트가 남긴 표본과 섞이지 않게
        jdbc.update("INSERT INTO position_samples (at, x, z) VALUES (?, 8001, 8001), (?, 8011, 8011), (?, 8021, 8021)", old, week, now);

        @SuppressWarnings("unchecked")
        List<int[]> cells = (List<int[]>) sampler.heatmap(7).get("cells");
        assertThat(cells).anySatisfy(c -> assertThat(c).containsExactly(4010, 4010, 1));
        assertThat(cells).noneSatisfy(c -> assertThat(c[0]).isIn(4000, 4005));
        assertThat(sampler.purgeNow()).isGreaterThanOrEqualTo(1);
        assertThat(jdbc.queryForList("SELECT x FROM position_samples WHERE x >= 8000 ORDER BY x", Float.class))
                .containsExactly(8011f, 8021f);
    }
}
