package com.ssafy.seoulisland.vehicle;

import java.util.List;
import java.util.Set;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import tools.jackson.databind.JsonNode;

/** Hip anchor, normalized against the fitted body's local bounds. No physics changes. */
public final class VehicleSeat {
    private VehicleSeat() { }

    public record Config(int schemaVersion, List<Double> position, double yawDegrees, double avatarScale) { }

    public static Config read(JsonNode node) {
        try { return parse(node); } catch (ApiV1Exception ignored) { return null; }
    }

    public static Config parse(JsonNode node) {
        if (node == null || node.isNull()) return null; // explicit reset
        if (!node.isObject() || node.size() != 4
                || !node.path("schemaVersion").isIntegralNumber() || !node.path("schemaVersion").canConvertToInt()
                || node.path("schemaVersion").asInt() != 1) {
            throw invalid();
        }
        for (var field : node.properties()) {
            if (!Set.of("schemaVersion", "position", "yawDegrees", "avatarScale").contains(field.getKey())) throw invalid();
        }
        JsonNode p = node.path("position");
        if (!p.isArray() || p.size() != 3) throw invalid();
        double x = number(p.get(0), -2, 2), y = number(p.get(1), -1, 3), z = number(p.get(2), -2, 2);
        return new Config(1, List.of(x, y, z), number(node.path("yawDegrees"), -180, 180),
                number(node.path("avatarScale"), .1, 2));
    }

    private static double number(JsonNode n, double min, double max) {
        if (n == null || !n.isNumber()) throw invalid();
        double v = n.asDouble();
        if (!Double.isFinite(v) || v < min || v > max) throw invalid();
        return v;
    }

    private static ApiV1Exception invalid() {
        return ApiV1Exception.detailed(ErrorCode.INVALID_APPEARANCE, "착석 설정이 올바르지 않습니다.", "field", "seat");
    }
}
