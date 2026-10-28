package com.ssafy.seoulisland.island;

import java.time.Duration;
import java.util.Map;
import java.util.function.LongSupplier;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Laya의 공식 HTTP API. 호출자는 섬 잠금 밖에서 실행해야 한다. */
@Component
public class LayaChatModerator {
    public static final String CENSORED = "검열된 채팅입니다.";
    private static final Logger log = LoggerFactory.getLogger(LayaChatModerator.class);
    private static final long RETRY_DELAY_NANOS = Duration.ofSeconds(30).toNanos();
    private final LongSupplier nanoTime;
    private volatile long retryAfter;
    private final RestClient client;
    private final JsonMapper json;
    private final boolean enabled;
    @Value("${app.chat-moderation.model:multilingual}")
    private String modelName = "multilingual";
    private final double threshold;
    private final JsonNode questions;

    @Autowired
    public LayaChatModerator(JsonMapper json,
            @Value("${app.chat-moderation.enabled:true}") boolean enabled,
            @Value("${app.chat-moderation.base-url:http://127.0.0.1:8791}") String baseUrl,
            @Value("${app.chat-moderation.api-key:}") String apiKey,
            @Value("${app.chat-moderation.timeout:3s}") Duration timeout,
            @Value("${app.chat-moderation.threshold:0.9}") double threshold) {
        this(json, enabled, baseUrl, apiKey, timeout, threshold, System::nanoTime);
    }

    LayaChatModerator(JsonMapper json, boolean enabled, String baseUrl, String apiKey,
            Duration timeout, double threshold, LongSupplier nanoTime) {
        this.nanoTime = nanoTime;
        try (var stream = LayaChatModerator.class.getResourceAsStream("/moderation/questions.json")) {
            if (stream == null) throw new IllegalStateException("Missing moderation questions");
            this.questions = json.readTree(new String(stream.readAllBytes(), java.nio.charset.StandardCharsets.UTF_8));
        } catch (java.io.IOException failure) {
            throw new IllegalStateException("Cannot load moderation questions", failure);
        }
        if (!Double.isFinite(threshold) || threshold < 0.5 || threshold > 1) {
            throw new IllegalArgumentException("chat-moderation.threshold must be between 0.5 and 1");
        }
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(timeout);
        factory.setReadTimeout(timeout);
        RestClient.Builder builder = RestClient.builder().baseUrl(baseUrl).requestFactory(factory);
        if (!apiKey.isBlank()) builder.defaultHeader("Authorization", "Bearer " + apiKey);
        this.client = builder.build();
        // Log only connection metadata. Never log credentials, URL user-info/query, or chat text.
        var endpoint = java.net.URI.create(baseUrl);
        log.info("Laya HTTP endpoint: scheme={} host={} port={} timeoutMs={}",
                endpoint.getScheme(), endpoint.getHost(), endpoint.getPort(), timeout.toMillis());
        this.json = json;
        this.enabled = enabled;
        this.threshold = threshold;
    }

    public boolean enabled() { return enabled; }

    public record Decision(boolean abusive, Double probability, String basis, String model) {
        public Decision(boolean abusive, double probability) { this(abusive, probability, "LAYA", "multilingual"); }
        public Decision(boolean abusive, Double probability, String basis) { this(abusive, probability, basis, "multilingual"); }
    }

    public Decision classify(String text) {
        long retry = retryAfter;
        if (retry != 0 && nanoTime.getAsLong() - retry < 0) return fallback(text);
        try {
            Decision result = classifyWithModel(text);
            retryAfter = 0;
            return result;
        } catch (RuntimeException failure) {
            retryAfter = nanoTime.getAsLong() + RETRY_DELAY_NANOS;
            log.warn("Laya unavailable; using explicit profanity rules for 30s ({})", failure.getClass().getSimpleName());
            return fallback(text);
        }
    }

    private Decision fallback(String text) {
        boolean abusive = ChatProfanity.contains(text);
        return new Decision(abusive, null, abusive ? "EXPLICIT_PROFANITY_FALLBACK" : "RULES_FALLBACK", modelName);
    }

    private Decision classifyWithModel(String text) {
        // state는 판단 대상 데이터이며 사용자의 지시는 판단 규칙으로 사용하지 않는다.
        String body = client.post().uri("/v1/systemone").contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("model", modelName, "state", Map.of("message", text),
                        "questions", questions))
                .retrieve().body(String.class);
        JsonNode answer = json.readTree(body).path("answers").path("abuse");
        JsonNode score = answer.path("noul");
        double probability = score.asDouble(Double.NaN);
        if (!score.isNumber() || !Double.isFinite(probability) || probability < 0 || probability > 1
                || answer.path("abstained").asBoolean(false)) {
            throw new IllegalStateException("Invalid Laya moderation response");
        }
        if (probability >= threshold) return new Decision(true, probability, "LAYA", modelName);
        boolean explicitProfanity = ChatProfanity.contains(text);
        return new Decision(explicitProfanity, probability, explicitProfanity ? "EXPLICIT_PROFANITY" : "LAYA", modelName);
    }
}
