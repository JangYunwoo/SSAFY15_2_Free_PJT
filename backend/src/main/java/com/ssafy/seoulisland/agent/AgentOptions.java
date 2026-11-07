package com.ssafy.seoulisland.agent;

import java.util.LinkedHashMap;
import java.util.Map;

/** 관리자 카드 화면의 선택 목록 (2026-11-07). 칸마다 정해진 항목에서 고르거나 무작위로 채운다. */
public final class AgentOptions {

    private AgentOptions() {
    }

    public static Map<String, Object> all() {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("goalTypes", AgentGoalTypes.options());
        return out;
    }
}
