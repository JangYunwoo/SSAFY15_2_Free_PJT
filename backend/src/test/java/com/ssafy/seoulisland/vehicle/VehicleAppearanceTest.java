package com.ssafy.seoulisland.vehicle;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.vehicle.VehicleAppearance.Appearance;

import tools.jackson.databind.json.JsonMapper;

/** 외형 v1 규칙: 쓰기는 엄격, 읽기는 관대, 능력은 허용 목록 하나만 (fail closed). */
class VehicleAppearanceTest {

    private final JsonMapper json = JsonMapper.builder().build();

    private Appearance write(String raw) {
        return VehicleAppearance.parseWrite(json.readTree(raw), json);
    }

    private void rejected(String raw, ErrorCode code, String field) {
        assertThatThrownBy(() -> write(raw))
                .isInstanceOfSatisfying(ApiV1Exception.class, e -> {
                    assertThat(e.code()).isEqualTo(code);
                    if (field != null) {
                        assertThat(e.details()).containsEntry("field", field);
                    }
                });
    }

    @Test
    @DisplayName("부위별 색 (1116): 아는 부위 · 올바른 색만 쓰고, 순서 고정 · 대문자로 저장, 읽을 때는 관대")
    void partColours() {
        var parsed = write("""
                {"schemaVersion":1,"paint":{"primary":null,"parts":{"trim":"#00ff00","secondary":"#123abc","light-tail":null}}}""");
        assertThat(parsed.parts()).containsExactly(java.util.Map.entry("secondary", "#123ABC"), java.util.Map.entry("trim", "#00FF00"));
        assertThat(json.writeValueAsString(parsed.view())).isEqualTo(
                "{\"schemaVersion\":1,\"paint\":{\"primary\":null,\"parts\":{\"secondary\":\"#123ABC\",\"trim\":\"#00FF00\"}}}");
        rejected("{\"schemaVersion\":1,\"paint\":{\"primary\":null,\"parts\":{\"glass\":\"#000000\"}}}", ErrorCode.INVALID_APPEARANCE, "appearance.paint.parts.glass");
        rejected("{\"schemaVersion\":1,\"paint\":{\"primary\":null,\"parts\":{\"trim\":\"red\"}}}", ErrorCode.INVALID_APPEARANCE, "appearance.paint.parts.trim");
        rejected("{\"schemaVersion\":1,\"paint\":{\"primary\":null,\"parts\":[\"trim\"]}}", ErrorCode.INVALID_APPEARANCE, "appearance.paint.parts");
        var read = VehicleAppearance.read("{\"schemaVersion\":1,\"paint\":{\"primary\":\"#ff0000\",\"parts\":{\"trim\":\"#00ff00\",\"glass\":\"#000000\",\"secondary\":3}}}", json);
        assertThat(read.primary()).isEqualTo("#FF0000");
        assertThat(read.parts()).isEqualTo(java.util.Map.of("trim", "#00FF00"));
        assertThat(new Appearance("#FF0000").parts()).isEmpty();
        assertThat(write("{\"schemaVersion\":1,\"paint\":{\"primary\":null}}").view())
                .as("부위 색이 없으면 예전 모양 그대로").isEqualTo(new Appearance(null).view());
    }

    @Test
    @DisplayName("material-slot-v1 능력: 저장된 부위 목록만, body 가 없으면 unsupported, 부위 지원 여부")
    void slotCapability() {
        var cap = VehicleAppearance.readCapability(
                "{\"schemaVersion\":1,\"primaryPaint\":\"material-slot-v1\",\"slots\":[\"body\",\"trim\",\"glass\",\"trim\"]}", json);
        assertThat(cap.slotPaint()).isTrue();
        assertThat(cap.slots()).containsExactly("body", "trim");
        assertThat(cap.supportsPrimaryPaint()).isTrue();
        assertThat(cap.supportsParts(java.util.List.of("trim"))).isTrue();
        assertThat(cap.supportsParts(java.util.List.of("secondary"))).isFalse();
        assertThat(cap.withTint()).isSameAs(cap);
        assertThat(VehicleAppearance.readCapability("{\"schemaVersion\":1,\"primaryPaint\":\"material-slot-v1\",\"slots\":[\"trim\"]}", json).primaryPaint())
                .isEqualTo(VehicleAppearance.PRIMARY_PAINT_UNSUPPORTED);
        assertThat(VehicleAppearance.Capability.UNSUPPORTED.supportsParts(java.util.List.of("trim"))).isFalse();
        assertThat(VehicleAppearance.Capability.UNSUPPORTED.supportsParts(java.util.List.of())).isTrue();
    }

