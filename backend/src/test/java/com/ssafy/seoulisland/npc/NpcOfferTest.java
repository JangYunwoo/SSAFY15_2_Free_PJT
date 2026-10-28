package com.ssafy.seoulisland.npc;

import static com.ssafy.seoulisland.npc.NpcChatServiceTest.ME;
import static com.ssafy.seoulisland.npc.NpcChatServiceTest.reply;
import static com.ssafy.seoulisland.npc.NpcChatServiceTest.say;
import static com.ssafy.seoulisland.npc.NpcChatServiceTest.service;
import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.npc.NpcChatService.ChatReply;
import com.ssafy.seoulisland.npc.NpcChatServiceTest.FakeLlm;

/** 주민이 먼저 한 제안(부탁 · 같이 가기) → 고르기 두 버튼 (1025 TODO #8) */
class NpcOfferTest {

    static final List<String> QUEST = List.of(
            "부탁 하나 들어줄래?",
            "음, 마침 부탁할 게 있는데… 부탁해도 될까?",
            "시장에서 상추 좀 사다 줄래?",
            "이 편지 좀 몽실 사장한테 전해 줄 수 있어?",
            "나 좀 도와줄래? 일손이 모자라.",
            "심부름 하나 해 줄래?");
    static final List<String> TOGETHER = List.of(
            "좋아, 남산 같이 갈래?",
            "날씨 좋은데 같이 걸을까?",
            "우리 같이 놀러 가자!",
            "서울숲 가 볼래? 나무가 예뻐.",
            "심심하면 낚시 한 판 할래?",
            "같이 산책할까?");
    static final List<String> PLAIN = List.of(
            "응, 오늘은 바람이 시원하네.",
            "어제 남산 다녀왔어. 좋더라.",
            "도와줘서 고마워!",
            "필요하면 내가 도와줄게.",
            "다음에 같이 가자.",
            "오늘은 같이 못 가. 일이 많거든.",
            "남산 안 가 봤구나. 거기 야경이 예뻐.",
            "무슨 얘기 해 줄래?",
            "같이 가서 정말 좋았어요.");

    static final NpcIntent.Result CHAT = NpcIntent.of("요즘 뭐 해?");

    @Test
    @DisplayName("부탁 제안 → [수락하기(request)] [다음에 하기(end)] · 둘 다 누르면 대화를 닫음")
    void questOffer() {
        for (String speech : QUEST) {
            assertThat(NpcIntent.offer(CHAT, speech)).as(speech)
                    .extracting(NpcIntent.Button::action, NpcIntent.Button::label, NpcIntent.Button::close)
                    .containsExactly(org.assertj.core.groups.Tuple.tuple("request", "수락하기", true),
                            org.assertj.core.groups.Tuple.tuple("end", "다음에 하기", true));
        }
    }

    @Test
    @DisplayName("같이 가기 · 놀기 제안 → [같이 가기] [다음에 하기]: 명소면 go_walk · 놀이면 play · 없으면 follow")
    void togetherOffer() {
        for (String speech : TOGETHER) {
            List<NpcIntent.Button> b = NpcIntent.offer(CHAT, speech);
            assertThat(b).as(speech).extracting(NpcIntent.Button::label).containsExactly("같이 가기", "다음에 하기");
            assertThat(b).as(speech).allMatch(NpcIntent.Button::close);
            assertThat(b.get(1).action()).isEqualTo("end");
        }
        assertThat(NpcIntent.offer(CHAT, "좋아, 남산 같이 갈래?").getFirst()).satisfies(go -> {
            assertThat(go.action()).isEqualTo("go_walk");
            assertThat(go.place()).isEqualTo("namsan");
        });
        assertThat(NpcIntent.offer(CHAT, "심심하면 낚시 한 판 할래?").getFirst()).satisfies(go -> {
            assertThat(go.action()).isEqualTo("play");
            assertThat(go.game()).isEqualTo("fish");
        });
        assertThat(NpcIntent.offer(CHAT, "같이 산책할까?").getFirst().action()).isEqualTo("follow");
    }

