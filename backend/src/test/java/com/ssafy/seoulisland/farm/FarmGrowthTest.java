package com.ssafy.seoulisland.farm;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Instant;

import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.farm.FarmGrowth.Plot;
import com.ssafy.seoulisland.mvp.ApiProblem;

/** 텃밭 칸 성장 규칙 (DB 없이). */
class FarmGrowthTest {
    static final Instant T0 = Instant.parse("2026-10-22T00:00:00Z");
    static final int[] LETTUCE = {120, 180, 240};

    static void assertProblem(Runnable call, String code) {
        assertThatThrownBy(call::run).isInstanceOf(ApiProblem.class)
            .satisfies(e -> {
                assertThat(((ApiProblem) e).status()).isEqualTo(409);
                assertThat(((ApiProblem) e).code()).isEqualTo(code);
            });
    }

    @Test void an_empty_plot_needs_nothing_and_cannot_be_harvested() {
        var v = FarmGrowth.view(Plot.EMPTY, LETTUCE, T0);
        assertThat(v.empty()).isTrue();
        assertThat(v.needsWater()).isFalse();
        assertThat(v.harvestable()).isFalse();
        assertThat(v.stages()).isEqualTo(3);
        assertProblem(() -> FarmGrowth.water(Plot.EMPTY, LETTUCE, 1, T0), "FARM_WATER_NOT_NEEDED");
        assertProblem(() -> FarmGrowth.harvest(Plot.EMPTY, LETTUCE, T0), "FARM_NOT_HARVESTABLE");
    }

    @Test void planting_starts_at_stage_zero_waiting_for_the_first_water() {
        var p = FarmGrowth.plant(Plot.EMPTY, "LETTUCE");
        var v = FarmGrowth.view(p, LETTUCE, T0);
        assertThat(v.cropCode()).isEqualTo("LETTUCE");
        assertThat(v.stage()).isZero();
        assertThat(v.needsWater()).isTrue();
        assertThat(v.readyAt()).isNull();
        assertProblem(() -> FarmGrowth.plant(p, "TOMATO"), "FARM_PLOT_OCCUPIED");
    }

    @Test void without_water_a_plant_never_grows_and_never_dies() {
        var p = FarmGrowth.plant(Plot.EMPTY, "LETTUCE");
        var v = FarmGrowth.view(p, LETTUCE, T0.plusSeconds(30L * 24 * 3600));
        assertThat(v.stage()).isZero();
        assertThat(v.needsWater()).isTrue();
        assertThat(v.empty()).isFalse();
    }

    @Test void one_watering_grows_every_stage_and_flips_exactly_at_each_boundary() {
        var p = FarmGrowth.water(FarmGrowth.plant(Plot.EMPTY, "LETTUCE"), LETTUCE, 1, T0);
        assertThat(p.stageReadyAt()).as("다 자라는 시각 = 단계 시간의 합").isEqualTo(T0.plusSeconds(540));

        var before = FarmGrowth.view(p, LETTUCE, T0.plusSeconds(119));
        assertThat(before.stage()).isZero();
        assertThat(before.needsWater()).isFalse();
        assertThat(before.readyAt()).as("다음 단계").isEqualTo(T0.plusSeconds(120));
        assertThat(before.harvestAt()).isEqualTo(T0.plusSeconds(540));
        assertProblem(() -> FarmGrowth.water(p, LETTUCE, 1, T0.plusSeconds(119)), "FARM_WATER_NOT_NEEDED");

        var second = FarmGrowth.view(p, LETTUCE, T0.plusSeconds(120));
        assertThat(second.stage()).as("now == 경계 이면 다음 단계").isEqualTo(1);
        assertThat(second.needsWater()).as("다음 단계도 물 없이").isFalse();
        assertThat(second.readyAt()).isEqualTo(T0.plusSeconds(300));
        assertProblem(() -> FarmGrowth.water(p, LETTUCE, 1, T0.plusSeconds(120)), "FARM_WATER_NOT_NEEDED");

        var third = FarmGrowth.view(p, LETTUCE, T0.plusSeconds(300));
        assertThat(third.stage()).isEqualTo(2);
        assertThat(third.readyAt()).isEqualTo(T0.plusSeconds(540));
        assertThat(FarmGrowth.view(p, LETTUCE, T0.plusSeconds(539)).harvestable()).isFalse();
    }

