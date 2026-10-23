package com.ssafy.seoulisland.npc;

import java.io.IOException;
import java.io.InputStream;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * NPC 마다 쌓아 두는 모범 대답 노트 ({@code resources/npc/examples/{code}.json}). 플레이어가 말을 걸면 그 말과 비슷한
 * 모범 대답 몇 개를 골라 고정 예시 뒤에 붙인다. qwen3 8B 는 규칙보다 예시의 길이 · 말투를 따라 하므로, 비슷한 상황의
 * 모범 대답을 보여 주면 그 상황에서 자연스럽게 말한다. 어색한 장면이 나오면 그 장면의 모범 대답을 노트에 보탠다.
 *
 * <p>비슷함은 글자 두 개씩 묶은 조각이 얼마나 겹치는지(Dice 계수)로 잰다. 배포 서버(EC2)에는 임베딩 모델이 없어도 되고,
 * 짧은 한국어 잡담("밥 먹었어?" ↔ "밥은 먹었어?")에는 이것으로 충분하다. 계산은 노트 수백 개에도 1ms 안쪽.
 */
final class NpcExamples {

    /** 한 번에 보여 줄 모범 대답 수 (많으면 문맥이 길어져 느려진다) */
    static final int PICK = 4;
    /** 이보다 덜 비슷하면 안 보여 준다 (엉뚱한 예시는 오히려 말을 끌고 간다) */
    static final double MIN_SCORE = 0.2;

    private static final Map<String, List<NpcPersonas.Example>> NOTES = new HashMap<>();

    /** 모범 대답 하나와 그 말의 글자 조각 (미리 잘라 둠) */
    private record Note(NpcPersonas.Example example, Map<String, Integer> grams) {
    }

    private static final Map<String, List<Note>> INDEX = new HashMap<>();

    static {
        JsonMapper json = JsonMapper.builder().build();
        for (String code : List.of("rangi", "mongsil")) {
            try (InputStream in = NpcExamples.class.getResourceAsStream("/npc/examples/" + code + ".json")) {
                List<NpcPersonas.Example> list = in == null ? List.of()
                        : json.readValue(in, new TypeReference<List<NpcPersonas.Example>>() { });
                NOTES.put(code, List.copyOf(list));
                INDEX.put(code, list.stream().map(e -> new Note(e, grams(e.says()))).toList());
            } catch (IOException e) {
                throw new IllegalStateException("NPC 모범 대답 노트를 읽지 못함: " + code, e);
            }
        }
    }

    /** 이 NPC 노트 전체 (검사 · 테스트용) */
    static List<NpcPersonas.Example> all(String code) {
        return NOTES.getOrDefault(code, List.of());
    }

    /** message 와 가장 비슷한 모범 대답을 덜 비슷한 것부터 (모델은 마지막 예시를 가장 따라 하므로 가장 비슷한 것을 끝에) */
    static List<NpcPersonas.Example> similar(String code, String message) {
        Map<String, Integer> asked = grams(message);
        if (asked.isEmpty()) {
            return List.of();
        }
        record Scored(NpcPersonas.Example example, double score) {
        }
        List<Scored> top = INDEX.getOrDefault(code, List.of()).stream()
                .map(n -> new Scored(n.example(), dice(asked, n.grams())))
                .filter(s -> s.score() >= MIN_SCORE)
                .sorted(Comparator.comparingDouble(Scored::score).reversed())
                .limit(PICK)
                .toList();
        return top.reversed().stream().map(Scored::example).toList();
    }

    /** 공백 · 문장부호를 빼고 글자 두 개씩 (한 글자 말은 그 글자 하나) */
    static Map<String, Integer> grams(String text) {
        String t = text == null ? "" : text.replaceAll("[^\\p{IsHangul}\\p{IsAlphabetic}\\p{IsDigit}]", "");
        Map<String, Integer> m = new HashMap<>();
        if (t.length() == 1) {
            m.put(t, 1);
        }
        for (int i = 0; i + 2 <= t.length(); i++) {
            m.merge(t.substring(i, i + 2), 1, Integer::sum);
        }
        return m;
    }

    /** 2 × 겹친 조각 수 / 두 말의 조각 수 합 (0 ~ 1) */
    static double dice(Map<String, Integer> a, Map<String, Integer> b) {
        int total = a.values().stream().mapToInt(Integer::intValue).sum() + b.values().stream().mapToInt(Integer::intValue).sum();
        if (total == 0) {
            return 0;
        }
        int common = 0;
        for (var e : a.entrySet()) {
            common += Math.min(e.getValue(), b.getOrDefault(e.getKey(), 0));
        }
        return 2.0 * common / total;
    }

    private NpcExamples() {
    }
}
