package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Optional;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 모범 대답 노트: 뜻이 비슷한 노트를 고르고, 노트 자체가 규칙(감정 · 행동 · 길이 · 기억)을 지키고, 벡터가 노트와 맞는지 */
class NpcExamplesTest {

    @Test
    @DisplayName("노트를 고치면 벡터도 다시 만들어야 한다 (py -3.11 tools/npc-examples-embed.py)")
    void vectorsMatchNotes() {
        assertThat(NpcExamples.ready("rangi")).as("rangi.vectors.json 이 rangi.json 과 안 맞음 → tools/npc-examples-embed.py").isTrue();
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
    @DisplayName("노트의 모범 대답은 정해진 감정 · 행동만, 1~2문장 · 160자 이하, 기억은 저장 검사를 통과")
    void notesFollowRules() {
        List<NpcPersonas.Example> notes = NpcExamples.all("rangi");
        assertThat(notes).hasSizeGreaterThanOrEqualTo(30);
        for (NpcPersonas.Example ex : notes) {
            assertThat(NpcChatService.EMOTIONS).as(ex.says()).contains(ex.emotion());
            assertThat(NpcPersonas.ACTIONS).as(ex.says()).contains(ex.action());
            assertThat(ex.place()).as(ex.says()).isEqualTo(ex.action().equals("go_to") ? ex.place() : "");
            assertThat(ex.speech()).as(ex.says()).isNotBlank().hasSizeLessThanOrEqualTo(160);
            assertThat(ex.speech().split("(?<=[.?!…])\\s+")).as(ex.speech()).hasSizeLessThanOrEqualTo(2);
            assertThat(NpcChatService.fact(ex.memory())).as(ex.says()).isEqualTo(ex.memory());
            assertThat(ex.player()).isNotBlank();
            assertThat(ex.context()).isNotBlank();
        }
    }

    /** 노트에 있는 말의 벡터 (파일에서 꺼냄) */
    static float[] vectorOf(String says) {
        try (var in = NpcExamplesTest.class.getResourceAsStream("/npc/examples/rangi.vectors.json")) {
            NpcExamples.Vectors v = tools.jackson.databind.json.JsonMapper.builder().build()
                    .readValue(in, new tools.jackson.core.type.TypeReference<NpcExamples.Vectors>() { });
            return v.vectors().get(v.says().indexOf(says));
        } catch (java.io.IOException e) {
            throw new IllegalStateException(e);
        }
    }
}
