package com.ssafy.seoulisland.generation.validation;

import static org.assertj.core.api.Assertions.assertThat;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;

import javax.imageio.ImageIO;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import tools.jackson.databind.json.JsonMapper;

/**
 * GLB 자동 검사.
 *
 * <p>통과시켜야 할 것 하나와, 반드시 막아야 할 것 여럿을 함께 고정한다.
 * 막는 쪽이 느슨해지면 깨진 모델이 사용자 자산이 되고, 과하게 조이면 멀쩡한 생성 결과가
 * 전부 버려진다. 두 방향 모두 테스트가 지킨다.
 */
class GlbValidatorTest {

    /** `V4__seed_mvp3.sql` 의 seoul-car v1 limit_config_json 과 같은 값 */
    private static final String LIMITS = """
            { "geometry": { "upAxis": "Y", "frontAxis": "+Z", "unit": "m",
                            "floorToleranceM": 0.02, "originToleranceM": 0.05 },
              "bounds": { "lengthM": { "min": 2.0, "max": 6.5 },
                          "widthM":  { "min": 1.0, "max": 2.8 },
                          "heightM": { "min": 0.6, "max": 2.8 } },
              "budget": { "maxPolygonCount": 80000, "maxFileSizeBytes": 20971520,
                          "maxNodeCount": 256, "maxMeshCount": 64, "maxMaterialCount": 16,
                          "maxTextureCount": 8, "maxTextureDimensionPx": 2048,
                          "maxAnimationCount": 0 } }
            """;

    private final GlbValidator validator = new GlbValidator(JsonMapper.builder().build());

    private GlbValidator.Report validate(byte[] glb) {
        return validator.validate(glb, reported(glb.length, 1000, "4.3", "1.8", "1.45"), LIMITS);
    }

    private static GlbValidator.Reported reported(long size, int polygons,
            String length, String width, String height) {
        return new GlbValidator.Reported(polygons, size,
                new BigDecimal(width), new BigDecimal(height), new BigDecimal(length));
    }

    // --- 통과 --------------------------------------------------------------

    @Test
    @DisplayName("규격에 맞는 GLB 는 통과한다")
    void 정상_GLB는_통과() {
        GlbValidator.Report report = validate(GlbFixtures.car());

        assertThat(report.failures()).isEmpty();
        assertThat(report.passed()).isTrue();
        assertThat(report.measured().lengthM()).isCloseTo(4.3, org.assertj.core.data.Offset.offset(0.001));
        assertThat(report.measured().minY()).isCloseTo(0.0, org.assertj.core.data.Offset.offset(1e-6));
    }

    @Test
    @DisplayName("검사 항목이 보고서에 남는다")
    void 검사_항목이_기록된다() {
        GlbValidator.Report report = validate(GlbFixtures.car());

        assertThat(report.checked()).contains(
                "glbContainer", "fileSize", "polygonCount", "externalReferences",
                "finiteNumbers", "sceneBudget", "textureDimensions", "floorAndBounds");
    }

    // --- 컨테이너 ----------------------------------------------------------

    @Test
    @DisplayName("GLB 가 아닌 파일은 거부한다")
    void GLB가_아니면_거부() {
        GlbValidator.Report report = validate("이건 GLB 가 아닙니다".getBytes(StandardCharsets.UTF_8));

        assertThat(report.passed()).isFalse();
        assertThat(report.failures().toString()).contains("GLB");
    }

    @Test
    @DisplayName("머리글의 길이가 실제와 다르면 거부한다")
    void 길이_위조는_거부() {
        GlbValidator.Report report = validate(GlbFixtures.lyingLength(999999));

        assertThat(report.passed()).isFalse();
        assertThat(report.failures().toString()).contains("길이");
    }

    @Test
    @DisplayName("JSON 청크가 없으면 거부한다")
    void JSON청크_없으면_거부() {
        byte[] headerOnly = new byte[] {
                0x67, 0x6C, 0x54, 0x46, 2, 0, 0, 0, 12, 0, 0, 0
        };

        GlbValidator.Report report = validate(headerOnly);

        assertThat(report.passed()).isFalse();
        assertThat(report.failures().toString()).contains("JSON");
    }

