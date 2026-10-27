package com.ssafy.seoulisland.onboarding;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public final class OnboardingDtos {
    private OnboardingDtos() {}

    public enum Status { NOT_STARTED, ACTIVE, SKIPPED, COMPLETED }
    public enum Step { MEET_KIMSSAFY, CREATE_VEHICLE, WAIT_GENERATION, RETRY_GENERATION, SAVE_VEHICLE, EQUIP_VEHICLE, COMPLETE_RACE, COMPLETED }
    public enum Action { START, OPEN_GARAGE, RETRY_GENERATION, SAVE_VEHICLE, EQUIP_VEHICLE, OPEN_RACING_CENTER, SKIP, RESTART }
    public record Evidence(UUID jobId, String jobStatus, Integer jobProgressPercent, UUID assetId,
            UUID worldId, Instant equippedAt, UUID raceId) {}
    public record Snapshot(int version, Status status, Step currentStep, Instant startedAt,
            Instant completedAt, Evidence evidence, List<Action> actions) {}
}
