package com.ssafy.seoulisland.npc;

import static com.ssafy.seoulisland.npc.NpcChatServiceTest.say;
import static com.ssafy.seoulisland.npc.NpcChatServiceTest.seated;
import static com.ssafy.seoulisland.npc.NpcChatServiceTest.service;
import static org.assertj.core.api.Assertions.assertThat;

import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.npc.NpcChatService.ChatReply;
import com.ssafy.seoulisland.npc.NpcChatServiceTest.FakeLlm;
import com.ssafy.seoulisland.npc.NpcChatServiceTest.FakeMemory;
import com.ssafy.seoulisland.npc.NpcChatServiceTest.FakeStage;
import com.ssafy.seoulisland.npc.NpcLlm.Message;

/**
 * 주민 공개 일지 (설계 ai-npc-world 7장 · S6, 사용자 결정 D9 · D14): A 와 주민이 게임 안에서 한 일을 B 가 A 의 닉네임으로 물으면 주민이 말한다.
 * A 의 대화 기억 · 개인 이야기는 절대 B 에게 가지 않는다 (공유는 일지만, npc_memories 는 한 사람 몫).
 */
class NpcJournalTest {

    static final PlayerPrincipal A = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "민준");
    static final PlayerPrincipal B = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "서윤");

    @Test
    @DisplayName("쉬는 모드: B 가 \"민준 알아?\" → 주민이 A 와 한 게임 안 일을 서버 틀로 · A 의 기억(시험 · 고민)은 안 나옴")
    void restModeTellsOnlyGameEvents() {
        FakeMemory memory = new FakeMemory();
        NpcChatService s = service(seated(0, 0), true, 1000, new FakeStage(), memory);
        NpcJournalStore.Local journal = new NpcJournalStore.Local().name(A.playerId(), "민준").name(B.playerId(), "서윤");
        s.journal(journal);
        memory.remember(A.playerId(), "rangi", "내일 시험이 있다고 했음");
        memory.remember(A.playerId(), "rangi", "요즘 이별해서 힘들다고 했음");
        journal.record("rangi", A.playerId(), NpcJournalStore.GO, "경복궁");

        ChatReply r = s.chat(B, "rangi", say("민준 알아?"));
        assertThat(r.speech()).contains("민준").contains("경복궁").contains("같이 다녀왔");
        assertThat(r.speech()).doesNotContain("시험").doesNotContain("이별").doesNotContain("힘들");
        // 이름이 안 나오면 보통 노트 · A 자신이 물으면 자기 일을 남 얘기처럼 하지 않음
        assertThat(s.chat(B, "rangi", say("오늘 날씨 어때?")).speech()).doesNotContain("경복궁");
        assertThat(s.chat(A, "rangi", say("민준 알아?")).speech()).doesNotContain("얼마 전에 나랑");
        // 다른 주민은 모름 (일지는 주민마다)
        assertThat(s.chat(B, "mongsil", say("민준 알아요?")).speech()).doesNotContain("경복궁");
    }

    @Test
    @DisplayName("대화 모드: LLM 상황 줄에 \"다른 손님 이야기 (게임 안 공개된 일만)\" 한 줄 · A 의 기억 · 대화는 프롬프트에 없음")
    void talkModeGetsOnlyTheJournalLine() {
        FakeMemory memory = new FakeMemory();
        FakeLlm llm = new FakeLlm(m -> NpcChatServiceTest.reply("happy", "none", "", "응, 민준이랑 카트 탔어."));
        NpcChatService s = service(llm, true, 1000, new FakeStage(), memory);
        NpcJournalStore.Local journal = new NpcJournalStore.Local().name(A.playerId(), "민준");
        s.journal(journal);
        memory.remember(A.playerId(), "rangi", "강아지 이름이 토토루미라고 했음");
        journal.record("rangi", A.playerId(), NpcJournalStore.PLAY, "카트 레이싱");

        s.chat(B, "rangi", say("민준이랑 뭐 했어?"));
        String prompt = String.join("\n", llm.calls.getLast().stream().map(Message::content).toList());
        assertThat(prompt).contains("다른 손님 이야기 (게임 안 공개된 일만").contains("민준 — 카트 레이싱 같이 함");
        assertThat(prompt).doesNotContain("토토루미");
        // 이름이 안 나오면 그 줄도 없음
        s.chat(B, "rangi", say("오늘 뭐 했어?"));
        String plain = String.join("\n", llm.calls.getLast().stream().map(Message::content).toList());
        assertThat(plain).doesNotContain("다른 손님 이야기");
    }

    @Test
    @DisplayName("말씨 · 일 종류마다 서버 틀 · 닉네임은 두 글자부터 · 한 사람당 최신 하나 · 30일 지난 일은 말하지 않음")
    void linesAndMatching() {
        NpcJournalStore.Entry go = new NpcJournalStore.Entry(A.playerId(), "민준", NpcJournalStore.GO, "남산", java.time.Instant.now());
        assertThat(NpcChatService.gossipLine(go, false)).isEqualTo("민준? 응, 알지. 얼마 전에 나랑 남산에 같이 다녀왔어.");
        assertThat(NpcChatService.gossipLine(go, true)).isEqualTo("민준 님이요? 네, 알아요. 얼마 전에 저랑 남산에 같이 다녀왔어요.");
        NpcJournalStore.Entry req = new NpcJournalStore.Entry(A.playerId(), "민준", NpcJournalStore.REQUEST, "상추 1개 가져다주기", java.time.Instant.now());
        assertThat(NpcChatService.gossipLine(req, false)).contains("내 부탁(상추 1개 가져다주기) 들어줬어");

        java.time.Instant t0 = java.time.Instant.parse("2026-11-01T00:00:00Z");
        MutableClock clock = new MutableClock(t0);
        NpcJournalStore.Local j = new NpcJournalStore.Local(clock).name(A.playerId(), "민준").name(B.playerId(), "윤");
        j.record("fish", A.playerId(), NpcJournalStore.PLAY, "낚시");
        clock.now = t0.plusSeconds(60);
        j.record("fish", A.playerId(), NpcJournalStore.GO, "노량진");
        j.record("fish", B.playerId(), NpcJournalStore.GO, "남산");
        assertThat(j.mentioned("fish", UUID.randomUUID(), "민 준 알아?", 5)).singleElement()
                .satisfies(e -> assertThat(e.subject()).isEqualTo("노량진"));
        assertThat(j.mentioned("fish", UUID.randomUUID(), "윤 알아?", 5)).as("한 글자 닉네임은 안 찾음").isEmpty();
        clock.now = t0.plus(NpcJournalStore.KEEP).plusSeconds(120);
        assertThat(j.mentioned("fish", UUID.randomUUID(), "민준 알아?", 5)).isEmpty();
    }

    static final class MutableClock extends java.time.Clock {
        java.time.Instant now;

        MutableClock(java.time.Instant now) {
            this.now = now;
        }

        @Override
        public java.time.ZoneId getZone() {
            return java.time.ZoneOffset.UTC;
        }

        @Override
        public java.time.Clock withZone(java.time.ZoneId zone) {
            return this;
        }

        @Override
        public java.time.Instant instant() {
            return now;
        }
    }
}
