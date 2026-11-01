package com.ssafy.seoulisland.ops;

import static org.assertj.core.api.Assertions.assertThat;

import com.ssafy.seoulisland.admin.ops.FeatureSwitches;
import com.ssafy.seoulisland.generation.worker.WorkerAuthFilter;
import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.AdminFixtures.Who;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

/**
 * 운영 상태 한 화면 API (9번 2-e): 관리자 200 · 칸 이름 고정 · 일반 회원 403 · 피어 죽음 → ok:false 로 전체 200.
 * 위조: 쿼리로 노드 주소를 끼워도 서버는 설정된 피어만 부른다 (바깥 주소 호출 0).
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
@SuppressWarnings("unchecked")
class OpsOverviewApiTest {

    private static final String PATH = "/api/v1/admin/ops/overview";

    /** 설정된 피어 (가짜 노드) */
    static final HttpServer PEER = server();
    static final AtomicInteger PEER_HITS = new AtomicInteger();
    static volatile String peerAuth = "";
    /** 설정에 없는 바깥 주소 (불리면 안 됨) */
    static final HttpServer EVIL = server();
    static final AtomicInteger EVIL_HITS = new AtomicInteger();
    static final String DEAD = "http://127.0.0.1:" + freePort();

    static {
        PEER.createContext("/", ex -> {
            PEER_HITS.incrementAndGet();
            peerAuth = ex.getRequestHeaders().getFirst(WorkerAuthFilter.WORKER_ID_HEADER) + ":"
                    + ex.getRequestHeaders().getFirst(WorkerAuthFilter.WORKER_SECRET_HEADER);
            reply(ex, ex.getRequestURI().getPath().equals("/api/internal/v1/drain/status")
                    ? "{\"url\":\"http://evil\",\"color\":\"green\",\"roles\":\"arena\",\"draining\":false,\"rooms\":2,"
                            + "\"games\":{\"battle\":2},\"capacity\":{},"
                            + "\"metrics\":{\"cpuProcess\":0.97,\"heapRatio\":0.5,\"battleRooms\":2,\"battlePlayers\":30,\"evil\":1}}"
                    : "{}");
        });
        EVIL.createContext("/", ex -> {
            EVIL_HITS.incrementAndGet();
            reply(ex, "{}");
        });
        PEER.start();
        EVIL.start();
    }

    @DynamicPropertySource
    static void peers(DynamicPropertyRegistry r) {
        r.add("app.roles-peers", () -> url(PEER) + "," + DEAD);
    }

    @AfterAll
    static void stop() {
        PEER.stop(0);
        EVIL.stop(0);
    }

    @Value("${local.server.port}")
    int port;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    FeatureSwitches switches;

    @BeforeEach
    @AfterEach
    void cleanup() {
        jdbc.update("DELETE FROM feature_switches");
        switches.refresh();
        PEER_HITS.set(0);
        EVIL_HITS.set(0);
    }

    private AdminFixtures fx() {
        return new AdminFixtures(new ApiClient(port), jdbc);
    }

    @Test
    @DisplayName("관리자 200: 칸 이름 고정 · 자기 노드 metrics 전 칸 · 피어 cpu 97% → critical · 죽은 피어 ok:false · 배틀 요약 + 탭 링크")
    void 관리자_개요() {
        jdbc.update("INSERT INTO feature_switches(code, enabled, reason) VALUES ('CASINO', false, '점검')");
        switches.refresh();

        Res res = fx().call(fx().admin(), "GET", PATH, null);
        assertThat(res.status()).isEqualTo(200);
        Map<String, Object> body = res.body();
        assertThat(body.keySet()).containsExactly("status", "generatedAt", "warnings", "nodes", "maintenance", "featureSwitchesOff",
                "npc", "battle", "islandOnline", "thresholds");
        assertThat(body.get("status")).isEqualTo("critical");

        List<Map<String, Object>> nodes = (List<Map<String, Object>>) body.get("nodes");
        assertThat(nodes).extracting(n -> n.get("url")).containsExactly("self", url(PEER), DEAD);
        Map<String, Object> self = nodes.get(0);
        assertThat(self.keySet()).containsExactly("url", "ok", "color", "roles", "draining", "rooms", "games", "capacity", "error",
                "metrics", "levels", "status");
        assertThat(((Map<String, Object>) self.get("metrics")).keySet()).containsExactly(OpsMetrics.FIELDS);
        assertThat(((Map<String, Object>) self.get("metrics")).get("heapUsed")).as("실제 JVM 지표").isNotNull();

        Map<String, Object> peer = nodes.get(1);
        assertThat(peer).containsEntry("ok", true).containsEntry("status", "critical").containsEntry("roles", "arena");
        assertThat((Map<String, Object>) peer.get("levels")).containsEntry("cpu", "critical").containsEntry("heap", "ok");
        assertThat((Map<String, Object>) peer.get("metrics")).doesNotContainKey("evil");
        assertThat(peerAuth).isEqualTo("test-worker:test-worker-secret");

        Map<String, Object> dead = nodes.get(2);
        assertThat(dead).containsEntry("ok", false).containsEntry("metrics", null);

        List<Map<String, Object>> warnings = (List<Map<String, Object>>) body.get("warnings");
        assertThat(warnings).anyMatch(w -> "CPU_HIGH".equals(w.get("code")) && url(PEER).equals(w.get("node"))
                && "critical".equals(w.get("level")));
        assertThat(warnings).anyMatch(w -> "NODE_UNREACHABLE".equals(w.get("code")) && DEAD.equals(w.get("node")));

        assertThat((List<Map<String, Object>>) body.get("featureSwitchesOff")).extracting(s -> s.get("code")).containsExactly("CASINO");
        assertThat((Map<String, Object>) body.get("maintenance")).containsEntry("active", false);
        Map<String, Object> battle = (Map<String, Object>) body.get("battle");
        assertThat(battle).containsEntry("adminTab", "battle");
        assertThat(((Number) battle.get("rooms")).intValue()).isGreaterThanOrEqualTo(2);
        assertThat(((Number) battle.get("players")).intValue()).isGreaterThanOrEqualTo(30);
    }

    @Test
    @DisplayName("일반 회원 403 · 비로그인 401 · 피어는 부르지 않음")
    void 권한() {
        assertThat(fx().call(fx().member(), "GET", PATH, null).status()).isEqualTo(403);
        assertThat(new ApiClient(port).send("GET", PATH, null, null).status()).isEqualTo(401);
        assertThat(PEER_HITS.get()).isZero();
    }

    @Test
    @DisplayName("위조: ?node= · ?peer= · ?url= 로 바깥 주소를 끼워도 설정된 피어만 부른다 (바깥 호출 0)")
    void 노드_주소_위조() {
        String evil = url(EVIL);
        Res res = fx().call(fx().admin(), "GET", PATH + "?node=" + evil + "&peer=" + evil + "&url=" + evil + "&peers=" + evil, null);
        assertThat(res.status()).isEqualTo(200);
        assertThat(EVIL_HITS.get()).isZero();
        assertThat(PEER_HITS.get()).isEqualTo(1);
        assertThat((List<Map<String, Object>>) res.body().get("nodes")).extracting(n -> n.get("url")).containsExactly("self", url(PEER), DEAD);
    }

    private static HttpServer server() {
        try {
            return HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    private static String url(HttpServer s) {
        return "http://127.0.0.1:" + s.getAddress().getPort();
    }

    private static int freePort() {
        try (ServerSocket s = new ServerSocket(0)) {
            return s.getLocalPort();
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    private static void reply(com.sun.net.httpserver.HttpExchange ex, String json) throws IOException {
        byte[] b = json.getBytes(StandardCharsets.UTF_8);
        ex.getResponseHeaders().add("Content-Type", "application/json");
        ex.sendResponseHeaders(200, b.length);
        try (OutputStream o = ex.getResponseBody()) {
            o.write(b);
        }
    }
}