    @Test void a_long_absence_after_one_watering_leaves_a_ripe_crop() {
        var p = FarmGrowth.water(FarmGrowth.plant(Plot.EMPTY, "LETTUCE"), LETTUCE, 1, T0);
        var v = FarmGrowth.view(p, LETTUCE, T0.plusSeconds(7L * 24 * 3600));
        assertThat(v.stage()).isEqualTo(3);
        assertThat(v.harvestable()).as("다 자라도 시들지 않음").isTrue();
        assertThat(v.needsWater()).isFalse();
        assertThat(v.readyAt()).isNull();
        assertThat(v.harvestAt()).isNull();
    }

    @Test void one_watering_makes_lettuce_harvestable_and_harvest_empties_the_plot() {
        var p = FarmGrowth.water(FarmGrowth.plant(Plot.EMPTY, "LETTUCE"), LETTUCE, 1, T0);
        Instant now = T0.plusSeconds(120 + 180 + 240);
        var ripe = FarmGrowth.view(p, LETTUCE, now);
        assertThat(ripe.stage()).isEqualTo(3);
        assertThat(ripe.harvestable()).isTrue();
        assertThat(ripe.needsWater()).as("다 자라면 물 필요 없음").isFalse();
        assertProblem(() -> FarmGrowth.water(p, LETTUCE, 1, now), "FARM_WATER_NOT_NEEDED");
        assertThat(FarmGrowth.harvest(p, LETTUCE, now)).isEqualTo(Plot.EMPTY);
    }

    @Test void harvesting_one_second_early_is_refused() {
        var p = new Plot("LETTUCE", 0, T0.plusSeconds(240));
        assertProblem(() -> FarmGrowth.harvest(p, LETTUCE, T0.plusSeconds(239)), "FARM_NOT_HARVESTABLE");
        assertThat(FarmGrowth.harvest(p, LETTUCE, T0.plusSeconds(240))).isEqualTo(Plot.EMPTY);
    }

    @Test void a_single_stage_crop_goes_from_sprout_straight_to_ripe() {
        int[] radish = {60};
        var p = FarmGrowth.water(FarmGrowth.plant(Plot.EMPTY, "RADISH"), radish, 1, T0);
        assertThat(FarmGrowth.view(p, radish, T0.plusSeconds(59)).harvestable()).isFalse();
        var v = FarmGrowth.view(p, radish, T0.plusSeconds(60));
        assertThat(v.stage()).isEqualTo(1);
        assertThat(v.harvestable()).isTrue();
    }

    @Test void quick_start_takes_the_first_water_straight_to_the_last_stage_and_ripens_after_the_given_seconds() {
        var planted = FarmGrowth.plant(Plot.EMPTY, "LETTUCE");
        var p = FarmGrowth.quickStart(planted, LETTUCE, 30, T0);
        assertThat(p.stage()).isEqualTo(2);
        assertThat(p.stageReadyAt()).isEqualTo(T0.plusSeconds(30));
        var growing = FarmGrowth.view(p, LETTUCE, T0.plusSeconds(29));
        assertThat(growing.needsWater()).as("기다리는 동안 물 필요 없음").isFalse();
        assertThat(growing.harvestable()).isFalse();
        assertThat(FarmGrowth.view(p, LETTUCE, T0.plusSeconds(30)).harvestable()).as("물 한 번 · 30초 뒤 수확").isTrue();
        assertThat(FarmGrowth.harvest(p, LETTUCE, T0.plusSeconds(30))).isEqualTo(Plot.EMPTY);
        assertProblem(() -> FarmGrowth.quickStart(p, LETTUCE, 30, T0), "FARM_WATER_NOT_NEEDED");
        assertProblem(() -> FarmGrowth.quickStart(Plot.EMPTY, LETTUCE, 30, T0), "FARM_WATER_NOT_NEEDED");
    }

