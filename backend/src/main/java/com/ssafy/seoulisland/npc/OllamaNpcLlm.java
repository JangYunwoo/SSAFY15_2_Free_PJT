package com.ssafy.seoulisland.npc;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.Map;

import org.springframework.stereotype.Component;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * Ollama {@code POST /api/chat} 호출. 생각 모드는 끄고({@code think:false}) 응답 모양은 JSON schema 로 강제한다.
 * 플레이어가 쓴 말은 로그에 남기지 않는다.
 */
@Component
class OllamaNpcLlm implements NpcLlm {

    /** 모델이 반드시 지켜야 하는 응답 모양 (서버가 한 번 더 검사한다) */
    static final Map<String, Object> FORMAT = Map.of(
            "type", "object",
            "properties", Map.of(
                    "speech", Map.of("type", "string"),
                    "emotion", Map.of("type", "string", "enum", NpcChatService.EMOTIONS)),
            "required", List.of("speech", "emotion"));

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
        Map<String, Object> body = Map.of(
                "model", props.model(),
                "stream", false,
                "think", false,
                "keep_alive", "30m",
                "format", FORMAT,
                "options", Map.of("temperature", 0.7, "num_predict", 160, "num_ctx", 2048),
                "messages", messages);
        HttpRequest req = HttpRequest.newBuilder(URI.create(props.ollamaUrl() + "/api/chat"))
                .timeout(props.timeout())
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body), StandardCharsets.UTF_8))
                .build();
        try {
            HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            if (res.statusCode() != 200) {
                throw new NpcLlmException("Ollama 응답 코드 " + res.statusCode(), null);
            }
            JsonNode content = json.readTree(res.body()).path("message").path("content");
            if (!content.isString()) {
                throw new NpcLlmException("Ollama 응답에 message.content 가 없음", null);
            }
            return content.asString();
        } catch (IOException e) {
            throw new NpcLlmException("Ollama 연결 실패: " + e.getClass().getSimpleName(), e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new NpcLlmException("Ollama 요청이 중단됨", e);
        }
    }
}
