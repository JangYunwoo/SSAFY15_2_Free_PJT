package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.sun.net.httpserver.HttpServer;
import com.ssafy.seoulisland.npc.NpcLlm.Message;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** direct 모드: NPC 대화(complete)에만 대화 칸 형식(FORMAT)을 붙이고, 생각(think, AgentMind 판단)에는 안 붙인다 */
class OllamaNpcLlmFormatTest {

    static final JsonMapper JSON = JsonMapper.builder().build();
    static final List<Message> ASK = List.of(new Message("system", "후보 중 하나를 골라라"), new Message("user", "다음에 뭐 하지?"));

    HttpServer ollama;
    final List<JsonNode> requests = new CopyOnWriteArrayList<>();
    volatile String answer = "{}";

    @BeforeEach
    void start() throws IOException {
        ollama = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        ollama.createContext("/api/chat", ex -> {
            requests.add(JSON.readTree(ex.getRequestBody().readAllBytes()));
            byte[] out = JSON.writeValueAsString(java.util.Map.of("message", java.util.Map.of("role", "assistant", "content", answer)))
                    .getBytes(StandardCharsets.UTF_8);
            ex.sendResponseHeaders(200, out.length);
            ex.getResponseBody().write(out);
            ex.close();
        });
        ollama.start();
    }

    @AfterEach
    void stop() {
        ollama.stop(0);
    }

    OllamaNpcLlm llm(String model) {
        String url = "http://127.0.0.1:" + ollama.getAddress().getPort();
        return new OllamaNpcLlm(new NpcProperties(true, url, model, Duration.ofSeconds(5), 20, null, null, false), JSON);
    }

    @Test
    @DisplayName("qwen3:8b — think 요청에는 format 이 없고 응답의 pick 을 읽을 수 있다")
    void qwenThinkHasNoFormat() {
        answer = "{\"pick\": \"fish\", \"why\": \"배고파서\", \"evidence\": \"어제 낚시\"}";
        String raw = llm("qwen3:8b").think(ASK);

        assertThat(requests).hasSize(1);
        assertThat(requests.get(0).has("format")).isFalse();
        assertThat(requests.get(0).path("model").asString()).isEqualTo("qwen3:8b");
        assertThat(JSON.readTree(raw).path("pick").asString()).isEqualTo("fish");
    }

    @Test
    @DisplayName("qwen3:8b — complete(NPC 대화) 요청에는 기존 FORMAT 이 그대로 붙는다")
    void qwenCompleteKeepsFormat() {
        answer = "{\"emotion\": \"happy\", \"speech\": \"안녕\", \"memory\": \"\"}";
        llm("qwen3:8b").complete(ASK);

        assertThat(requests).hasSize(1);
        assertThat(requests.get(0).path("format")).isEqualTo(JSON.valueToTree(OllamaNpcLlm.FORMAT));
    }

    @Test
    @DisplayName("kanana — complete · think 모두 format 없음 (기존 동작)")
    void kananaNeverFormats() {
        OllamaNpcLlm llm = llm(NpcProperties.DEFAULT_MODEL);
        llm.complete(ASK);
        answer = "{\"pick\": \"rest\"}";
        String raw = llm.think(ASK);

        assertThat(requests).hasSize(2);
        assertThat(requests).allSatisfy(r -> assertThat(r.has("format")).isFalse());
        assertThat(JSON.readTree(raw).path("pick").asString()).isEqualTo("rest");
    }
}
