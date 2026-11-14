package com.ssafy.seoulisland.vehicle;

import java.util.Set;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import tools.jackson.databind.JsonNode;

/** Closed intent vocabulary. Values use A's normalized body units, never centimetres. */
public final class VehicleSeatCommand {
    private VehicleSeatCommand() { }
    public static JsonNode validate(JsonNode n) {
        if (n == null || !n.isObject() || !n.path("type").isString()) throw invalid();
        String type = n.path("type").asText();
        Set<String> fields = switch (type) {
            case "move" -> Set.of("type", "axis", "value");
            case "yaw", "scale" -> Set.of("type", "value", "relative");
            case "wheelScale" -> Set.of("type", "value", "relative");
            case "bodyColor" -> Set.of("type", "value");
            case "partVisibility" -> Set.of("type", "part", "visible");
            case "position" -> Set.of("type", "value");
            case "select", "reset", "visualReset", "undo", "redo", "clarify" -> Set.of("type");
            default -> throw invalid();
        };
        if (n.size() != fields.size() || n.properties().stream().anyMatch(e -> !fields.contains(e.getKey()))) throw invalid();
        switch (type) {
            case "bodyColor" -> {
                if(!n.path("value").isNull() && (!n.path("value").isString() || !n.path("value").asText().matches("#[0-9A-Fa-f]{6}"))) throw invalid();
            }
            case "wheelScale" -> {
                if(!n.path("relative").isBoolean()) throw invalid();
                number(n.path("value"),n.path("relative").asBoolean()? -1:.5,n.path("relative").asBoolean()?1:1.5);
            }
            case "partVisibility" -> {
                if(!n.path("part").isString() || !n.path("part").asText().matches("[a-z][a-z0-9_-]{0,39}") || !n.path("visible").isBoolean()) throw invalid();
            }
            case "move" -> {
                if (!Set.of("x", "y", "z").contains(n.path("axis").asText())) throw invalid();
                number(n.path("value"), -4, 4);
            }
            case "position" -> {
                JsonNode v = n.path("value");
                if (!v.isArray() || v.size() != 3) throw invalid();
                number(v.get(0), -2, 2); number(v.get(1), -1, 3); number(v.get(2), -2, 2);
            }
            case "yaw", "scale" -> {
                if (!n.path("relative").isBoolean()) throw invalid();
                number(n.path("value"), type.equals("yaw") ? -360 : -2, type.equals("yaw") ? 360 : 2);
                if (!n.path("relative").asBoolean()) number(n.path("value"), type.equals("yaw") ? -180 : .1, type.equals("yaw") ? 180 : 2);
            }
            default -> { }
        }
        return n;
    }
    private static double number(JsonNode n, double low, double high) {
        if (n == null || !n.isNumber() || !Double.isFinite(n.asDouble()) || n.asDouble() < low || n.asDouble() > high) throw invalid();
        return n.asDouble();
    }
    static ApiV1Exception invalid() {
        return ApiV1Exception.of(ErrorCode.INVALID_REQUEST);
    }
}
