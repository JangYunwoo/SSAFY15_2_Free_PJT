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
 * 대화 모드 LLM 에게 보여 줄 모범 대답 (설계 D4). 노트({@link NpcNotes}, {@code resources/npc/notes/{code}/*.json})에서
 * 플레이어 말과 뜻이 비슷한 노트 몇 개를 골라 고정 예시 뒤에 붙인다. qwen3 8B 는 규칙보다 예시의 길이 · 말투를 따라 하므로, 비슷한 상황의
 * 모범 대답을 보여 주면 그 상황에서 자연스럽게 말한다. 어색한 장면이 나오면 그 장면의 노트를 보탠다.
 *
 * <p>뜻 비교는 {@value #EMBED_MODEL} 벡터의 코사인. 노트 벡터(노트의 첫 받는 말)는 {@code tools/npc-examples-embed.py} 로 미리 만들어
 * {@code notes/{code}.vectors.json} 에 두고, 플레이어 말 벡터만 그때그때 만든다 (로컬은 Ollama, 배포는 GPU PC 릴레이 · CPU 로 50ms 안팎).
 * 벡터가 아직 없는 노트(새로 쓴 노트)는 도구를 다시 돌릴 때까지 예시로 안 쓴다. 벡터를 못 만들면 고정 예시만으로 대답한다.
 * 벡터는 대화 모드에서만 쓴다 — 쉬는 모드는 키워드로 고른다 (벡터는 반대 뜻을 못 가림, 설계 6-3 측정).
 */
final class NpcExamples {

    /** 노트 벡터와 플레이어 말 벡터를 만드는 모델 (둘이 같아야 비교된다) */
    static final String EMBED_MODEL = "bge-m3";
    /** 한 번에 보여 줄 모범 대답 수 (많으면 문맥이 길어져 느려진다) */
    static final int PICK = 4;
    /** 이보다 덜 비슷하면 안 보여 준다 (엉뚱한 예시는 오히려 말을 끌고 간다. "ㅎ" ↔ 아무 노트가 0.6 안팎) */
    static final double MIN_SCORE = 0.72;
    /** 예시로 쓰는 노트 종류 (쉬는 모드 전용 fallback · 미룸은 빼고) */
    static final java.util.Set<String> KINDS = java.util.Set.of("reply", "meta", "example");

    /** 모범 대답 하나와 그 말(says)의 뜻 벡터 */
    private record Note(NpcPersonas.Example example, float[] vector) {
    }

    /** {code}.vectors.json: 어떤 모델로 · 어떤 말들을 · 어떤 벡터로 (says[i] 의 벡터가 vectors[i]) */
    record Vectors(String model, List<String> says, List<float[]> vectors) {
    }

    private static final Map<String, List<NpcPersonas.Example>> NOTES = new HashMap<>();
    private static final Map<String, List<Note>> INDEX = new HashMap<>();
    /** 벡터 파일에 있는데 노트에는 없는 말 (노트를 고치고 벡터를 다시 안 만듦) */
    private static final Map<String, List<String>> STALE = new HashMap<>();

    static {
        JsonMapper json = JsonMapper.builder().build();
        for (String code : NpcNotes.NPCS) {
            List<NpcPersonas.Example> list = NpcNotes.all(code).stream().filter(n -> KINDS.contains(n.kind()) && !n.says().isEmpty())
                    .map(NpcExamples::example).toList();
            Vectors v = read(json, "/npc/notes/" + code + ".vectors.json", new TypeReference<>() { }, null);
            NOTES.put(code, list);
            Map<String, float[]> byText = new HashMap<>();
            if (v != null && EMBED_MODEL.equals(v.model())) {
                for (int i = 0; i < Math.min(v.says().size(), v.vectors().size()); i++) {
                    byText.put(v.says().get(i), v.vectors().get(i));
                }
            }
            INDEX.put(code, list.stream().filter(e -> byText.containsKey(e.says())).map(e -> new Note(e, byText.get(e.says()))).toList());
            java.util.Set<String> says = new java.util.HashSet<>(list.stream().map(NpcPersonas.Example::says).toList());
            STALE.put(code, byText.keySet().stream().filter(s -> !says.contains(s)).sorted().toList());
        }
    }

    /** 노트 → LLM 예시 한 쌍 (상황이 없는 새 노트는 처음 만난 사람이 한 말로) */
    static NpcPersonas.Example example(NpcNotes.Note n) {
        NpcNotes.Reply r = n.replies().getFirst();
        NpcNotes.Ex ex = n.ex();
        return new NpcPersonas.Example(ex == null || ex.player() == null ? "지수" : ex.player(),
                ex == null || ex.context() == null ? "처음 만남" : ex.context(), n.says().getFirst(), r.emotion(), r.text(),
                ex == null || ex.memory() == null ? "" : ex.memory());
    }

    private static <T> T read(JsonMapper json, String path, TypeReference<T> type, T missing) {
        try (InputStream in = NpcExamples.class.getResourceAsStream(path)) {
            return in == null ? missing : json.readValue(in, type);
        } catch (IOException e) {
            throw new IllegalStateException("NPC 노트 벡터를 읽지 못함: " + path, e);
        }
    }

    /** 이 NPC 노트 전체 (검사 · 테스트용) */
    static List<NpcPersonas.Example> all(String code) {
        return NOTES.getOrDefault(code, List.of());
    }

    /** 노트 벡터가 하나라도 있나 (없으면 플레이어 말 벡터도 안 만든다) */
    static boolean ready(String code) {
        return !INDEX.getOrDefault(code, List.of()).isEmpty();
    }

    /** 벡터가 있는 노트 수 */
    static int vectorized(String code) {
        return INDEX.getOrDefault(code, List.of()).size();
    }

    /** 벡터 파일에 있는데 노트에는 없는 말 */
    static List<String> stale(String code) {
        return STALE.getOrDefault(code, List.of());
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
