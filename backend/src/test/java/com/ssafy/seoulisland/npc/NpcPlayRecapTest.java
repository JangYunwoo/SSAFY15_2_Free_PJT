package com.ssafy.seoulisland.npc;

import static com.ssafy.seoulisland.npc.NpcChatServiceTest.reply;
import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.npc.NpcChatService.PlayReply;
import com.ssafy.seoulisland.npc.NpcChatService.PlayRequest;
import com.ssafy.seoulisland.npc.NpcChatServiceTest.FakeLlm;
import com.ssafy.seoulisland.npc.NpcChatServiceTest.FakeMemory;
import com.ssafy.seoulisland.npc.NpcChatServiceTest.FakeStage;
import com.ssafy.seoulisland.npc.NpcLlm.NpcLlmException;

/** 같이 레이싱 끝나고 소감 (설계 docs/designs/npc-play-friends.md 2) */
class NpcPlayRecapTest {

    static List<String> texts(String code, String topic) {
        return NpcNotes.all(code).stream().filter(n -> topic.equals(n.topic())).flatMap(n -> n.replies().stream())
                .map(NpcNotes.Reply::text).toList();
    }

    static NpcChatService started(FakeLlm llm, FakeMemory memory, PlayerPrincipal me, String code) {
        NpcChatService s = NpcChatServiceTest.service(llm, true, 1000, new FakeStage(), memory);
        assertThat(s.act(me, code, new NpcChatService.ActRequest("play", null, "kart", "12:00")).ok()).as(code).isTrue();
        return s;
    }

    @Test
    @DisplayName("시간 차 → 조건 margin: 1초 안 close · 5초 넘게 big · 그 사이 normal · 이상한 값은 없음")
    void margins() {
        assertThat(NpcChatService.margin(0.4)).isEqualTo("close");
        assertThat(NpcChatService.margin(2.0)).isEqualTo("normal");
        assertThat(NpcChatService.margin(7.5)).isEqualTo("big");
        assertThat(NpcChatService.margin(null)).isNull();
        assertThat(NpcChatService.margin(-1.0)).isNull();
        assertThat(NpcChatService.margin(Double.NaN)).isNull();
        assertThat(NpcChatService.margin(9999.0)).isNull();
        assertThat(NpcChatService.marginWords(0.4)).isEqualTo("0.4초 차이로 아슬아슬하게 ");
    }

    @Test
    @DisplayName("6인방 모두 카트를 같이 탈 수 있고, 결승 대체 노트 · 섬 소감 노트가 있다")
    void sixCanRace() {
        for (String code : NpcSixOnlyLlmTest.SIX) {
            assertThat(NpcPeople.of(code).play()).as(code).contains("kart");
            assertThat(texts(code, "play.kart.finish.fallback")).as(code).isNotEmpty();
            assertThat(texts(code, "play.kart.recap")).as(code).hasSizeGreaterThanOrEqualTo(5);
        }
    }

    @Test
    @DisplayName("결승: LLM 에 누가 몇 초 차로 이겼는지 알려 주고 소감을 묻는다 · 섬 소감은 결과 · 차이에 맞는 노트")
    void finishTellsTheGap() {
        FakeMemory memory = new FakeMemory();
        FakeLlm llm = new FakeLlm(m -> reply("sad", "none", "", "아 진짜 아깝다, 마지막 코너만 잘 돌았으면!"));
        PlayerPrincipal me = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "지수");
        NpcChatService s = started(llm, memory, me, "dohyun");
        PlayReply end = s.play(me, "dohyun", new PlayRequest("kart", "finish", false, 0.6));
        assertThat(end.ended()).isTrue();
        assertThat(end.speech()).isEqualTo("아 진짜 아깝다, 마지막 코너만 잘 돌았으면!");
        assertThat(llm.calls.getLast().getLast().content()).contains("지수이(가) 0.6초 차이로 아슬아슬하게 이겼음", "소감");
        List<String> close = List.of("아까 결승선 진짜 아슬아슬했지? 그런 판이 제일 재밌어.");
        assertThat(end.recap()).as("주민이 졌고 1초 안 → 아슬아슬 소감").isIn(close);
    }

    @Test
    @DisplayName("결승 LLM 이 실패하면 그 주민 결승 대체 노트 · 크게 진 판은 그 소감")
    void finishFallsBackToNote() {
        FakeMemory memory = new FakeMemory();
        FakeLlm llm = new FakeLlm(m -> {
            throw new NpcLlmException("꺼짐", null);
        });
        PlayerPrincipal me = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "지수");
        NpcChatService s = NpcChatServiceTest.service(new FakeLlm(m -> reply("happy", "none", "", "좋아!")), true, 1000, new FakeStage(), memory);
        assertThat(s.act(me, "seoa", new NpcChatService.ActRequest("play", null, "kart", "12:00")).ok()).isTrue();
        // 같이 타기를 연 뒤 GPU 가 꺼진 셈: 같은 서비스에서 LLM 만 실패하게 바꿀 수 없으니 playLine 을 직접 부른다
        NpcChatService broken = NpcChatServiceTest.service(llm, true, 1000, new FakeStage(), memory);
        NpcState.Snapshot st = broken.state().now("seoa").with("played", "lost").with("margin", "big");
        NpcChatService.Said line = broken.playLine(me.playerId(), NpcPersonas.find("seoa").orElseThrow(), "kart", "finish", "지수", st, false, 8.0);
        assertThat(line.speech()).isIn(texts("seoa", "play.kart.finish.fallback"));

        PlayReply end = s.play(me, "seoa", new PlayRequest("kart", "finish", false, 8.0));
        assertThat(end.recap()).isIn(texts("seoa", "play.kart.recap"));
        assertThat(end.recap()).as("주민이 크게 짐 → 졌거나 크게 진 소감").containsAnyOf("진 거", "차이가 꽤");
    }

    @Test
    @DisplayName("결승 전 순간 · 그만둠에는 섬 소감이 없다")
    void recapOnlyOnFinish() {
        FakeMemory memory = new FakeMemory();
        FakeLlm llm = new FakeLlm(m -> reply("happy", "none", "", "출발!"));
        PlayerPrincipal me = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "지수");
        NpcChatService s = started(llm, memory, me, "jinuk");
        assertThat(s.play(me, "jinuk", new PlayRequest("kart", "start", null)).recap()).isEmpty();
        assertThat(s.play(me, "jinuk", new PlayRequest("kart", "quit", null)).recap()).isEmpty();
    }
}
