package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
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

    /** 알린 행동을 모아 두는 가짜 섬. online 이면 말 건 회원이 섬에 있다 */
    static final class FakeStage implements NpcStage {
        final List<Map<String, Object>> announced = new ArrayList<>();
        boolean online = true;

        @Override
        public void announce(Map<String, Object> msg) {
            announced.add(msg);
        }

        @Override
        public String residentIdOf(UUID playerId) {
            return online ? "r-" + playerId.toString().substring(0, 4) : null;
        }

        @Override
        public int population() {
            return 3;
        }
    }

    static NpcChatService service(NpcLlm llm, boolean enabled, int limit) {
        return service(llm, enabled, limit, new FakeStage());
    }

    /** 메모리에 두는 기억 저장소 (NpcMemories 와 같은 규칙: 같은 사실은 한 번 · 최근 5개) */
    static final class FakeMemory implements NpcMemoryStore {
        final Map<String, Memory> rows = new java.util.HashMap<>();
        Instant now = Instant.parse("2026-10-22T03:00:00Z");
        boolean broken = false;

        @Override
        public Memory load(UUID playerId, String npcCode) {
            return rows.getOrDefault(playerId + npcCode, Memory.NONE);
        }

        @Override
        public void remember(UUID playerId, String npcCode, String fact) {
            if (broken) {
                throw new IllegalStateException("DB 꺼짐");
            }
            Memory m = load(playerId, npcCode);
            List<String> facts = new ArrayList<>(m.facts());
            if (!fact.isEmpty() && !facts.contains(fact)) {
                facts.add(fact);
            }
            boolean same = m.lastTalkedAt() != null && m.lastTalkedAt().isAfter(now.minus(SAME_MEETING));
            rows.put(playerId + npcCode, new Memory(List.copyOf(facts.subList(Math.max(0, facts.size() - MAX_FACTS), facts.size())),
                    same ? m.talks() : m.talks() + 1, now));
        }
    }

    static NpcChatService service(NpcLlm llm, boolean enabled, int limit, NpcStage stage) {
        return service(llm, enabled, limit, stage, new FakeMemory());
    }

    static NpcChatService service(NpcLlm llm, boolean enabled, int limit, NpcStage stage, FakeMemory memory) {
        Clock clock = new Clock() {
            @Override
            public java.time.ZoneId getZone() {
                return java.time.ZoneOffset.UTC;
            }

            @Override
            public Clock withZone(java.time.ZoneId zone) {
                return this;
            }

            @Override
            public Instant instant() {
                return memory.now;
            }
        };
        return new NpcChatService(new NpcProperties(enabled, null, null, null, limit, Duration.ofMinutes(1), null, true), llm, JSON,
                stage, memory, clock);
    }

    static String reply(String emotion, String action, String place, String speech) {
        return "{\"emotion\":\"" + emotion + "\",\"action\":\"" + action + "\",\"place\":\"" + place + "\",\"speech\":\"" + speech + "\"}";
    }

    static ChatRequest say(String text) {
        return new ChatRequest(text, List.of());
    }

    static NpcChatService.Said said(String speech, String action, String place) {
        return new NpcChatService.Said(speech, "neutral", action, place, "");
    }

    @Test
    @DisplayName("JSON 뒤에 특수 토큰이 붙어도(형식을 강제하지 않는 모델) 대답을 읽는다")
    void parsesJsonWithTrailingToken() {
        NpcChatService s = service(new FakeLlm(m -> "{\"emotion\":\"happy\",\"action\":\"none\",\"place\":\"\",\"speech\":\"응, 좋아.\",\"memory\":\"\"}<|eot_id|>"), true, 20);
        assertThat(s.chat(ME, "rangi", say("같이 놀자")).speech()).isEqualTo("응, 좋아.");
    }

    @Test
    @DisplayName("지도에 없는 곳으로 따라나서려 하면 '없는 곳'이라고 알려 주고 한 번 더 묻는다")
    void nowhereRetries() {
        FakeLlm llm = new FakeLlm(m -> m.getLast().content().equals(NpcChatService.NOWHERE)
                ? reply("neutral", "none", "", "광장시장은 이 섬에선 못 봤어. 남산은 어때?")
                : reply("happy", "go_to", "dongnimmun", "좋아, 흥인지문 쪽에서 만나자!"));
        ChatReply r = service(llm, true, 20).chat(ME, "rangi", say("광장시장 같이 가자"));
        assertThat(r.speech()).isEqualTo("광장시장은 이 섬에선 못 봤어. 남산은 어때?");
        assertThat(r.action()).isEqualTo("none");
        assertThat(llm.calls).hasSize(2);
    }

    /** 자리 수를 정해 주는 가짜 모델 */
    static FakeLlm seated(int capacity, int voice) {
        return new FakeLlm(m -> reply("happy", "none", "", "응.")) {
            @Override
            public int capacity() {
                return capacity;
            }

            @Override
            public int voiceCapacity() {
                return voice;
            }
        };
    }

    @Test
    @DisplayName("자리가 꽉 차면 NPC_BUSY(줄 순서) · GPU 가 다 쉬면 NPC_RESTING · 대화를 맺거나 창을 닫으면 자리를 넘긴다 · 목소리는 목소리 자리 안에서만")
    void seatsLimitConversations() {
        NpcChatService s = service(seated(1, 1), true, 20);
        PlayerPrincipal other = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "주민둘");
        s.chat(ME, "rangi", say("안녕"));
        assertThat(s.voiceOk()).isTrue();
        assertThatThrownBy(() -> s.chat(other, "rangi", say("안녕")))
                .isInstanceOfSatisfying(ApiProblem.class, e -> assertThat(e.code()).isEqualTo("NPC_BUSY"));
        s.leave(ME);
        assertThat(s.chat(other, "rangi", say("안녕")).speech()).isEqualTo("응.");

        assertThatThrownBy(() -> service(seated(0, 0), true, 20).chat(ME, "rangi", say("안녕")))
                .isInstanceOfSatisfying(ApiProblem.class, e -> assertThat(e.code()).isEqualTo("NPC_RESTING"));

        NpcChatService two = service(seated(5, 1), true, 20);
        two.chat(ME, "rangi", say("안녕"));
        two.chat(other, "rangi", say("안녕"));
        assertThat(two.voiceOk()).as("목소리 자리 1 < 대화 2 → 브라우저 목소리").isFalse();
    }

    @Test
    @DisplayName("같이 가기는 제안(offer) → 고른 방법(trip): 걸어서면 go_to, 내 차 타고면 ride (그 주민이 섬에 있어야), 행동 번호는 재배포에도 계속 커진다")
    void tripChoice() {
        FakeLlm llm = new FakeLlm(m -> reply("happy", "go_to", "namsan", "좋아, 남산 같이 갈래?"));
        NpcChatService s = service(llm, true, 20);
        ChatReply offer = s.chat(ME, "rangi", say("남산 가자"));
        assertThat(offer.action()).isEqualTo("offer");
        assertThat(offer.place()).isEqualTo("namsan");
        assertThat(offer.seq()).isGreaterThan(1_700_000_000_000L); // 0 부터 세면 재배포 뒤 열려 있던 화면이 새 행동을 무시했다

        FakeLlm ok = new FakeLlm(m -> reply("happy", "none", "", "좋아, 출발하자!"));
        NpcChatService walk = service(ok, true, 20);
        ChatReply go = walk.chat(ME, "rangi", new ChatRequest("좋아, 걸어서 같이 가자", List.of(), null, new NpcChatService.Trip("namsan", "walk")));
        assertThat(go.action()).isEqualTo("go_to");
        assertThat(go.place()).isEqualTo("namsan");
        ChatReply ride = walk.chat(ME, "rangi", new ChatRequest("내 차 타고 같이 가자", List.of(), null, new NpcChatService.Trip("namsan", "ride")));
        assertThat(ride.action()).isEqualTo("ride");
        assertThat(ride.followId()).isNotNull();
        // 고른 뒤 모델이 다시 go_to 를 골라도 '없는 곳' 재질문을 하지 않는다 ("내 차 타고 같이 가자"엔 명소 이름이 없을 수 있음)
        FakeLlm again = new FakeLlm(m -> reply("happy", "go_to", "namsan", "좋아, 옆자리 탈게!"));
        ChatReply rideAgain = service(again, true, 20).chat(ME, "rangi", new ChatRequest("내 차 타고 같이 가자", List.of(), null, new NpcChatService.Trip("namsan", "ride")));
        assertThat(rideAgain.action()).isEqualTo("ride");
        assertThat(again.calls).hasSize(1);
        ChatReply nowhere = walk.chat(ME, "rangi", new ChatRequest("가자", List.of(), null, new NpcChatService.Trip("busan", "walk")));
        assertThat(nowhere.action()).isEqualTo("none"); // 지도에 없는 곳은 무시

        FakeStage away = new FakeStage();
        away.online = false;
        ChatReply noCar = service(ok, true, 20, away).chat(ME, "rangi", new ChatRequest("내 차 타고 가자", List.of(), null, new NpcChatService.Trip("namsan", "ride")));
        assertThat(noCar.action()).isEqualTo("none"); // 섬에 없는 주민 차엔 못 탄다
    }

    @Test
    @DisplayName("대화 마무리(end)는 그대로 섬에 알리고, 갈 수 있는 곳은 지도에 있는 근처 명소들")
    void endAndPlaces() {
        NpcChatService s = service(new FakeLlm(m -> reply("happy", "end", "", "그래, 다음에 또 이야기하자!")), true, 20);
        assertThat(s.chat(ME, "rangi", say("나 이제 갈게")).action()).isEqualTo("end");
        assertThat(NpcPersonas.PLACES).containsKeys("gyeongbok", "namsan", "museum", "heunginjimun", "ddp", "itaewon", "seoulforest")
                .doesNotContainKey("gwangjang_market");
        NpcChatService walk = service(new FakeLlm(m -> reply("happy", "go_to", "namsan", "좋아, 내가 앞장설게.")), true, 20);
        assertThat(walk.chat(ME, "rangi", say("남산 같이 가자")).place()).isEqualTo("namsan");
    }

    @Test
    @DisplayName("질문(?로 끝남)에는 기억을 남기지 않는다 (NPC 자기 이야기를 플레이어 기억으로 적던 문제)")
    void noMemoryOnQuestions() {
        FakeMemory memory = new FakeMemory();
        FakeLlm llm = new FakeLlm(m -> "{\"emotion\":\"neutral\",\"action\":\"none\",\"place\":\"\",\"speech\":\"어릴 때부터 여기 있었어.\",\"memory\":\"경복궁에서 발견됐다고 했음\"}");
        NpcChatService s = service(llm, true, 20, new FakeStage(), memory);
        s.chat(ME, "rangi", say("언제부터 여기 있었어?"));
        assertThat(memory.load(ME.playerId(), "rangi").facts()).isEmpty();
        s.chat(ME, "rangi", say("나 경복궁 근처로 이사 왔어"));
        assertThat(memory.load(ME.playerId(), "rangi").facts()).containsExactly("경복궁에서 발견됐다고 했음");
    }

    @Test
    @DisplayName("다듬기: 인사가 아니면 '어, 지민이야.' 머리를 떼고, 2문장까지만, 부탁 없이는 따라가거나 걸어가지 않는다")
    void polishesReply() {
        assertThat(NpcChatService.polish(said("어, 지민이야. 광장에 사람이 좀 많아.", "none", ""), "광장에 볼 거 있어?", "지민").speech())
                .isEqualTo("광장에 사람이 좀 많아.");
        assertThat(NpcChatService.polish(said("지민이구나! 오랜만이야.", "none", ""), "안녕", "지민").speech())
                .isEqualTo("지민이구나! 오랜만이야."); // 인사면 그대로
        assertThat(NpcChatService.polish(said("어, 지민이야.", "none", ""), "뭐해", "지민").speech()).isEqualTo("어, 지민이야."); // 다 지워지면 그대로
        assertThat(NpcChatService.polish(said("아직 안 먹었어. 이따 몽실 사장네 가려고. 너는 어디 가?", "none", ""), "밥 먹었어?", "지민").speech())
                .isEqualTo("아직 안 먹었어. 이따 몽실 사장네 가려고.");
        assertThat(NpcChatService.polish(said("뭐? 어디! 아무것도 없잖아.", "none", ""), "귀신이다", "지민").speech())
                .isEqualTo("뭐? 어디! 아무것도 없잖아."); // 짧은 조각은 붙여서 센다
        // 같이 간다고 말해 놓고 행동을 안 고르면 말한 곳으로 걷게 고친다 ("갈까?" · "가 보자" · "가고 싶어" · "놀러 가자")
        for (String ask : List.of("남산 갈까?", "남산 가 보자", "남산 가고 싶어", "남산 놀러 가자", "남산으로 데려가 줘")) {
            NpcChatService.Said go = NpcChatService.polish(said("좋아, 내가 앞장설게.", "none", ""), ask, "지민");
            assertThat(go.action()).as(ask).isEqualTo("go_to");
            assertThat(go.place()).as(ask).isEqualTo("namsan");
        }
        assertThat(NpcChatService.polish(said("남산은 경치가 좋아.", "none", ""), "남산 가 봤어?", "지민").action()).isEqualTo("none"); // 같이 간다는 말이 없으면 그대로
        // 플레이어가 말한 곳으로만 (지도에 없는 곳을 말하면 안 걸어감 · 모델이 다른 곳을 골라도 말한 곳으로)
        assertThat(NpcChatService.polish(said("흥인지문 쪽에서 만나자!", "go_to", "dongnimmun"), "광장시장 같이 가자", "지민").action()).isEqualTo("none");
        assertThat(NpcChatService.polish(said("좋아, 가자.", "go_to", "dongnimmun"), "동대문 같이 가자", "지민").place()).isEqualTo("heunginjimun");
        assertThat(NpcChatService.polish(said("좋아.", "go_to", "heunginjimun"), "동대문디자인플라자 가 볼래?", "지민").place()).isEqualTo("ddp");
        assertThat(NpcChatService.polish(said("좋아.", "go_to", "museum"), "박물관 구경 가자", "지민").place()).isEqualTo("museum");
        NpcChatService.Said walk = NpcChatService.polish(said("같이 경복궁 가자.", "go_to", "gyeongbok"), "지루하다", "지민");
        assertThat(walk.action()).isEqualTo("none");
        assertThat(walk.place()).isEmpty();
        assertThat(NpcChatService.polish(said("좋아, 따라와.", "go_to", "gyeongbok"), "경복궁 가 볼래?", "지민").action()).isEqualTo("go_to");
        assertThat(NpcChatService.polish(said("알았어.", "follow", ""), "나 따라와 봐", "지민").action()).isEqualTo("follow");
        assertThat(NpcChatService.polish(said("나 자리로 갈게.", "go_home", ""), "바보", "지민").action()).isEqualTo("go_home");
        assertThat(NpcChatService.polish(said("아침은 먹었어. 네는?", "none", ""), "밥 먹었어?", "지민").speech()).isEqualTo("아침은 먹었어. 너는?");
    }

    @org.junit.jupiter.api.Test
    @org.junit.jupiter.api.DisplayName("기억은 인사하거나 그 이야기를 꺼냈을 때만 넘긴다 (상관없는 말에 기억을 끌어오지 않게)")
    void onlyRelatedMemories() {
        List<String> facts = List.of("배고프다고 했음", "고양이 나비를 키운다고 했음", "다음 주에 이사 간다고 했음");
        assertThat(NpcChatService.relevant(facts, "안녕 랑이야")).isEqualTo(facts);
        assertThat(NpcChatService.relevant(facts, "오랜만이야!")).isEqualTo(facts);
        assertThat(NpcChatService.relevant(facts, "오늘 날씨 어때?")).isEmpty();
        assertThat(NpcChatService.relevant(facts, "광장에 사람 많아?")).isEmpty();
        assertThat(NpcChatService.relevant(facts, "나 배고파 죽겠어")).containsExactly("배고프다고 했음");
        assertThat(NpcChatService.relevant(facts, "나비가 요즘 밥을 안 먹어")).containsExactly("고양이 나비를 키운다고 했음");
        assertThat(NpcChatService.relevant(facts, "이사 준비 힘들다")).containsExactly("다음 주에 이사 간다고 했음");
        assertThat(NpcChatService.relevant(List.of(), "안녕")).isEmpty();
    }

    @Test
    @DisplayName("김싸피 성격과 규칙을 system 으로, 말투 예시 · 최근 대화 · 이번 말(이름 붙여서)을 차례로 보낸다")
    void sendsPersonaHistoryAndMessage() {
        FakeLlm llm = new FakeLlm(m -> "{\"speech\":\"어흥! 나 진짜 여기 살아!\",\"emotion\":\"surprised\"}");
        ChatReply reply = service(llm, true, 20).chat(ME, "rangi",
                new ChatRequest("  너 게임 캐릭터야  ", List.of(new Turn("player", "안녕"), new Turn("npc", "어흥! 안녕!"))));

        assertThat(reply).isEqualTo(new ChatReply("rangi", "어흥! 나 진짜 여기 살아!", "surprised", "none", "", null, reply.seq(), null));
        List<Message> sent = llm.calls.getFirst();
        assertThat(sent.getFirst().role()).isEqualTo("system");
        assertThat(sent.getFirst().content()).contains("너는 '김싸피'야", "파란 셔츠의 스무 살 청년", "약속하지 마", "scared").doesNotContain("주민하나");
        int examples = 2 * NpcPersonas.find("rangi").orElseThrow().examples().size();
        assertThat(sent).hasSize(1 + examples + 2 + 1);
        assertThat(sent.get(2).content()).startsWith("{\"emotion\":"); // 모델과 같은 칸 순서
        assertThat(sent.subList(1 + examples, sent.size()).stream().map(Message::role)).containsExactly("user", "assistant", "user");
        assertThat(sent.get(1 + examples).content()).isEqualTo("(말 건 주민: 주민하나) 안녕");
        assertThat(sent.getLast().content()).endsWith("(말 건 주민: 주민하나 · 처음 만남) 너 게임 캐릭터야")
                .startsWith("(지금 세상: 너는 지금 네 자리에 있음)").doesNotContain("섬에 주민"); // 시간 · 주변과 상관없는 말엔 있는 곳만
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
    @DisplayName("go_to 는 정해진 장소만 섬에 알리고, 모르는 장소 · 모르는 행동은 none 으로 바꾼다")
    void goToOnlyKnownPlaces() {
        FakeStage stage = new FakeStage();
        // 고른 방법(trip)이 있어야 실제로 걷는다 (없으면 offer 제안만 — tripChoice)
        ChatReply go = service(new FakeLlm(m -> reply("happy", "go_to", "gyeongbok", "가자!")), true, 20, stage)
                .chat(ME, "rangi", new ChatRequest("경복궁 가자", List.of(), null, new NpcChatService.Trip("gyeongbok", "walk")));
        assertThat(go.action()).isEqualTo("go_to");
        assertThat(go.place()).isEqualTo("gyeongbok");
        assertThat(go.seq()).isPositive();
        assertThat(stage.announced).singleElement().satisfies(m -> {
            assertThat(m).containsEntry("t", "npc").containsEntry("code", "rangi").containsEntry("act", "go_to")
                    .containsEntry("place", "gyeongbok").containsEntry("seq", go.seq()).containsEntry("by", "주민하나")
                    .containsEntry("say", "가자!").containsEntry("emo", "happy")
                    .containsEntry("from", "r-" + ME.playerId().toString().substring(0, 4));
            assertThat(m).doesNotContainValue("경복궁 가자"); // 플레이어가 한 말은 다른 주민에게 보내지 않는다
        });

        ChatReply far = service(new FakeLlm(m -> reply("happy", "go_to", "jeju", "가자!")), true, 20, stage).chat(ME, "rangi", say("제주 가자"));
        ChatReply fly = service(new FakeLlm(m -> reply("happy", "fly", "", "날자!")), true, 20, stage).chat(ME, "rangi", say("날아"));
        assertThat(far.action()).isEqualTo("none");
        assertThat(far.speech()).isEqualTo("가자!");
        assertThat(fly.action()).isEqualTo("none");
        assertThat(stage.announced).hasSize(3); // 행동이 없어도 대사는 말풍선으로 알린다
        assertThat(stage.announced.get(1)).containsEntry("act", "none").containsEntry("say", "가자!");
    }

    @Test
    @DisplayName("follow 는 말 건 회원이 섬에 있을 때만 그 주민 id 로 알린다")
    void followOnlyWhenOnline() {
        FakeStage stage = new FakeStage();
        NpcChatService s = service(new FakeLlm(m -> reply("neutral", "follow", "", "따라갈게!")), true, 20, stage);
        ChatReply on = s.chat(ME, "rangi", say("따라와"));
        assertThat(on.action()).isEqualTo("follow");
        assertThat(on.followId()).isEqualTo("r-" + ME.playerId().toString().substring(0, 4));
        assertThat(stage.announced.getFirst()).containsEntry("follow", on.followId());

        stage.online = false;
        ChatReply off = s.chat(ME, "rangi", say("따라와"));
        assertThat(off.action()).isEqualTo("none");
        assertThat(off.followId()).isNull();
        assertThat(stage.announced.getLast()).containsEntry("act", "none").containsEntry("from", null);
    }

    @Test
    @DisplayName("기억: 모델이 고른 사실을 저장하고, 다음 만남에 몇 번째 · 며칠 만 · 기억을 이번 말 앞에 붙인다")
    void remembersFactsAcrossMeetings() {
        FakeMemory memory = new FakeMemory();
        FakeLlm llm = new FakeLlm(m -> m.getLast().content().contains("시험")
                ? "{\"emotion\":\"sad\",\"action\":\"none\",\"place\":\"\",\"speech\":\"힘내!\",\"memory\":\"내일 시험이 있다고 했음\"}"
                : "{\"emotion\":\"happy\",\"action\":\"none\",\"place\":\"\",\"speech\":\"안녕!\",\"memory\":\"\"}");
        NpcChatService s = service(llm, true, 20, new FakeStage(), memory);

        s.chat(ME, "rangi", say("안녕"));
        s.chat(ME, "rangi", say("나 내일 시험 있어"));
        assertThat(llm.calls.get(1).getLast().content()).contains("(말 건 주민: 주민하나 · 처음 만남 · 지금 이야기 중)");
        assertThat(memory.load(ME.playerId(), "rangi").facts()).containsExactly("내일 시험이 있다고 했음");
        assertThat(memory.load(ME.playerId(), "rangi").talks()).isEqualTo(1);

        memory.now = memory.now.plus(Duration.ofDays(2)); // 이틀 뒤 다시 옴
        s.chat(ME, "rangi", say("안녕"));
        assertThat(llm.calls.getLast().getLast().content())
                .endsWith("(말 건 주민: 주민하나 · 2번째 만남 · 마지막 대화 2일 전 · 네 기억: 내일 시험이 있다고 했음) 안녕");
        assertThat(memory.load(ME.playerId(), "rangi").talks()).isEqualTo(2);

        // 다른 회원에게는 이 기억이 보이지 않는다
        PlayerPrincipal other = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "주민둘");
        s.chat(other, "rangi", say("안녕"));
        assertThat(llm.calls.getLast().getLast().content()).endsWith("(말 건 주민: 주민둘 · 처음 만남) 안녕");
    }

    @Test
    @DisplayName("기억할 사실이 너무 길거나 다른 글자가 섞이면 버리고, 저장이 실패해도 대답은 준다")
    void dropsBadFactsAndSurvivesStoreFailure() {
        assertThat(NpcChatService.fact("가".repeat(41))).isEmpty();
        assertThat(NpcChatService.fact("시험 ok 했음")).isEmpty();
        assertThat(NpcChatService.fact("  고양이를\n키운다고 했음 ")).isEqualTo("고양이를 키운다고 했음");
        // 대화 자체를 적은 건 기억이 아니다
        assertThat(NpcChatService.fact("지민이 오늘 날씨를 말했음")).isEmpty();
        assertThat(NpcChatService.fact("랑이에 대해 물어봤음")).isEmpty();
        assertThat(NpcChatService.fact("지민과 2일 전에 대화했음")).isEmpty();
        assertThat(NpcChatService.fact("시험을 망쳤다고 했음")).isEqualTo("시험을 망쳤다고 했음");
        assertThat(NpcChatService.fact("배고프다고 했음")).isEmpty(); // 지금 잠깐의 상태
        assertThat(NpcChatService.fact("지민이 덕분에 살았다라고 했음")).isEmpty();

        FakeMemory memory = new FakeMemory();
        memory.broken = true;
        ChatReply r = service(new FakeLlm(m -> reply("happy", "none", "", "안녕!")), true, 20, new FakeStage(), memory)
                .chat(ME, "rangi", say("안녕"));
        assertThat(r.speech()).isEqualTo("안녕!");
    }

    @Test
    @DisplayName("NPC 마다 성격 · 말씨 · 예시가 따로 (김싸피 반말, 몽실 사장 존댓말)")
    void personasAreSeparate() {
        FakeLlm llm = new FakeLlm(m -> reply("happy", "none", "", "어서 오세요!"));
        service(llm, true, 20).chat(ME, "mongsil", say("안녕하세요"));
        String system = llm.calls.getFirst().getFirst().content();
        assertThat(system).contains("몽실 사장", "존댓말(해요체)", "부동산 창").doesNotContain("파란 셔츠의 스무 살 청년");
        assertThat(NpcPersonas.find("rangi").orElseThrow().systemPrompt()).contains("반말로", "gyeongbok(경복궁)", "서울섬 이야기", "로그인 → 주민 등록");
        for (String code : List.of("rangi", "mongsil")) {
            for (NpcPersonas.Example ex : NpcPersonas.find(code).orElseThrow().examples()) {
                assertThat(NpcPersonas.ACTIONS).contains(ex.action());
                assertThat(ex.place().isEmpty() || NpcPersonas.PLACES.containsKey(ex.place())).isTrue();
                assertThat(NpcChatService.EMOTIONS).contains(ex.emotion());
            }
        }
    }

    @Test
    @DisplayName("지금 세상: 섬 시계 · 날짜 · 주민 수 · 지금 있는 곳 · 오늘 한 일(누구와인지는 빼고)을 말 앞에 붙인다")
    void sceneAwareness() {
        FakeMemory memory = new FakeMemory(); // 2026-10-22T03:00Z = 서울 낮 12시, 목요일
        FakeLlm llm = new FakeLlm(m -> m.getLast().content().endsWith("명동 가자") ? reply("happy", "go_to", "myeongdong", "가자")
                : reply("happy", "none", "", "응"));
        NpcChatService s = service(llm, true, 20, new FakeStage(), memory);

        s.chat(ME, "rangi", new ChatRequest("안녕", List.of(), "19:40"));
        assertThat(llm.calls.getLast().getLast().content())
                .startsWith("(지금 세상: 저녁 7시 무렵 · 10월 22일 목요일 · 섬에 주민 3명 · 너는 지금 네 자리에 있음)");

        s.chat(ME, "rangi", new ChatRequest("명동 가자", List.of(), "아무거나", new NpcChatService.Trip("myeongdong", "walk")));
        s.chat(ME, "rangi", new ChatRequest("여기 어디야?", List.of(), null));
        String now = llm.calls.getLast().getLast().content();
        assertThat(now).contains("한낮 12시 무렵", "너는 지금 명동 앞에 있음", "오늘 있었던 일: 조금 전 누군가와 명동에 다녀왔음")
                .doesNotContain("주민하나와");

        s.chat(ME, "rangi", say("너 몇 살이야?")); // 시간 · 오늘 · 주변을 묻지 않으면 있는 곳만 (상관없는 말에 "지금은 낮인데"를 끼워 넣지 않게)
        assertThat(llm.calls.getLast().getLast().content()).startsWith("(지금 세상: 너는 지금 명동 앞에 있음)").doesNotContain("12시", "섬에 주민");

        memory.now = memory.now.plus(Duration.ofMinutes(5)); // 명소에서 돌아온 뒤
        s.chat(ME, "rangi", say("안녕"));
        assertThat(llm.calls.getLast().getLast().content()).contains("너는 지금 네 자리에 있음", "조금 전 누군가와 명동에 다녀왔음");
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
