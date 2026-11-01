package com.ssafy.seoulisland.admin.battle;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.ssafy.seoulisland.config.WorkerProperties;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.ops.role.NodePeers;
import com.ssafy.seoulisland.survival.BattleAdminInternalController;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 분리 모드 (main + arena 노드들): {@link NodePeers} 로 내부 API 를 묻는 길 (5번 추가할 일 A-2 · A-5).
 * 꺼진 노드는 ok=false 로 보이고 나머지 목록은 그대로, racing 노드(경로 없음 404)는 건너뜀, 방이 있는 노드를 찾아 강제 종료를 넘긴다.
 */
class AdminBattlePeersTest {

    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final String DEAD = "http://127.0.0.1:1";
    private final UUID here = UUID.randomUUID(), finished = UUID.randomUUID();
    private final List<JsonNode> endBodies = new CopyOnWriteArrayList<>();
    private final List<String> workerIds = new CopyOnWriteArrayList<>();
    private HttpServer arena, racing;

    @BeforeEach
    void start() throws IOException {
        arena = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        arena.createContext("/", this::arena);
        arena.start();
        racing = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        racing.createContext("/", ex -> reply(ex, 404, Map.of("code", "NOT_FOUND", "message", "없음")));
        racing.start();
    }

    @AfterEach
    void stop() {
        arena.stop(0);
        racing.stop(0);
    }

    private void arena(HttpExchange ex) throws IOException {
        workerIds.add(ex.getRequestHeaders().getFirst("X-Worker-Id"));
        String path = ex.getRequestURI().getPath();
        String base = "/api/internal/v1/battle/matches";
        if (ex.getRequestMethod().equals("GET") && path.equals(base)) {
            reply(ex, 200, Map.of("node", Map.of("color", "blue"), "tick", Map.of("lagP99Ms", 1.5), "items", List.of(Map.of("id", here.toString()))));
        } else if (ex.getRequestMethod().equals("POST") && path.equals(base + "/" + here + "/end")) {
            endBodies.add(JSON.readTree(ex.getRequestBody().readAllBytes()));
            reply(ex, 200, Map.of("ended", true, "alreadyEnded", false, "phaseBefore", "playing", "auditId", UUID.randomUUID().toString(), "auditSaved", true));
        } else if (ex.getRequestMethod().equals("POST") && path.equals(base + "/" + finished + "/end")) {
            reply(ex, 409, Map.of("code", "BATTLE_ALREADY_FINISHED", "message", "이미 끝난 경기예요. 결과는 그대로 둡니다"));
        } else {
            reply(ex, 404, Map.of("code", "BATTLE_ROOM_NOT_FOUND", "message", "경기방이 없어요"));
        }
    }

    private static void reply(HttpExchange ex, int status, Object body) throws IOException {
        byte[] bytes = JSON.writeValueAsString(body).getBytes(StandardCharsets.UTF_8);
        ex.getResponseHeaders().add("Content-Type", "application/json");
        ex.sendResponseHeaders(status, bytes.length);
        ex.getResponseBody().write(bytes);
        ex.close();
    }

    private String url(HttpServer s) {
        return "http://127.0.0.1:" + s.getAddress().getPort();
    }

    private AdminBattleService service(String peers) {
        NodePeers nodes = new NodePeers(new WorkerProperties("w1:secret", Duration.ofMinutes(5), Duration.ofMinutes(1)), peers);
        return new AdminBattleService(new DefaultListableBeanFactory().getBeanProvider(BattleAdminInternalController.class), nodes, JSON);
    }

    @Test
    @DisplayName("노드 하나 꺼짐 → ok=false · 나머지 목록은 보임, racing 노드 404 는 배틀 없음으로 건너뜀")
    @SuppressWarnings("unchecked")
    void 목록_꺼진_노드() {
        Map<String, Object> out = service(url(racing) + "," + url(arena) + "," + DEAD).list();
        List<Map<String, Object>> nodes = (List<Map<String, Object>>) out.get("nodes");
        assertThat(nodes).hasSize(3);
        assertThat(nodes.get(0)).containsEntry("url", url(racing)).containsEntry("ok", true).containsEntry("battle", false);
        assertThat(nodes.get(1)).containsEntry("ok", true).containsEntry("color", "blue").containsEntry("battle", true);
        assertThat(nodes.get(2)).containsEntry("url", DEAD).containsEntry("ok", false).containsKey("error");
        assertThat((List<Object>) out.get("items")).singleElement().satisfies(i -> assertThat((Map<String, Object>) i).containsEntry("id", here.toString()));
        assertThat(((Map<String, Object>) out.get("tick"))).containsKey(url(arena));
        assertThat(workerIds).contains("w1");
    }

    @Test
    @DisplayName("강제 종료: 방이 있는 노드를 찾아 넘긴다 · 관리자 id 는 main 이 넘긴 값 · 409 는 그대로 · 모두 404 → 404 · 못 찾고 꺼진 노드 있음 → 502")
    void 강제_종료_전달() {
        UUID admin = UUID.randomUUID();
        Map<String, Object> ended = service(url(racing) + "," + url(arena) + "," + DEAD).end(here, admin, "사유 두 자", "10.0.0.9", "rid-1");
        assertThat(ended).containsEntry("ended", true).containsEntry("alreadyEnded", false);
        assertThat(endBodies).singleElement().satisfies(b -> {
            assertThat(b.path("adminPlayerId").asString()).isEqualTo(admin.toString());
            assertThat(b.path("reason").asString()).isEqualTo("사유 두 자");
            assertThat(b.path("requestId").asString()).isEqualTo("rid-1");
        });

        assertThatThrownBy(() -> service(url(arena)).end(finished, admin, "늦음", null, null))
                .isInstanceOfSatisfying(ApiProblem.class, e -> {
                    assertThat(e.status()).isEqualTo(409);
                    assertThat(e.code()).isEqualTo("BATTLE_ALREADY_FINISHED");
                });
        assertThatThrownBy(() -> service(url(racing) + "," + url(arena)).end(UUID.randomUUID(), admin, "없는 방", null, null))
                .isInstanceOfSatisfying(ApiProblem.class, e -> assertThat(e.code()).isEqualTo("BATTLE_ROOM_NOT_FOUND"));
        assertThatThrownBy(() -> service(url(arena) + "," + DEAD).detail(UUID.randomUUID()))
                .isInstanceOfSatisfying(ApiProblem.class, e -> {
                    assertThat(e.status()).isEqualTo(502);
                    assertThat(e.code()).isEqualTo("BATTLE_NODE_UNREACHABLE");
                });
        assertThatThrownBy(() -> service(DEAD).end(here, admin, "모두 꺼짐", null, null))
                .isInstanceOfSatisfying(ApiProblem.class, e -> assertThat(e.status()).isEqualTo(502));
    }
}
