package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 모범 대답 노트: 비슷한 말을 고르고, 노트 자체가 규칙(감정 · 행동 · 길이 · 기억)을 지키는지 */
class NpcExamplesTest {

    static List<String> says(List<NpcPersonas.Example> list) {
        return list.stream().map(NpcPersonas.Example::says).toList();
    }

    @Test
    @DisplayName("비슷한 말의 모범 대답을 고르고, 가장 비슷한 것을 맨 끝에 둔다")
    void picksSimilar() {
        assertThat(says(NpcExamples.similar("rangi", "밥 먹었어?"))).last().isEqualTo("점심은 먹었어?");
        assertThat(says(NpcExamples.similar("rangi", "너 몇 살이야?"))).last().isEqualTo("너 나이가 몇이야?");
        assertThat(says(NpcExamples.similar("rangi", "꿈이 뭐야"))).last().isEqualTo("꿈이 뭐야?");
        assertThat(NpcExamples.similar("rangi", "밥 먹었어?")).hasSizeLessThanOrEqualTo(NpcExamples.PICK);
    }

    @Test
    @DisplayName("비슷한 게 없으면 아무것도 안 붙인다 (엉뚱한 예시가 말을 끌고 가지 않게)")
    void nothingWhenUnrelated() {
        assertThat(NpcExamples.similar("rangi", "ㅎ")).isEmpty();
        assertThat(NpcExamples.similar("rangi", "")).isEmpty();
        assertThat(NpcExamples.similar("nobody", "밥 먹었어?")).isEmpty();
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
}