    @Test
    @DisplayName("청크 길이를 부풀린 파일은 거부한다")
    void 청크_길이_부풀리기는_거부() {
        byte[] valid = GlbFixtures.car();
        // JSON 청크 길이(오프셋 12)를 파일 전체보다 크게 적는다
        java.nio.ByteBuffer.wrap(valid).order(java.nio.ByteOrder.LITTLE_ENDIAN).putInt(12, 1_000_000);

        GlbValidator.Report report = validate(valid);

        assertThat(report.passed()).isFalse();
        assertThat(report.failures().toString()).contains("범위");
    }

    // --- 외부 참조 ----------------------------------------------------------

    @Test
    @DisplayName("외부 URI 를 가리키는 파일은 거부한다")
    void 외부_URI는_거부() {
        byte[] glb = GlbFixtures.withJson("""
                {"asset":{"version":"2.0"},
                 "buffers":[{"byteLength":4,"uri":"https://example.invalid/payload.bin"}],
                 "meshes":[{"primitives":[{"attributes":{"POSITION":0}}]}],
                 "accessors":[{"type":"VEC3","componentType":5126,"count":2,
                               "min":[-0.9,0,-2.15],"max":[0.9,1.45,2.15]}]}
                """);

        GlbValidator.Report report = validate(glb);

        assertThat(report.passed()).isFalse();
        assertThat(report.failures().toString()).contains("외부 참조");
    }

    @Test
    @DisplayName("이미지의 data: URI 도 거부한다")
    void 이미지_URI는_거부() {
        byte[] glb = GlbFixtures.withJson("""
                {"asset":{"version":"2.0"},
                 "images":[{"uri":"data:image/png;base64,iVBORw0KGgo="}],
                 "meshes":[{"primitives":[{"attributes":{"POSITION":0}}]}],
                 "accessors":[{"type":"VEC3","componentType":5126,"count":2,
                               "min":[-0.9,0,-2.15],"max":[0.9,1.45,2.15]}]}
                """);

        GlbValidator.Report report = validate(glb);

        assertThat(report.passed()).isFalse();
        assertThat(report.failures().toString()).contains("외부 참조");
    }

    @Test
    @DisplayName("스크립트로 보이는 내용이 있으면 거부한다")
    void 스크립트는_거부() {
        byte[] glb = GlbFixtures.withJson("""
                {"asset":{"version":"2.0","generator":"javascript:alert(1)"},
                 "meshes":[{"primitives":[{"attributes":{"POSITION":0}}]}],
                 "accessors":[{"type":"VEC3","componentType":5126,"count":2,
                               "min":[-0.9,0,-2.15],"max":[0.9,1.45,2.15]}]}
                """);

        GlbValidator.Report report = validate(glb);

        assertThat(report.passed()).isFalse();
        assertThat(report.failures().toString()).contains("스크립트");
    }

    // --- 수치 --------------------------------------------------------------

    @Test
    @DisplayName("좌표에 무한대가 섞이면 거부한다")
    void 무한대는_거부() {
        byte[] glb = GlbFixtures.withJson("""
                {"asset":{"version":"2.0"},
                 "meshes":[{"primitives":[{"attributes":{"POSITION":0}}]}],
                 "accessors":[{"type":"VEC3","componentType":5126,"count":2,
                               "min":[-0.9,0,-2.15],"max":[0.9,1e400,2.15]}]}
                """);

        GlbValidator.Report report = validate(glb);

        assertThat(report.passed()).isFalse();
        assertThat(report.failures().toString()).contains("무한대");
    }

    // --- 예산 --------------------------------------------------------------

    @Test
    @DisplayName("폴리곤이 상한을 넘으면 거부한다")
    void 폴리곤_초과는_거부() {
        byte[] glb = GlbFixtures.car();

        GlbValidator.Report report = validator.validate(glb,
                reported(glb.length, 80_001, "4.3", "1.8", "1.45"), LIMITS);

        assertThat(report.failures().toString()).contains("폴리곤");
    }

