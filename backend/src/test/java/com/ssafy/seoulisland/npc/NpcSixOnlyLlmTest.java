package com.ssafy.seoulisland.npc;

import static com.ssafy.seoulisland.npc.NpcChatServiceTest.ME;
import static com.ssafy.seoulisland.npc.NpcChatServiceTest.reply;
import static com.ssafy.seoulisland.npc.NpcChatServiceTest.say;
import static org.assertj.core.api.Assertions.assertThat;

import java.time.Clock;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.npc.NpcChatService.ChatReply;
import com.ssafy.seoulisland.npc.NpcChatServiceTest.FakeLlm;
import com.ssafy.seoulisland.npc.NpcChatServiceTest.FakeMemory;
import com.ssafy.seoulisland.npc.NpcChatServiceTest.FakeStage;
import com.ssafy.seoulisland.npc.NpcLlm.NpcLlmException;

/**
 * 4번 작업 7단계: AI(LLM) 대화는 6인방만. 기존 17명은 GPU 가 있어도 LLM 을 부르지 않고 노트 · 시간표로만 대답한다.
 * (기존 대화 시험은 되돌리기 스위치 {@code llmEveryone} 을 켜고 돈다 — 여기서는 켜지 않은 실제 기본값)
 */
class NpcSixOnlyLlmTest {

    /** AI 주민 16명 (6인방 + 설계 ai-npc-world S4 새 주민 10명) — MBTI 16가지 하나씩 · 여자 8 남자 8 */
    static final List<String> SIX = List.of("seohyun", "yujin", "dohyun", "woojoo", "seoa", "jinuk",
            "garden", "chicken", "fish", "fruit", "claw", "locks", "catchball", "parade", "gunner", "actor");

    /** 스위치를 켜지 않은 실제 기본 서비스 (자리 넉넉한 GPU) */
    static NpcChatService service(NpcLlm llm) {
        FakeMemory memory = new FakeMemory();
        return new NpcChatService(new NpcProperties(true, null, null, null, 1000, Duration.ofMinutes(1), null, true), llm,
                NpcChatServiceTest.JSON, new FakeStage(), memory, Clock.fixed(memory.now, java.time.ZoneOffset.UTC));
    }

    static List<String> others() {
        return NpcPeople.PERSONA_CODES.stream().filter(c -> !SIX.contains(c)).toList();
    }

    @Test
    @DisplayName("데이터: llm 칸은 AI 주민 16명만 true, 나머지 주민은 14명 (김싸피 · 몽실 · 보리 · 스토리 주민 포함)")
    void onlySixAreAi() {
        assertThat(NpcPeople.PERSONA_CODES.stream().filter(NpcPeople::llm).toList()).containsExactlyInAnyOrderElementsOf(SIX);
        assertThat(others()).hasSize(14).contains("rangi", "mongsil", "bori");
        assertThat(others().stream().filter(c -> NpcPeople.of(c).story() != null).toList()).as("스토리 주민도 알고리즘 쪽").isNotEmpty();
    }

    @Test
    @DisplayName("17명은 GPU 가 있어도 LLM 을 부르지 않고 노트로 대답 (mode=rest) · 대화창 모드도 rest · 같이 하기 버튼은 쉼")
    void othersNeverCallLlm() {
        FakeLlm llm = new FakeLlm(m -> reply("happy", "none", "", "응."));
        NpcChatService s = service(llm);
        for (String code : others()) {
            PlayerPrincipal me = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "주민하나");
            ChatReply r = s.chat(me, code, say("안녕"));
            assertThat(r.mode()).as(code).isEqualTo(NpcChatService.REST);
            assertThat(r.speech()).as(code).isNotBlank();
            assertThat(s.chat(me, code, say("요즘 뭐 해?")).mode()).as(code).isEqualTo(NpcChatService.REST);
            Map<String, Object> status = s.status(me, code);
            assertThat(status.get("mode")).as(code).isEqualTo(NpcChatService.REST);
        }
        assertThat(llm.calls).as("17명에게 말을 걸어도 LLM 호출 0").isEmpty();
    }

    @Test
    @DisplayName("6인방은 LLM 대화 경로 그대로 (mode=talk)")
    void sixUseLlm() {
        FakeLlm llm = new FakeLlm(m -> reply("happy", "none", "", "응, 반가워."));
        NpcChatService s = service(llm);
        for (String code : SIX) {
            PlayerPrincipal me = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "주민하나");
            assertThat(s.mode(me)).isEqualTo(NpcChatService.TALK);
            ChatReply r = s.chat(me, code, say("오늘 날씨 좋다"));
            assertThat(r.mode()).as(code).isEqualTo(NpcChatService.TALK);
            assertThat(r.speech()).as(code).isEqualTo("응, 반가워.");
            s.leave(me);
        }
        assertThat(llm.calls).hasSize(SIX.size());
    }

    @Test
    @DisplayName("LLM 이 꺼져도 6인방은 노트로 바로 대답 (mode=rest)")
    void sixFallBackToNotes() {
        NpcChatService s = service(new FakeLlm(m -> {
            throw new NpcLlmException("연결 거부", null);
        }));
        for (String code : SIX) {
            PlayerPrincipal me = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "주민하나");
            ChatReply r = s.chat(me, code, say("안녕"));
            assertThat(r.mode()).as(code).isEqualTo(NpcChatService.REST);
            assertThat(r.speech()).as(code).isNotBlank();
        }
    }

    @Test
    @DisplayName("되돌리기 스위치를 켜면 예전처럼 김싸피도 LLM 대화")
    void switchRestoresEveryone() {
        FakeLlm llm = new FakeLlm(m -> reply("happy", "none", "", "응."));
        NpcChatService s = service(llm);
        s.llmEveryone(true);
        assertThat(s.chat(ME, "rangi", say("안녕")).mode()).isEqualTo(NpcChatService.TALK);
        assertThat(llm.calls).hasSize(1);
    }
}