    @Test
    @DisplayName("평범한 대답 · 미룸 · 거절 · 도움 약속엔 버튼이 붙지 않는다")
    void plainReplies() {
        for (String speech : PLAIN) {
            assertThat(NpcIntent.offerIn(speech)).as(speech).isNull();
            assertThat(NpcIntent.offer(CHAT, speech)).as(speech).isEmpty();
        }
    }

    @Test
    @DisplayName("플레이어가 먼저 같이 가자고 했거나 작별이면 원래 버튼 그대로")
    void playerIntentWins() {
        NpcIntent.Result go = NpcIntent.of("남산 가자");
        assertThat(NpcIntent.offer(go, "좋아, 남산 같이 갈래?")).isEqualTo(go.buttons());
        NpcIntent.Result bye = NpcIntent.of("잘 있어");
        assertThat(NpcIntent.offer(bye, "부탁 하나 들어줄래?")).isEmpty();
    }

    @Test
    @DisplayName("대화 모드 대답(POST /chat)에 제안 버튼이 붙는다")
    void chatReplyCarriesButtons() {
        FakeLlm llm = new FakeLlm(m -> reply("happy", "none", "", "마침 잘 왔어. 부탁 하나 들어줄래?"));
        ChatReply quest = service(llm, true, 20).chat(ME, "rangi", say("요즘 뭐 해?"));
        assertThat(quest.mode()).isEqualTo("talk");
        assertThat(quest.buttons()).extracting(NpcIntent.Button::action).containsExactly("request", "end");

        FakeLlm walk = new FakeLlm(m -> reply("happy", "none", "", "날씨 좋다. 서울숲 같이 갈래?"));
        ChatReply together = service(walk, true, 20).chat(ME, "rangi", say("오늘 날씨 어때?"));
        assertThat(together.buttons()).extracting(NpcIntent.Button::action, NpcIntent.Button::place)
                .containsExactly(org.assertj.core.groups.Tuple.tuple("go_walk", "seoulforest"), org.assertj.core.groups.Tuple.tuple("end", ""));

        FakeLlm plain = new FakeLlm(m -> reply("neutral", "none", "", "응, 오늘은 바람이 시원하네."));
        assertThat(service(plain, true, 20).chat(ME, "rangi", say("오늘 날씨 어때?")).buttons()).isEmpty();
    }
    @Test
    @DisplayName("따라오기: 플레이어 '따라와' · 주민 '따라갈게 · 데려가 줘' → [👍 알았어](follow, 닫기) · '안 따라갈래' · '다음에' 는 버튼 없음")
    void followConfirm() {
        NpcIntent.Result follow = NpcIntent.of("나 따라와");
        assertThat(follow.intent()).isEqualTo(NpcIntent.FOLLOW_ME);
        assertThat(follow.buttons().getFirst()).satisfies(b -> {
            assertThat(b.action()).isEqualTo("follow");
            assertThat(b.label()).isEqualTo(NpcIntent.FOLLOW_OK);
            assertThat(b.close()).isTrue();
        });
        assertThat(NpcIntent.offer(follow, "좋아, 따라갈게!")).isEqualTo(follow.buttons());
        for (String speech : List.of("좋아, 나도 따라갈게!", "따라가도 돼?", "심심했는데 나 좀 데려가 줘.", "그럼 내가 따라가 볼까?")) {
            List<NpcIntent.Button> b = NpcIntent.offer(CHAT, speech);
            assertThat(b).as(speech).extracting(NpcIntent.Button::label).containsExactly(NpcIntent.FOLLOW_OK, "다음에 하기");
            assertThat(b.getFirst().action()).as(speech).isEqualTo("follow");
            assertThat(b).as(speech).allMatch(NpcIntent.Button::close);
        }
        for (String speech : List.of("오늘은 안 따라갈래.", "다음에 따라갈게.", "지금은 못 따라가.")) {
            assertThat(NpcIntent.offer(CHAT, speech)).as(speech).isEmpty();
        }
    }
}

