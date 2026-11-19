package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

class NpcStayAwakeTest {

    static Map<String, Object> slot(String name, String from, String to, String doing, String about, List<String> pick) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("slot", name); m.put("from", from); m.put("to", to); m.put("doing", doing); m.put("mood", 0.1); m.put("about", about); m.put("pick", pick);
        return m;
    }

    @Test
    @DisplayName("2026-11-19 주민은 자지 않는다: 잠 칸은 바로 앞 칸 활동을 이어 가고(자정 넘는 칸 포함), 자는 중 거절만 빠진다")
    void sleepSlotsContinueThePreviousActivity() {
        Map<String, Object> raw = new LinkedHashMap<>();
        raw.put("day", new ArrayList<>(List.of(
                slot("night", "00:00", "05:00", "sleep", "자는 중", List.of("sleep_wall")),
                slot("work", "05:00", "18:00", "work", "일하는 중", List.of("guide_plaza")),
                slot("evening", "18:00", "24:00", "watch_lights", "불빛 구경", List.of("lights_center")))));
        raw.put("refuse", new ArrayList<>(List.of(
                Map.of("if", Map.of("doing", List.of("sleep"), "bond_below", "close"), "note", "refuse.sleepy"),
                Map.of("if", Map.of("doing", List.of("work", "sleep")), "note", "refuse.busy"),
                Map.of("if", Map.of("place_tag", List.of("water")), "note", "refuse.water"))));
        NpcPeople.stayAwake(raw);
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> day = (List<Map<String, Object>>) raw.get("day");
        assertThat(day.getFirst()).containsEntry("slot", "night").containsEntry("from", "00:00").containsEntry("to", "05:00")
                .containsEntry("doing", "watch_lights").containsEntry("about", "불빛 구경").containsEntry("pick", List.of("lights_center"));
        assertThat(day).extracting(m -> m.get("doing")).doesNotContain("sleep");
        List<Object> notes = ((List<?>) raw.get("refuse")).stream().map(r -> ((Map<?, ?>) r).get("note")).map(Object.class::cast).toList();
        assertThat(notes).containsExactly("refuse.busy", "refuse.water");
    }
}
