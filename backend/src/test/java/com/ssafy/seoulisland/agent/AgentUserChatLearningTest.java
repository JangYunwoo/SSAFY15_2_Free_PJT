package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.agent.AgentUserChatLearning.Learned;
import com.ssafy.seoulisland.agent.AgentUserChatLearning.Line;

class AgentUserChatLearningTest {

    static final Instant T0 = Instant.parse("2026-11-07T00:00:00Z");
    final UUID a = UUID.randomUUID(), b = UUID.randomUUID(), c = UUID.randomUUID();

    static Line line(UUID who, String text, int sec) {
        return new Line(who, "world", text, T0.plusSeconds(sec));
    }

    @Test
    @DisplayName("다른 사람 말 뒤 30초 안의 답은 그 의도의 답 후보, 질문 아닌 말은 잡담 후보가 된다")
    void 답과_잡담() {
        List<Learned> out = AgentUserChatLearning.extract(List.of(
                line(a, "안녕하세요", 0),
                line(b, "하이 ㅋㅋ", 5),
                line(c, "오늘 사람 많네", 300)), Set.of());
        assertThat(out).contains(new Learned("GREETING", "playful", "하이 ㅋㅋ"));
        assertThat(out).contains(new Learned("SMALL_TALK", "casual", "오늘 사람 많네"));
        assertThat(out).noneMatch(l -> l.intent().equals("GREETING") && l.text().equals("오늘 사람 많네")); // 30초 넘음
    }

    @Test
    @DisplayName("숫자 · 링크 · 가림(*) · 닉네임 · 개인정보가 든 말은 배우지 않는다")
    void 안전() {
        List<Learned> out = AgentUserChatLearning.extract(List.of(
                line(a, "내 번호 알려줄게", 0),
                line(b, "디코 discord.gg 와", 10),
                line(c, "이 ** 뭐임", 20),
                line(a, "철수야 낚시가자", 30),
                line(b, "1000냥 벌었다", 40)), Set.of("철수"));
        assertThat(out).isEmpty();
    }

    @Test
    @DisplayName("13자 이상 긴 말은 서로 다른 사람 2명 이상이 해야 배운다 (한 사람 문장을 베끼지 않음)")
    void 베끼기_방지() {
        String longLine = "오늘 낚시터 진짜 물고기 잘 잡히는 날인듯";
        List<Line> one = new ArrayList<>(List.of(line(a, longLine, 0)));
        assertThat(AgentUserChatLearning.extract(one, Set.of())).isEmpty();
        one.add(line(b, longLine, 600));
        assertThat(AgentUserChatLearning.extract(one, Set.of())).extracting(Learned::text).contains(longLine);
    }

    @Test
    @DisplayName("말투 갈래: 존댓말 · 장난 · 짧은 말 · 반말")
    void 말투() {
        assertThat(AgentUserChatLearning.styleOf("다들 뭐하세요")).isEqualTo("polite");
        assertThat(AgentUserChatLearning.styleOf("개웃기네 ㅋㅋㅋ")).isEqualTo("playful");
        assertThat(AgentUserChatLearning.styleOf("ㄱㄱ")).isEqualTo("terse");
        assertThat(AgentUserChatLearning.styleOf("오늘 사람 많네")).isEqualTo("casual");
    }
}
