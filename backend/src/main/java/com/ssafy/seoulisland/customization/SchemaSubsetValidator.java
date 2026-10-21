package com.ssafy.seoulisland.customization;

import java.math.BigDecimal;
import java.util.Collections;
import java.util.IdentityHashMap;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;

import tools.jackson.databind.JsonNode;

/**
 * JSON Schema 의 <b>정해진 부분집합</b>만 해석하는 작은 interpreter.
 *
 * <p>schema 파일을 직접 읽어 판정한다. 규칙을 Java 로 다시 적지 않으므로 프런트·worker 와 같은
 * schema 파일 하나가 정본이 된다 (docs/api/vehicle-customization-api.md §1.1 "schema subset").
 *
 * <p>해석하는 키워드: {@code type properties required additionalProperties const enum pattern minimum
 * maximum exclusiveMinimum exclusiveMaximum maxItems items $ref oneOf $defs}.
 * {@code $schema $id title description} 는 주석이라 무시한다. 그 밖의 키워드가 schema 에 나오면
 * 조용히 넘어가지 않고 기동 시점에 실패한다 — 모르는 규칙을 무시하면 세 언어의 판정이 갈린다.
 *
 * <p>첫 번째 위반 하나만 돌려준다. 경로는 JSON Pointer 다 (루트는 빈 문자열).
 */
public final class SchemaSubsetValidator {

    /** 해석하는 키워드와 무시하는 주석 키워드. contract.v1.json {@code schemaSubset} 과 같다. */
    private static final Set<String> KNOWN_KEYWORDS = Set.of(
            "type", "properties", "required", "additionalProperties", "const", "enum", "pattern",
            "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "maxItems", "items",
            "$ref", "oneOf", "$defs", "$schema", "$id", "title", "description");

    /** 위반 하나. {@code path} 는 JSON Pointer, {@code reason} 은 짧은 기계용 설명. */
    public record Violation(String path, String reason) {
    }

    private final JsonNode root;
    private final Map<String, Pattern> patterns = new ConcurrentHashMap<>();

    public SchemaSubsetValidator(JsonNode root) {
        this.root = root;
        checkKeywords(root, "#", Collections.newSetFromMap(new IdentityHashMap<>()));
    }

    public Optional<Violation> validate(JsonNode instance) {
        return Optional.ofNullable(check(root, instance, ""));
    }

    // --- 해석 --------------------------------------------------------------

    private Violation check(JsonNode schema, JsonNode value, String path) {
        if (schema.has("$ref")) {
            Violation viaRef = check(resolve(schema.get("$ref").asString()), value, path);
            if (viaRef != null) {
                return viaRef;
            }
        }
        if (schema.has("oneOf")) {
            int matched = 0;
            for (JsonNode option : schema.get("oneOf")) {
                if (check(option, value, path) == null) {
                    matched++;
                }
            }
            if (matched != 1) {
                return new Violation(path, matched == 0 ? "oneOf: 맞는 형식이 없음" : "oneOf: 여러 형식에 맞음");
            }
        }
        if (schema.has("type") && !typeMatches(schema.get("type").asString(), value)) {
            return new Violation(path, "type: " + schema.get("type").asString() + " 이어야 함");
        }
        if (schema.has("const") && !sameValue(schema.get("const"), value)) {
            return new Violation(path, "const: " + schema.get("const") + " 이어야 함");
        }
        if (schema.has("enum")) {
            boolean found = false;
            for (JsonNode allowed : schema.get("enum")) {
                found |= sameValue(allowed, value);
            }
            if (!found) {
                return new Violation(path, "enum: " + schema.get("enum") + " 중 하나여야 함");
            }
        }
        if (value != null && value.isString()) {
            Violation text = checkString(schema, value.asString(), path);
            if (text != null) {
                return text;
            }
        }
        if (value != null && value.isNumber()) {
            Violation number = checkNumber(schema, value.decimalValue(), path);
            if (number != null) {
                return number;
            }
        }
        if (value != null && value.isObject()) {
            Violation object = checkObject(schema, value, path);
            if (object != null) {
                return object;
            }
        }
        if (value != null && value.isArray()) {
            return checkArray(schema, value, path);
        }
        return null;
    }

    private Violation checkString(JsonNode schema, String text, String path) {
        if (schema.has("pattern")) {
            Pattern pattern = patterns.computeIfAbsent(schema.get("pattern").asString(), Pattern::compile);
            // JSON Schema pattern 은 부분 일치(find)다. 앵커는 schema 가 직접 쓴다.
            if (!pattern.matcher(text).find()) {
                return new Violation(path, "pattern: " + pattern.pattern());
            }
        }
        return null;
    }

    private Violation checkNumber(JsonNode schema, BigDecimal number, String path) {
        if (schema.has("minimum") && number.compareTo(schema.get("minimum").decimalValue()) < 0) {
            return new Violation(path, "minimum: " + schema.get("minimum"));
        }
        if (schema.has("maximum") && number.compareTo(schema.get("maximum").decimalValue()) > 0) {
            return new Violation(path, "maximum: " + schema.get("maximum"));
        }
        if (schema.has("exclusiveMinimum") && number.compareTo(schema.get("exclusiveMinimum").decimalValue()) <= 0) {
            return new Violation(path, "exclusiveMinimum: " + schema.get("exclusiveMinimum"));
        }
        if (schema.has("exclusiveMaximum") && number.compareTo(schema.get("exclusiveMaximum").decimalValue()) >= 0) {
            return new Violation(path, "exclusiveMaximum: " + schema.get("exclusiveMaximum"));
        }
        return null;
    }

