package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 대화 후보 규칙 (DB 없이): 의도 분류 · 반복 금지 · 자동 검증 점수 · 극성 · 코사인 */
class AgentUtterancesTest {

    @Test
    @DisplayName("의도 분류: 이름만 부름 · 인사 · 뭐 해 · 어디 · 왜 · 같이 하자 · 수락/거절 · 활동 · 목표 · 최근 일 · 짧은 확인 · 모름")
    void 분류() {
        assertThat(AgentUtterances.classify("돼산", "돼산")).isEqualTo("CALL_NAME");
        assertThat(AgentUtterances.classify("돼산아!", "돼산")).isEqualTo("CALL_NAME");
        assertThat(AgentUtterances.classify("안녕하세요", "돼산")).isEqualTo("GREETING");
        assertThat(AgentUtterances.classify("돼산 뭐해?", "돼산")).isEqualTo("WHAT_DOING");
        assertThat(AgentUtterances.classify("지금 어디야", "돼산")).isEqualTo("WHERE_ARE_YOU");
        assertThat(AgentUtterances.classify("왜?", "돼산")).isEqualTo("WHY");
        assertThat(AgentUtterances.classify("낚시 같이 할래?", "돼산")).as("질문 · 약속이 먼저").isEqualTo("INVITE");
        assertThat(AgentUtterances.classify("ㄱㄱ", "돼산")).isEqualTo("INVITE_ACCEPT");
        assertThat(AgentUtterances.classify("패스", "돼산")).isEqualTo("INVITE_DECLINE");
        assertThat(AgentUtterances.classify("오늘 낚시 잘 되네", "돼산")).isEqualTo("ACTIVITY_COMMENT");
        assertThat(AgentUtterances.classify("집은 언제 사?", "돼산")).isEqualTo("GOAL_PROGRESS");
        assertThat(AgentUtterances.classify("아까 졌어", "돼산")).isEqualTo("RECENT_EVENT");
        assertThat(AgentUtterances.classify("ㅋㅋㅋ", "돼산")).isEqualTo("ACKNOWLEDGE");
        assertThat(AgentUtterances.classify("양자역학의 해석", "돼산")).isEqualTo("UNKNOWN");
        assertThat(AgentUtterances.INTENTS).hasSize(15);
    }

    private static AgentUtterances.Candidate c(String group, String text) {
        return new AgentUtterances.Candidate(UUID.randomUUID(), "GREETING", group, "casual", List.of(), List.of(), "stranger", List.of(), text, 85, null);
    }

    private static AgentUtterances.Used used(String group, String text, UUID template, UUID counterpart) {
        return new AgentUtterances.Used(text, group, AgentUtterances.opener(text), counterpart, Instant.now(), template);
    }

    @Test
    @DisplayName("반복 금지: 같은 문장 · 최근 12개 같은 의미군 · 같은 상대 같은 의미군 · 같은 시작 표현 · 범용 확인 하루 상한")
    void 반복금지() {
        AgentUtterances.Candidate hi = c("GREET_HELLO", "안녕~");
        assertThat(AgentUtterances.blocked(hi, List.of(), null, Instant.now())).isNull();
        assertThat(AgentUtterances.blocked(hi, List.of(used("X", "안녕~", hi.id(), null)), null, Instant.now())).isEqualTo("같은 문장");
        assertThat(AgentUtterances.blocked(hi, List.of(used("GREET_HELLO", "하이", UUID.randomUUID(), null)), null, Instant.now())).isEqualTo("같은 의미군");
        UUID friend = UUID.randomUUID();
        List<AgentUtterances.Used> old = new java.util.ArrayList<>();
        for (int i = 0; i < 12; i++) old.add(used("OTHER" + i, "다른말" + i, UUID.randomUUID(), null));
        old.add(used("GREET_HELLO", "하이", UUID.randomUUID(), friend));
        assertThat(AgentUtterances.blocked(hi, old, friend, Instant.now())).isEqualTo("같은 상대 같은 의미군");
        assertThat(AgentUtterances.blocked(hi, old, UUID.randomUUID(), Instant.now())).isNull();
        AgentUtterances.Candidate oh = c("NEW", "오 그렇구나");
        assertThat(AgentUtterances.blocked(oh, List.of(used("A", "오 진짜", UUID.randomUUID(), null), used("B", "오 대박", UUID.randomUUID(), null)), null,
                Instant.now())).isEqualTo("같은 시작 표현");
        AgentUtterances.Candidate ack = c("ACK_SHORT", "ㅇㅇ");
        List<AgentUtterances.Used> acks = new java.util.ArrayList<>();
        for (int i = 0; i < 12; i++) acks.add(used("FILL" + i, "x" + i, UUID.randomUUID(), null));
        for (int i = 0; i < 6; i++) acks.add(used("ACK_SHORT", "응" + i, UUID.randomUUID(), null));
        assertThat(AgentUtterances.blocked(ack, acks, null, Instant.now())).isEqualTo("범용 확인 하루 상한");
    }

    @Test
    @DisplayName("자동 검증 점수: 개인정보 · 운영 말 · 욕설은 차단, 말투 충돌 · 긴 문장 · 상담원 말투 · 기존과 비슷함은 감점")
    void 검증점수() {
        assertThat(AgentUtterances.qualityScore("오 안녕 ㅋㅋ", "casual", List.of())).isEqualTo(100);
        assertThat(AgentUtterances.qualityScore("010-1234-5678 로 연락해", "casual", List.of())).isEqualTo(-1);
        assertThat(AgentUtterances.qualityScore("운영자에게 말할게", "casual", List.of())).isEqualTo(-1);
        assertThat(AgentUtterances.qualityScore("안녕하세요", "casual", List.of())).isEqualTo(70);
        assertThat(AgentUtterances.qualityScore("안녕", "polite", List.of())).isEqualTo(70);
        assertThat(AgentUtterances.qualityScore("궁금한 점 있으면 말해", "casual", List.of())).isLessThan(90);
        assertThat(AgentUtterances.qualityScore("오 안녕 ㅋㅋ", "casual", List.of("오 안녕 ㅋㅋㅋ"))).isLessThan(80);
    }

    @Test
    @DisplayName("극성이 반대면 같은 뜻이 아니다 · 코사인 · 자리표시 채우기")
    void 극성과_벡터() {
        assertThat(AgentUtterances.oppositePolarity("나도 갈게", "난 안 갈래")).isTrue();
        assertThat(AgentUtterances.oppositePolarity("좋아", "좋아 좋아")).isFalse();
        assertThat(AgentUtterances.cosine(new float[] { 1, 0 }, new float[] { 1, 0 })).isEqualTo(1.0);
        assertThat(AgentUtterances.cosine(new float[] { 1, 0 }, new float[] { 0, 1 })).isZero();
        assertThat(AgentUtterances.cosine(null, new float[] { 1 })).isZero();
        assertThat(AgentUtterances.render("{activity} 하는 중", new AgentUtterances.SelectRequest(null, "x", null, "fishing", null, null, null, null, null, null)))
                .isEqualTo("낚시 하는 중");
    }
}
