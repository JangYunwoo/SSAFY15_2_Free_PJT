package com.ssafy.seoulisland.npc;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * Ollama {@code POST /api/chat} 호출. 생각 모드는 끄고({@code think:false}) 응답 모양은 JSON schema 로 강제한다.
 * 플레이어가 쓴 말은 로그에 남기지 않는다.
 */
/** 기본(direct): 서버와 같은 PC 의 Ollama 를 직접 부른다. EC2 처럼 GPU 가 없는 서버는 relay 모드({@link NpcRelay})를 쓴다 */
@Component
@ConditionalOnProperty(name = "app.npc.mode", havingValue = "direct", matchIfMissing = true)
class OllamaNpcLlm implements NpcLlm {

    /** 모델이 반드시 지켜야 하는 응답 모양 (서버가 한 번 더 검사한다) */
    static final Map<String, Object> FORMAT = Map.of(
            "type", "object",
            "properties", properties(),
            "required", List.of("emotion", "action", "place", "speech", "memory"));

    /** 감정 · 행동을 먼저 고르고 그에 맞는 대사를 쓰게 칸 순서를 고정한다 (Ollama 는 이 순서대로 만든다) */
    private static Map<String, Object> properties() {
        List<String> places = new ArrayList<>(List.of(""));
        places.addAll(NpcPersonas.PLACES.keySet());
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("emotion", Map.of("type", "string", "enum", NpcChatService.EMOTIONS));
        p.put("action", Map.of("type", "string", "enum", NpcPersonas.ACTIONS));
        p.put("place", Map.of("type", "string", "enum", places));
        p.put("speech", Map.of("type", "string"));
        p.put("memory", Map.of("type", "string"));
        return p;
    }

    /** 대화 · 예열 공통 생성 옵션 (num_ctx 가 다르면 Ollama 가 모델을 다시 올린다). 성격 · 예시 · 기억 · 최근 대화가 들어가게 4096 */
    //  temperature · top_p · top_k 는 Qwen3 가 권하는 non-thinking 값
    static final Map<String, Object> OPTIONS = Map.of("temperature", 0.7, "top_p", 0.8, "top_k", 20, "num_predict", 200, "num_ctx", 4096);

    private final NpcProperties props;
    private final JsonMapper json;
    private final HttpClient http;

    OllamaNpcLlm(NpcProperties props, JsonMapper json) {
        this.props = props;
        this.json = json;
        this.http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build();
    }

    @Override
    public String complete(List<Message> messages) {
        Map<String, Object> body = new java.util.HashMap<>(Map.of(
                "model", props.model(),
                "stream", false,
                "think", false,
                "keep_alive", props.keepAlive(),
                "options", OPTIONS,
                "messages", messages));
        if (structured(props.model())) {
            body.put("format", FORMAT);
        }
        JsonNode content = json.readTree(post("/api/chat", body, props.timeout())).path("message").path("content");
        if (!content.isString()) {
            throw new NpcLlmException("Ollama 응답에 message.content 가 없음", null);
        }
        return content.asString();
    }

    /** 모델만 GPU 에 올려 둔다 (프롬프트 없는 generate). 처음 올릴 때 수십 초 걸리므로 넉넉히 기다린다 */
    @Override
    public void warmUp() {
        // 대화와 같은 num_ctx 로 올려야 첫 대화에서 모델을 다시 올리지 않는다
        post("/api/generate", Map.of("model", props.model(), "keep_alive", props.keepAlive(), "options", OPTIONS), WARMUP_TIMEOUT);
    }

    static final Duration WARMUP_TIMEOUT = Duration.ofMinutes(3);

    /**
     * 응답 모양을 JSON schema 로 강제할 수 있는 모델인가. Kanana GGUF 는 Ollama(llama.cpp)의 형식 강제에서 500 을 내서 강제하지 않는다 —
     * 예시 · 규칙만으로도 다섯 칸 JSON 을 낸다 (진단 80개 모두 통과). 뒤에 붙는 특수 토큰은 {@link NpcChatService#parse} 가 걸러 낸다
     */
    static boolean structured(String model) {
        return model == null || !model.toLowerCase().contains("kanana");
    }
    /** 말 벡터는 CPU 로 50ms 안팎. 처음 모델을 올릴 때만 길다 */
    static final Duration EMBED_TIMEOUT = Duration.ofSeconds(5);
    /** 말 벡터 모델은 CPU 로 (GPU 의 대화 모델을 밀어내지 않게) */
    static final Map<String, Object> EMBED_OPTIONS = Map.of("num_gpu", 0);

    @Override
    public java.util.Optional<float[]> embed(String text) {
        try {
            String body = post("/api/embed", Map.of("model", NpcExamples.EMBED_MODEL, "input", text, "keep_alive", props.keepAlive(),
                    "options", EMBED_OPTIONS), EMBED_TIMEOUT);
            return vector(json.readTree(body).path("embeddings").path(0));
        } catch (RuntimeException e) {
            return java.util.Optional.empty(); // 모범 대답 없이 대답한다
        }
    }

    /** JSON 숫자 배열 → float[] (비었거나 숫자가 아니면 빈 값) */
    static java.util.Optional<float[]> vector(tools.jackson.databind.JsonNode node) {
        if (!node.isArray() || node.isEmpty()) {
            return java.util.Optional.empty();
        }
        float[] v = new float[node.size()];
        for (int i = 0; i < v.length; i++) {
            if (!node.get(i).isNumber()) {
                return java.util.Optional.empty();
            }
            v[i] = node.get(i).floatValue();
        }
        return java.util.Optional.of(v);
    }

    private String post(String path, Map<String, Object> body, Duration timeout) {
        HttpRequest req = HttpRequest.newBuilder(URI.create(props.ollamaUrl() + path))
                .timeout(timeout)
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body), StandardCharsets.UTF_8))
                .build();
        try {
            HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            if (res.statusCode() != 200) {
                throw new NpcLlmException("Ollama 응답 코드 " + res.statusCode(), null);
            }
            return res.body();
        } catch (IOException e) {
            throw new NpcLlmException("Ollama 연결 실패: " + e.getClass().getSimpleName(), e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new NpcLlmException("Ollama 요청이 중단됨", e);
        }
    }
}
