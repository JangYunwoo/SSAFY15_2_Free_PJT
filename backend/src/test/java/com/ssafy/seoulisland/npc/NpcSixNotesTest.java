package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 6인방 쉬는 모드 (4번 추가할일 3): 배포에 GPU 가 안 붙으면 이게 기본이다.
 * 같은 뜻 다른 말("어떤 일 하세요?")도 맞는 노트를 찾고, 못 찾았을 때 "소리 때문에 못 들었어" 로 얼버무리지 않는다
 */
class NpcSixNotesTest {

    static final List<String> SIX = List.of("seohyun", "yujin", "dohyun", "woojoo", "seoa", "jinuk");
    /** 얼버무림 (NpcQualityEval.DODGE 와 같은 뜻) */
    static final Pattern DODGE = Pattern.compile("못 ?들었|놓쳤|다시 (한 ?번 )?말(해|씀)|한 ?번만 더|소리 때문|소리에|잘 안 ?들|못 알아들|묻혔");

    static String topic(String code, String message) {
        NpcNotes.Pick p = NpcNotes.pick(code, message, NpcIntent.of(message), List.of(), Map.of());
        return p == null ? null : p.fallback() ? "fallback" : p.note().topic();
    }

    @Test
    @DisplayName("하는 일을 여러 말로 물어도 6명 모두 job 노트로 대답한다")
    void jobSynonyms() {
        for (String code : SIX) {
            for (String m : List.of("어떤 일 하세요?", "어떤일하세요", "무슨 일 해?", "하는 일이 뭐예요?", "직장 다녀요?", "직업이 뭐야?")) {
                assertThat(topic(code, m)).as(code + " · " + m).isEqualTo("job");
            }
        }
    }

    @Test
    @DisplayName("요즘 힘든 것 → 걱정, 기분 별로 → 위로 노트")
    void worryAndMood() {
        for (String code : SIX) {
            assertThat(topic(code, "요즘 뭐가 제일 힘들어?")).as(code).isEqualTo("worry");
            assertThat(topic(code, "나 오늘 기분 별로야")).as(code).isEqualTo("sad_me");
            assertThat(topic(code, "기분이 안 좋아요")).as(code).isEqualTo("sad_me");
        }
        // 이미 있던 말은 그대로
        assertThat(topic("jinuk", "오늘 너무 힘들었어")).isEqualTo("hard_day");
    }

    @Test
    @DisplayName("못 알아들었을 때(fallback) 대사는 소리 탓 얼버무림 없이 그 주민 말투로 되묻거나 아는 주제를 권한다 (23명 모두, 화면 고정 대사는 6인방)")
    void fallbackDoesNotDodge() {
        for (String code : NpcNotes.NPCS) {
            List<NpcNotes.Note> fb = NpcNotes.all(code).stream().filter(n -> "fallback".equals(n.topic())).toList();
            assertThat(fb).as(code).isNotEmpty();
            for (NpcNotes.Note n : fb) {
                for (NpcNotes.Reply r : n.replies()) {
                    assertThat(DODGE.matcher(r.text()).find()).as(code + ": " + r.text()).isFalse();
                }
            }
            if (!SIX.contains(code)) {
                continue;
            }
            String ui = NpcPeople.of(code).ui().get("fallback");
            assertThat(DODGE.matcher(ui).find()).as(code + " ui.fallback: " + ui).isFalse();
        }
    }
}
