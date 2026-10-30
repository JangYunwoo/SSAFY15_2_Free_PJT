package com.ssafy.seoulisland.island;
import static org.assertj.core.api.Assertions.assertThat;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.junit.jupiter.api.Test;

class ChatProfanityTest {
    @Test
    void everyUserProvidedEntryIsFlaggedIncludingCaseAndPunctuation() throws Exception {
        try (var input = getClass().getResourceAsStream("/moderation/profanity.txt")) {
            for (String term : new String(input.readAllBytes(), StandardCharsets.UTF_8).split("\\R")) {
                term = term.strip();
                if (term.isEmpty() || term.startsWith("[") || term.startsWith("#")) continue;
                assertThat(ChatProfanity.contains("메시지 «" + term + "» 를 받았어요")).as("quoted %s", term).isTrue();
                assertThat(ChatProfanity.contains(term)).as("dictionary entry %s", term).isTrue();
                assertThat(ChatProfanity.contains("! " + term.toUpperCase(java.util.Locale.ROOT) + " !"))
                        .as("case and punctuation: %s", term).isTrue();
            }
        }
    }
    @Test
    void obfuscationAndLegacyInflectionsAreFlagged() {
        for (String text : List.of("시 발", "씨.발", "부 랄", "보.지", "fuxk야", "sex가", "ㅅ\u200bㅂ", "ᄉᄇ", "ｆｕｃｋ", "f.u.c.k", "F U C K", "sh1t", "fucking", "motherfuckers", "bitches", "assholes",
                "ㅅ ㅂ", "ㅅ  ㅂ", "ㅅ.ㅂ", "ㅅ-ㅂ", "ㅅ_ㅂ", "ㅅ1ㅂ", "ㅅ2ㅂ", "ㅅ12ㅂ", "ㅅ 1 ㅂ", "ㅅ.1-ㅂ",
                "시1발", "시2발", "병1신", "개1새끼", "f1u2c3k"))
            assertThat(ChatProfanity.contains(text)).as(text).isTrue();
    }

    @Test
    void droppedFinalConsonantAndSoundVariantsAreFlagged() {
        // 실제로 뚫린 채팅: 씨바라라… (받침 뺀 씨바)
        for (String text : List.of("씨바라라라라라라라", "씨바", "씨 바", "씨1바", "시바 진짜", "쓰발", "띠발", "씨빨", "쉬발",
                "씨방새", "개쌔끼", "썅년", "십새끼"))
            assertThat(ChatProfanity.contains(text)).as(text).isTrue();
        assertThat(ChatProfanity.censor("씨바라라라라라라라").censored()).startsWith("**");
        for (String text : List.of("시바견 귀여워", "시바이누 키워요", "시 바 견"))
            assertThat(ChatProfanity.contains(text)).as(text).isFalse();
    }
    @Test
    void ordinaryConversationAndSubstringsAreAllowed() {
        for (String text : List.of("안녕하세요", "저는 그렇게 생각하지 않아요", "시발점", "시발역에서 기차를 타요",
                "보지 마", "아직 보지 않았어요", "음식을 씹어서 먹어요", "애비뉴에서 만나요", "hello", "class",
                "assignment", "password", "compass", "seashells", "shelf", "classical", "Saturday", "cocktail",
                "assistant", "grass", "massive", "passage", "shining", "dictionary", "Nigeria", "documentary",
                "보지 말자", "보지 못했어", "1번 출구", "2번 상점", "시즌1 보상", "ㅅ 1번"))
            assertThat(ChatProfanity.contains(text)).as(text).isFalse();
    }

    @Test
    void detectedRangesAreFullyReplacedAndOrdinaryTextRemains() {
        assertThat(ChatProfanity.censor("너 ㅅ1ㅂ 뭐야").censored()).isEqualTo("너 ** 뭐야");
        assertThat(ChatProfanity.censor("이런 병1신 같은 행동 하지 마").censored()).isEqualTo("이런 ** 같은 행동 하지 마");
        assertThat(ChatProfanity.censor("이런 병1신새끼 같은 행동 하지 마").censored()).isEqualTo("이런 ** 같은 행동 하지 마");
        assertThat(ChatProfanity.censor("ㅅ.1-ㅂ 그만 f1u2c3k now").censored()).isEqualTo("** 그만 ** now");
        assertThat(ChatProfanity.censor("너 병신 뭐야").censored()).isEqualTo("**");
    }
}