    @Test void fertilizer_ripens_a_planted_crop_at_once_whatever_time_is_left() {
        assertProblem(() -> FarmGrowth.fertilize(Plot.EMPTY, LETTUCE, T0), "FARM_FERTILIZER_NOT_NEEDED");

        var planted = FarmGrowth.plant(Plot.EMPTY, "LETTUCE");
        var dry = FarmGrowth.fertilize(planted, LETTUCE, T0);
        assertThat(FarmGrowth.view(dry, LETTUCE, T0).harvestable()).as("물 주기 전에도 바로 다 자람").isTrue();

        var p = FarmGrowth.fertilize(FarmGrowth.water(planted, LETTUCE, 1, T0), LETTUCE, T0.plusSeconds(10));
        var v = FarmGrowth.view(p, LETTUCE, T0.plusSeconds(10));
        assertThat(v.harvestable()).as("530초가 남아 있어도 바로 수확").isTrue();
        assertThat(v.needsWater()).isFalse();
        assertThat(v.readyAt()).isNull();
        assertProblem(() -> FarmGrowth.fertilize(p, LETTUCE, T0.plusSeconds(10)), "FARM_FERTILIZER_NOT_NEEDED");
        assertThat(FarmGrowth.harvest(p, LETTUCE, T0.plusSeconds(10))).isEqualTo(Plot.EMPTY);
    }

    @Test void time_scale_shortens_new_timers_rounding_up_to_at_least_one_second() {
        assertThat(FarmGrowth.duration(120, 6)).isEqualTo(20);
        assertThat(FarmGrowth.duration(180, 6)).isEqualTo(30);
        assertThat(FarmGrowth.duration(100, 3)).as("올림").isEqualTo(34);
        assertThat(FarmGrowth.duration(1, 1000)).as("최소 1초").isEqualTo(1);
        assertThat(FarmGrowth.duration(240, 1)).isEqualTo(240);
        var p = FarmGrowth.water(FarmGrowth.plant(Plot.EMPTY, "LETTUCE"), LETTUCE, 6, T0);
        assertThat(p.stageReadyAt()).as("20 + 30 + 40").isEqualTo(T0.plusSeconds(90));
        assertThat(FarmGrowth.view(p, LETTUCE, 6, T0).readyAt()).isEqualTo(T0.plusSeconds(20));
        assertThat(FarmGrowth.view(p, LETTUCE, 6, T0.plusSeconds(50)).stage()).isEqualTo(2);
    }

    @Test void a_running_timer_keeps_its_end_time_when_the_scale_changes() {
        var p = FarmGrowth.water(FarmGrowth.plant(Plot.EMPTY, "LETTUCE"), LETTUCE, 1, T0);
        // 배속은 물을 줄 때 다 자라는 시각에 쓰므로, 배속을 바꿔 조회해도 다 자라는 시각은 그대로
        assertThat(FarmGrowth.view(p, LETTUCE, 6, T0.plusSeconds(60)).harvestAt()).isEqualTo(T0.plusSeconds(540));
    }

    @Test void bad_catalog_or_config_values_fail_loudly() {
        assertThatThrownBy(() -> FarmGrowth.view(Plot.EMPTY, new int[0], T0)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> FarmGrowth.duration(0, 1)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> FarmGrowth.duration(60, 0)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> FarmGrowth.duration(60, Double.NaN)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> FarmGrowth.plant(Plot.EMPTY, " ")).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> FarmGrowth.view(new Plot("LETTUCE", 4, null), LETTUCE, T0)).isInstanceOf(IllegalStateException.class);
    }
}