    @Test
    @DisplayName("재질이 상한을 넘으면 거부한다")
    void 재질_초과는_거부() {
        StringBuilder materials = new StringBuilder();
        for (int i = 0; i < 17; i++) {
            materials.append(i == 0 ? "" : ",").append("{\"name\":\"m").append(i).append("\"}");
        }
        byte[] glb = GlbFixtures.withJson("""
                {"asset":{"version":"2.0"},
                 "materials":[%s],
                 "meshes":[{"primitives":[{"attributes":{"POSITION":0}}]}],
                 "accessors":[{"type":"VEC3","componentType":5126,"count":2,
                               "min":[-0.9,0,-2.15],"max":[0.9,1.45,2.15]}]}
                """.formatted(materials));

        GlbValidator.Report report = validate(glb);

        assertThat(report.failures().toString()).contains("재질 개수");
    }

    @Test
    @DisplayName("애니메이션이 들어 있으면 거부한다")
    void 애니메이션은_거부() {
        byte[] glb = GlbFixtures.withJson("""
                {"asset":{"version":"2.0"},
                 "animations":[{"channels":[],"samplers":[]}],
                 "meshes":[{"primitives":[{"attributes":{"POSITION":0}}]}],
                 "accessors":[{"type":"VEC3","componentType":5126,"count":2,
                               "min":[-0.9,0,-2.15],"max":[0.9,1.45,2.15]}]}
                """);

        GlbValidator.Report report = validate(glb);

        assertThat(report.failures().toString()).contains("애니메이션 개수");
    }

    @Test
    @DisplayName("텍스처 해상도가 상한을 넘으면 거부한다 (디코딩하지 않고 머리글만 읽는다)")
    void 과대_텍스처는_거부() throws Exception {
        byte[] png = png(4096, 4096);
        byte[] glb = GlbFixtures.withBinary("""
                {"asset":{"version":"2.0"},
                 "images":[{"bufferView":0,"mimeType":"image/png"}],
                 "bufferViews":[{"buffer":0,"byteOffset":0,"byteLength":%d}],
                 "buffers":[{"byteLength":%d}],
                 "meshes":[{"primitives":[{"attributes":{"POSITION":0}}]}],
                 "accessors":[{"type":"VEC3","componentType":5126,"count":2,
                               "min":[-0.9,0,-2.15],"max":[0.9,1.45,2.15]}]}
                """.formatted(png.length, png.length), png);

        GlbValidator.Report report = validate(glb);

        assertThat(report.failures().toString()).contains("텍스처가 너무 큽니다");
    }

    // --- 기하 --------------------------------------------------------------

    @Test
    @DisplayName("바닥이 y=0 에 닿지 않으면 거부한다")
    void 공중에_뜬_모델은_거부() {
        GlbValidator.Report report = validate(GlbFixtures.car(0.5, 4.3, 1.8, 1.45));

        assertThat(report.passed()).isFalse();
        assertThat(report.failures().toString()).contains("바닥");
    }

    @Test
    @DisplayName("바닥 아래로 꺼진 모델도 거부한다")
    void 바닥_아래_모델은_거부() {
        GlbValidator.Report report = validate(GlbFixtures.car(-0.3, 4.3, 1.8, 1.45));

        assertThat(report.failures().toString()).contains("바닥");
    }

    @Test
    @DisplayName("허용 오차 안의 바닥 오차는 통과한다")
    void 작은_바닥_오차는_통과() {
        GlbValidator.Report report = validate(GlbFixtures.car(0.01, 4.3, 1.8, 1.45));

        assertThat(report.failures()).isEmpty();
    }

    @Test
    @DisplayName("차량으로 쓸 수 없는 크기는 거부한다")
    void 크기_범위_밖은_거부() {
        byte[] glb = GlbFixtures.car(0.0, 12.0, 1.8, 1.45);

        GlbValidator.Report report = validator.validate(glb,
                reported(glb.length, 1000, "12.0", "1.8", "1.45"), LIMITS);

        assertThat(report.failures().toString()).contains("길이가 너무 큽니다");
    }

