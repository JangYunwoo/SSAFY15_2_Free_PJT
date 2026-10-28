package com.ssafy.seoulisland.appearance;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;
import java.util.TreeMap;

import com.ssafy.seoulisland.customization.SchemaSubsetValidator;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Shared resident appearance contract used by API validation and render adapters. */
public final class ResidentAppearanceContract {

    public static final String ROOT = "resident-appearance/";

    public record Violation(String path, String reason) {
    }

    private record Template(int version, String characterType, String slot, String digest) {
    }

    private final JsonMapper json;
    private final JsonNode contract;
    private final SchemaSubsetValidator schema;
    private final Map<String, Template> templates;

    private ResidentAppearanceContract(JsonMapper json, JsonNode contract, JsonNode schema) {
        this.json = json;
        this.contract = contract;
        this.schema = new SchemaSubsetValidator(schema);
        Map<String, Template> loaded = new LinkedHashMap<>();
        for (JsonNode item : contract.path("templates")) {
            loaded.put(item.path("code").asString(), new Template(
                    item.path("version").asInt(), item.path("characterType").asString(),
                    item.path("slot").asString(), item.path("sha256").asString()));
        }
        this.templates = Map.copyOf(loaded);
    }

    public static ResidentAppearanceContract load(JsonMapper json) {
        JsonNode contract = read(json, ROOT + "contract.v1.json");
        return new ResidentAppearanceContract(json, contract,
                read(json, ROOT + contract.path("schemaFile").asString()));
    }

    public Optional<Violation> validate(JsonNode recipe) {
        Optional<SchemaSubsetValidator.Violation> schemaError = schema.validate(recipe);
        if (schemaError.isPresent()) {
            var error = schemaError.get();
            return Optional.of(new Violation(error.path(), error.reason()));
        }
        if (canonicalUnchecked(recipe).getBytes(StandardCharsets.UTF_8).length
                > contract.path("limits").path("maxRecipeBytes").asInt()) {
            return Optional.of(new Violation("", "recipe exceeds maximum byte size"));
        }
        JsonNode ref = recipe.path("template");
        Template template = templates.get(ref.path("code").asString());
        if (template == null || ref.path("version").asInt() != template.version()) {
            return Optional.of(new Violation("/template/code", "unsupported character template"));
        }
        if (!template.digest().equals(ref.path("manifestDigest").asString())) {
            return Optional.of(new Violation("/template/manifestDigest", "template manifest digest mismatch"));
        }
        if (!template.characterType().equals(recipe.path("characterType").asString())) {
            return Optional.of(new Violation("/characterType", "template character type mismatch"));
        }
        if (!template.slot().equals(recipe.path("slot").asString())) {
            return Optional.of(new Violation("/slot", "template slot mismatch"));
        }
        return Optional.empty();
    }

    public String canonical(JsonNode recipe) {
        Optional<Violation> violation = validate(recipe);
        if (violation.isPresent()) {
            throw new IllegalArgumentException(violation.get().path() + ": " + violation.get().reason());
        }
        return canonicalUnchecked(recipe);
    }

    public JsonNode contract() {
        return contract;
    }

    public static JsonNode read(JsonMapper json, String resource) {
        try (InputStream input = ResidentAppearanceContract.class.getClassLoader().getResourceAsStream(resource)) {
            if (input == null) throw new IllegalStateException("missing appearance contract resource: " + resource);
            return json.readTree(input);
        } catch (IOException error) {
            throw new IllegalStateException("cannot read appearance contract resource: " + resource, error);
        }
    }

    private String canonicalUnchecked(JsonNode value) {
        return json.writeValueAsString(sort(value));
    }

    private JsonNode sort(JsonNode value) {
        if (value.isArray()) {
            var result = json.createArrayNode();
            value.forEach(item -> result.add(sort(item)));
            return result;
        }
        if (value.isObject()) {
            var result = json.createObjectNode();
            Map<String, JsonNode> fields = new TreeMap<>();
            value.properties().forEach(entry -> fields.put(entry.getKey(), entry.getValue()));
            fields.forEach((name, item) -> result.set(name, sort(item)));
            return result;
        }
        return value.deepCopy();
    }
}
