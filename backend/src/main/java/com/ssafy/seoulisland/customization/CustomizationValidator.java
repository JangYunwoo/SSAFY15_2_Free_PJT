package com.ssafy.seoulisland.customization;

import java.nio.charset.StandardCharsets;
import java.util.LinkedHashSet;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.DoubleNode;
import tools.jackson.databind.node.IntNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * Customization v1 서버 검증.
 *
 * <p>순서: 직렬화 크기(16 KiB) → rotation 정규화 → schema subset → stock allowlist → 템플릿 호환 →
 * 차량 일치. 파일 소유권(upload 참조)은 DB 를 봐야 하므로 서비스가 이어서 확인한다.
 *
 * <p>schema 판정은 {@link SchemaSubsetValidator} 가 shared schema 파일로 한다. 여기 있는 것은 schema 로
 * 표현할 수 없는 서버 규칙뿐이다.
 */
public final class CustomizationValidator {

    /** 검증을 통과한 문서. {@code data} 는 rotation 을 정규화한 사본이다. */
    public record Validated(ObjectNode data, String source, Set<UUID> uploadFileIds) {
    }

    private final CustomizationContract contract;
    private final SchemaSubsetValidator schema;
    private final JsonMapper json;

    public CustomizationValidator(CustomizationContract contract, JsonMapper json) {
        this.contract = contract;
        this.schema = new SchemaSubsetValidator(contract.schema());
        this.json = json;
    }

    /** schema 만 본다 (conformance test 용 — 서버 규칙·정규화 없음). */
    public Optional<SchemaSubsetValidator.Violation> schemaViolation(JsonNode data) {
        return schema.validate(data);
    }

    /**
     * @param data           요청 본문의 Customization v1 (없으면 null)
     * @param vehicleAssetId 경로·본문이 가리키는 차량
     * @param templateCode   그 차량의 템플릿
     * @param templateVersion 그 차량의 템플릿 버전
     */
    public Validated validate(JsonNode data, UUID vehicleAssetId, String templateCode, int templateVersion) {
        if (data == null || data.isNull() || data.isMissingNode()) {
            throw invalid("", "data 가 필요합니다");
        }
        int bytes = json.writeValueAsString(data).getBytes(StandardCharsets.UTF_8).length;
        if (bytes > contract.maxJsonBytes()) {
            throw invalid("", "직렬화 크기 " + bytes + " 바이트가 상한 " + contract.maxJsonBytes() + " 을 넘음");
        }

        JsonNode normalized = data.deepCopy();
        normalizeRotations(normalized);

        schema.validate(normalized).ifPresent(violation -> {
            throw invalid(violation.path(), violation.reason());
        });
        ObjectNode document = (ObjectNode) normalized;

        Set<UUID> uploads = new LinkedHashSet<>();
        JsonNode decals = document.path("decals");
        for (int i = 0; i < decals.size(); i++) {
            JsonNode ref = decals.get(i).path("ref");
            String kind = ref.path("kind").asString();
            if ("stock".equals(kind)) {
                String stockId = ref.path("stockId").asString();
                if (!contract.isStock(stockId)) {
                    throw invalid("/decals/" + i + "/ref/stockId", "stock allowlist 에 없는 decal: " + stockId);
                }
            } else {
                uploads.add(UUID.fromString(ref.path("fileId").asString()));
            }
        }

        String code = document.path("templateCode").asString();
        int version = document.path("templateVersion").asInt();
        if (!code.equals(templateCode) || version != templateVersion
                || !code.equals(contract.templateCode()) || version != contract.templateVersion()) {
            throw ApiV1Exception.detailed(ErrorCode.INCOMPATIBLE_TEMPLATE, "이 차의 템플릿과 맞지 않습니다.",
                    "templateCode", code, "templateVersion", version,
                    "expectedTemplateCode", templateCode, "expectedTemplateVersion", templateVersion);
        }
        if (!document.path("vehicleAssetId").asString().equals(vehicleAssetId.toString())) {
            throw invalid("/vehicleAssetId", "요청한 차량과 다름");
        }
        return new Validated(document, document.path("source").asString(), uploads);
    }

    /**
     * 유한한 숫자 rotation 이 [-180, 180) 밖이면 계약의 식으로 접는다.
     * 숫자가 아닌 값은 그대로 두고 schema 가 거부하게 한다.
     */
    private static void normalizeRotations(JsonNode document) {
        if (!document.isObject()) {
            return;
        }
        JsonNode decals = document.get("decals");
        if (decals == null || !decals.isArray()) {
            return;
        }
        for (JsonNode decal : decals) {
            if (!decal.isObject()) {
                continue;
            }
            JsonNode rotation = decal.get("rotation");
            if (rotation == null || !rotation.isNumber()) {
                continue;
            }
            double r = rotation.doubleValue();
            if (!Double.isFinite(r) || (r >= -180 && r < 180)) {
                continue;
            }
            ((ObjectNode) decal).set("rotation", number(normalizeRotation(r)));
        }
    }

    /** {@code r' = ((r + 180) mod 360 + 360) mod 360 − 180} (contract.v1.json rotation.normalize) */
    public static double normalizeRotation(double r) {
        return (((r + 180) % 360) + 360) % 360 - 180;
    }

    private static JsonNode number(double value) {
        if (value == Math.rint(value) && Math.abs(value) <= Integer.MAX_VALUE) {
            return IntNode.valueOf((int) value);
        }
        return DoubleNode.valueOf(value);
    }

    static ApiV1Exception invalid(String path, String reason) {
        return ApiV1Exception.detailed(ErrorCode.INVALID_CUSTOMIZATION, "꾸미기 데이터가 올바르지 않습니다.",
                "path", path, "reason", reason);
    }
}
