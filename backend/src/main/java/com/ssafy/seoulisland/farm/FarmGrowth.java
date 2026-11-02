package com.ssafy.seoulisland.farm;

import java.time.Instant;

import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 텃밭 칸 성장 규칙 (서버 시간 · 조회할 때 계산, DB 없음).
 *
 * <pre>
 * 저장 상태: cropCode(null = 빈 칸) · stage(물을 줄 때의 단계, 0..N-1) · stageReadyAt(= 다 자라는 시각, null = 물 기다림)
 * N        = stageSeconds.length (작물 단계 수, 1 이상)
 *
 * 물주기     = 심은 뒤 한 번만. stageReadyAt = now + (남은 단계 시간의 합) → 그 뒤로는 물 없이 수확까지 자란다
 * 유효 단계  = 타이머 없음 → stage · 다 자람(now >= stageReadyAt) → N
 *              그 밖 → 남은 시간으로 센 단계 (마지막 단계 시간 안이면 N-1, 그 앞 단계까지 합 안이면 N-2 …), stage 보다 작아지지 않음
 * 수확 가능  = 유효 단계 == N
 * 물 필요    = 심었고 · 타이머 없음 (아직 물을 한 번도 안 줌)
 * 심기       = 빈 칸만. stage 0 · 타이머 없음 (첫 물을 줘야 자라기 시작)
 * 비료       = 심었고 아직 다 자라지 않은 칸 (물 주기 전도 됨). 남은 시간과 상관없이 바로 다 자란다 → 수확
 * 수확       = 수확 가능한 칸만. 빈 칸으로
 * </pre>
 *
 * 첫 작물(quickStart) = 아직 한 번도 수확해 본 적 없는 주민의 첫 물주기: 마지막 단계(N-1)로 올리고 seconds 뒤 다 자람
 *            → 물 한 번 · seconds 뒤 수확 (튜토리얼이 빨리 끝나게, FarmService 가 판단)
 *
 * 물을 안 주면 심은 채로 멈출 뿐 죽지 않는다. 시연 배속(timeScale)은 물을 줄 때 다 자라는 시각에 쓰고,
 * 조회할 때는 단계 경계를 나누는 데만 쓴다 — 배속을 바꿔도 이미 정해진 다 자라는 시각은 그대로다.
 */
public final class FarmGrowth {
    private FarmGrowth() {}

    /** 저장된 칸 상태. stageReadyAt = 다 자라는 시각. */
    public record Plot(String cropCode, int stage, Instant stageReadyAt) {
        public static final Plot EMPTY = new Plot(null, 0, null);

        public boolean empty() { return cropCode == null; }
    }

    /**
     * 조회 시점의 칸 상태.
     *
     * @param readyAt   자라는 중이면 다음 단계로 넘어가는 시각 (화면을 다시 불러올 때), 아니면 null
     * @param harvestAt 자라는 중이면 다 자라는 시각, 아니면 null
     */
    public record View(String cropCode, int stage, int stages, boolean needsWater, boolean harvestable, Instant readyAt, Instant harvestAt) {
        public boolean empty() { return cropCode == null; }
    }

    public static View view(Plot plot, int[] stageSeconds, Instant now) {
        return view(plot, stageSeconds, 1, now);
    }

    public static View view(Plot plot, int[] stageSeconds, double timeScale, Instant now) {
        int stages = stages(stageSeconds);
        if (plot.empty()) return new View(null, 0, stages, false, false, null, null);
        int stage = effectiveStage(plot, stageSeconds, timeScale, now);
        boolean harvestable = stage == stages;
        boolean running = plot.stageReadyAt() != null && !harvestable;
        Instant next = running ? plot.stageReadyAt().minusSeconds(remainingSeconds(stageSeconds, stage + 1, timeScale)) : null;
        return new View(plot.cropCode(), stage, stages, plot.stageReadyAt() == null, harvestable, next, running ? plot.stageReadyAt() : null);
    }

    public static Plot plant(Plot plot, String cropCode) {
        if (cropCode == null || cropCode.isBlank()) throw new IllegalArgumentException("cropCode");
        if (!plot.empty()) throw new ApiProblem(409, "FARM_PLOT_OCCUPIED", "이미 작물이 자라고 있는 칸이에요.");
        return new Plot(cropCode, 0, null);
    }

    /** 물주기 (심은 뒤 한 번): 지금 단계부터 마지막 단계까지 이어서 자라게 다 자라는 시각을 정한다. */
    public static Plot water(Plot plot, int[] stageSeconds, double timeScale, Instant now) {
        View v = view(plot, stageSeconds, timeScale, now);
        if (!v.needsWater()) throw new ApiProblem(409, "FARM_WATER_NOT_NEEDED", "지금은 물을 줄 필요가 없어요.");
        return new Plot(plot.cropCode(), v.stage(), now.plusSeconds(remainingSeconds(stageSeconds, v.stage(), timeScale)));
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

    /** 비료: 심었고 아직 다 자라지 않은 칸을 남은 시간과 상관없이 바로 다 자라게 한다. 빈 칸 · 다 자란 칸이면 409. */
    public static Plot fertilize(Plot plot, int[] stageSeconds, Instant now) {
        View v = view(plot, stageSeconds, now);
        if (v.empty() || v.harvestable())
            throw new ApiProblem(409, "FARM_FERTILIZER_NOT_NEEDED", "자라는 중인 칸에만 비료를 줄 수 있어요.");
        return new Plot(plot.cropCode(), v.stages() - 1, now);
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

    /** from 단계부터 마지막 단계까지 배속을 적용한 시간의 합 (초). from == N 이면 0. */
    static long remainingSeconds(int[] stageSeconds, int from, double timeScale) {
        long sum = 0;
        for (int i = from; i < stageSeconds.length; i++) sum += duration(stageSeconds[i], timeScale);
        return sum;
    }

    static int effectiveStage(Plot plot, int[] stageSeconds, double timeScale, Instant now) {
        int stages = stages(stageSeconds);
        if (plot.stage() < 0 || plot.stage() > stages) throw new IllegalStateException("stage out of range: " + plot.stage());
        if (plot.stageReadyAt() == null) return plot.stage();
        if (!now.isBefore(plot.stageReadyAt())) return stages;
        long left = plot.stageReadyAt().getEpochSecond() - now.getEpochSecond() + (plot.stageReadyAt().getNano() > now.getNano() ? 1 : 0);
        int stage = stages - 1;
        for (long tail = duration(stageSeconds[stage], timeScale); stage > 0 && left > tail; tail += duration(stageSeconds[stage], timeScale)) stage--;
        return Math.max(plot.stage(), stage);
    }

    static int stages(int[] stageSeconds) {
        if (stageSeconds == null || stageSeconds.length == 0) throw new IllegalArgumentException("crop needs at least one stage");
        return stageSeconds.length;
    }
}
