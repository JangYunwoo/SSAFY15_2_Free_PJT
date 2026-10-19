package com.ssafy.seoulisland.player;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.stereotype.Component;

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/** 생김새·도감 같은 자유 형식 값을 DB 문자열(JSON)로 저장하고 꺼내기 */
@Component
public class JsonText {

    private static final TypeReference<LinkedHashMap<String, Object>> MAP = new TypeReference<>() { };
    private static final TypeReference<ArrayList<Map<String, Object>>> LIST = new TypeReference<>() { };
    private final JsonMapper mapper;

    public JsonText(JsonMapper mapper) {
        this.mapper = mapper;
    }

    public String write(Map<String, Object> value) {
        return mapper.writeValueAsString(value == null ? Map.of() : value);
    }

    public String writeList(List<?> value) {
        return mapper.writeValueAsString(value == null ? List.of() : value);
    }

    public List<Map<String, Object>> readList(String json) {
        if (json == null || json.isBlank()) {
            return new ArrayList<>();
        }
        try {
            return mapper.readValue(json, LIST);
        } catch (RuntimeException e) {
            return new ArrayList<>();
        }
    }

    public Map<String, Object> read(String json) {
        if (json == null || json.isBlank()) {
            return new LinkedHashMap<>();
        }
        try {
            return mapper.readValue(json, MAP);
        } catch (RuntimeException e) {
            return new LinkedHashMap<>();
        }
    }
}
