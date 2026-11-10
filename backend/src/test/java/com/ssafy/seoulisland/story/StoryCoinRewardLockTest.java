package com.ssafy.seoulisland.story;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.stream.Stream;

import org.junit.jupiter.api.Test;

/**
 * 스토리 냥 보상 잠금 (main-story-v2.md 7-1 · 0-9 S1 의 뒤를 잇는다).
 * 2026-11-06 에 옛 메인 스토리 진행(StoryProgressionService)과 본편 완료 확정을 없앴다 — 스토리는 이제 냥을 하나도 주지 않는다.
 * 예전에 보낸 서울시청 지원금 메일은 MailService 가 그대로 받게 해 준다 (여기서는 새로 보내지 않는지만 본다).
 * 스토리 코드에 냥 지급(MAIN_STORY_REWARD 원장 · 보상 기록 쓰기 · 스토리 냥 메일)을 다시 넣으면 이 테스트가 깨진다.
 */
// Value: protects=the removed main story pays no coins any more; fails_when=story code writes a MAIN_STORY_REWARD ledger row, a reward claim, a story coin mail or touches coin_balance; why_new=stage 2 removed story progression and its rewards; seam=source of the story package; no_claim=already-sent city hall mails (MailService tests)
class StoryCoinRewardLockTest {
    private static final Path STORY = Path.of("src/main/java/com/ssafy/seoulisland/story");

    @Test
    void storyCodeGrantsNoCoins() throws IOException {
        List<Path> sources;
        try (Stream<Path> files = Files.walk(STORY)) {
            sources = files.filter(p -> p.toString().endsWith(".java")).toList();
        }
        assertThat(sources).isNotEmpty();
        assertThat(STORY.resolve("StoryProgressionService.java")).doesNotExist();
        for (Path file : sources) {
            String src = Files.readString(file, StandardCharsets.UTF_8);
            assertThat(src).as(file.getFileName().toString())
                    .doesNotContain("INSERT INTO coin_transactions")
                    .doesNotContain("INSERT INTO main_story_reward_claims")
                    .doesNotContain("coin_balance=coin_balance+")
                    .doesNotContain("CoinReasonType.MAIN_STORY_REWARD")
                    .doesNotContain("sendCoins(")
                    .doesNotContain("Kind.STORY_REWARD");
        }
    }
}
