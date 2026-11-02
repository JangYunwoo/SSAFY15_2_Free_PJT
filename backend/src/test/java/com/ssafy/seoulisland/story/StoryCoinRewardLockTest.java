package com.ssafy.seoulisland.story;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.junit.jupiter.api.Test;

/**
 * 스토리 냥 합계 고정 (main-story-v2.md 7-1 · 0-9 S1).
 * v2 단계를 늘려도 스토리가 주는 냥은 v1 과 같아야 한다. 새 냥 보상을 넣으면 이 테스트가 깨진다 —
 * 단계 보상은 냥이 아닌 것(친밀도 · 칭호 · 추억 조각)으로 준다.
 */
// Value: protects=story coin economy stays at the v1 total while v2 adds steps; fails_when=a story step adds, removes or resizes a coin reward; why_new=S1 introduces the lock before later steps; seam=source of StoryProgressionService; no_claim=reward timing (covered by MainStorySixPhasePostgresTest)
class StoryCoinRewardLockTest {
    private static final Path SOURCE = Path.of("src/main/java/com/ssafy/seoulisland/story/StoryProgressionService.java");
    private static final Map<String, Long> EXPECTED = Map.of(
            "SEOUL_ARRIVAL_BONUS", 1_000L,
            "ACT1_C_EXPERIENCE", 100L,
            "ACT2_B_EXPERIENCE", 300L,
            "ACT3_A_CORE_LOOP", 1_000L,
            "SIDE_CASINO_BONUS", 250L,
            "FARM_STARTER_FUND", 520L);

    @Test
    void storyCoinRewardsAreExactlyTheV1Set() throws IOException {
        String src = Files.readString(SOURCE, StandardCharsets.UTF_8);
        Map<String, String> constants = new HashMap<>();
        Matcher c = Pattern.compile("static final (?:long|String) (\\w+) = ([^;]+);").matcher(src);
        while (c.find()) constants.put(c.group(1), c.group(2).trim());

        Map<String, Long> granted = new LinkedHashMap<>();
        Matcher r = Pattern.compile("rewardCoins\\(\\s*playerId\\s*,\\s*([^,]+?)\\s*,\\s*([^)]+?)\\s*\\);").matcher(src);
        while (r.find()) granted.merge(text(r.group(1), constants), number(r.group(2), constants), Long::sum);
        // 서울 정착 지원금 · 생활 정착 지원금은 지갑이 아니라 메일로 알리고 서울시청 민원실에서 받는다 (cityHallCoins)
        int mails = count(src, "mail.sendCoins(");
        assertThat(mails).as("story coin mails (cityHallCoins 한 곳)").isEqualTo(1);
        assertThat(src).contains("mail.sendCoins(playerId, MailService.Kind.STORY_REWARD");
        Matcher h = Pattern.compile("cityHallCoins\\(\\s*playerId\\s*,\\s*(\"[^\"]+\")\\s*,\\s*(\\w+)\\s*,").matcher(src);
        while (h.find()) granted.merge(text(h.group(1), constants), number(h.group(2), constants), Long::sum);

        assertThat(granted).containsExactlyInAnyOrderEntriesOf(EXPECTED);
        assertThat(granted.values().stream().mapToLong(Long::longValue).sum()).isEqualTo(3_170L);
    }

    @Test
    void constantsMatchTheLockedAmounts() {
        assertThat(StoryProgressionService.ACT1_C_EXPERIENCE_BELLS).isEqualTo(100);
        assertThat(StoryProgressionService.ACT2_B_EXPERIENCE_BELLS).isEqualTo(300);
        assertThat(StoryProgressionService.ACT3_A_CORE_LOOP_BELLS).isEqualTo(1_000);
    }

    private static String text(String expr, Map<String, String> constants) {
        String v = expr.startsWith("\"") ? expr : constants.getOrDefault(expr, expr);
        return v.replace("\"", "");
    }

    private static long number(String expr, Map<String, String> constants) {
        String v = constants.getOrDefault(expr, expr).replace("_", "").replace("L", "");
        return Long.parseLong(v);
    }

    private static int count(String src, String needle) {
        int n = 0;
        for (int i = src.indexOf(needle); i >= 0; i = src.indexOf(needle, i + 1)) n++;
        return n;
    }
}
