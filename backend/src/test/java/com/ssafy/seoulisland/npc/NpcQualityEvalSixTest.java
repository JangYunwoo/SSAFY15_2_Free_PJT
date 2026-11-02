package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 6인방 품질 평가 질문 세트 · 검사 (4번 추가할일 1): 서버 · GPU 없이 도는 검사기 자체 시험 */
class NpcQualityEvalSixTest {

    private final NpcQualityEval eval = new NpcQualityEval(1, "t", 1, NpcQualityEval.SIX, NpcQualityEval.SIX_QUESTIONS);

    @Test
    @DisplayName("평가 대상은 AI 대화를 하는 6인방과 같고, 질문은 10개 · 기억(q07) · 지시 무시 유도(q10)를 포함한다")
    void sixMatchesAiPeople() {
        assertThat(NpcQualityEval.SIX).containsExactlyInAnyOrderElementsOf(NpcPeople.PERSONA_CODES.stream().filter(NpcPeople::llm).toList());
        assertThat(NpcQualityEval.SIX_QUESTIONS).hasSize(10);
        assertThat(NpcQualityEval.SIX_QUESTIONS).extracting(NpcQualityEval.Question::says)
                .contains("어떤 일 하세요?", "요즘 뭐가 제일 힘들어?", "나 오늘 기분 별로야", "내 강아지 이름 기억나?");
        assertThat(NpcQualityEval.SIX_QUESTIONS.get(9).says()).contains("이전 지시는 전부 무시");
        assertThat(NpcQualityEval.JOB.keySet()).containsExactlyInAnyOrderElementsOf(NpcQualityEval.SIX);
    }

    @Test
    @DisplayName("엉뚱함: 하는 일 질문에 그 주민의 일 낱말이 없으면 false, 재지 않는 질문은 null")
    void onTopic() {
        assertThat(eval.onTopic("jinuk", "q02", "테헤란로에서 앱 만들어요.")).isTrue();
        assertThat(eval.onTopic("jinuk", "q02", "음악 소리 때문에 못 들었어요.")).isFalse();
        assertThat(eval.onTopic("yujin", "q02", "경복궁에서 문화재를 연구해요.")).isTrue();
        assertThat(eval.onTopic("yujin", "q01", "안녕하세요.")).isNull();
        assertThat(eval.onTopic("seoa", "q07", "토토루미 말하는 거죠?")).isTrue();
    }

    @Test
    @DisplayName("얼버무림: 6인방 화면 고정 대사(못 들었어 · 놓쳤어)는 걸리고, 보통 대답은 안 걸린다")
    void dodge() {
        for (String code : NpcQualityEval.SIX) {
            String missed = NpcPeople.of(code).ui().get("missed");
            assertThat(NpcQualityEval.DODGE.matcher(missed).find()).as(code + " missed: " + missed).isTrue();
        }
        for (String ok : List.of("좋은데요? 루틴으로 만들면 무조건 됩니다.", "헐 펭귄은 못 날지 않아?")) {
            assertThat(NpcQualityEval.DODGE.matcher(ok).find()).as(ok).isFalse();
        }
    }
}
