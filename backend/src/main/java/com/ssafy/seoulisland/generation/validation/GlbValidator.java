package com.ssafy.seoulisland.generation.validation;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

import org.springframework.stereotype.Component;

import com.ssafy.seoulisland.generation.upload.ImageProbe;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * 생성 결과 GLB 자동 검사.
 *
 * <p>worker 가 "다 됐다"고 말한 것을 그대로 믿지 않는다. 올라온 바이트를 서버가 직접 열어
 * 보고, 통과한 결과만 미리보기·저장으로 넘어간다 (docs/mvp.md:427, :973).
 *
 * <p>기준값은 코드에 박지 않고 차량 템플릿의 {@code limit_config_json} 에서 읽는다.
 * 템플릿 버전이 작업에 고정돼 있으므로, 나중에 기준이 바뀌어도 과거 결과를 당시 기준으로
 * 다시 설명할 수 있다.
 *
 * <p>검사 항목
 * <ol>
 *   <li>컨테이너 — 매직·버전·길이·청크 구조</li>
 *   <li>파일 크기 — 상한, 그리고 worker 가 보고한 값과 실제의 일치</li>
 *   <li>외부 참조 — 외부 URI·스크립트 (파일 하나로 닫혀 있어야 한다)</li>
 *   <li>수치 건전성 — NaN·Infinity</li>
 *   <li>예산 — 노드·메시·재질·텍스처·애니메이션 개수, 텍스처 해상도</li>
 *   <li>구성 — 장면 · 메시 · 정점이 실제로 있는가</li>
 *   <li>기하 — 바닥 y=0, X·Z 중심이 원점, 차량 치수 범위, 보고한 치수와 실제 bbox 의 일치</li>
 *   <li>폴리곤 수</li>
 * </ol>
 *
 * <p><b>검사할 수 없는 것</b>: "차 앞이 +Z 를 본다"는 의미는 바이트만으로 증명할 수 없다.
 * 대신 worker 가 길이(Z) 기준으로 정규화한다는 사실을 바닥 접지와 치수 범위로 간접 확인한다.
 */
@Component
public class GlbValidator {

    private final ObjectMapper json;

    public GlbValidator(ObjectMapper json) {
        this.json = json;
    }

    /** 검사 결과. {@code failures} 가 비어 있으면 통과. */
    /**
     * @param primaryPaint 검증된 차체 도색 마스크가 있으면 {@code vertex-weight-v1}, 없으면 {@code unsupported}.
     *                     저장할 때 {@code vehicle_instances.appearance_capability_json} 으로 옮겨진다.
     */
    public record Report(boolean passed, List<String> failures, List<String> checked,
            Measured measured, String primaryPaint, com.ssafy.seoulisland.vehicle.VehicleVisual.Capability visual) {

        public Report(boolean passed, List<String> failures, List<String> checked, Measured measured, String primaryPaint) {
            this(passed,failures,checked,measured,primaryPaint,com.ssafy.seoulisland.vehicle.VehicleVisual.Capability.NONE);
        }

        public Report(boolean passed, List<String> failures, List<String> checked, Measured measured) {
            this(passed, failures, checked, measured, PRIMARY_PAINT_UNSUPPORTED);
        }
    }

    /** 차체 도색 마스크 계약 (ai-worker {@code appearance.py}, docs/designs/vehicle-customization-mvp.md §2). */
    public static final String PRIMARY_PAINT_KIND = "vertex-weight-v1";
    public static final String PRIMARY_PAINT_UNSUPPORTED = "unsupported";
    static final String PAINT_ATTRIBUTE = "_SI_PAINT_0";
    private static final int FLOAT = 5126;

    /** 서버가 파일에서 직접 잰 값. worker 보고와 대조한다. */
    public record Measured(Integer nodeCount, Integer meshCount, Integer materialCount,
            Integer textureCount, Integer animationCount,
            Double minY, Double widthM, Double heightM, Double lengthM,
            Double centerX, Double centerZ) {

        static Measured empty() {
            return new Measured(null, null, null, null, null, null, null, null, null, null, null);
        }
    }

    /** worker 가 보고한 값. */
    public record Reported(int polygonCount, long fileSizeBytes,
            BigDecimal widthM, BigDecimal heightM, BigDecimal lengthM) {
    }