    private Violation checkObject(JsonNode schema, JsonNode object, String path) {
        JsonNode properties = schema.path("properties");
        // 필수 필드 누락은 그 필드 경로로 알린다 (fixtures 의 errorPath 규칙).
        for (JsonNode required : schema.path("required")) {
            String name = required.asString();
            if (!object.has(name)) {
                return new Violation(path + "/" + escape(name), "required: 필수 필드");
            }
        }
        for (Map.Entry<String, JsonNode> field : object.properties()) {
            String childPath = path + "/" + escape(field.getKey());
            JsonNode childSchema = properties.get(field.getKey());
            if (childSchema == null) {
                JsonNode additional = schema.get("additionalProperties");
                if (additional != null && additional.isBoolean() && !additional.asBoolean()) {
                    return new Violation(childPath, "additionalProperties: 알 수 없는 필드");
                }
                if (additional != null && additional.isObject()) {
                    Violation extra = check(additional, field.getValue(), childPath);
                    if (extra != null) {
                        return extra;
                    }
                }
                continue;
            }
            Violation child = check(childSchema, field.getValue(), childPath);
            if (child != null) {
                return child;
            }
        }
        return null;
    }

    private Violation checkArray(JsonNode schema, JsonNode array, String path) {
        if (schema.has("maxItems") && array.size() > schema.get("maxItems").asInt()) {
            return new Violation(path, "maxItems: " + schema.get("maxItems"));
        }
        JsonNode items = schema.get("items");
        if (items != null && items.isObject()) {
            for (int i = 0; i < array.size(); i++) {
                Violation item = check(items, array.get(i), path + "/" + i);
                if (item != null) {
                    return item;
                }
            }
        }
        return null;
    }

    // --- 도움 --------------------------------------------------------------

    /** JSON 의 null 은 어떤 type 에도 맞지 않는다 ("null" type 은 이 schema 가 쓰지 않는다). */
    private static boolean typeMatches(String type, JsonNode value) {
        if (value == null || value.isNull() || value.isMissingNode()) {
            return "null".equals(type);
        }
        return switch (type) {
            case "object" -> value.isObject();
            case "array" -> value.isArray();
            case "string" -> value.isString();
            case "boolean" -> value.isBoolean();
            case "number" -> value.isNumber();
            // JSON Schema 의 integer 는 소수부가 0 인 수다 (1.0 도 integer).
            case "integer" -> value.isNumber() && isIntegral(value.decimalValue());
            case "null" -> false;
            default -> throw new IllegalStateException("지원하지 않는 schema type: " + type);
        };
    }

    private static boolean isIntegral(BigDecimal number) {
        return number.signum() == 0 || number.stripTrailingZeros().scale() <= 0;
    }

    /** const·enum 비교. 숫자는 표기(1 과 1.0)가 달라도 값이 같으면 같다. */
    private static boolean sameValue(JsonNode expected, JsonNode actual) {
        if (actual == null) {
            return false;
        }
        if (expected.isNumber() && actual.isNumber()) {
            return expected.decimalValue().compareTo(actual.decimalValue()) == 0;
        }
        return expected.equals(actual);
    }

    private JsonNode resolve(String ref) {
        if (!ref.startsWith("#")) {
            throw new IllegalStateException("외부 $ref 는 지원하지 않습니다: " + ref);
        }
        JsonNode target = root.at(ref.substring(1));
        if (target == null || target.isMissingNode()) {
            throw new IllegalStateException("$ref 대상을 찾지 못했습니다: " + ref);
        }
        return target;
    }

    private static String escape(String name) {
        return name.replace("~", "~0").replace("/", "~1");
    }

    /** schema 에 해석하지 못하는 키워드가 있으면 기동을 멈춘다. */
    private static void checkKeywords(JsonNode schema, String where, Set<JsonNode> seen) {
        if (!schema.isObject() || !seen.add(schema)) {
            return;
        }
        for (Map.Entry<String, JsonNode> entry : schema.properties()) {
            String key = entry.getKey();
            if (!KNOWN_KEYWORDS.contains(key)) {
                throw new IllegalStateException("schema subset 밖의 키워드입니다: " + where + "/" + key);
            }
            JsonNode value = entry.getValue();
            switch (key) {
                case "properties", "$defs" -> value.properties()
                        .forEach(child -> checkKeywords(child.getValue(), where + "/" + key + "/" + child.getKey(), seen));
                case "items", "additionalProperties" -> checkKeywords(value, where + "/" + key, seen);
                case "oneOf" -> {
                    for (int i = 0; i < value.size(); i++) {
                        checkKeywords(value.get(i), where + "/oneOf/" + i, seen);
                    }
                }
                default -> {
                    // 값 키워드 — 하위 schema 가 아니다.
                }
            }
        }
    }
}
