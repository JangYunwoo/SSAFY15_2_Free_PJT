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

    /**
     * 지금 단계의 숫자 진행률 (임무 카드 "현재 / 목표"). 1막 순수입 · 첫 차 저축은 current = 순수입,
     * 유지비 정산은 current = 지금 잔액, target = 이번 주 유지비 + 남길 잔액, bill = 이번 주 유지비 (이미 냈으면 settled).
     * 첫 집 대출 상환(REPAY_STORY_LOAN, 상환 비율 설정이 0 보다 클 때만)은 current = 갚은 원금, target = 갚아야 할 원금, settled = 통과.
     * sources · sourcesTarget 은 1막의 서로 다른 수입 원장 수 (그 밖은 null).
     */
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
            /* 4/4 농사(TRY_FARMING) 안 세부 순서: FUND → LAND → SEEDS → PLANT → HARVEST(물 주기 완료). 그 밖의 단계는 null */
            String farmingStep,
            /* 맛보기(하루 1판 · 보상 · 랭킹 없음)를 지원하는 콘텐츠 코드 (ContentTiers.TASTE_CONTENT) */
            List<String> tasteContent,
            /* 오늘(한국시간 오전 5시 기준) 맛보기를 이미 쓴 콘텐츠 코드 */
            List<String> tastedToday,
            /* 지금 단계의 숫자 진행률 (1막 순수입 · 첫 차 저축 · 유지비 정산 · 첫 집 대출 상환). 그 밖의 단계는 null */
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
