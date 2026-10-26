package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.npc.NpcChatService.ChatRequest;
import com.ssafy.seoulisland.npc.NpcChatServiceTest.FakeLlm;

/** 반복 대사 감소: 같은 플레이어에게 최근에 한 문장을 또 하면 한 번 다시 묻는다 · 다른 플레이어 · 짧은 맞장구는 상관없음 */
class NpcRepeatTest {

    static String answer(String speech) {
        return "{\"emotion\":\"neutral\",\"speech\":\"" + speech + "\",\"memory\":\"\"}";
    }

    @Test
    @DisplayName("같은 플레이어에게 같은 문장 → 다시 물어 다른 대답 · 다른 플레이어는 처음이라 그대로")
    void 같은_문장_다시_묻기() {
        int[] n = {0};
        String[] lines = {"오늘은 광장 분수가 참 시원해.", "오늘은 광장 분수가 참 시원해.", "저녁엔 불빛 보러 와.", "오늘은 광장 분수가 참 시원해."};
        FakeLlm llm = new FakeLlm(m -> answer(lines[Math.min(n[0]++, lines.length - 1)]));
        NpcChatService svc = NpcChatServiceTest.service(llm, true, 1000);
        PlayerPrincipal a = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "하나");
        PlayerPrincipal b = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "둘");

        assertThat(svc.chat(a, "rangi", new ChatRequest("뭐 해?", List.of())).speech()).isEqualTo("오늘은 광장 분수가 참 시원해.");
        assertThat(svc.chat(a, "rangi", new ChatRequest("요즘 어때?", List.of())).speech()).isEqualTo("저녁엔 불빛 보러 와.");
        assertThat(llm.calls).hasSize(3);
        assertThat(svc.chat(b, "rangi", new ChatRequest("뭐 해?", List.of())).speech()).as("다른 플레이어").isEqualTo("오늘은 광장 분수가 참 시원해.");
        assertThat(llm.calls).hasSize(4);
    }

    @Test
    @DisplayName("문장 비교: 공백 · 문장부호 무시 · 6자 미만 맞장구는 안 셈")
    void 문장_키() {
        assertThat(NpcChatService.sentenceKeys("그래. 오늘은 광장 분수가 참 시원해!")).containsExactly("그래오늘은광장분수가참시원해");
        assertThat(NpcChatService.sentenceKeys("응.")).isEmpty();
    }
}
