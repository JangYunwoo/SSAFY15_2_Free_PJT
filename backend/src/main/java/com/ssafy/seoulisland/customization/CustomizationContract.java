package com.ssafy.seoulisland.customization;

import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * {@code shared/vehicle-customization/} 공통 계약 파일을 classpath 에서 읽어 둔 것.
 *
 * <p>프런트·worker 와 <b>같은 파일</b>을 읽는다. 한도·상태 전이·stock allowlist·템플릿 번호를 코드에
 * 다시 적지 않는다. 계약이 바뀌면 이 클래스가 아니라 shared 파일이 바뀐다.
 *
 * <p>build.gradle 의 {@code srcDir '../shared'} 로 shared 가 classpath 루트에 들어간다.
 */
public final class CustomizationContract {

    public static final String ROOT = "vehicle-customization/";

    private final JsonNode contract;
    private final JsonNode schema;
    private final JsonNode template;
    private final JsonNode stockCatalog;
    private final Map<String, JsonNode> stockById;
    private final Map<String, List<String>> transitions;

    private CustomizationContract(JsonNode contract, JsonNode schema, JsonNode template, JsonNode stockCatalog) {
        this.contract = contract;
        this.schema = schema;
        this.template = template;
        this.stockCatalog = stockCatalog;
        Map<String, JsonNode> stocks = new LinkedHashMap<>();
        for (JsonNode item : stockCatalog.path("items")) {
            stocks.put(item.path("stockId").asString(), item);
        }
        this.stockById = Collections.unmodifiableMap(stocks);
        Map<String, List<String>> table = new LinkedHashMap<>();
        for (Map.Entry<String, JsonNode> entry : contract.path("analysisJob").path("transitions").properties()) {
            List<String> next = new ArrayList<>();
            entry.getValue().forEach(value -> next.add(value.asString()));
            table.put(entry.getKey(), List.copyOf(next));
        }
        this.transitions = Collections.unmodifiableMap(table);
    }

    /** 기동 시 한 번 읽는다. 파일이 없으면 계약 없이 뜨지 않도록 바로 실패한다. */
    public static CustomizationContract load(JsonMapper json) {
        JsonNode contract = read(json, ROOT + "contract.v1.json");
        return new CustomizationContract(
                contract,
                read(json, ROOT + contract.path("schemaFile").asString()),
                read(json, ROOT + contract.path("templateFile").asString()),
                read(json, ROOT + contract.path("stockDecalFile").asString()));
    }

    static JsonNode read(JsonMapper json, String resource) {
        try (InputStream in = CustomizationContract.class.getClassLoader().getResourceAsStream(resource)) {
            if (in == null) {
                throw new IllegalStateException("차량 꾸미기 계약 파일이 classpath 에 없습니다: " + resource);
            }
            return json.readTree(in);
        } catch (IOException e) {
            throw new IllegalStateException("차량 꾸미기 계약 파일을 읽지 못했습니다: " + resource, e);
        }
    }

    public JsonNode schema() {
        return schema;
    }

    /** {@code templates/seoul-car.v1.json} 그대로. 템플릿 API 가 통과시킨다. */
    public JsonNode templateManifest() {
        return template;
    }

    public String templateCode() {
        return template.path("templateCode").asString();
    }

    public int templateVersion() {
        return template.path("templateVersion").asInt();
    }

    public int logicalWidth() {
        return template.path("logicalSize").path("width").asInt();
    }

    public int logicalHeight() {
        return template.path("logicalSize").path("height").asInt();
    }

    public boolean isStock(String stockId) {
        return stockById.containsKey(stockId);
    }

    public List<JsonNode> stockDecals() {
        return List.copyOf(stockById.values());
    }

    public JsonNode limits() {
        return contract.path("limits");
    }

    public int maxJsonBytes() {
        return limits().path("maxCustomizationJsonBytes").asInt();
    }

    public int maxPresetsPerVehicle() {
        return limits().path("maxPresetsPerVehicle").asInt();
    }

    public int presetNameMaxLength() {
        return limits().path("presetNameMaxLength").asInt();
    }

    public int presetPageDefault() {
        return limits().path("presetPageDefault").asInt();
    }

    public int presetPageMax() {
        return limits().path("presetPageMax").asInt();
    }

    public JsonNode decalUploadLimits() {
        return limits().path("decalUpload");
    }

    public JsonNode cacheArtifactLimits() {
        return limits().path("cacheArtifact");
    }

    public JsonNode photoAnalysisLimits() {
        return limits().path("photoAnalysis");
    }

    public JsonNode analysisJob() {
        return contract.path("analysisJob");
    }

    public int maxAttempts() {
        return analysisJob().path("maxAttempts").asInt();
    }

    public int maxCandidates() {
        return analysisJob().path("maxCandidates").asInt();
    }

    public Set<String> activeStates() {
        return strings(analysisJob().path("active"));
    }

    public Set<String> heartbeatStatuses() {
        return strings(analysisJob().path("heartbeatStatuses"));
    }

    /** 전이표에 {@code from → to} 가 있는가. */
    public boolean canTransition(String from, String to) {
        return transitions.getOrDefault(from, List.of()).contains(to);
    }

    /** 상태별 기본 진행률. 표에 없으면 null. */
    public Integer progressFor(String status) {
        JsonNode value = analysisJob().path("progressPercent").path(status);
        return value.isNumber() ? value.asInt() : null;
    }

    /** {@code errorCodes} 에서 worker 원인 분류가 {@code kind}(user|infra) 인 코드. */
    public Set<String> workerErrorCodes(String kind) {
        Set<String> codes = new LinkedHashSet<>();
        for (Map.Entry<String, JsonNode> entry : contract.path("errorCodes").properties()) {
            if (kind.equals(entry.getValue().path("worker").asString(""))) {
                codes.add(entry.getKey());
            }
        }
        return Collections.unmodifiableSet(codes);
    }

    private static Set<String> strings(JsonNode array) {
        Set<String> values = new LinkedHashSet<>();
        array.forEach(value -> values.add(value.asString()));
        return Collections.unmodifiableSet(values);
    }
}