    @Test
    @DisplayName("보고한 치수가 실제 파일과 다르면 거부한다")
    void 보고_치수_불일치는_거부() {
        byte[] glb = GlbFixtures.car(0.0, 4.3, 1.8, 1.45);

        // 실제 길이는 4.3m 인데 범위 안쪽 값으로 거짓 보고한다
        GlbValidator.Report report = validator.validate(glb,
                reported(glb.length, 1000, "3.0", "1.8", "1.45"), LIMITS);

        assertThat(report.passed()).isFalse();
        assertThat(report.failures().toString()).contains("보고한 길이");
    }

    @Test
    @DisplayName("보고한 파일 크기가 실제와 다르면 거부한다")
    void 보고_크기_불일치는_거부() {
        byte[] glb = GlbFixtures.car();

        GlbValidator.Report report = validator.validate(glb,
                reported(glb.length + 500, 1000, "4.3", "1.8", "1.45"), LIMITS);

        assertThat(report.failures().toString()).contains("보고한 크기");
    }

    @Test
    @DisplayName("X·Z 중심이 원점에서 벗어난 모델은 거부한다")
    void 원점에서_벗어난_모델은_거부() {
        GlbValidator.Report report = validate(carAt(0.4, 0.0));

        assertThat(report.passed()).isFalse();
        assertThat(report.failures().toString()).contains("중심이 원점에서 벗어났습니다");
        assertThat(report.measured().centerX()).isCloseTo(0.4, org.assertj.core.data.Offset.offset(1e-6));
    }

    @Test
    @DisplayName("허용 오차 안의 중심 오차는 통과한다")
    void 작은_중심_오차는_통과() {
        GlbValidator.Report report = validate(carAt(0.01, -0.02));

        assertThat(report.failures()).isEmpty();
    }

    @Test
    @DisplayName("메시가 없는 GLB 는 거부한다")
    void 메시_없으면_거부() {
        byte[] glb = GlbFixtures.withJson("""
                {"asset":{"version":"2.0"},"scene":0,"scenes":[{"nodes":[]}]}
                """);

        GlbValidator.Report report = validate(glb);

        assertThat(report.passed()).isFalse();
        assertThat(report.failures().toString()).contains("메시가 없습니다");
    }

    @Test
    @DisplayName("정점이 하나도 없는 GLB 는 거부한다")
    void 정점_없으면_거부() {
        byte[] glb = GlbFixtures.withJson("""
                {"asset":{"version":"2.0"},"scene":0,"scenes":[{"nodes":[0]}],"nodes":[{"mesh":0}],
                 "meshes":[{"primitives":[{"attributes":{"POSITION":0}}]}],
                 "accessors":[{"type":"VEC3","componentType":5126,"count":0,
                               "min":[-0.9,0,-2.15],"max":[0.9,1.45,2.15]}]}
                """);

        GlbValidator.Report report = validate(glb);

        assertThat(report.passed()).isFalse();
        assertThat(report.failures().toString()).contains("정점이 없습니다");
    }

    @Test
    @DisplayName("장면이 없는 GLB 는 거부한다")
    void 장면_없으면_거부() {
        byte[] glb = GlbFixtures.withJson("""
                {"asset":{"version":"2.0"},"nodes":[{"mesh":0}],
                 "meshes":[{"primitives":[{"attributes":{"POSITION":0}}]}],
                 "accessors":[{"type":"VEC3","componentType":5126,"count":8,
                               "min":[-0.9,0,-2.15],"max":[0.9,1.45,2.15]}]}
                """);

        GlbValidator.Report report = validate(glb);

        assertThat(report.passed()).isFalse();
        assertThat(report.failures().toString()).contains("장면(scene)이 없습니다");
    }

    /** 기본 차를 X·Z 로 옮긴 것. 크기와 바닥은 그대로다. */
    private static byte[] carAt(double offsetX, double offsetZ) {
        return GlbFixtures.withJson("""
                {"asset":{"version":"2.0"},
                 "scene":0,"scenes":[{"nodes":[0]}],"nodes":[{"mesh":0}],
                 "meshes":[{"primitives":[{"attributes":{"POSITION":0}}]}],
                 "accessors":[{"type":"VEC3","componentType":5126,"count":8,
                               "min":[%s,0,%s],"max":[%s,1.45,%s]}]}
                """.formatted(-0.9 + offsetX, -2.15 + offsetZ, 0.9 + offsetX, 2.15 + offsetZ));
    }

