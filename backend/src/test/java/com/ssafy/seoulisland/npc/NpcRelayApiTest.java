package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * relay 모드를 실제 서블릿 · worker 인증으로: 플레이어가 랑이에게 말하면 릴레이(worker 자격)가 claim 으로 가져가
 * 대답을 돌려주고, 플레이어는 그 대답을 받는다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "app.npc.enabled=true",
        "app.npc.llm-everyone=true", // 김싸피 · 몽실 등으로 LLM 흐름을 시험 (7단계 되돌리기 스위치)
        "app.npc.mode=relay",
        "app.npc.timeout=10s"})
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class NpcRelayApiTest {

    static final JsonMapper JSON = JsonMapper.builder().build();

    @LocalServerPort
    int port;

    final HttpClient http = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).build();

    HttpResponse<String> internal(String path, Object body, boolean auth) throws Exception {
        return internal("/api/internal/v1/npc-llm", path, body, auth);
    }

    HttpResponse<String> internal(String base, String path, Object body, boolean auth) throws Exception {
        HttpRequest.Builder req = HttpRequest.newBuilder(URI.create("http://localhost:" + port + base + path))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(JSON.writeValueAsString(body == null ? Map.of() : body)));
        if (auth) {
            req.header("X-Worker-Id", "test-worker").header("X-Worker-Secret", "test-worker-secret");
        }
        return http.send(req.build(), HttpResponse.BodyHandlers.ofString());
    }

    @Test
    @DisplayName("worker 자격 없이 claim 하면 401 (운영 nginx 가 넘기는 /api 쪽 · 원래 /internal 쪽 모두)")
    void needsWorkerCredentials() throws Exception {
        assertThat(internal("/claim", null, false).statusCode()).isEqualTo(401);
        assertThat(internal("/internal/v1/npc-llm", "/claim", null, false).statusCode()).isEqualTo(401);
        // 사용자 세션 쿠키만으로는 못 들어온다 (worker 자격만 통과)
        ApiClient api = new ApiClient(port);
        assertThat(api.send("POST", "/api/internal/v1/npc-llm/claim", Map.of(), api.newSession()).status()).isEqualTo(401);
    }

    @Test void seat_readiness_requires_worker_auth_closed_schema_and_relay_identity() throws Exception {
        var ready=Map.of("protocolVersion",1,"model","qwen3:8b","ready",true);
        assertThat(internal("/seat-readiness",ready,false).statusCode()).isEqualTo(401);
        assertThat(internal("/seat-readiness",ready,true).statusCode()).isEqualTo(400); // missing relay ID
        for(String raw:List.of(JSON.writeValueAsString(ready),"{\"protocolVersion\":1,\"model\":\"qwen3:8b\",\"ready\":\"true\"}",
                "{\"protocolVersion\":1,\"model\":\"qwen3:8b\",\"ready\":true,\"extra\":1}","{\"padding\":\""+"x".repeat(1025)+"\"}")) {
            var request=HttpRequest.newBuilder(URI.create("http://localhost:"+port+"/api/internal/v1/npc-llm/seat-readiness"))
                .header("Content-Type","application/json").header("X-Worker-Id","test-worker").header("X-Worker-Secret","test-worker-secret")
                .header("X-Relay-Id","readiness-fixture").POST(HttpRequest.BodyPublishers.ofString(raw)).build();
            assertThat(http.send(request,HttpResponse.BodyHandlers.ofString()).statusCode()).isEqualTo(raw.equals(JSON.writeValueAsString(ready))?204:400);
        }
    }

    @Test
    @DisplayName("릴레이가 없으면 대화는 바로 503 (고정 대사), 릴레이가 붙으면 그 대답이 플레이어에게 간다")
    void relayRoundTrip() throws Exception {
        ApiClient api = new ApiClient(port);
        String cookie = api.newSession();
        Map<String, Object> say = Map.of("message", "안녕 랑이야", "history", List.of());

        // 이 컨텍스트에서는 아직 아무 릴레이도 claim 하지 않았다 (401 테스트는 인증에서 막혀 연결로 치지 않음)
        long started = System.nanoTime();
        Res offline = api.send("POST", "/api/v1/npcs/rangi/chat", say, cookie);
        assertThat(offline.status()).isEqualTo(200); // 붙은 GPU 자리가 0 → 쉬는 모드: 노트로 바로 대답 (2단계, 예전엔 NPC_RESTING)
        assertThat(offline.body()).containsEntry("mode", "rest").containsKey("speech");
        assertThat(System.nanoTime() - started).isLessThan(TimeUnit.SECONDS.toNanos(3)); // 기다리지 않음

        CompletableFuture<HttpResponse<String>> claimed = CompletableFuture.supplyAsync(() -> {
            try {
                return internal("/claim", null, true);
            } catch (Exception e) {
                throw new IllegalStateException(e);
            }
        });
        Thread.sleep(300); // 릴레이가 먼저 붙어 기다리는 중
        CompletableFuture<Res> chat = CompletableFuture.supplyAsync(() -> api.send("POST", "/api/v1/npcs/rangi/chat", say, cookie));

        HttpResponse<String> job = claimed.get(15, TimeUnit.SECONDS);
        assertThat(job.statusCode()).isEqualTo(200);
        JsonNode j = JSON.readTree(job.body());
        assertThat(j.path("model").stringValue()).isEqualTo(NpcProperties.DEFAULT_MODEL);
        assertThat(j.path("messages").get(0).path("role").stringValue()).isEqualTo("system");
        assertThat(j.path("messages").get(j.path("messages").size() - 1).path("content").stringValue()).endsWith("안녕 랑이야");

        String content = "{\"emotion\":\"happy\",\"action\":\"wave\",\"place\":\"\",\"speech\":\"어흥! 반가워!\",\"memory\":\"\"}";
        assertThat(internal("/" + j.path("jobId").stringValue() + "/complete", Map.of("content", content), true).statusCode()).isEqualTo(200);

        Res res = chat.get(15, TimeUnit.SECONDS);
        assertThat(res.status()).isEqualTo(200);
        assertThat(res.body()).containsEntry("speech", "어흥! 반가워!").containsEntry("intent", "chat").doesNotContainKey("action"); // 모델이 action 을 내도 쓰지 않음 (D5)
        assertThat(internal("/" + j.path("jobId").stringValue() + "/complete", Map.of("content", content), true).statusCode()).isEqualTo(404);
    }
}
