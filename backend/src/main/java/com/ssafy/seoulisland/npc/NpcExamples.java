package com.ssafy.seoulisland.npc;

import java.io.IOException;
import java.io.InputStream;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * NPC 마다 쌓아 두는 모범 대답 노트 ({@code resources/npc/examples/{code}.json}). 플레이어가 말을 걸면 그 말과 뜻이 비슷한
 * 모범 대답 몇 개를 골라 고정 예시 뒤에 붙인다. qwen3 8B 는 규칙보다 예시의 길이 · 말투를 따라 하므로, 비슷한 상황의
 * 모범 대답을 보여 주면 그 상황에서 자연스럽게 말한다. 어색한 장면이 나오면 그 장면의 모범 대답을 노트에 보탠다.
 *
 * <p>뜻 비교는 {@value #EMBED_MODEL} 벡터의 코사인. 노트 벡터는 {@code tools/npc-examples-embed.py} 로 미리 만들어
 * {@code {code}.vectors.json} 에 두고, 플레이어 말 벡터만 그때그때 만든다 (로컬은 Ollama, 배포는 GPU PC 릴레이 · CPU 로 50ms 안팎).
 * 처음엔 글자 조각 겹침으로 골랐지만 "넌 뭐 좋아해?"에 "나 너 좋아해"(고백)가 뽑혀서 바꿨다.
 * 벡터를 못 만들면(릴레이가 예전 판 등) 모범 대답 없이 고정 예시만으로 대답한다.
 */
final class NpcExamples {

    /** 노트 벡터와 플레이어 말 벡터를 만드는 모델 (둘이 같아야 비교된다) */
    static final String EMBED_MODEL = "bge-m3";
    /** 한 번에 보여 줄 모범 대답 수 (많으면 문맥이 길어져 느려진다) */
    static final int PICK = 4;
    /** 이보다 덜 비슷하면 안 보여 준다 (엉뚱한 예시는 오히려 말을 끌고 간다. "ㅎ" ↔ 아무 노트가 0.6 안팎) */
    static final double MIN_SCORE = 0.72;

    /** 모범 대답 하나와 그 말(says)의 뜻 벡터 */
    private record Note(NpcPersonas.Example example, float[] vector) {
    }

    /** {code}.vectors.json: 어떤 모델로 · 어떤 말들을 · 어떤 벡터로 (says 순서는 노트와 같다) */
    record Vectors(String model, List<String> says, List<float[]> vectors) {
    }

    private static final Map<String, List<NpcPersonas.Example>> NOTES = new HashMap<>();
    private static final Map<String, List<Note>> INDEX = new HashMap<>();

    static {
        JsonMapper json = JsonMapper.builder().build();
        for (String code : List.of("rangi", "mongsil")) {
            List<NpcPersonas.Example> list = read(json, "/npc/examples/" + code + ".json", new TypeReference<>() { }, List.of());
            Vectors v = read(json, "/npc/examples/" + code + ".vectors.json", new TypeReference<>() { }, null);
            NOTES.put(code, List.copyOf(list));
            // 노트를 고치고 벡터를 다시 안 만들었으면 쓰지 않는다 (NpcExamplesTest 가 먼저 잡는다)
            boolean fresh = v != null && EMBED_MODEL.equals(v.model())
                    && v.says().equals(list.stream().map(NpcPersonas.Example::says).toList());
            INDEX.put(code, !fresh ? List.of()
                    : java.util.stream.IntStream.range(0, list.size()).mapToObj(i -> new Note(list.get(i), v.vectors().get(i))).toList());
        }
    }

    private static <T> T read(JsonMapper json, String path, TypeReference<T> type, T missing) {
        try (InputStream in = NpcExamples.class.getResourceAsStream(path)) {
            return in == null ? missing : json.readValue(in, type);
        } catch (IOException e) {
            throw new IllegalStateException("NPC 모범 대답 노트를 읽지 못함: " + path, e);
        }
    }

    /** 이 NPC 노트 전체 (검사 · 테스트용) */
    static List<NpcPersonas.Example> all(String code) {
        return NOTES.getOrDefault(code, List.of());
    }

    /** 노트 벡터가 노트와 맞게 들어 있나 */
    static boolean ready(String code) {
        return !INDEX.getOrDefault(code, List.of()).isEmpty();
    }

    /** 말 벡터와 가장 비슷한 모범 대답을 덜 비슷한 것부터 (모델은 마지막 예시를 가장 따라 하므로 가장 비슷한 것을 끝에) */
    static List<NpcPersonas.Example> similar(String code, Optional<float[]> asked) {
        if (asked.isEmpty()) {
            return List.of();
        }
        record Scored(NpcPersonas.Example example, double score) {
        }
        return INDEX.getOrDefault(code, List.of()).stream()
                .map(n -> new Scored(n.example(), cosine(asked.get(), n.vector())))
                .filter(s -> s.score() >= MIN_SCORE)
                .sorted(Comparator.comparingDouble(Scored::score).reversed())
                .limit(PICK)
                .toList().reversed().stream().map(Scored::example).toList();
    }

    static double cosine(float[] a, float[] b) {
        if (a.length != b.length || a.length == 0) {
            return 0;
        }
        double dot = 0, na = 0, nb = 0;
        for (int i = 0; i < a.length; i++) {
            dot += a[i] * b[i];
            na += a[i] * a[i];
            nb += b[i] * b[i];
        }
        return na == 0 || nb == 0 ? 0 : dot / Math.sqrt(na * nb);
    }

    private NpcExamples() {
    }
}