    @Test
    @DisplayName("POSITION 범위가 없으면 크기를 확인할 수 없어 거부한다")
    void POSITION_없으면_거부() {
        byte[] glb = GlbFixtures.withJson("""
                {"asset":{"version":"2.0"},"meshes":[{"primitives":[{}]}]}
                """);

        GlbValidator.Report report = validate(glb);

        assertThat(report.passed()).isFalse();
        assertThat(report.failures().toString()).contains("POSITION");
    }

    // --- 차체 도색 마스크 --------------------------------------------------

    @Test
    @DisplayName("검증된 _SI_PAINT_0 마스크를 선언한 GLB 는 vertex-weight-v1 능력을 얻는다")
    void 도색_마스크_능력() {
        GlbValidator.Report report = validate(GlbFixtures.paintedCar());

        assertThat(report.failures()).isEmpty();
        assertThat(report.primaryPaint()).isEqualTo("vertex-weight-v1");
        assertThat(report.checked()).contains("primaryPaint");
    }

    @Test
    @DisplayName("마스크를 선언하지 않은 예전 GLB 는 통과하지만 unsupported 다")
    void 예전_GLB는_unsupported() {
        GlbValidator.Report report = validate(GlbFixtures.car());

        assertThat(report.passed()).isTrue();
        assertThat(report.primaryPaint()).isEqualTo("unsupported");
    }

    @Test
    @DisplayName("선언했지만 망가진 마스크(범위 밖 · NaN · 타입 · 개수 · 모르는 종류)는 거부한다")
    void 망가진_마스크는_거부() {
        byte[][] broken = {
                GlbFixtures.paintedCar("vertex-weight-v1", "SCALAR", 8, 1f, 1f, 1f, 1.5f, 0f, 0f, 0f, 0f),
                GlbFixtures.paintedCar("vertex-weight-v1", "SCALAR", 8, 1f, 1f, 1f, -0.1f, 0f, 0f, 0f, 0f),
                GlbFixtures.paintedCar("vertex-weight-v1", "SCALAR", 8, 1f, Float.NaN, 1f, 1f, 0f, 0f, 0f, 0f),
                GlbFixtures.paintedCar("vertex-weight-v1", "VEC2", 4, 1f, 1f, 1f, 1f, 0f, 0f, 0f, 0f),
                GlbFixtures.paintedCar("vertex-weight-v1", "SCALAR", 7, 1f, 1f, 1f, 1f, 0f, 0f, 0f),
                GlbFixtures.paintedCar("vertex-weight-v9", "SCALAR", 8, 1f, 1f, 1f, 1f, 0f, 0f, 0f, 0f),
        };
        for (byte[] glb : broken) {
            GlbValidator.Report report = validate(glb);
            assertThat(report.passed()).isFalse();
            assertThat(report.primaryPaint()).isEqualTo("unsupported");
        }
    }

    @Test
    @DisplayName("마스크를 선언했는데 속성이 없으면 거부한다")
    void 선언만_있고_속성이_없으면_거부() {
        byte[] glb = GlbFixtures.withJson("""
                {"asset":{"version":"2.0"},
                 "scene":0,"scenes":[{"nodes":[0],"extras":{"seoulislandVehicle":{"contract":"seoulisland-vehicle-v3",
                    "appearance":{"version":1,"primaryPaint":{"kind":"vertex-weight-v1","attribute":"_SI_PAINT_0"}}}}}],
                 "nodes":[{"mesh":0}],
                 "meshes":[{"primitives":[{"attributes":{"POSITION":0}}]}],
                 "accessors":[{"type":"VEC3","componentType":5126,"count":8,
                               "min":[-0.9,0.0,-2.15],"max":[0.9,1.45,2.15]}]}
                """);

        GlbValidator.Report report = validate(glb);

        assertThat(report.passed()).isFalse();
        assertThat(report.failures().toString()).contains("_SI_PAINT_0");
    }

    private static byte[] png(int width, int height) throws Exception {
        BufferedImage image = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(image, "png", out);
        return out.toByteArray();
    }
}
