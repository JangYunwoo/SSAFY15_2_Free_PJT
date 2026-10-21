package com.ssafy.seoulisland.customization;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Stream;

import javax.imageio.ImageIO;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/**
 * Customization v1 validator 가 shared golden fixture 와 같은 판정을 내는지.
 *
 * <p>{@code fixtures/schema-cases.v1.json} 46 케이스를 classpath 에서 그대로 읽는다 — 프런트·worker 도 같은
 * 파일을 돌린다. errorPath 는 처음 실패하는 JSON Pointer 의 접두사다 (같거나 더 깊어도 된다).
 */
class CustomizationSchemaConformanceTest {

    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final CustomizationContract CONTRACT = CustomizationContract.load(JSON);
    private static final CustomizationValidator VALIDATOR = new CustomizationValidator(CONTRACT, JSON);
    private static final UUID VEHICLE = UUID.fromString("3f0c2a54-8d1e-4b6a-9c2f-0a1b2c3d4e5f");

    static Stream<Arguments> cases() {
        JsonNode fixture = CustomizationContract.read(JSON, CustomizationContract.ROOT + "fixtures/schema-cases.v1.json");
        List<Arguments> out = new ArrayList<>();
        for (JsonNode c : fixture.path("cases")) {
            out.add(Arguments.of(c.path("name").asString(), c));
        }
        return out.stream();
    }

    @Test
    @DisplayName("fixture 는 46 케이스다")
    void 케이스_수() {
        assertThat(cases()).hasSize(46);
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("cases")
    void 같은_판정(String name, JsonNode c) {
        Optional<SchemaSubsetValidator.Violation> violation = VALIDATOR.schemaViolation(c.get("data"));
        if (c.path("valid").asBoolean()) {
            assertThat(violation).as(name).isEmpty();
            return;
        }
        assertThat(violation).as(name).isPresent();
        JsonNode expected = c.get("errorPath");
        if (expected != null && expected.isString()) {
            assertThat(violation.get().path()).as(name + " " + violation.get().reason()).startsWith(expected.asString());
        }
    }

    // --- 서버 규칙 ------------------------------------------------------------

    @Test
    @DisplayName("범위 밖 유한 rotation 은 정규화한 뒤 검사한다 (190 -> -170, 180 -> -180)")
    void rotation_정규화() {
        ObjectNode data = valid();
        ((ObjectNode) data.path("decals").get(0)).put("rotation", 190);
        var validated = VALIDATOR.validate(data, VEHICLE, "seoul-car", 1);
        assertThat(validated.data().path("decals").get(0).path("rotation").asInt()).isEqualTo(-170);

        ((ObjectNode) data.path("decals").get(0)).put("rotation", 180);
        assertThat(VALIDATOR.validate(data, VEHICLE, "seoul-car", 1).data().path("decals").get(0).path("rotation")
                .asDouble()).isEqualTo(-180);
        ((ObjectNode) data.path("decals").get(0)).put("rotation", -540.5);
        assertThat(VALIDATOR.validate(data, VEHICLE, "seoul-car", 1).data().path("decals").get(0).path("rotation")
                .asDouble()).isEqualTo(179.5);
        assertThat(CustomizationValidator.normalizeRotation(-190)).isEqualTo(170);
    }

    @Test
    @DisplayName("문자열 rotation 은 정규화하지 않고 INVALID_CUSTOMIZATION")
    void rotation_문자열() {
        ObjectNode data = valid();
        ((ObjectNode) data.path("decals").get(0)).put("rotation", "15");
        assertInvalid(data, "/decals/0/rotation");
    }

    @Test
    @DisplayName("16 KiB 를 넘는 직렬화는 거부한다")
    void 크기_상한() {
        ObjectNode data = valid();
        data.put("padding", "x".repeat(17_000));
        assertInvalid(data, "");
    }

    @Test
    @DisplayName("stock allowlist 에 없는 stockId 는 형식이 맞아도 거부한다")
    void stock_allowlist() {
        ObjectNode data = valid();
        ((ObjectNode) data.path("decals").get(0).path("ref")).put("stockId", "unicorn-99");
        assertInvalid(data, "/decals/0/ref/stockId");
    }

    @Test
    @DisplayName("템플릿 code·version 이 차와 다르면 INCOMPATIBLE_TEMPLATE")
    void 템플릿_불일치() {
        ObjectNode data = valid();
        data.put("templateVersion", 2);
        assertThatThrownBy(() -> VALIDATOR.validate(data, VEHICLE, "seoul-car", 1))
                .isInstanceOfSatisfying(ApiV1Exception.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.INCOMPATIBLE_TEMPLATE));
    }

    @Test
    @DisplayName("data.vehicleAssetId 가 요청 차량과 다르면 거부한다")
    void 차량_불일치() {
        assertThatThrownBy(() -> VALIDATOR.validate(valid(), UUID.randomUUID(), "seoul-car", 1))
                .isInstanceOfSatisfying(ApiV1Exception.class, e -> {
                    assertThat(e.code()).isEqualTo(ErrorCode.INVALID_CUSTOMIZATION);
                    assertThat(e.details().get("path")).isEqualTo("/vehicleAssetId");
                });
    }

    // --- raw RGBA --------------------------------------------------------------

    @Test
    @DisplayName("raw RGBA SHA-256 이 shared stock·마스크 PNG 의 기록값과 같다")
    void raw_rgba_해시() throws Exception {
        for (JsonNode item : CONTRACT.stockDecals()) {
            assertThat(rawHash("stock-decals/" + item.path("stockId").asString() + ".png"))
                    .as(item.path("stockId").asString()).isEqualTo(item.path("rawRgbaSha256").asString());
        }
        JsonNode assets = CONTRACT.templateManifest().path("assets");
        for (String mask : List.of("bodyMask", "secondaryMask", "protectedMask")) {
            assertThat(rawHash("templates/" + assets.path(mask).path("path").asString()))
                    .as(mask).isEqualTo(assets.path(mask).path("rawRgbaSha256").asString());
        }
    }

    private static String rawHash(String resource) throws Exception {
        try (InputStream in = CustomizationSchemaConformanceTest.class.getClassLoader()
                .getResourceAsStream(CustomizationContract.ROOT + resource)) {
            assertThat(in).as(resource).isNotNull();
            return RgbaImages.sha256(RgbaImages.rawRgba(ImageIO.read(in)));
        }
    }

    private static void assertInvalid(JsonNode data, String path) {
        assertThatThrownBy(() -> VALIDATOR.validate(data, VEHICLE, "seoul-car", 1))
                .isInstanceOfSatisfying(ApiV1Exception.class, e -> {
                    assertThat(e.code()).isEqualTo(ErrorCode.INVALID_CUSTOMIZATION);
                    assertThat(String.valueOf(e.details().get("path"))).startsWith(path);
                });
    }

    static ObjectNode valid() {
        JsonNode fixture = CustomizationContract.read(JSON, CustomizationContract.ROOT + "fixtures/schema-cases.v1.json");
        return (ObjectNode) fixture.path("cases").get(0).path("data").deepCopy();
    }
}
