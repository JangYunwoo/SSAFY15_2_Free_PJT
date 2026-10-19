package com.ssafy.seoulisland.generation.validation;

import java.math.BigDecimal;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.ArrayList;
import java.util.List;

import org.springframework.stereotype.Component;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * 생성 결과 GLB 자동 검사.
 *
 * <p>worker 가 "다 됐다"고 말한 것을 그대로 믿지 않는다. 올라온 바이트를 서버가 직접 열어
 * 보고, 통과한 결과만 미리보기·저장으로 넘어간다 (docs/mvp.md:427, :973).
 *
 * <p>기준값은 코드에 박지 않고 차량 템플릿의 {@code limit_config_json} 에서 읽는다.
 * 템플릿마다 상한이 다를 수 있고, 버전이 고정되어 있어 나중에 기준이 바뀌어도
 * 과거 결과를 같은 기준으로 다시 설명할 수 있다.
 *
 * <p>이 단계(4단계)가 보는 것: GLB 컨테이너 형식, 실제 파일 크기, 폴리곤 수,
 * 차량 치수 범위, worker 가 보고한 값과 실제의 일치.
 * 5단계에서 glTF JSON 청크를 파고들어 NaN·외부 URI·노드/재질/텍스처 수·축·바닥을 더 본다.
 */
@Component
public class GlbValidator {

    /** glTF 2.0 바이너리 컨테이너 마법수 "glTF" */
    private static final int GLB_MAGIC = 0x46546C67;

    private static final int HEADER_BYTES = 12;

    private final ObjectMapper json;

    public GlbValidator(ObjectMapper json) {
        this.json = json;
    }

    /**
     * 검사 결과.
     *
     * @param failures 사람이 읽을 수 있는 위반 사유. 비어 있으면 통과.
     */
    public record Report(boolean passed, List<String> failures, List<String> checked) {

        public String toJson(ObjectMapper mapper) {
            return mapper.writeValueAsString(java.util.Map.of(
                    "passed", passed,
                    "failures", failures,
                    "checked", checked));
        }
    }

    /** worker 가 보고한 값. 실제와 대조하는 용도다. */
    public record Reported(int polygonCount, long fileSizeBytes,
            BigDecimal widthM, BigDecimal heightM, BigDecimal lengthM) {
    }

    public Report validate(byte[] glb, Reported reported, String limitConfigJson) {
        List<String> failures = new ArrayList<>();
        List<String> checked = new ArrayList<>();
        JsonNode limits = readLimits(limitConfigJson);

        checkContainer(glb, failures, checked);
        checkFileSize(glb, reported, limits, failures, checked);
        checkPolygons(reported, limits, failures, checked);
        checkDimensions(reported, limits, failures, checked);

        return new Report(failures.isEmpty(), List.copyOf(failures), List.copyOf(checked));
    }

    // --- 개별 검사 ----------------------------------------------------------

    /** 앞 12바이트가 glTF 바이너리 머리글인지. 확장자나 Content-Type 은 믿지 않는다. */
    private void checkContainer(byte[] glb, List<String> failures, List<String> checked) {
        checked.add("glbContainer");
        if (glb == null || glb.length < HEADER_BYTES) {
            failures.add("GLB 파일이 너무 짧습니다.");
            return;
        }
        ByteBuffer header = ByteBuffer.wrap(glb, 0, HEADER_BYTES).order(ByteOrder.LITTLE_ENDIAN);
        int magic = header.getInt();
        int version = header.getInt();
        int declaredLength = header.getInt();

        if (magic != GLB_MAGIC) {
            failures.add("GLB 형식이 아닙니다.");
            return;
        }
        if (version != 2) {
            failures.add("glTF 2.0 이 아닙니다: version=" + version);
        }
        // 머리글이 말한 전체 길이와 실제 바이트 수가 다르면 잘렸거나 덧붙은 파일이다.
        if (declaredLength != glb.length) {
            failures.add("GLB 머리글의 길이(%d)와 실제 크기(%d)가 다릅니다."
                    .formatted(declaredLength, glb.length));
        }
    }

    private void checkFileSize(byte[] glb, Reported reported, JsonNode limits,
            List<String> failures, List<String> checked) {
        checked.add("fileSize");
        if (glb == null) {
            return;
        }
        long max = limits.path("budget").path("maxFileSizeBytes").asLong(0);
        if (max > 0 && glb.length > max) {
            failures.add("파일이 너무 큽니다: %d > %d 바이트".formatted(glb.length, max));
        }
        if (reported != null && reported.fileSizeBytes() != glb.length) {
            failures.add("보고한 크기(%d)와 실제 크기(%d)가 다릅니다."
                    .formatted(reported.fileSizeBytes(), glb.length));
        }
    }

    private void checkPolygons(Reported reported, JsonNode limits,
            List<String> failures, List<String> checked) {
        checked.add("polygonCount");
        if (reported == null) {
            return;
        }
        long max = limits.path("budget").path("maxPolygonCount").asLong(0);
        if (max > 0 && reported.polygonCount() > max) {
            failures.add("폴리곤이 너무 많습니다: %d > %d".formatted(reported.polygonCount(), max));
        }
    }

    /** 차량으로 쓸 수 있는 크기인지. 너무 작거나 큰 모델은 템플릿의 바퀴·좌석과 맞지 않는다. */
    private void checkDimensions(Reported reported, JsonNode limits,
            List<String> failures, List<String> checked) {
        checked.add("boundsMeters");
        if (reported == null) {
            return;
        }
        JsonNode bounds = limits.path("bounds");
        checkRange(failures, bounds.path("lengthM"), reported.lengthM(), "길이");
        checkRange(failures, bounds.path("widthM"), reported.widthM(), "너비");
        checkRange(failures, bounds.path("heightM"), reported.heightM(), "높이");
    }

    private void checkRange(List<String> failures, JsonNode range, BigDecimal value, String label) {
        if (range.isMissingNode() || value == null) {
            return;
        }
        double actual = value.doubleValue();
        double min = range.path("min").asDouble(Double.NEGATIVE_INFINITY);
        double max = range.path("max").asDouble(Double.POSITIVE_INFINITY);
        if (actual < min) {
            failures.add("%s가 너무 작습니다: %.3fm < %.3fm".formatted(label, actual, min));
        }
        if (actual > max) {
            failures.add("%s가 너무 큽니다: %.3fm > %.3fm".formatted(label, actual, max));
        }
    }

    private JsonNode readLimits(String limitConfigJson) {
        if (limitConfigJson == null || limitConfigJson.isBlank()) {
            return json.nullNode();
        }
        try {
            return json.readTree(limitConfigJson);
        } catch (RuntimeException e) {
            // 템플릿 설정이 깨졌다고 결과를 통과시키면 안 된다. 빈 트리는 상한 검사를 건너뛰게
            // 만들므로, 호출자가 알 수 있도록 예외를 그대로 올린다.
            throw new IllegalStateException("차량 템플릿의 limit_config_json 을 읽을 수 없습니다", e);
        }
    }
}