    public Report validate(byte[] glb, Reported reported, String limitConfigJson) {
        List<String> failures = new ArrayList<>();
        List<String> checked = new ArrayList<>();
        JsonNode limits = readLimits(limitConfigJson);

        checked.add("glbContainer");
        GlbDocument document;
        try {
            document = GlbDocument.parse(glb, json);
        } catch (GlbDocument.MalformedGlbException e) {
            // 컨테이너가 깨졌으면 그 안을 더 볼 수 없다. 여기서 끝낸다.
            failures.add(e.getMessage());
            return new Report(false, List.copyOf(failures), List.copyOf(checked), Measured.empty());
        }

        checkFileSize(glb, reported, limits, failures, checked);
        checkPolygons(reported, limits, failures, checked);
        checkExternalReferences(document, failures, checked);
        checkFinite(document, failures, checked);
        checkMeshPresence(document, failures, checked);
        Measured measured = measure(document);
        checkBudget(document, measured, limits, failures, checked);
        checkTextures(document, limits, failures, checked);
        checkGeometry(measured, reported, limits, failures, checked);
        String primaryPaint = checkPaint(document, failures, checked);
        checked.add("visualEditRoles");
        var visual = com.ssafy.seoulisland.vehicle.VehicleVisual.Capability.NONE;
        try {
            visual = com.ssafy.seoulisland.vehicle.VehicleVisual.fromGlb(document.json());
            if (PRIMARY_PAINT_UNSUPPORTED.equals(primaryPaint) && !visual.bodyMaterials().isEmpty())
                primaryPaint = com.ssafy.seoulisland.vehicle.VehicleVisual.MATERIAL_ROLE;
        } catch (RuntimeException e) { failures.add("명시된 외형 편집 metadata가 올바르지 않습니다."); }
        return new Report(failures.isEmpty(), List.copyOf(failures), List.copyOf(checked), measured, primaryPaint, visual);
    }

    // --- 7. 차체 도색 마스크 ------------------------------------------------

    /**
     * 장면 extras 가 도색 마스크를 선언했으면 바이트까지 확인한다.
     *
     * <p>선언이 없으면 편집할 수 없는 차(unsupported)일 뿐 실패가 아니다 (예전 차 · 원본 AI 메시).
     * 선언했는데 종류가 모르는 값이거나, 어떤 primitive 에 속성이 없거나, SCALAR FLOAT 가 아니거나,
     * 개수가 POSITION 과 다르거나, 값이 유한한 [0,1] 이 아니면 거부한다 — 마스크가 설명하지 않는
     * 정점을 칠하게 되기 때문이다.
     */
    private String checkPaint(GlbDocument document, List<String> failures, List<String> checked) {
        checked.add("primaryPaint");
        JsonNode root = document.json();
        int sceneIndex = root.path("scene").asInt(0);
        JsonNode declared = root.path("scenes").path(sceneIndex).path("extras")
                .path("seoulislandVehicle").path("appearance").path("primaryPaint");
        if (!declared.isObject()) {
            return PRIMARY_PAINT_UNSUPPORTED;
        }
        if (!PRIMARY_PAINT_KIND.equals(declared.path("kind").asString(""))
                || !PAINT_ATTRIBUTE.equals(declared.path("attribute").asString(""))) {
            failures.add("알 수 없는 도색 마스크 계약입니다: " + shorten(declared.toString()));
            return PRIMARY_PAINT_UNSUPPORTED;
        }
        JsonNode accessors = root.path("accessors");
        int primitives = 0;
        for (JsonNode mesh : root.path("meshes")) {
            for (JsonNode primitive : mesh.path("primitives")) {
                primitives++;
                String problem = paintProblem(document, accessors, primitive.path("attributes"));
                if (problem != null) {
                    failures.add(problem);
                    return PRIMARY_PAINT_UNSUPPORTED;
                }
            }
        }
        if (primitives == 0) {
            return PRIMARY_PAINT_UNSUPPORTED;
        }
        return PRIMARY_PAINT_KIND;
    }

