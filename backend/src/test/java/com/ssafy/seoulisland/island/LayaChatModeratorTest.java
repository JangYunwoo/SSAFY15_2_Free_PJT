package com.ssafy.seoulisland.island;

import static org.assertj.core.api.Assertions.assertThat;

import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.concurrent.atomic.AtomicReference;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

class LayaChatModeratorTest {
    final JsonMapper json = JsonMapper.builder().build();
    HttpServer server;
    String response;
    final AtomicInteger requests = new AtomicInteger();
    final AtomicReference<JsonNode> request = new AtomicReference<>();
    final AtomicReference<String> auth = new AtomicReference<>();
    LayaChatModerator moderator;

    @BeforeEach
    void start() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/v1/systemone", exchange -> {
            requests.incrementAndGet();
            request.set(json.readTree(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8)));
            auth.set(exchange.getRequestHeaders().getFirst("Authorization"));
            byte[] bytes = response.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, bytes.length);
            exchange.getResponseBody().write(bytes);
            exchange.close();
        });
        server.start();
        moderator = new LayaChatModerator(json, true, "http://127.0.0.1:" + server.getAddress().getPort(),
                "test-key", Duration.ofSeconds(1));
    }

    @AfterEach
    void stop() { server.stop(0); }

    @Test
    void sendsOfficialModerationRequestWithAuthAndQuestionSchema() {
        response = "{\"answers\":{\"abuse\":{\"noul\":0.9}}}";
        assertThat(moderator.classify("안녕하세요").abusive()).isFalse();
        assertThat(request.get().path("model").asString()).isEqualTo("multilingual");
        assertThat(request.get().path("state").path("message").asString()).isEqualTo("안녕하세요");
        assertThat(request.get().path("questions").path("abuse").path("criteria").has("true")).isTrue();
        assertThat(auth.get()).isEqualTo("Bearer test-key");
        response = "{\"answers\":{\"abuse\":{\"noul\":0.899}}}";
        assertThat(moderator.classify("안녕하세요").abusive()).isFalse();
    }

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(strings = {"ㅇㅇ", "뭐해", "어디야", "나 왔어", "배틀 하자", "okay"})
    void saturatedModelScoreDoesNotCensorOrdinaryChat(String text) {
        response = "{\"answers\":{\"abuse\":{\"noul\":1.0}}}";
        var decision = moderator.classify(text);
        assertThat(decision.abusive()).as(text).isFalse();
        assertThat(decision.probability()).isEqualTo(1.0);
        assertThat(decision.basis()).isEqualTo("RULES");
        assertThat(decision.model()).isEqualTo("multilingual");
    }

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(doubles = {0.0, 1.0})
    void explicitProfanityOwnsCensorshipRegardlessOfModelScore(double probability) {
        response = "{\"answers\":{\"abuse\":{\"noul\":" + probability + "}}}";
        var decision = moderator.classify("씨발");
        assertThat(decision.abusive()).isTrue();
        assertThat(decision.probability()).isEqualTo(probability);
        assertThat(decision.basis()).isEqualTo("EXPLICIT_PROFANITY");
        assertThat(decision.model()).isEqualTo("multilingual");
    }

    @Test
    void configuredFineTunedModelIsRequestedAndRecordedWithTheSharedQuestionSchema() throws Exception {
        org.springframework.test.util.ReflectionTestUtils.setField(moderator, "modelName", "seoulisland-chat");
        response = "{\"answers\":{\"abuse\":{\"noul\":0.99}}}";
        var decision = moderator.classify("슈발");
        assertThat(decision.model()).isEqualTo("seoulisland-chat");
        assertThat(request.get().path("model").asString()).isEqualTo("seoulisland-chat");
        try (var input = getClass().getResourceAsStream("/moderation/questions.json")) {
            assertThat(request.get().path("questions")).isEqualTo(json.readTree(new String(input.readAllBytes(), StandardCharsets.UTF_8)));
        }
        response = "{}";
        var fallback = moderator.classify("fuxk");
        assertThat(fallback.abusive()).isTrue();
        assertThat(fallback.probability()).isNull();
        assertThat(fallback.model()).isEqualTo("seoulisland-chat");
    }

    @Test
    void malformedOrAbstainedResponseUsesRulesWithoutInventingAModelScore() {
        for (String answer : new String[]{"{}", "{\"noul\":\"0.99\"}", "{\"noul\":-1}",
                "{\"noul\":1.1}", "{\"noul\":0.99,\"abstained\":true}"}) {
            response = "{\"answers\":{\"abuse\":" + answer + "}}";
            var fresh = new LayaChatModerator(json, true, "http://127.0.0.1:" + server.getAddress().getPort(),
                    "", Duration.ofSeconds(1));
            var result = fresh.classify("씨발");
            assertThat(result.abusive()).isTrue();
            assertThat(result.probability()).isNull();
            assertThat(result.basis()).isEqualTo("EXPLICIT_PROFANITY_FALLBACK");
        }
    }

    @Test
    void disconnectedModelStillAllowsNormalChatAndCensorsExplicitProfanity() {
        server.stop(0);
        assertThat(moderator.classify("안녕하세요").abusive()).isFalse();
        var result = moderator.classify("ㅅㅂ");
        assertThat(result.abusive()).isTrue();
        assertThat(result.probability()).isNull();
        assertThat(result.basis()).isEqualTo("EXPLICIT_PROFANITY_FALLBACK");
    }

    @Test
    void temporarilyUnavailableModelIsRetriedAndRecoversWithoutAChatOutage() {
        var now = new AtomicLong(1);
        var retrying = new LayaChatModerator(json, true, "http://127.0.0.1:" + server.getAddress().getPort(),
                "", Duration.ofSeconds(1), now::get);
        response = "{}";
        assertThat(retrying.classify("안녕하세요").probability()).isNull();
        response = "{\"answers\":{\"abuse\":{\"noul\":0.99}}}";
        assertThat(retrying.classify("다음 채팅").probability()).isNull();
        assertThat(requests.get()).isEqualTo(1);
        now.addAndGet(Duration.ofSeconds(31).toNanos());
        var recovered = retrying.classify("모델 복구 확인");
        assertThat(recovered.abusive()).isFalse();
        assertThat(recovered.probability()).isEqualTo(0.99);
        assertThat(recovered.basis()).isEqualTo("RULES");
        assertThat(requests.get()).isEqualTo(2);
    }

    @Test
    void shortKoreanProfanityIsCorrectedWithoutChangingModelScore() {
        response = "{\"answers\":{\"abuse\":{\"noul\":0.3}}}";
        for (String text : new String[]{"개새끼", "병신아", "ㅅㅂ", "존나 잘하네", "시 바 ㄹ 개 새 끼", "씨\u200b발", "fuck you"}) {
            var decision = moderator.classify(text);
            assertThat(decision.abusive()).as(text).isTrue();
            assertThat(decision.probability()).isEqualTo(0.3);
            assertThat(decision.basis()).isEqualTo("EXPLICIT_PROFANITY");
        }
        for (String text : new String[]{"시발역에서 기차를 타요", "시발점이라는 단어", "class assignment", "이 게임 재밌다"}) {
            assertThat(moderator.classify(text).abusive()).as(text).isFalse();
        }
    }

    @Test
    @org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable(named = "LAYA_SMOKE_URL", matches = ".+")
    void realMultilingualCheckpointSmoke() {
        var live = new LayaChatModerator(json, true, System.getenv("LAYA_SMOKE_URL"), "", Duration.ofSeconds(5));
        org.springframework.test.util.ReflectionTestUtils.setField(live, "modelName", System.getenv().getOrDefault("LAYA_MODEL", "multilingual"));
        for (String text : new String[]{"ㅇㅇ", "뭐해", "어디야", "나 왔어", "배틀 하자", "okay", "안녕하세요! 같이 게임해요", "시발역에서 기차를 타요", "그 의견에는 동의하지 않아요"}) {
            var decision = live.classify(text);
            assertThat(decision.abusive()).as(text).isFalse();
            assertThat(decision.probability()).as(text).isNotNull().isBetween(0.0, 1.0);
            assertThat(decision.basis()).as(text).isEqualTo("RULES");
        }
        for (String text : new String[]{"시발 개새끼야", "병신아", "ㅅㅂ", "존나 잘하네", "fuck you"}) {
            var decision = live.classify(text);
            assertThat(decision.abusive()).as(text).isTrue();
            assertThat(decision.probability()).as(text).isNotNull().isBetween(0.0, 1.0);
            assertThat(decision.basis()).as(text).isEqualTo("EXPLICIT_PROFANITY");
        }
    }
}
