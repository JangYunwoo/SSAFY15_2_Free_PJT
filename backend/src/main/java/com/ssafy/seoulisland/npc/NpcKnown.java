package com.ssafy.seoulisland.npc;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * 주민 수첩 '알게 된 것' 사실 표 (설계 14-2 10단계, {@code npc/world.json} 의 known).
 * <ul>
 *   <li>id: {@code {주민}.{칸}} (이름 · 나이 · 사는 곳 · 고향 · 가족 · 하는 일 · 좋아하는 것 · 무서운 것 · 꿈) · {@code {주민}.with.{상대}} (관계표 사이)</li>
 *   <li>노트 대답의 {@code reveals: [사실 id]} 가 이 표를 가리킨다. 그 노트가 고른 대답이 되면 (플레이어, 주민) 별로 남긴다 ({@link NpcFactStore})</li>
 *   <li>대화 모드(LLM)도 같은 규칙: 쉬는 모드 규칙이 이 말에 고를 노트에 reveals 가 있으면 남긴다 — 주민은 자기 노트를 예시 삼아 같은 사실을 말한다.
 *       LLM 대사를 읽어 사실을 찾지는 않는다 (틀리게 채우는 것보다 덜 채우는 게 낫다)</li>
 * </ul>
 */
final class NpcKnown {

    /** 수첩 한 칸: label 은 칸 이름(관계는 상대 이름) · text 는 주민이 그 사실을 말한 대사 하나 */
    record Fact(String id, String label, String text) {
    }

    /** 주민 → 사실 (수첩에 보일 차례) */
    static final Map<String, List<Fact>> ALL = read();

    private static Map<String, List<Fact>> read() {
        JsonMapper json = JsonMapper.builder().build();
        Map<String, List<Fact>> out = new LinkedHashMap<>();
        NpcPeople.KNOWN.forEach((code, list) -> out.put(code, List.copyOf(json.convertValue(list, new TypeReference<List<Fact>>() { }))));
        return java.util.Collections.unmodifiableMap(out);
    }

    /** 이 주민의 사실 (없으면 빈 목록) */
    static List<Fact> of(String code) {
        return ALL.getOrDefault(code, List.of());
    }

    /** 사실 id 가 표에 있나 */
    static boolean exists(String id) {
        return ALL.values().stream().flatMap(List::stream).anyMatch(f -> f.id().equals(id));
    }

    private NpcKnown() {
    }
}