    @Test
    @DisplayName("전체 물들이기는 칠할 자리를 모르는 몸통에만 주는 파생 능력이고, 저장 값으로는 읽지 않는다")
    void wholeTintIsDerivedOnlyForUnsupported() {
        var unsupported = VehicleAppearance.Capability.UNSUPPORTED;
        assertThat(unsupported.supportsPrimaryPaint()).isFalse();
        assertThat(unsupported.withTint().primaryPaint()).isEqualTo(VehicleAppearance.PRIMARY_PAINT_VERTEX_TINT);
        assertThat(unsupported.withTint().supportsPrimaryPaint()).isTrue();
        assertThat(unsupported.withTint().tint()).isTrue();
        var weights = new VehicleAppearance.Capability(VehicleAppearance.PRIMARY_PAINT_VERTEX_WEIGHT);
        assertThat(weights.withTint()).isSameAs(weights);
        assertThat(weights.tint()).isFalse();
        assertThat(VehicleAppearance.readCapability("{\"schemaVersion\":1,\"primaryPaint\":\"vertex-tint-v1\"}", JsonMapper.builder().build()).primaryPaint())
                .as("저장된 값으로 들어오면 fail closed").isEqualTo(VehicleAppearance.PRIMARY_PAINT_UNSUPPORTED);
    }

    @Test
    @DisplayName("색은 대문자로 정규화하고 null 은 원본 색(초기화)이다")
    void 정규화와_초기화() {
        assertThat(write("{\"schemaVersion\":1,\"paint\":{\"primary\":\"#5aa9e6\"}}").primary()).isEqualTo("#5AA9E6");
        assertThat(write("{\"schemaVersion\":1,\"paint\":{\"primary\":null}}").primary()).isNull();
        assertThat(Appearance.ORIGINAL.view()).isEqualTo(java.util.Map.of("schemaVersion", 1,
                "paint", java.util.Collections.singletonMap("primary", null)));
    }

    @Test
    @DisplayName("잘못된 색 · 모르는 키 · 빠진 값은 INVALID_APPEARANCE 와 필드를 돌려준다")
    void 잘못된_값() {
        rejected("{\"schemaVersion\":1,\"paint\":{\"primary\":\"red\"}}", ErrorCode.INVALID_APPEARANCE, "appearance.paint.primary");
        rejected("{\"schemaVersion\":1,\"paint\":{\"primary\":\"#12345\"}}", ErrorCode.INVALID_APPEARANCE, "appearance.paint.primary");
        rejected("{\"schemaVersion\":1,\"paint\":{\"primary\":123456}}", ErrorCode.INVALID_APPEARANCE, "appearance.paint.primary");
        rejected("{\"schemaVersion\":1,\"paint\":{}}", ErrorCode.INVALID_APPEARANCE, "appearance.paint.primary");
        rejected("{\"schemaVersion\":1,\"paint\":{\"primary\":null,\"secondary\":\"#000000\"}}", ErrorCode.INVALID_APPEARANCE, "appearance.paint.secondary");
        rejected("{\"schemaVersion\":1,\"paint\":{\"primary\":null},\"wheels\":\"x\"}", ErrorCode.INVALID_APPEARANCE, "appearance.wheels");
        rejected("{\"schemaVersion\":1}", ErrorCode.INVALID_APPEARANCE, "appearance.paint");
        rejected("{\"paint\":{\"primary\":null}}", ErrorCode.INVALID_APPEARANCE, "appearance.schemaVersion");
        rejected("[1]", ErrorCode.INVALID_APPEARANCE, "appearance");
    }

    @Test
    @DisplayName("바퀴 방식: auto · generated · default 만, 없으면 auto. auto 는 저장 · 응답 모양에 키를 남기지 않는다")
    void 바퀴_방식() {
        assertThat(write("{\"schemaVersion\":1,\"paint\":{\"primary\":null}}").wheels()).isEqualTo("auto");
        Appearance def = write("{\"schemaVersion\":1,\"paint\":{\"primary\":\"#5aa9e6\"},\"wheels\":\"default\"}");
        assertThat(def.wheels()).isEqualTo("default");
        assertThat(def.primary()).isEqualTo("#5AA9E6");
        assertThat(def.view()).containsEntry("wheels", "default");
        assertThat(write("{\"schemaVersion\":1,\"paint\":{\"primary\":null},\"wheels\":\"generated\"}").view()).containsEntry("wheels", "generated");
        assertThat(write("{\"schemaVersion\":1,\"paint\":{\"primary\":null},\"wheels\":\"auto\"}").view()).doesNotContainKey("wheels");
        rejected("{\"schemaVersion\":1,\"paint\":{\"primary\":null},\"wheels\":null}", ErrorCode.INVALID_APPEARANCE, "appearance.wheels");
        rejected("{\"schemaVersion\":1,\"paint\":{\"primary\":null},\"wheels\":\"none\"}", ErrorCode.INVALID_APPEARANCE, "appearance.wheels");
        // 읽기는 관대: 모르는 값 · 깨진 색에도 바퀴는 살리고, 모르는 바퀴 값은 auto
        assertThat(VehicleAppearance.read("{\"schemaVersion\":1,\"paint\":{\"primary\":\"#00FF00\"},\"wheels\":\"default\"}", json))
                .isEqualTo(new Appearance("#00FF00", "default"));
        assertThat(VehicleAppearance.read("{\"schemaVersion\":1,\"paint\":{\"primary\":\"red\"},\"wheels\":\"default\"}", json).wheels()).isEqualTo("default");
        assertThat(VehicleAppearance.read("{\"schemaVersion\":1,\"paint\":{\"primary\":null},\"wheels\":\"hover\"}", json).wheels()).isEqualTo("auto");
        assertThat(VehicleAppearance.read("{\"schemaVersion\":1,\"paint\":{\"primary\":null}}", json)).isEqualTo(Appearance.ORIGINAL);
    }

