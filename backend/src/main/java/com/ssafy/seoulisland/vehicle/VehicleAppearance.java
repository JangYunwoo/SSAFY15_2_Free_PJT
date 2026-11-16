package com.ssafy.seoulisland.vehicle;

import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * 차 한 대의 외형 레이어 v1 과 외형 편집 능력 (docs/designs/vehicle-customization-mvp.md §1·§2).
 *
 * <pre>
 * appearance : {"schemaVersion":1, "paint":{"primary":"#5AA9E6" | null}, "wheels":"auto"|"generated"|"default"}
 *              paint.primary null = 원본 색 그대로 · wheels 는 없으면 auto (바퀴 방식, 4단계 바퀴 정책)
 * capability : {"schemaVersion":1, "primaryPaint":"vertex-weight-v1" | "unsupported"}
 * </pre>
 *
 * <p><b>쓰기는 엄격하고 읽기는 관대하다.</b> 쓸 때는 v1 이 아는 키만 받고, 읽을 때는 모르는 키를
 * 무시하며 깨진 값은 기본 외형(원본 색)으로 읽는다 — 저장된 값 하나 때문에 게임에 못 들어가면 안 된다.
 *
 * <p>능력은 허용 목록 하나({@value #PRIMARY_PAINT_VERTEX_WEIGHT})만 지원으로 본다. 모르는 값은 전부 unsupported (fail closed).
 */
public final class VehicleAppearance {

    private static final Logger log = LoggerFactory.getLogger(VehicleAppearance.class);

    public static final int SCHEMA_VERSION = 1;
    public static final String PRIMARY_PAINT_VERTEX_WEIGHT = "vertex-weight-v1";
    public static final String PRIMARY_PAINT_UNSUPPORTED = "unsupported";
    /**
     * AI 생성 몸통(정점 색만 있고 칠할 자리 마스크가 없는 GLB) 전체를 고른 색으로 물들인다 (1116 기능 2).
     * 저장하지 않는 파생 능력이다: 저장된 능력이 unsupported 인 AI v2 차에 결과 화면 편집 플래그가 켜져 있을 때만 준다.
     */
    public static final String PRIMARY_PAINT_VERTEX_TINT = "vertex-tint-v1";
    /**
     * 그림 모드 미리 만든 차 (1116): 재질 이름이 곧 부위. body 는 paint.primary, 나머지 부위는 paint.parts 로 칠한다.
     * 능력에 칠할 수 있는 부위 목록(slots)이 함께 저장된다.
     */
    public static final String PRIMARY_PAINT_MATERIAL_SLOT = "material-slot-v1";
    /** paint.parts 에 쓸 수 있는 부위 (body 는 primary) */
    public static final List<String> PART_SLOTS = List.of("secondary", "trim", "light-head", "light-tail");
    public static final String UNSUPPORTED_CAPABILITY_JSON =
            "{\"schemaVersion\":1,\"primaryPaint\":\"unsupported\"}";
    public static final String SUPPORTED_CAPABILITY_JSON =
            "{\"schemaVersion\":1,\"primaryPaint\":\"vertex-weight-v1\"}";
    /** 직렬화한 외형 JSON 최대 크기 */
    public static final int MAX_BYTES = 2048;

    private static final Pattern HEX = Pattern.compile("^#[0-9A-Fa-f]{6}$");
    private static final Set<String> ROOT_KEYS = Set.of("schemaVersion", "paint", "wheels", "seat", "visual");
    /** 바퀴 방식: auto(자동 선택) · generated(생성된 바퀴 유지) · default(안정적인 기본 바퀴). 겉모습만 바꾼다 */
    public static final String WHEELS_AUTO = "auto";
    private static final Set<String> WHEELS = Set.of(WHEELS_AUTO, "generated", "default");
    private static final Set<String> PAINT_KEYS = Set.of("primary", "parts");

    private VehicleAppearance() {
    }

    /** 정규화된 외형. {@code primary} 가 null 이면 원본 색. {@code wheels} 는 바퀴 방식 (기본 auto) */
    public record Appearance(String primary, String wheels, VehicleSeat.Config seat, VehicleVisual.Config visual,
            Map<String, String> parts) {

        public Appearance(String primary, String wheels, VehicleSeat.Config seat, VehicleVisual.Config visual) {
            this(primary, wheels, seat, visual, Map.of());
        }

        public Appearance(String primary, String wheels, VehicleSeat.Config seat) { this(primary,wheels,seat,null); }

        public static final Appearance ORIGINAL = new Appearance(null);

        public Appearance {
            wheels = wheels == null || !WHEELS.contains(wheels) ? WHEELS_AUTO : wheels;
            parts = orderedParts(parts);
        }

        public Appearance(String primary, String wheels) {
            this(primary, wheels, null);
        }

        public Appearance(String primary) {
            this(primary, WHEELS_AUTO);
        }

        /** 응답·저장용 모양. primary 가 null 이어도 키를 남긴다 (Map.of 는 null 을 못 담는다). */
        public Map<String, Object> view() {
            Map<String, Object> paint = new LinkedHashMap<>();
            paint.put("primary", primary);
            if (!parts.isEmpty()) paint.put("parts", parts);
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("schemaVersion", SCHEMA_VERSION);
            out.put("paint", paint);
            // auto 는 쓰지 않는다: 예전 응답 · 저장 모양 그대로 (바퀴를 고른 차만 키가 생김)
            if (!WHEELS_AUTO.equals(wheels)) {
                out.put("wheels", wheels);
            }
            if (seat != null) out.put("seat", seat);
            if (visual != null) out.put("visual", visual);
            return out;
        }
    }

    /** 외형 편집 능력 */
    public record Capability(String primaryPaint, VehicleVisual.Capability visual, List<String> slots) {

        public Capability(String primaryPaint, VehicleVisual.Capability visual) { this(primaryPaint, visual, List.of()); }

        public Capability(String primaryPaint) { this(primaryPaint,VehicleVisual.Capability.NONE); }

        public Capability {
            visual = visual == null ? VehicleVisual.Capability.NONE : visual;
            slots = slots == null ? List.of() : List.copyOf(slots);
        }

        /** 부위별로 칠할 수 있는 차인지 (미리 만든 차) */
        public boolean slotPaint() { return PRIMARY_PAINT_MATERIAL_SLOT.equals(primaryPaint); }

        /** 이 부위들을 칠할 수 있는지 */
        public boolean supportsParts(java.util.Collection<String> keys) { return keys.isEmpty() || (slotPaint() && slots.containsAll(keys)); }

        public static final Capability UNSUPPORTED = new Capability(PRIMARY_PAINT_UNSUPPORTED);

        public boolean supportsPrimaryPaint() {
            return PRIMARY_PAINT_VERTEX_WEIGHT.equals(primaryPaint) || PRIMARY_PAINT_VERTEX_TINT.equals(primaryPaint)
                    || (slotPaint() && slots.contains("body"))
                    || (VehicleVisual.MATERIAL_ROLE.equals(primaryPaint) && !visual.bodyMaterials().isEmpty());
        }

        /** 칠할 자리를 모르는 AI 몸통이면 전체 물들이기로. 이미 칠할 수 있는 차는 그대로 */
        public Capability withTint() {
            return PRIMARY_PAINT_UNSUPPORTED.equals(primaryPaint) ? new Capability(PRIMARY_PAINT_VERTEX_TINT, visual) : this;
        }

        public boolean tint() { return PRIMARY_PAINT_VERTEX_TINT.equals(primaryPaint); }

        public Map<String, Object> view() {
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("schemaVersion", SCHEMA_VERSION);
            out.put("primaryPaint", primaryPaint);
            if (!VehicleVisual.Capability.NONE.equals(visual)) out.put("visual",visual);
            if (!slots.isEmpty()) out.put("slots", slots);
            return out;
        }
    }

    // --- 읽기 (관대) ---------------------------------------------------------

    /** 저장된 외형을 읽는다. 비었거나 깨졌거나 모르는 스키마면 원본 색. 모르는 키는 무시한다. */
    public static Appearance read(String raw, ObjectMapper json) {
        if (raw == null || raw.isBlank()) {
            return Appearance.ORIGINAL;
        }
        try {
            JsonNode root = json.readTree(raw);
            if (root == null || !root.isObject() || root.isEmpty()) {
                return Appearance.ORIGINAL;
            }
            JsonNode version = root.path("schemaVersion");
            JsonNode primary = root.path("paint").path("primary");
            if (!version.isIntegralNumber() || version.asInt() != SCHEMA_VERSION) {
                log.warn("외형 JSON 스키마를 읽을 수 없어 원본 색으로 봅니다: {}", shorten(raw));
                return Appearance.ORIGINAL;
            }
            JsonNode wheels = root.path("wheels");
            String wheel = wheels.isString() ? wheels.stringValue() : WHEELS_AUTO; // 모르는 값은 auto (생성자가 거름)
            Map<String, String> parts = readParts(root.path("paint").path("parts"));
            if (primary.isString() && HEX.matcher(primary.stringValue()).matches()) {
                return new Appearance(primary.stringValue().toUpperCase(Locale.ROOT), wheel, VehicleSeat.read(root.path("seat")), VehicleVisual.read(root.path("visual")), parts);
            }
            if (!primary.isMissingNode() && !primary.isNull()) {
                log.warn("외형 JSON 의 paint.primary 가 올바르지 않아 원본 색으로 봅니다: {}", shorten(raw));
            }
            return new Appearance(null, wheel, VehicleSeat.read(root.path("seat")), VehicleVisual.read(root.path("visual")), parts);
        } catch (JacksonException e) {
            log.warn("외형 JSON 을 읽을 수 없어 원본 색으로 봅니다: {}", shorten(raw));
            return Appearance.ORIGINAL;
        }
    }

    /** 저장된 능력을 읽는다. 허용 목록 값만 지원, 나머지는 전부 unsupported. */
    public static Capability readCapability(String raw, ObjectMapper json) {
        if (raw == null || raw.isBlank()) {
            return Capability.UNSUPPORTED;
        }
        try {
            JsonNode root = json.readTree(raw);
            return capabilityOf(root);
        } catch (JacksonException e) {
            return Capability.UNSUPPORTED;
        }
    }

    /**
     * 생성 결과 검사 보고서({@code generation_artifacts.validation_report_json})에서 능력을 꺼낸다.
     * 서버 GlbValidator 가 바이트를 직접 확인해 적은 값만 믿는다.
     */
    public static String capabilityJsonFromValidationReport(String reportJson, ObjectMapper json) {
        if (reportJson == null || reportJson.isBlank()) {
            return UNSUPPORTED_CAPABILITY_JSON;
        }
        try {
            JsonNode report = json.readTree(reportJson);
            if (report == null || !report.path("passed").asBoolean(false)) {
                return UNSUPPORTED_CAPABILITY_JSON;
            }
            return json.writeValueAsString(capabilityOf(report.path("appearanceCapability")).view());
        } catch (JacksonException e) {
            return UNSUPPORTED_CAPABILITY_JSON;
        }
    }

    private static Capability capabilityOf(JsonNode root) {
        if (root == null || !root.isObject()) {
            return Capability.UNSUPPORTED;
        }
        JsonNode version = root.path("schemaVersion");
        JsonNode paint = root.path("primaryPaint");
        if (version.isIntegralNumber() && version.asInt() == SCHEMA_VERSION
                && paint.isString() && Set.of(PRIMARY_PAINT_VERTEX_WEIGHT, PRIMARY_PAINT_UNSUPPORTED, VehicleVisual.MATERIAL_ROLE, PRIMARY_PAINT_MATERIAL_SLOT).contains(paint.stringValue())) {
            var visual=VehicleVisual.readCapability(root.path("visual"));
            if (PRIMARY_PAINT_MATERIAL_SLOT.equals(paint.stringValue())) {
                List<String> slots = new java.util.ArrayList<>();
                for (JsonNode slot : root.path("slots")) {
                    if (slot.isString() && ("body".equals(slot.stringValue()) || PART_SLOTS.contains(slot.stringValue()))
                            && !slots.contains(slot.stringValue())) slots.add(slot.stringValue());
                }
                return slots.contains("body") ? new Capability(paint.stringValue(), visual, slots) : Capability.UNSUPPORTED;
            }
            if(VehicleVisual.MATERIAL_ROLE.equals(paint.stringValue()) && visual.bodyMaterials().isEmpty()) return Capability.UNSUPPORTED;
            return new Capability(paint.stringValue(),visual);
        }
        return Capability.UNSUPPORTED;
    }

    // --- 쓰기 (엄격) ---------------------------------------------------------

    /**
     * 요청 외형을 검사하고 정규화한다.
     *
     * @throws ApiV1Exception INVALID_APPEARANCE(필드 포함) · UNSUPPORTED_APPEARANCE_SCHEMA
     */
    public static Appearance parseWrite(JsonNode appearance, ObjectMapper json) {
        if (appearance == null || !appearance.isObject()) {
            throw invalid("appearance", "appearance 는 객체여야 합니다.");
        }
        if (json.writeValueAsString(appearance).getBytes(StandardCharsets.UTF_8).length > MAX_BYTES) {
            throw invalid("appearance", "외형 데이터가 너무 큽니다 (최대 " + MAX_BYTES + " 바이트).");
        }
        JsonNode version = appearance.path("schemaVersion");
        if (version.isMissingNode() || version.isNull()) {
            throw invalid("appearance.schemaVersion", "schemaVersion 이 필요합니다.");
        }
        if (!version.isIntegralNumber() || version.asInt() != SCHEMA_VERSION) {
            throw ApiV1Exception.detailed(ErrorCode.UNSUPPORTED_APPEARANCE_SCHEMA,
                    "지원하지 않는 외형 스키마입니다.", "field", "appearance.schemaVersion",
                    "supportedSchemaVersion", SCHEMA_VERSION);
        }
        for (Map.Entry<String, JsonNode> entry : appearance.properties()) {
            if (!ROOT_KEYS.contains(entry.getKey())) {
                throw invalid("appearance." + entry.getKey(), "알 수 없는 외형 항목입니다.");
            }
        }
        JsonNode paint = appearance.path("paint");
        if (!paint.isObject()) {
            throw invalid("appearance.paint", "paint 는 객체여야 합니다.");
        }
        for (Map.Entry<String, JsonNode> entry : paint.properties()) {
            if (!PAINT_KEYS.contains(entry.getKey())) {
                throw invalid("appearance.paint." + entry.getKey(), "알 수 없는 도색 항목입니다.");
            }
        }
        JsonNode wheels = appearance.path("wheels");
        String wheel = WHEELS_AUTO;
        if (!wheels.isMissingNode()) {
            if (!wheels.isString() || !WHEELS.contains(wheels.stringValue())) {
                throw invalid("appearance.wheels", "바퀴 방식은 auto · generated · default 중 하나여야 합니다.");
            }
            wheel = wheels.stringValue();
        }
        VehicleSeat.Config seat = appearance.has("seat") ? VehicleSeat.parse(appearance.get("seat")) : null;
        VehicleVisual.Config visual = VehicleVisual.parse(appearance.get("visual"));
        Map<String, String> parts = parseParts(paint.get("parts"));
        JsonNode primary = paint.path("primary");
        if (primary.isMissingNode()) {
            throw invalid("appearance.paint.primary", "paint.primary 가 필요합니다 (원본 색은 null).");
        }
        if (primary.isNull()) {
            return new Appearance(null, wheel, seat, visual, parts);
        }
        if (!primary.isString() || !HEX.matcher(primary.stringValue()).matches()) {
            throw invalid("appearance.paint.primary", "색은 #RRGGBB 형식이어야 합니다.");
        }
        return new Appearance(primary.stringValue().toUpperCase(Locale.ROOT), wheel, seat, visual, parts);
    }

    /** paint.parts: { 부위: "#RRGGBB" | null } — 모르는 부위 · 잘못된 색은 거절. null 은 원본 색이라 남기지 않는다 */
    private static Map<String, String> parseParts(JsonNode parts) {
        if (parts == null || parts.isNull()) return Map.of();
        if (!parts.isObject()) throw invalid("appearance.paint.parts", "parts 는 객체여야 합니다.");
        Map<String, String> out = new LinkedHashMap<>();
        for (Map.Entry<String, JsonNode> entry : parts.properties()) {
            String field = "appearance.paint.parts." + entry.getKey();
            if (!PART_SLOTS.contains(entry.getKey())) throw invalid(field, "알 수 없는 부위입니다.");
            JsonNode color = entry.getValue();
            if (color.isNull()) continue;
            if (!color.isString() || !HEX.matcher(color.stringValue()).matches()) throw invalid(field, "색은 #RRGGBB 형식이어야 합니다.");
            out.put(entry.getKey(), color.stringValue().toUpperCase(Locale.ROOT));
        }
        return out;
    }

    /** 저장된 parts 를 관대하게 읽는다: 아는 부위 · 올바른 색만 */
    private static Map<String, String> readParts(JsonNode parts) {
        if (parts == null || !parts.isObject()) return Map.of();
        Map<String, String> out = new LinkedHashMap<>();
        for (Map.Entry<String, JsonNode> entry : parts.properties()) {
            JsonNode color = entry.getValue();
            if (PART_SLOTS.contains(entry.getKey()) && color.isString() && HEX.matcher(color.stringValue()).matches()) {
                out.put(entry.getKey(), color.stringValue().toUpperCase(Locale.ROOT));
            }
        }
        return out;
    }

    /** 부위 순서를 고정한다 (같은 색이면 같은 JSON · equals) */
    private static Map<String, String> orderedParts(Map<String, String> parts) {
        if (parts == null || parts.isEmpty()) return Map.of();
        Map<String, String> out = new LinkedHashMap<>();
        for (String slot : PART_SLOTS) if (parts.get(slot) != null) out.put(slot, parts.get(slot));
        return java.util.Collections.unmodifiableMap(out);
    }

    private static ApiV1Exception invalid(String field, String message) {
        return ApiV1Exception.detailed(ErrorCode.INVALID_APPEARANCE, message, "field", field);
    }

    private static String shorten(String value) {
        return value.length() <= 120 ? value : value.substring(0, 120) + "…";
    }
}
