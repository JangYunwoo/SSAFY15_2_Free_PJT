package com.ssafy.seoulisland.story;

import java.time.Instant;
import java.util.List;

public final class MainStoryDtos {
    private MainStoryDtos() {}

    public record StepCompletion(int chapter, String stepCode, Instant completedAt) {}

    public record Phase(int chapter, String code, String title, String status) {}

    public record Reward(String code, String type, Long amount, Instant claimedAt) {}
    public record SideMission(String code, String title, String objective, String status, Long rewardCoins) {}

    public record Snapshot(
            boolean enabled,
            boolean enrolled,
            int version,
            String enrollmentType,
            String status,
            int currentChapter,
            String currentStep,
            int consecutiveFailures,
            int assistLevel,
            Instant startedAt,
            Instant completedAt,
            List<StepCompletion> completedSteps,
            List<Phase> phases,
            List<String> unlockedContent,
            List<Reward> claimedRewards,
            List<Integer> pendingCompletionChapters,
            List<SideMission> sideMissions,
            long coinBalance,
            boolean kimssafyTutorialEnabled) {
        static Snapshot disabled() {
            return new Snapshot(false, false, 1, null, null, 0, null, 0, 0, null, null,
                    List.of(), List.of(), List.of(), List.of(), List.of(), List.of(), 0, false);
        }

        static Snapshot available(boolean tutorialEnabled) {
            return new Snapshot(true, false, 1, null, null, 0, null, 0, 0, null, null,
                    List.of(), List.of(), List.of(), List.of(), List.of(), List.of(), 0, tutorialEnabled);
        }
    }
}
