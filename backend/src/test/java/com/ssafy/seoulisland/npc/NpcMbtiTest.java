package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** MBTI 규칙표 (설계 ai-npc-world 5장): 16가지 · 주민 MBTI 와 성격 숫자가 맞는지 · 말씨별 바쁨 말 · 프롬프트 줄 */
class NpcMbtiTest {

    @Test
    @DisplayName("16가지가 모두 있고 칸이 다 차 있다 · 모르는 값은 null")
    void table() {
        for (String t : NpcMbti.TYPES) {
            NpcMbti.Type type = NpcMbti.of(t);
            assertThat(type).as(t).isNotNull();
            assertThat(type.busy()).as(t).isNotEmpty();
            assertThat(type.busyPolite()).as(t).isNotEmpty();
            assertThat(type.social().greet()).as(t).isBetween(0.0, 1.0);
        }
        assertThat(NpcMbti.of("enfp")).isSameAs(NpcMbti.of("ENFP"));
        assertThat(NpcMbti.of("XXXX")).isNull();
        assertThat(NpcMbti.of(null)).isNull();
    }

    @Test
    @DisplayName("모든 주민: MBTI 가 16가지 중 하나이고 성격 숫자(axes) 부호가 네 글자와 맞다 (양수 = E · N · F · P)")
    void everyResidentIsTrueToType() {
        for (String code : NpcNotes.NPCS) {
            NpcPeople.Person p = NpcPeople.of(code);
            assertThat(NpcMbti.of(p.mbti())).as(code + " mbti").isNotNull();
            assertThat(NpcMbti.matches(p.mbti(), p.axes().ei(), p.axes().sn(), p.axes().tf(), p.axes().jp()))
                    .as(code + " " + p.mbti() + " axes " + p.axes()).isTrue();
        }
        assertThat(NpcMbti.matches("INTJ", -0.7, 0.7, -0.8, -0.8)).isTrue();
        assertThat(NpcMbti.matches("ENTJ", -0.7, 0.7, -0.8, -0.8)).as("E 인데 ei 음수").isFalse();
    }

    @Test
    @DisplayName("바쁨 말: 존댓말 주민은 busyPolite · 반말 주민은 busy · 프롬프트에 성격 유형 줄")
    void busyAndPrompt() {
        assertThat(NpcMbti.busyLines("ENFP", "존댓말(해요체)")).isEqualTo(NpcMbti.of("ENFP").busyPolite());
        assertThat(NpcMbti.busyLines("ENFP", "반말")).isEqualTo(NpcMbti.of("ENFP").busy());
        assertThat(NpcMbti.busyLines(null, "반말")).isEmpty();
        assertThat(NpcMbti.promptLines("ENFP")).startsWith("- 너는 이런 사람이야").contains(NpcMbti.of("ENFP").talk().getFirst())
                .doesNotContain("ENFP").doesNotContain(NpcMbti.of("ENFP").label()); // 유형 이름 · 별명은 프롬프트에 안 넣는다 (설계 4-1)
        assertThat(NpcMbti.promptLines(null)).isEmpty();
    }
}
