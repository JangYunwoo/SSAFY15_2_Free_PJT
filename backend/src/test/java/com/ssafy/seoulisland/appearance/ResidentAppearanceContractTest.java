package com.ssafy.seoulisland.appearance;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.stream.Stream;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

class ResidentAppearanceContractTest {

    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final ResidentAppearanceContract CONTRACT = ResidentAppearanceContract.load(JSON);
    private static final JsonNode CASES = ResidentAppearanceContract.read(JSON,
            ResidentAppearanceContract.ROOT + "fixtures/schema-cases.v1.json");

    static Stream<Arguments> cases() {
        return CASES.path("cases").valueStream().map(item -> Arguments.of(item.path("name").asString(), item));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("cases")
    void sharedCasesHaveTheSameVerdictAndPath(String name, JsonNode item) {
        var violation = CONTRACT.validate(item.path("data"));
        assertThat(violation.isEmpty()).as(name).isEqualTo(item.path("valid").asBoolean());
        if (violation.isPresent()) {
            assertThat(violation.get().path()).as(name).startsWith(item.path("errorPath").asString());
        }
        if (item.has("canonical")) {
            assertThat(CONTRACT.canonical(item.path("data"))).as(name).isEqualTo(item.path("canonical").asString());
        }
    }

    @Test
    void templateDigestsMatchCanonicalManifestBytes() throws Exception {
        for (JsonNode template : CONTRACT.contract().path("templates")) {
            JsonNode manifest = ResidentAppearanceContract.read(JSON,
                    ResidentAppearanceContract.ROOT + template.path("file").asString());
            String canonical = canonicalTree(manifest);
            String digest = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(canonical.getBytes(StandardCharsets.UTF_8)));
            assertThat(digest).as(template.path("code").asString()).isEqualTo(template.path("sha256").asString());
        }
    }

    @Test
    void canonicalizationIsIdempotent() {
        JsonNode recipe = CASES.path("cases").get(0).path("data");
        String once = CONTRACT.canonical(recipe);
        assertThat(CONTRACT.canonical(JSON.readTree(once))).isEqualTo(once);
    }

    private static String canonicalTree(JsonNode value) {
        if (value.isArray()) {
            var array = JSON.createArrayNode();
            value.forEach(item -> array.add(JSON.readTree(canonicalTree(item))));
            return JSON.writeValueAsString(array);
        }
        if (value.isObject()) {
            var object = JSON.createObjectNode();
            value.properties().stream().sorted(java.util.Map.Entry.comparingByKey())
                    .forEach(entry -> object.set(entry.getKey(), JSON.readTree(canonicalTree(entry.getValue()))));
            return JSON.writeValueAsString(object);
        }
        return JSON.writeValueAsString(value);
    }
}
