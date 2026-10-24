package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Optional;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 대화 모드 예시: 뜻이 비슷한 노트를 고르고, 노트 자체가 규칙(감정 · 길이 · 기억)을 지키고, 벡터가 노트와 맞는지 */
class NpcExamplesTest {

    @Test
    @DisplayName("노트를 고치면 벡터도 다시 만들어야 한다 (py -3.11 tools/npc-examples-embed.py): 옛 말 벡터 0 · 모범 대답에서 옮긴 노트는 벡터가 있음")
    void vectorsMatchNotes() {
        assertThat(NpcExamples.ready("rangi")).isTrue();
        for (String code : NpcNotes.NPCS) {
            assertThat(NpcExamples.stale(code)).as(code + ".vectors.json 에 노트에 없는 말 → tools/npc-examples-embed.py").isEmpty();
            long curated = NpcNotes.all(code).stream().filter(n -> n.ex() != null).count();
            assertThat(NpcExamples.vectorized(code)).as(code + " 모범 대답에서 옮긴 노트(ex 있음)는 벡터가 있어야 함").isGreaterThanOrEqualTo((int) curated);
            System.out.printf("%s 예시 벡터 %d/%d (나머지는 도구를 다시 돌리면 예시로 쓰임)%n", code, NpcExamples.vectorized(code), NpcExamples.all(code).size());
        }
    }

    @Test
    @DisplayName("같은 뜻의 노트를 맨 끝에 두고, 비슷한 게 없거나 벡터가 없으면 아무것도 안 붙인다")
    void picksSimilar() {
        float[] own = vectorOf("너 나이가 몇이야?");
        List<NpcPersonas.Example> picked = NpcExamples.similar("rangi", Optional.of(own));
        assertThat(picked).isNotEmpty().hasSizeLessThanOrEqualTo(NpcExamples.PICK);
        assertThat(picked.getLast().says()).isEqualTo("너 나이가 몇이야?");

        float[] nothing = new float[own.length];
        nothing[0] = 1; // 어떤 노트와도 거의 안 닮은 방향
        assertThat(NpcExamples.similar("rangi", Optional.of(nothing))).isEmpty();
        assertThat(NpcExamples.similar("rangi", Optional.empty())).isEmpty();
        assertThat(NpcExamples.similar("nobody", Optional.of(own))).isEmpty();
        assertThat(NpcExamples.similar("rangi", Optional.of(new float[] {1, 2}))).isEmpty(); // 다른 모델 벡터
    }

    @Test
    @DisplayName("예시로 쓰는 노트는 정해진 감정만 (행동 칸 없음, D5), 1~2문장 · 160자 이하, 기억은 저장 검사를 통과")
    void notesFollowRules() {
        List<NpcPersonas.Example> notes = NpcExamples.all("rangi");
        assertThat(notes).hasSizeGreaterThanOrEqualTo(30);
        for (NpcPersonas.Example ex : notes) {
            assertThat(NpcChatService.EMOTIONS).as(ex.says()).contains(ex.emotion());
            assertThat(ex.speech()).as(ex.says()).isNotBlank().hasSizeLessThanOrEqualTo(160);
            assertThat(ex.speech().split("(?<=[.?!…])\\s+")).as(ex.speech()).hasSizeLessThanOrEqualTo(2);
            assertThat(NpcChatService.fact(ex.memory())).as(ex.says()).isEqualTo(ex.memory());
            assertThat(ex.player()).isNotBlank();
            assertThat(ex.context()).isNotBlank();
        }
    }

    /** 노트에 있는 말의 벡터 (파일에서 꺼냄) */
    static float[] vectorOf(String says) {
        try (var in = NpcExamplesTest.class.getResourceAsStream("/npc/notes/rangi.vectors.json")) {
            NpcExamples.Vectors v = tools.jackson.databind.json.JsonMapper.builder().build()
                    .readValue(in, new tools.jackson.core.type.TypeReference<NpcExamples.Vectors>() { });
            return v.vectors().get(v.says().indexOf(says));
        } catch (java.io.IOException e) {
            throw new IllegalStateException(e);
        }
    }
}
