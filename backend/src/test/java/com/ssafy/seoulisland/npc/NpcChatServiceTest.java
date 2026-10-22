package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.function.Function;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.npc.NpcChatService.ChatReply;
import com.ssafy.seoulisland.npc.NpcChatService.ChatRequest;
import com.ssafy.seoulisland.npc.NpcChatService.Turn;
import com.ssafy.seoulisland.npc.NpcLlm.Message;
import com.ssafy.seoulisland.npc.NpcLlm.NpcLlmException;

import tools.jackson.databind.json.JsonMapper;

/** LLM NPC 대화: 성격은 서버가 정하고, 모델 응답은 다시 검사하고, 실패하면 503 */
class NpcChatServiceTest {

    static final JsonMapper JSON = JsonMapper.builder().build();
    static final PlayerPrincipal ME = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "주민하나");

    /** 받은 메시지를 모아 두고 정해 둔 답을 돌려주는 가짜 LLM */
    static class FakeLlm implements NpcLlm {
        final List<List<Message>> calls = new ArrayList<>();
        final Function<List<Message>, String> answer;

        FakeLlm(Function<List<Message>, String> answer) {
            this.answer = answer;
        }

        @Override
        public String complete(List<Message> messages) {
            calls.add(messages);
            return answer.apply(messages);
        }
    }

    static NpcChatService service(NpcLlm llm, boolean enabled, int limit) {
        return new NpcChatService(new NpcProperties(enabled, null, null, null, limit, Duration.ofMinutes(1), null, true), llm, JSON);
    }

    static ChatRequest say(String text) {
        return new ChatRequest(text, List.of());
    }

    @Test
    @DisplayName("랑이 성격과 규칙을 system 으로, 말투 예시 · 최근 대화 · 이번 말(이름 붙여서)을 차례로 보낸다")
    void sendsPersonaHistoryAndMessage() {
        FakeLlm llm = new FakeLlm(m -> "{\"speech\":\"어흥! 나 진짜 여기 살아!\",\"emotion\":\"surprised\"}");
        ChatReply reply = service(llm, true, 20).chat(ME, "rangi",
                new ChatRequest("  너 게임 캐릭터야  ", List.of(new Turn("player", "안녕"), new Turn("npc", "어흥! 안녕!"))));

        assertThat(reply).isEqualTo(new ChatReply("rangi", "어흥! 나 진짜 여기 살아!", "surprised"));
        List<Message> sent = llm.calls.getFirst();
        assertThat(sent.getFirst().role()).isEqualTo("system");
        assertThat(sent.getFirst().content()).contains("파란 호랑이 '랑이'", "약속하지 마", "scared").doesNotContain("주민하나");
        int examples = 2 * NpcPersonas.find("rangi").orElseThrow().examples().size();
        assertThat(sent).hasSize(1 + examples + 2 + 1);
        assertThat(sent.get(2).content()).startsWith("{\"emotion\":"); // 모델과 같은 칸 순서
        assertThat(sent.subList(1 + examples, sent.size()).stream().map(Message::role)).containsExactly("user", "assistant", "user");
        assertThat(sent.get(1 + examples).content()).isEqualTo("(말 건 주민: 주민하나) 안녕");
        assertThat(sent.getLast().content()).isEqualTo("(말 건 주민: 주민하나) 너 게임 캐릭터야");
    }

    @Test
    @DisplayName("지난 대화는 마지막 6줄만 보낸다")
    void keepsOnlyRecentHistory() {
        FakeLlm llm = new FakeLlm(m -> "{\"speech\":\"응\",\"emotion\":\"happy\"}");
        List<Turn> history = new ArrayList<>();
        for (int i = 0; i < 10; i++) {
            history.add(new Turn("player", "말" + i));
        }
        service(llm, true, 20).chat(ME, "rangi", new ChatRequest("또", history));

        List<Message> sent = llm.calls.getFirst();
        int examples = 2 * NpcPersonas.find("rangi").orElseThrow().examples().size();
        assertThat(sent).hasSize(1 + examples + 6 + 1);
        assertThat(sent.get(1 + examples).content()).endsWith("말4");
    }

    @Test
    @DisplayName("모르는 NPC 404 · 빈 말이나 너무 긴 말 400 · 꺼져 있으면 503")
    void rejectsBadInput() {
        FakeLlm llm = new FakeLlm(m -> "{}");
        NpcChatService s = service(llm, true, 20);
        assertThatThrownBy(() -> s.chat(ME, "nobody", say("안녕"))).isInstanceOf(ApiProblem.class)
                .extracting("code").isEqualTo("NPC_NOT_FOUND");
        assertThatThrownBy(() -> s.chat(ME, "rangi", say("   "))).extracting("code").isEqualTo("INVALID_MESSAGE");
        assertThatThrownBy(() -> s.chat(ME, "rangi", say("가".repeat(81)))).extracting("code").isEqualTo("INVALID_MESSAGE");
        assertThatThrownBy(() -> service(llm, false, 20).chat(ME, "rangi", say("안녕"))).extracting("code").isEqualTo("NPC_DISABLED");
        assertThat(llm.calls).isEmpty();
    }

    @Test
    @DisplayName("Ollama 가 꺼졌거나 JSON 이 아니거나 speech 가 없으면 503 NPC_UNAVAILABLE")
    void unavailableWhenModelFails() {
        NpcChatService down = service(new FakeLlm(m -> {
            throw new NpcLlmException("연결 실패", null);
        }), true, 20);
        assertThatThrownBy(() -> down.chat(ME, "rangi", say("안녕"))).extracting("code").isEqualTo("NPC_UNAVAILABLE");
        assertThatThrownBy(() -> service(new FakeLlm(m -> "어흥"), true, 20).chat(ME, "rangi", say("안녕")))
                .extracting("code").isEqualTo("NPC_UNAVAILABLE");
        assertThatThrownBy(() -> service(new FakeLlm(m -> "{\"emotion\":\"happy\"}"), true, 20).chat(ME, "rangi", say("안녕")))
                .extracting("code").isEqualTo("NPC_UNAVAILABLE");
    }

    @Test
    @DisplayName("한자나 소문자 영어 낱말이 섞이면 한 번 다시 묻고, 또 섞이면 503")
    void retriesForeignText() {
        String[] answers = {"{\"emotion\":\"happy\",\"speech\":\"어 ton 뭐 했어?\"}", "{\"emotion\":\"happy\",\"speech\":\"KTX 타고 왔어!\"}"};
        int[] n = {0};
        FakeLlm once = new FakeLlm(m -> answers[Math.min(1, n[0]++)]);
        assertThat(service(once, true, 20).chat(ME, "rangi", say("안녕")).speech()).isEqualTo("KTX 타고 왔어!");
        assertThat(once.calls).hasSize(2);

        FakeLlm always = new FakeLlm(m -> "{\"emotion\":\"happy\",\"speech\":\"你好 랑이야\"}");
        assertThatThrownBy(() -> service(always, true, 20).chat(ME, "rangi", say("안녕"))).extracting("code").isEqualTo("NPC_UNAVAILABLE");
        assertThat(always.calls).hasSize(NpcChatService.MAX_ATTEMPTS);
    }

    @Test
    @DisplayName("모르는 감정은 neutral, 너무 긴 대사는 자른다")
    void sanitizesReply() {
        NpcChatService s = service(new FakeLlm(m -> "{}"), true, 20);
        assertThat(s.parse("rangi", "{\"speech\":\"안녕\",\"emotion\":\"evil\"}").emotion()).isEqualTo("neutral");
        assertThat(s.parse("rangi", "{\"speech\":\"" + "가".repeat(300) + "\",\"emotion\":\"happy\"}").speech())
                .hasSize(NpcChatService.MAX_SPEECH).endsWith("…");
    }

    @Test
    @DisplayName("예열은 모델을 한 번 올리고, Ollama 가 꺼져 있어도 예외를 밖으로 던지지 않는다")
    void warmupNeverThrows() {
        NpcProperties props = new NpcProperties(true, null, null, null, 20, null, null, true);
        int[] warmed = {0};
        new NpcWarmup(props, new FakeLlm(m -> "{}") {
            @Override
            public void warmUp() {
                warmed[0]++;
            }
        }).run();
        new NpcWarmup(props, new FakeLlm(m -> "{}") {
            @Override
            public void warmUp() {
                throw new NpcLlmException("연결 실패", null);
            }
        }).run();
        assertThat(warmed[0]).isEqualTo(1);
        assertThat(props.keepAlive()).isEqualTo("24h");
    }

    @Test
    @DisplayName("한 회원이 창 안에서 정해진 수보다 많이 말하면 429")
    void rateLimited() {
        NpcChatService s = service(new FakeLlm(m -> "{\"speech\":\"응\",\"emotion\":\"happy\"}"), true, 2);
        s.chat(ME, "rangi", say("하나"));
        s.chat(ME, "rangi", say("둘"));
        assertThatThrownBy(() -> s.chat(ME, "rangi", say("셋"))).extracting("code").isEqualTo("RATE_LIMITED");
    }
}
