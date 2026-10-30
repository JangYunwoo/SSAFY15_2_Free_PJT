package com.ssafy.seoulisland.farm;

import java.time.Instant;

import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 텃밭 칸 성장 규칙 (서버 시간 · 조회할 때 계산, DB 없음).
 *
 * <pre>
 * 저장 상태: cropCode(null = 빈 칸) · stage(0..N) · stageReadyAt(null = 물 기다림)
 * N        = stageSeconds.length (작물 단계 수, 1 이상)
 *
 * 유효 단계  = stageReadyAt != null && now >= stageReadyAt ? stage + 1 : stage   (한 번에 최대 한 단계)
 * 수확 가능  = 유효 단계 == N
 * 물 필요    = 심었고 · 수확 가능 아님 · (타이머 없음 또는 타이머 끝남)
 * 물주기     = 유효 단계를 저장하고 stageReadyAt = now + duration(stageSeconds[유효 단계])
 * 심기       = 빈 칸만. stage 0 · 타이머 없음 (첫 물을 줘야 자라기 시작)
 * 비료       = 타이머가 돌고 있는 칸만. stageReadyAt = now (지금 단계가 바로 끝남 → 다음 물 · 수확)
 * 수확       = 수확 가능한 칸만. 빈 칸으로
 * </pre>
 *
 * 첫 작물(quickStart) = 아직 한 번도 수확해 본 적 없는 주민의 첫 물주기: 마지막 단계 타이머(seconds)만 남기고 바로 그 단계로
 *            → 물 한 번 · seconds 뒤 수확 (튜토리얼이 빨리 끝나게, FarmService 가 판단)
 *
 * 물을 안 주면 멈출 뿐 죽지 않는다. 시연 배속(timeScale)은 물을 줄 때 타이머 길이에만 쓴다
 * — 배속을 바꿔도 이미 돌고 있는 타이머는 그대로다.
 */
public final class FarmGrowth {
    private FarmGrowth() {}

    /** 저장된 칸 상태. */
    public record Plot(String cropCode, int stage, Instant stageReadyAt) {
        public static final Plot EMPTY = new Plot(null, 0, null);

        public boolean empty() { return cropCode == null; }
    }

    /**
     * 조회 시점의 칸 상태.
     *
     * @param readyAt 다음 단계까지 타이머가 돌고 있으면 그 시각, 아니면 null
     */
    public record View(String cropCode, int stage, int stages, boolean needsWater, boolean harvestable, Instant readyAt) {
        public boolean empty() { return cropCode == null; }
    }

    public static View view(Plot plot, int[] stageSeconds, Instant now) {
        int stages = stages(stageSeconds);
        if (plot.empty()) return new View(null, 0, stages, false, false, null);
        int stage = effectiveStage(plot, stages, now);
        boolean harvestable = stage == stages;
        boolean running = plot.stageReadyAt() != null && now.isBefore(plot.stageReadyAt());
        return new View(plot.cropCode(), stage, stages, !harvestable && !running, harvestable, running ? plot.stageReadyAt() : null);
    }

    public static Plot plant(Plot plot, String cropCode) {
        if (cropCode == null || cropCode.isBlank()) throw new IllegalArgumentException("cropCode");
        if (!plot.empty()) throw new ApiProblem(409, "FARM_PLOT_OCCUPIED", "이미 작물이 자라고 있는 칸이에요.");
        return new Plot(cropCode, 0, null);
    }

    public static Plot water(Plot plot, int[] stageSeconds, double timeScale, Instant now) {
        View v = view(plot, stageSeconds, now);
        if (!v.needsWater()) throw new ApiProblem(409, "FARM_WATER_NOT_NEEDED", "지금은 물을 줄 필요가 없어요.");
        return new Plot(plot.cropCode(), v.stage(), now.plusSeconds(duration(stageSeconds[v.stage()], timeScale)));
    }

    /**
     * 첫 작물 빨리 키우기: 심고 아직 물을 한 번도 안 준 칸에 물을 주면 마지막 단계(N-1)로 올리고 seconds 뒤 다 자라게 한다.
     * 물을 줄 수 없는 칸이면 water 와 같은 409.
     */
    public static Plot quickStart(Plot plot, int[] stageSeconds, long seconds, Instant now) {
        View v = view(plot, stageSeconds, now);
        if (!v.needsWater()) throw new ApiProblem(409, "FARM_WATER_NOT_NEEDED", "지금은 물을 줄 필요가 없어요.");
        if (seconds <= 0) throw new IllegalArgumentException("quick start seconds must be positive");
        return new Plot(plot.cropCode(), v.stages() - 1, now.plusSeconds(seconds));
    }

    /** 비료: 자라는 중(타이머가 돌고 있음)인 칸의 지금 단계를 바로 끝낸다. 물을 기다리거나 다 자란 칸이면 409. */
    public static Plot fertilize(Plot plot, int[] stageSeconds, Instant now) {
        if (view(plot, stageSeconds, now).readyAt() == null)
            throw new ApiProblem(409, "FARM_FERTILIZER_NOT_NEEDED", "자라는 중인 칸에만 비료를 줄 수 있어요.");
        return new Plot(plot.cropCode(), plot.stage(), now);
    }

    public static Plot harvest(Plot plot, int[] stageSeconds, Instant now) {
        if (!view(plot, stageSeconds, now).harvestable()) throw new ApiProblem(409, "FARM_NOT_HARVESTABLE", "아직 수확할 수 없어요.");
        return Plot.EMPTY;
    }

    /** 배속을 적용한 단계 시간 (초, 올림, 최소 1초). */
    public static long duration(int seconds, double timeScale) {
        if (seconds <= 0) throw new IllegalArgumentException("stage seconds must be positive");
        if (!(timeScale > 0) || Double.isInfinite(timeScale)) throw new IllegalArgumentException("timeScale must be positive");
        return Math.max(1, (long) Math.ceil(seconds / timeScale));
    }

    static int effectiveStage(Plot plot, int stages, Instant now) {
        if (plot.stage() < 0 || plot.stage() > stages) throw new IllegalStateException("stage out of range: " + plot.stage());
        boolean done = plot.stageReadyAt() != null && !now.isBefore(plot.stageReadyAt());
        return Math.min(stages, plot.stage() + (done ? 1 : 0));
    }

    static int stages(int[] stageSeconds) {
        if (stageSeconds == null || stageSeconds.length == 0) throw new IllegalArgumentException("crop needs at least one stage");
        return stageSeconds.length;
    }
}
