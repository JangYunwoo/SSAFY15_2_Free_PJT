package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Arrays;
import java.util.List;
import java.util.Set;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.agent.AgentUserChatLearning.Style;

/** 2026-11-07: 사람 채팅은 원문이 아니라 말투 집계(비율 · 구간)로만 배운다 */
class AgentUserChatLearningTest {

    @Test
    @DisplayName("말투 집계: 존댓말 · 반말 비율, 길이 구간, ㅋㅋ · 이모티콘, 질문 · 감탄, 짧은 말, 시간당 대화 수")
    void 집계() {
        Style s = AgentUserChatLearning.profile(List.of("안녕하세요", "뭐해?", "개웃기네 ㅋㅋㅋ", "오늘 사람 많네!", "ㄱㄱ", "좋아요 ^^"), 3);
        assertThat(s.samples()).isEqualTo(6);
        assertThat(s.polite()).isEqualTo(0.33);
        assertThat(s.casual()).isEqualTo(0.67);
        assertThat(s.laugh()).isEqualTo(0.17);
        assertThat(s.emoticon()).isEqualTo(0.17);
        assertThat(s.question()).isEqualTo(0.17);
        assertThat(s.exclaim()).isEqualTo(0.17);
        assertThat(s.shortRatio()).isGreaterThan(0.5);
        assertThat(s.lengthBucket()).isEqualTo("short");
        assertThat(s.chatsPerHour()).isEqualTo(2.0);
    }

    @Test
    @DisplayName("집계에는 문장 · 닉네임이 남지 않는다 (숫자와 구간만)")
    void 원문_없음() {
        Style s = AgentUserChatLearning.profile(List.of("오늘 낚시터 진짜 물고기 잘 잡히는 날인듯", "그러게 오늘 잘 잡히네"), 1);
        assertThat(Arrays.stream(Style.class.getRecordComponents()).map(c -> c.getType()))
                .allMatch(t -> t == int.class || t == double.class || t == String.class);
        assertThat(s.lengthBucket()).isIn("short", "medium", "long");
        assertThat(s.toString()).doesNotContain("낚시터", "잡히네");
    }

    @Test
    @DisplayName("숫자 · 링크 · 가림(*) · 닉네임 · 개인정보가 든 말은 집계에도 쓰지 않는다")
    void 안전() {
        Set<String> names = Set.of("철수");
        assertThat(AgentUserChatLearning.usable("내 번호 알려줄게", names)).isFalse();
        assertThat(AgentUserChatLearning.usable("디코 discord.gg 와", names)).isFalse();
        assertThat(AgentUserChatLearning.usable("이 ** 뭐임", names)).isFalse();
        assertThat(AgentUserChatLearning.usable("철수야 낚시가자", names)).isFalse();
        assertThat(AgentUserChatLearning.usable("1000냥 벌었다", names)).isFalse();
        assertThat(AgentUserChatLearning.usable("메일은 abc@test.com", names)).isFalse();
        assertThat(AgentUserChatLearning.usable("오늘 사람 많네", names)).isTrue();
    }

    @Test
    @DisplayName("존댓말 판정과 말투 갈래")
    void 말투() {
        assertThat(AgentUserChatLearning.polite("다들 뭐하세요")).isTrue();
        assertThat(AgentUserChatLearning.polite("저도 낚시 중이에요 ㅎㅎ")).isTrue();
        assertThat(AgentUserChatLearning.polite("네 ㅎㅎ")).isTrue();
        assertThat(AgentUserChatLearning.polite("낚시 중이야 ㅋㅋ")).isFalse();
        assertThat(AgentUserChatLearning.styleOf("다들 뭐하세요")).isEqualTo("polite");
        assertThat(AgentUserChatLearning.styleOf("개웃기네 ㅋㅋㅋ")).isEqualTo("playful");
        assertThat(AgentUserChatLearning.styleOf("ㄱㄱ")).isEqualTo("terse");
        assertThat(AgentUserChatLearning.styleOf("오늘 사람 많네")).isEqualTo("casual");
    }

    @Test
    @DisplayName("반복 판정: 같은 문장 · 정규화 후 같은 문장 · 아주 비슷한 문장")
    void 반복() {
        assertThat(AgentChatTurns.repeats("낚시 중 ㅋㅋ", List.of("낚시 중ㅋㅋㅋ!"))).isTrue();
        assertThat(AgentChatTurns.repeats("오늘 물고기 잘 잡히네", List.of("오늘 물고기 잘 잡히네요"))).isTrue();
        assertThat(AgentChatTurns.repeats("노량진 가는 중", List.of("낚시 중 ㅋㅋ", "집 가는 길"))).isFalse();
    }
}
