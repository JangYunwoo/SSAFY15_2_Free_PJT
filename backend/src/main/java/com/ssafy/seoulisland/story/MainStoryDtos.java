package com.ssafy.seoulisland.story;

import java.time.Instant;
import java.util.List;
import java.util.Map;

public final class MainStoryDtos {
    private MainStoryDtos() {}

    public record StepCompletion(int chapter, String stepCode, Instant completedAt) {}

    public record Phase(int chapter, String code, String title, String status) {}

    public record Reward(String code, String type, Long amount, Instant claimedAt) {}
    public record SideMission(String code, String title, String objective, String status, Long rewardCoins) {}

    /** 예전 임무 카드 숫자 진행률. 2026-11-06 부터 스냅샷에 늘 null 로 내려간다 (응답 모양 호환용). */
    public record StepProgress(String step, long current, long target, Integer sources, Integer sourcesTarget, Long bill, boolean settled) {}

    /** 콘텐츠 등급 하나의 해금 상태. lockMessage 예: "1차 메인 완료 후 C급 해금" */
    public record TierStatus(boolean unlocked, String unlockAfter, String lockMessage) {}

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
            boolean kimssafyTutorialEnabled,
            int act,
            Map<String, TierStatus> contentTiers,
            List<String> missionContent,
            boolean contentTierGates,
            /* 예전 4/4 농사 세부 순서. 스토리 진행을 없앤 뒤(2026-11-06) 늘 null — 응답 모양만 남긴다 */
            String farmingStep,
            /* 맛보기(하루 1판 · 보상 · 랭킹 없음)를 지원하는 콘텐츠 코드 (ContentTiers.TASTE_CONTENT) */
            List<String> tasteContent,
            /* 오늘(한국시간 오전 5시 기준) 맛보기를 이미 쓴 콘텐츠 코드 */
            List<String> tastedToday,
            /* 예전 단계의 숫자 진행률. 스토리 진행을 없앤 뒤(2026-11-06) 늘 null — 응답 모양만 남긴다 */
            StepProgress stepProgress) {
        static Snapshot disabled() {
            return new Snapshot(false, false, 1, null, null, 0, null, 0, 0, null, null,
                    List.of(), List.of(), List.of(), List.of(), List.of(), List.of(), 0, false,
                    0, Map.of(), List.of(), false, null, List.of(), List.of(), null);
        }

        static Snapshot available(boolean tutorialEnabled) {
            return new Snapshot(true, false, 1, null, null, 0, null, 0, 0, null, null,
                    List.of(), List.of(), List.of(), List.of(), List.of(), List.of(), 0, tutorialEnabled,
                    0, Map.of(), List.of(), false, null, List.of(), List.of(), null);
        }
    }
}