    private String paintProblem(GlbDocument document, JsonNode accessors, JsonNode attributes) {
        JsonNode paintIndex = attributes.path(PAINT_ATTRIBUTE);
        JsonNode positionIndex = attributes.path("POSITION");
        if (!paintIndex.isInt() || !positionIndex.isInt() || !accessors.isArray()
                || paintIndex.asInt() < 0 || paintIndex.asInt() >= accessors.size()
                || positionIndex.asInt() < 0 || positionIndex.asInt() >= accessors.size()) {
            return "선언한 도색 마스크(%s)가 메시에 없습니다.".formatted(PAINT_ATTRIBUTE);
        }
        JsonNode accessor = accessors.get(paintIndex.asInt());
        if (accessor.path("componentType").asInt() != FLOAT || !"SCALAR".equals(accessor.path("type").asString(""))
                || accessor.path("normalized").asBoolean(false)) {
            return "도색 마스크는 SCALAR FLOAT 이어야 합니다.";
        }
        int count = accessor.path("count").asInt(-1);
        if (count <= 0 || count != accessors.get(positionIndex.asInt()).path("count").asInt(-2)) {
            return "도색 마스크 개수가 정점 수와 다릅니다.";
        }
        JsonNode view = document.json().path("bufferViews").path(accessor.path("bufferView").asInt(-1));
        if (!view.isObject() || document.binary() == null) {
            return "도색 마스크 데이터를 읽을 수 없습니다.";
        }
        long stride = view.path("byteStride").asLong(4);
        long start = view.path("byteOffset").asLong(0) + accessor.path("byteOffset").asLong(0);
        long end = start + stride * (count - 1) + 4;
        if (stride < 4 || start < 0 || end > view.path("byteOffset").asLong(0) + view.path("byteLength").asLong(0)
                || end > document.binary().length) {
            return "도색 마스크가 버퍼 범위를 벗어납니다.";
        }
        java.nio.ByteBuffer data = java.nio.ByteBuffer.wrap(document.binary()).order(java.nio.ByteOrder.LITTLE_ENDIAN);
        for (int i = 0; i < count; i++) {
            float value = data.getFloat((int) (start + stride * i));
            if (!Float.isFinite(value) || value < 0f || value > 1f) {
                return "도색 마스크 값은 유한한 0~1 이어야 합니다.";
            }
        }
        return null;
    }

    // --- 1. 크기·폴리곤 ------------------------------------------------------

