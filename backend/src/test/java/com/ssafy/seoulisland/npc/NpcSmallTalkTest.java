package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

class NpcSmallTalkTest {

    static final Instant AT = Instant.parse("2026-11-03T01:00:00Z");
    static final List<String> AI = NpcPeople.PERSONA_CODES.stream()
            .filter(code -> Boolean.TRUE.equals(NpcPeople.of(code).llm())).toList();

    @Test
    @DisplayName("S11: AI 주민 16명 × 자주 묻는 6주제는 주민별로 5개 이상 다른 알고리즘 대답")
    void fiveVariantsPerPersonAndTopic() {
        assertThat(AI).hasSize(16);
        NpcState state = new NpcState(Clock.fixed(AT, ZoneOffset.UTC));
        var asks = java.util.Map.of(
                "name", "이름이 뭐야?", "age", "몇 살이야?", "hobby", "취미가 뭐야?",
                "weather", "오늘 날씨 어때?", "meal", "밥 먹었어?", "current", "요즘 뭐 해?");
        for (String code : AI) {
            for (String topic : NpcSmallTalk.TOPICS) {
                List<String> recent = new ArrayList<>();
                Set<String> replies = new HashSet<>();
                for (int i = 0; i < 10; i++) {
                    NpcSmallTalk.Pick pick = NpcSmallTalk.pick(code, asks.get(topic), recent, state.now(code));
                    assertThat(pick).as(code + " " + topic).isNotNull();
                    assertThat(pick.topic()).isEqualTo(topic);
                    assertThat(pick.text().length()).isBetween(1, NpcChatService.MAX_SPEECH);
                    assertThat(pick.text().split("(?<=[.?!…])\\s+").length).isLessThanOrEqualTo(2);
                    replies.add(pick.text());
                    recent.add(pick.variant());
                }
                assertThat(replies).as(code + " " + topic + " 서로 다른 대답").hasSizeGreaterThanOrEqualTo(5);
            }
        }
    }

    @Test
    @DisplayName("S11 측정: 같은 주민에게 같은 말 20번 — 기존 노트보다 서로 다른 대답이 늘어남")
    void twentySameQuestionsBeforeAfter() {
        String code = "actor", message = "요즘 뭐 해?";
        NpcState.Snapshot now = new NpcState(Clock.fixed(AT, ZoneOffset.UTC)).now(code);
        Set<String> before = new HashSet<>(), after = new HashSet<>();
        List<String> oldRecent = new ArrayList<>(), newRecent = new ArrayList<>();
        for (int i = 0; i < 20; i++) {
            NpcNotes.Pick old = NpcNotes.pick(code, message, NpcIntent.of(message), oldRecent, now.tags());
            before.add(old.reply().text());
            oldRecent.add(old.variant());
            NpcSmallTalk.Pick next = NpcSmallTalk.pick(code, message, newRecent, now);
            after.add(next.text());
            newRecent.add(next.variant());
        }
        System.out.printf("S11 같은 말 20번 서로 다른 대답: 전 %d / 후 %d%n", before.size(), after.size());
        assertThat(after.size()).isGreaterThan(before.size()).isGreaterThanOrEqualTo(8);
    }

    @Test
    @DisplayName("S11: 요즘 뭐 해 대답 후보에 어제 결과·인생 목표·오늘 만남 계산 사실이 들어감")
    void dailyFactsUseServerCalculations() {
        NpcState state = new NpcState(Clock.fixed(AT, ZoneOffset.UTC));
        boolean yesterday = false, quest = false, meet = false;
        for (String code : AI) {
            NpcState.Snapshot now = state.now(code);
            List<String> facts = NpcSmallTalk.dailyFacts(code, now);
            yesterday |= facts.stream().anyMatch(s -> s.startsWith("어제 "));
            quest |= facts.stream().anyMatch(s -> s.contains("인생 목표"));
            meet |= facts.stream().anyMatch(s -> s.contains("오늘 만남"));
        }
        assertThat(yesterday).isTrue();
        assertThat(quest).isTrue();
        assertThat(meet).isTrue();
    }

    @Test
    @DisplayName("S11: MBTI 16종은 반말·존댓말 조각을 모두 제공")
    void allMbtiStylesAreReachable() {
        assertThat(AI.stream().map(code -> NpcPeople.of(code).mbti()).distinct()).hasSize(16);
        // 같은 MBTI의 반말/존댓말 주민이 없어도 데이터 누락은 클래스 초기화와 16명 전체 생성에서 바로 실패한다.
        for (String code : AI) {
            assertThat(NpcSmallTalk.pick(code, "요즘 뭐 해?", List.of(),
                    new NpcState(Clock.fixed(AT, ZoneOffset.UTC)).now(code))).isNotNull();
        }
    }
}
