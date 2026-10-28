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
    void measuredModelScoresAndRulesTogetherSatisfyTheReservedPolicyCorpus() throws Exception {
        var report = tools.jackson.databind.json.JsonMapper.builder().build().readTree(
                java.nio.file.Files.readString(java.nio.file.Path.of("../chat-moderation/adapter/test-threshold-evaluation.json")));
        assertThat(report.path("predictions").size()).isEqualTo(405);
        for (var item : report.path("predictions")) {
            String text = item.path("text").asString();
            boolean abusive = item.path("probability").asDouble() >= report.path("threshold").asDouble()
                    || ChatProfanity.contains(text);
            assertThat(abusive).as(text).isEqualTo(item.path("expected").asBoolean());
        }
    }

    @Test
    void obfuscationAndLegacyInflectionsAreFlagged() {
        for (String text : List.of("시 발", "씨.발", "부 랄", "보.지", "fuxk야", "sex가", "ㅅ\u200bㅂ", "ᄉᄇ", "ｆｕｃｋ", "f.u.c.k", "F U C K", "sh1t", "fucking", "motherfuckers", "bitches", "assholes"))
            assertThat(ChatProfanity.contains(text)).as(text).isTrue();
    }
    @Test
    void ordinaryConversationAndSubstringsAreAllowed() {
        for (String text : List.of("안녕하세요", "저는 그렇게 생각하지 않아요", "시발점", "시발역에서 기차를 타요",
                "보지 마", "아직 보지 않았어요", "음식을 씹어서 먹어요", "애비뉴에서 만나요", "hello", "class",
                "assignment", "password", "compass", "seashells", "shelf", "classical", "Saturday", "cocktail",
                "assistant", "grass", "massive", "passage", "shining", "dictionary", "Nigeria", "documentary"))
            assertThat(ChatProfanity.contains(text)).as(text).isFalse();
    }
}