    private void checkFileSize(byte[] glb, Reported reported, JsonNode limits,
            List<String> failures, List<String> checked) {
        checked.add("fileSize");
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

    // --- 2. 외부 참조 --------------------------------------------------------

    /**
     * 자산은 파일 하나로 닫혀 있어야 한다.
     *
     * <p>{@code uri} 로 바깥을 가리키면 모델을 띄우는 것만으로 브라우저가 임의 주소에
     * 요청을 보낸다. 내부망 탐색이나 사용자 추적에 그대로 쓰인다. {@code data:} 도
     * 허용하지 않는다 — GLB 는 BIN 청크를 쓰면 되고, 굳이 URI 를 쓸 이유가 없다.
     */
    private void checkExternalReferences(GlbDocument document, List<String> failures, List<String> checked) {
        checked.add("externalReferences");
        for (String section : List.of("buffers", "images")) {
            JsonNode array = document.json().path(section);
            if (!array.isArray()) {
                continue;
            }
            for (JsonNode entry : array) {
                JsonNode uri = entry.path("uri");
                if (!uri.isMissingNode() && !uri.isNull()) {
                    failures.add("외부 참조(%s.uri)를 포함하고 있습니다: %s"
                            .formatted(section, shorten(uri.asString())));
                }
            }
        }
        // glTF 는 스크립트를 담는 표준 자리가 없다. 확장으로 끼워 넣은 것도 거부한다.
        String raw = document.json().toString().toLowerCase(Locale.ROOT);
        for (String marker : List.of("javascript:", "<script", "vbscript:")) {
            if (raw.contains(marker)) {
                failures.add("스크립트로 보이는 내용이 들어 있습니다: " + marker);
            }
        }
    }

    // --- 3. 수치 건전성 ------------------------------------------------------

    /**
     * NaN·Infinity 검사.
     *
     * <p>JSON 에는 NaN 리터럴이 없지만 {@code 1e400} 같은 값은 파싱하면 Infinity 가 된다.
     * 좌표에 이런 값이 섞이면 렌더러가 통째로 멈추거나 바운딩 박스가 무한대가 된다.
     */
    private void checkFinite(GlbDocument document, List<String> failures, List<String> checked) {
        checked.add("finiteNumbers");
        if (hasNonFinite(document.json())) {
            failures.add("좌표에 NaN 또는 무한대가 들어 있습니다.");
        }
    }

    private boolean hasNonFinite(JsonNode node) {
        if (node.isNumber()) {
            double value = node.asDouble();
            return Double.isNaN(value) || Double.isInfinite(value);
        }
        for (JsonNode child : node) {
            if (hasNonFinite(child)) {
                return true;
            }
        }
        return false;
    }

    // --- 4. 구성 ------------------------------------------------------------

    /**
     * 장면 · 메시 · 정점이 실제로 있는가.
     *
     * <p>빈 GLB 도 컨테이너로는 멀쩡하다. 그대로 통과시키면 저장한 차가 월드에서 보이지 않는다.
     * 크기 검사보다 먼저 이유를 분명히 남긴다.
     */
    private void checkMeshPresence(GlbDocument document, List<String> failures, List<String> checked) {
        checked.add("meshPresence");
        if (document.count("scenes") == 0) {
            failures.add("장면(scene)이 없습니다.");
        }
        if (document.count("meshes") == 0) {
            failures.add("메시가 없습니다.");
            return;
        }
        JsonNode accessors = document.json().path("accessors");
        long vertices = 0;
        for (JsonNode mesh : document.json().path("meshes")) {
            for (JsonNode primitive : mesh.path("primitives")) {
                JsonNode position = primitive.path("attributes").path("POSITION");
                if (position.isNumber() && accessors.isArray()
                        && position.asInt() >= 0 && position.asInt() < accessors.size()) {
                    vertices += Math.max(0, accessors.get(position.asInt()).path("count").asLong(0));
                }
            }
        }
        if (vertices == 0) {
            failures.add("정점이 없습니다.");
        }
    }

    // --- 5. 예산 ------------------------------------------------------------

    private Measured measure(GlbDocument document) {
        double[] bounds = positionBounds(document);
        return new Measured(
                document.count("nodes"),
                document.count("meshes"),
                document.count("materials"),
                document.count("textures"),
                document.count("animations"),
                bounds == null ? null : bounds[1],
                bounds == null ? null : bounds[3] - bounds[0],
                bounds == null ? null : bounds[4] - bounds[1],
                bounds == null ? null : bounds[5] - bounds[2],
                bounds == null ? null : (bounds[0] + bounds[3]) / 2,
                bounds == null ? null : (bounds[2] + bounds[5]) / 2);
    }

    private void checkBudget(GlbDocument document, Measured measured, JsonNode limits,
            List<String> failures, List<String> checked) {
        checked.add("sceneBudget");
        JsonNode budget = limits.path("budget");
        limit(failures, budget, "maxNodeCount", measured.nodeCount(), "노드");
        limit(failures, budget, "maxMeshCount", measured.meshCount(), "메시");
        limit(failures, budget, "maxMaterialCount", measured.materialCount(), "재질");
        limit(failures, budget, "maxTextureCount", measured.textureCount(), "텍스처");
        limit(failures, budget, "maxAnimationCount", measured.animationCount(), "애니메이션");
    }

    private void limit(List<String> failures, JsonNode budget, String key, Integer actual, String label) {
        if (actual == null || budget.path(key).isMissingNode()) {
            return;
        }
        int max = budget.path(key).asInt();
        if (actual > max) {
            failures.add("%s 개수가 너무 많습니다: %d > %d".formatted(label, actual, max));
        }
    }

    /** 텍스처 해상도는 이미지 머리글만 읽어 잰다. 디코딩하지 않는다. */
    private void checkTextures(GlbDocument document, JsonNode limits,
            List<String> failures, List<String> checked) {
        checked.add("textureDimensions");
        int max = limits.path("budget").path("maxTextureDimensionPx").asInt(0);
        if (max <= 0) {
            return;
        }
        JsonNode images = document.json().path("images");
        if (!images.isArray()) {
            return;
        }
        for (JsonNode image : images) {
            JsonNode bufferView = image.path("bufferView");
            if (!bufferView.isNumber()) {
                continue;
            }
            document.view(bufferView.asInt())
                    .flatMap(ImageProbe::probe)
                    .ifPresent(probed -> {
                        if (probed.widthPx() > max || probed.heightPx() > max) {
                            failures.add("텍스처가 너무 큽니다: %dx%d > %dpx"
                                    .formatted(probed.widthPx(), probed.heightPx(), max));
                        }
                    });
        }
    }

    // --- 6. 기하 ------------------------------------------------------------

    /**
     * 바닥 접지와 차량 치수.
     *
     * <p>POSITION 접근자의 {@code min}/{@code max} 를 쓴다. glTF 는 이 값을 필수로 요구하므로
     * 정점 데이터를 전부 읽지 않고도 bbox 를 알 수 있다.
     */
    private void checkGeometry(Measured measured, Reported reported, JsonNode limits,
            List<String> failures, List<String> checked) {
        checked.add("floorAndBounds");
        if (measured.minY() == null) {
            failures.add("POSITION 범위를 읽을 수 없어 크기를 확인하지 못했습니다.");
            return;
        }
        JsonNode geometry = limits.path("geometry");
        double tolerance = geometry.path("floorToleranceM").asDouble(0.02);
        if (Math.abs(measured.minY()) > tolerance) {
            failures.add("바닥이 y=0 에 닿지 않습니다: minY=%.4fm (허용 %.4fm)"
                    .formatted(measured.minY(), tolerance));
        }
        // 템플릿은 바퀴 · 좌석 · 충돌 상자를 원점 기준으로 붙인다. 중심이 어긋나면 차체만 옆으로 밀려 보인다.
        double originTolerance = geometry.path("originToleranceM").asDouble(0.05);
        if (Math.abs(measured.centerX()) > originTolerance || Math.abs(measured.centerZ()) > originTolerance) {
            failures.add("모델 중심이 원점에서 벗어났습니다: x=%.4fm z=%.4fm (허용 %.4fm)"
                    .formatted(measured.centerX(), measured.centerZ(), originTolerance));
        }

        JsonNode bounds = limits.path("bounds");
        range(failures, bounds.path("lengthM"), measured.lengthM(), "길이");
        range(failures, bounds.path("widthM"), measured.widthM(), "너비");
        range(failures, bounds.path("heightM"), measured.heightM(), "높이");

        if (reported != null) {
            // 보고한 치수가 실제와 다르면 둘 중 하나는 거짓이다. 둘 다 믿지 않는다.
            double allowed = Math.max(tolerance, 0.05);
            mismatch(failures, "길이", reported.lengthM(), measured.lengthM(), allowed);
            mismatch(failures, "너비", reported.widthM(), measured.widthM(), allowed);
            mismatch(failures, "높이", reported.heightM(), measured.heightM(), allowed);
        }
    }

    private void range(List<String> failures, JsonNode range, Double actual, String label) {
        if (range.isMissingNode() || actual == null) {
            return;
        }
        double min = range.path("min").asDouble(Double.NEGATIVE_INFINITY);
        double max = range.path("max").asDouble(Double.POSITIVE_INFINITY);
        if (actual < min) {
            failures.add("%s가 너무 작습니다: %.3fm < %.3fm".formatted(label, actual, min));
        }
        if (actual > max) {
            failures.add("%s가 너무 큽니다: %.3fm > %.3fm".formatted(label, actual, max));
        }
    }

    private void mismatch(List<String> failures, String label,
            BigDecimal reported, Double measured, double allowed) {
        if (reported == null || measured == null) {
            return;
        }
        if (Math.abs(reported.doubleValue() - measured) > allowed) {
            failures.add("보고한 %s(%.3fm)가 실제(%.3fm)와 다릅니다."
                    .formatted(label, reported.doubleValue(), measured));
        }
    }

    /** 모든 POSITION 접근자의 min/max 를 합쳐 전체 bbox 를 만든다. */
    private double[] positionBounds(GlbDocument document) {
        JsonNode accessors = document.json().path("accessors");
        JsonNode meshes = document.json().path("meshes");
        if (!accessors.isArray() || !meshes.isArray()) {
            return null;
        }
        double[] box = {Double.MAX_VALUE, Double.MAX_VALUE, Double.MAX_VALUE,
                -Double.MAX_VALUE, -Double.MAX_VALUE, -Double.MAX_VALUE};
        boolean found = false;

        for (JsonNode mesh : meshes) {
            for (JsonNode primitive : mesh.path("primitives")) {
                JsonNode position = primitive.path("attributes").path("POSITION");
                if (!position.isNumber()) {
                    continue;
                }
                int index = position.asInt();
                if (index < 0 || index >= accessors.size()) {
                    continue;
                }
                JsonNode accessor = accessors.get(index);
                JsonNode min = accessor.path("min");
                JsonNode max = accessor.path("max");
                if (!min.isArray() || !max.isArray() || min.size() < 3 || max.size() < 3) {
                    continue;
                }
                for (int axis = 0; axis < 3; axis++) {
                    box[axis] = Math.min(box[axis], min.get(axis).asDouble());
                    box[axis + 3] = Math.max(box[axis + 3], max.get(axis).asDouble());
                }
                found = true;
            }
        }
        return found ? box : null;
    }

    // --- 공통 --------------------------------------------------------------

    private JsonNode readLimits(String limitConfigJson) {
        if (limitConfigJson == null || limitConfigJson.isBlank()) {
            return json.nullNode();
        }
        try {
            return json.readTree(limitConfigJson);
        } catch (RuntimeException e) {
            throw new IllegalStateException("차량 템플릿의 limit_config_json 을 읽을 수 없습니다", e);
        }
    }

    private static String shorten(String value) {
        if (value == null) {
            return "";
        }
        return value.length() <= 60 ? value : value.substring(0, 60) + "…";
    }
}