    @Test
    @DisplayName("모르는 schemaVersion 은 UNSUPPORTED_APPEARANCE_SCHEMA")
    void 모르는_스키마() {
        rejected("{\"schemaVersion\":2,\"paint\":{\"primary\":null}}", ErrorCode.UNSUPPORTED_APPEARANCE_SCHEMA, null);
        rejected("{\"schemaVersion\":\"1\",\"paint\":{\"primary\":null}}", ErrorCode.UNSUPPORTED_APPEARANCE_SCHEMA, null);
    }

    @Test
    @DisplayName("2048 바이트를 넘는 외형은 거부한다")
    void 크기_제한() {
        String big = "{\"schemaVersion\":1,\"paint\":{\"primary\":null,\"x\":\"" + "a".repeat(2100) + "\"}}";
        rejected(big, ErrorCode.INVALID_APPEARANCE, "appearance");
    }

    @Test
    @DisplayName("읽기는 모르는 미래 키를 무시하고, 깨진 값은 원본 색으로 읽는다")
    void 관대한_읽기() {
        assertThat(VehicleAppearance.read("{}", json)).isEqualTo(Appearance.ORIGINAL);
        assertThat(VehicleAppearance.read(null, json)).isEqualTo(Appearance.ORIGINAL);
        assertThat(VehicleAppearance.read("not json", json)).isEqualTo(Appearance.ORIGINAL);
        assertThat(VehicleAppearance.read("{\"schemaVersion\":1,\"paint\":{\"primary\":\"#abcdef\",\"secondary\":\"#000000\"},\"decals\":[]}", json).primary())
                .isEqualTo("#ABCDEF");
        assertThat(VehicleAppearance.read("{\"schemaVersion\":1,\"paint\":{\"primary\":\"blue\"}}", json)).isEqualTo(Appearance.ORIGINAL);
        assertThat(VehicleAppearance.read("{\"schemaVersion\":9,\"paint\":{\"primary\":\"#abcdef\"}}", json)).isEqualTo(Appearance.ORIGINAL);
    }

    @Test
    @DisplayName("능력은 정확히 vertex-weight-v1 만 지원이다 (모르는 값은 막는다)")
    void 능력_fail_closed() {
        assertThat(VehicleAppearance.readCapability(VehicleAppearance.SUPPORTED_CAPABILITY_JSON, json).supportsPrimaryPaint()).isTrue();
        assertThat(VehicleAppearance.readCapability(VehicleAppearance.UNSUPPORTED_CAPABILITY_JSON, json).supportsPrimaryPaint()).isFalse();
        for (String raw : new String[] {
                "{\"schemaVersion\":1,\"primaryPaint\":\"vertex-weight-v2\"}",
                "{\"schemaVersion\":1,\"primaryPaint\":\"VERTEX-WEIGHT-V1\"}",
                "{\"schemaVersion\":2,\"primaryPaint\":\"vertex-weight-v1\"}",
                "{\"primaryPaint\":\"vertex-weight-v1\"}",
                "{}", "garbage", null}) {
            assertThat(VehicleAppearance.readCapability(raw, json).supportsPrimaryPaint()).as(raw).isFalse();
            assertThat(VehicleAppearance.readCapability(raw, json).primaryPaint()).isEqualTo("unsupported");
        }
    }

    @Test
    @DisplayName("저장할 때 능력은 통과한 검사 보고서의 값만 옮긴다")
    void 검사_보고서에서_능력() {
        assertThat(VehicleAppearance.capabilityJsonFromValidationReport(
                "{\"passed\":true,\"appearanceCapability\":{\"schemaVersion\":1,\"primaryPaint\":\"vertex-weight-v1\"}}", json))
                .isEqualTo(VehicleAppearance.SUPPORTED_CAPABILITY_JSON);
        assertThat(VehicleAppearance.capabilityJsonFromValidationReport(
                "{\"passed\":false,\"appearanceCapability\":{\"schemaVersion\":1,\"primaryPaint\":\"vertex-weight-v1\"}}", json))
                .isEqualTo(VehicleAppearance.UNSUPPORTED_CAPABILITY_JSON);
        assertThat(VehicleAppearance.capabilityJsonFromValidationReport("{\"passed\":true}", json))
                .isEqualTo(VehicleAppearance.UNSUPPORTED_CAPABILITY_JSON);
        assertThat(VehicleAppearance.capabilityJsonFromValidationReport(null, json))
                .isEqualTo(VehicleAppearance.UNSUPPORTED_CAPABILITY_JSON);
    }
}
