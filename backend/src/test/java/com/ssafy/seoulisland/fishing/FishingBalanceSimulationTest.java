package com.ssafy.seoulisland.fishing;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.DoubleSupplier;

import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.fishing.FishingRules.Access;
import com.ssafy.seoulisland.fishing.FishingRules.Conditions;
import com.ssafy.seoulisland.fishing.FishingRules.Entry;

/**
 * 서버 추첨 엔진({@link FishingRules#draw})으로 1만 회씩 던져 경제 기준 안인지 본다 (scripts/fishing-balance-sim.mjs 와 같은 시간 모델).
 *
 * <ul>
 *   <li>육지(물가 4구역) 평균 시간당 순수입 9,000냥 ±10% (IncomeSource.FISHING), 모든 시간대 · 계절 · 미끼 조합에서</li>
 *   <li>배도 물가와 같은 어종 · 같은 등급 표 — 배는 수입이 아니라 바다로 나가는 재미 (배 · 미끼 비용을 뺀 뒤에도 0 보다 크다)</li>
 *   <li>등급 · 크기 분포가 설정값의 4σ 안</li>
 * </ul>
 */
class FishingBalanceSimulationTest {
    static final int DRAWS = 10_000;
    static final long SEED = 20261031L;
    static final double TARGET = 9000;

    record Scenario(String zone, Access access) {}

    static final List<Scenario> SCENARIOS = List.of(
            new Scenario("HAN_RIVER", Access.SHORE), new Scenario("SOUTH_COAST", Access.SHORE),
            new Scenario("WEST_TIDAL", Access.SHORE), new Scenario("EAST_COAST", Access.SHORE),
            new Scenario("SOUTH_COAST", Access.COASTAL_BOAT), new Scenario("WEST_TIDAL", Access.COASTAL_BOAT),
            new Scenario("JEJU_REEF", Access.OFFSHORE_BOAT), new Scenario("OFFSHORE", Access.OFFSHORE_BOAT));

    static final Map<Access, Double> OVERHEAD = Map.of(Access.SHORE, 0.10, Access.COASTAL_BOAT, 0.15, Access.OFFSHORE_BOAT, 0.20);
    // 출항권을 없애 배 비용은 0 (2026-11-02)
    static final Map<Access, Double> BOAT_COST = Map.of(Access.SHORE, 0.0, Access.COASTAL_BOAT, 0.0, Access.OFFSHORE_BOAT, 0.0);

    // 사람 조작 시간 모델 (worldSeaFishing.js 단계 시간, 중간 숙련)
    static final double[] CHARGE = {0.5, 1.2}, REACT = {0.3, 0.7}, IN_BAR = {0.45, 0.85};
    static final double FLY = 0.6, REEL_START = 0.3, REEL_GAIN = 0.3 / 1.5, REEL_LOSS = 0.22 / 1.5, IN_BAR_PENALTY = 0.25;
    static final double CLAIM = 0.3, RETRIEVE = 0.45, CAUGHT_SHOW = 1.8, FAIL_SHOW = 0.6, THINK = 0.5;

    final FishingRules rules = FishingRules.fromCatalogResource();

    static DoubleSupplier mulberry32(long seed) {
        int[] a = {(int) seed};
        return () -> {
            a[0] += 0x6d2b79f5;
            int t = a[0];
            t = (t ^ (t >>> 15)) * (t | 1);
            t ^= t + (t ^ (t >>> 7)) * (t | 61);
            return ((t ^ (t >>> 14)) & 0xffffffffL) / 4294967296.0;
        };
    }

    record Reel(boolean ok, double t) {}

    static Reel reel(double f) {
        double net = f * REEL_GAIN - (1 - f) * REEL_LOSS;
        if (net > 0.004) return new Reel(true, Math.min(30, (1 - REEL_START) / net));
        return new Reel(false, net < 0 ? Math.min(15, REEL_START / -net) : 15);
    }

    static double uni(DoubleSupplier rnd, double[] r) {
        return r[0] + (r[1] - r[0]) * rnd.getAsDouble();
    }

    record Result(double hourlyNet, Map<String, Integer> byGrade, Map<String, Integer> bySize, List<Entry> pool) {}

    /** 서버 추첨(어종 · 크기 · 판매가 · 입질 대기) + 사람 조작(반응 · 릴)을 같이 돌린다 */
    Result simulate(Conditions c, long seed) {
        DoubleSupplier rnd = mulberry32(seed);
        double[] wait = FishingRules.biteDelaySeconds(c.access());
        double seconds = 0, coins = 0;
        Map<String, Integer> byGrade = new HashMap<>(), bySize = new HashMap<>();
        List<Entry> pool = rules.pool(c); // 200종이라 매번 풀을 다시 만들면 CI 시간 제한(2분)을 넘는다
        for (int i = 0; i < DRAWS; i++) {
            FishingRules.Draw d = rules.draw(pool, rnd);
            byGrade.merge(d.species().grade(), 1, Integer::sum);
            bySize.merge(d.size().code(), 1, Integer::sum);
            seconds += uni(rnd, CHARGE) + FLY + uni(rnd, wait) + RETRIEVE + THINK;
            double window = 0.85 - 0.3 * d.species().difficulty();
            double react = uni(rnd, REACT);
            if (react > window) {
                seconds += window + FAIL_SHOW;
                continue;
            }
            seconds += react;
            Reel r = reel(uni(rnd, IN_BAR) - IN_BAR_PENALTY * d.species().difficulty());
            seconds += r.t();
            if (!r.ok()) {
                seconds += FAIL_SHOW;
                continue;
            }
            seconds += CLAIM + CAUGHT_SHOW;
            coins += d.salePrice();
        }
        double hours = seconds / 3600 / (1 - OVERHEAD.get(c.access()));
        return new Result(coins / hours - BOAT_COST.get(c.access()), byGrade, bySize, pool);
    }

    @Test
    void catalog_has_50_species_with_existing_codes_and_valid_tables() {
        assertThat(rules.validate()).isEmpty();
        assertThat(rules.species()).hasSize(200);
        assertThat(rules.species()).extracting(FishingRules.Species::code)
                .contains("MINNOW", "ANCHOVY", "JACK_MACKEREL", "MACKEREL", "ROCKFISH", "SEA_BREAM");
        // 비싼 순 = 순위 순, 등급끼리도 순서대로
        List<FishingRules.Species> sorted = new ArrayList<>(rules.species());
        sorted.sort((a, b) -> Integer.compare(a.rank(), b.rank()));
        for (int i = 1; i < sorted.size(); i++) {
            assertThat(sorted.get(i - 1).price()).isGreaterThanOrEqualTo(sorted.get(i).price());
            assertThat(FishingRules.GRADES.indexOf(sorted.get(i - 1).grade())).isLessThanOrEqualTo(FishingRules.GRADES.indexOf(sorted.get(i).grade()));
        }
    }

    @Test
    void every_pool_sums_to_one_and_respects_access() {
        for (Scenario sc : SCENARIOS)
            for (String season : FishingRules.SEASONS)
                for (String bait : FishingRules.BAITS.keySet())
                    for (boolean night : new boolean[] {false, true}) {
                        List<Entry> pool = rules.pool(new Conditions(sc.zone(), sc.access(), night, season, bait));
                        assertThat(pool).isNotEmpty();
                        assertThat(pool.stream().mapToDouble(Entry::p).sum()).isCloseTo(1.0, org.assertj.core.data.Offset.offset(1e-9));
                        assertThat(pool).allMatch(e -> sc.access().catches(e.species()) && e.species().zones().contains(sc.zone()));
                    }
        // S+ 는 바다에서만, 아주 드물게 (2%). 고급(S+ · S · A) 합은 강 · 바다 모두 45%
        for (String zone : List.of("HAN_RIVER", "SOUTH_COAST", "JEJU_REEF")) {
            List<Entry> pool = rules.pool(new Conditions(zone, Access.SHORE, false, "SUMMER", "BASIC"));
            double high = pool.stream().filter(e -> List.of("S+", "S", "A").contains(e.species().grade())).mapToDouble(Entry::p).sum();
            double legend = pool.stream().filter(e -> e.species().grade().equals("S+")).mapToDouble(Entry::p).sum();
            assertThat(high).as(zone + " 고급").isCloseTo(0.45, org.assertj.core.data.Offset.offset(1e-9));
            assertThat(legend).as(zone + " S+").isLessThanOrEqualTo(0.02 + 1e-9);
        }
        assertThat(rules.pool(new Conditions("HAN_RIVER", Access.SHORE, false, "SUMMER", "BASIC"))).noneMatch(e -> e.species().grade().equals("S+"));
    }

    @Test
    void only_river_and_sea_catch_different_fish_and_every_boat_destination_has_fish() {
        // 강(한강)은 민물 어종만, 바다는 바다 어종만. 물가 · 연안 배 · 먼바다 배는 같은 물이면 같은 어종
        java.util.Set<String> river = codes("HAN_RIVER", Access.SHORE), sea = codes("SOUTH_COAST", Access.SHORE);
        assertThat(river).allMatch(code -> rules.byCode(code).water().equals("FRESH")).contains("CARP", "JAPANESE_EEL", "SNAKEHEAD");
        assertThat(sea).allMatch(code -> rules.byCode(code).water().equals("SEA")).contains("BUKHANG_SHARK", "LONGTOOTH_GROUPER");
        assertThat(river).doesNotContainAnyElementsOf(sea);
        for (FishingBoatService.Boat b : FishingBoatService.BOATS)
            for (String zone : b.zones()) {
                assertThat(rules.pool(new Conditions(zone, b.access(), false, "SUMMER", "BASIC"))).as(b.code() + " " + zone).isNotEmpty();
                assertThat(codes(zone, b.access())).as(b.code() + " " + zone).isEqualTo(codes(zone, Access.SHORE));
            }
        for (String zone : List.of("WEST_TIDAL", "EAST_COAST", "JEJU_REEF", "OFFSHORE")) assertThat(codes(zone, Access.SHORE)).isEqualTo(sea);
    }

    java.util.Set<String> codes(String zone, Access access) {
        java.util.Set<String> out = new java.util.TreeSet<>();
        rules.pool(new Conditions(zone, access, false, "SUMMER", "BASIC")).forEach(e -> out.add(e.species().code()));
        return out;
    }

    @Test
    void ten_thousand_draws_stay_within_hourly_income_bounds_for_every_time_season_and_bait() {
        for (String season : FishingRules.SEASONS)
            for (String bait : FishingRules.BAITS.keySet())
                for (boolean night : new boolean[] {false, true}) {
                    Map<Access, List<Double>> nets = new HashMap<>();
                    int i = 0;
                    for (Scenario sc : SCENARIOS) {
                        Result r = simulate(new Conditions(sc.zone(), sc.access(), night, season, bait), SEED + i++);
                        nets.computeIfAbsent(sc.access(), a -> new ArrayList<>()).add(r.hourlyNet());
                    }
                    double land = avg(nets.get(Access.SHORE)), coastal = avg(nets.get(Access.COASTAL_BOAT)), offshore = avg(nets.get(Access.OFFSHORE_BOAT));
                    String label = season + "/" + bait + "/" + (night ? "night" : "day");
                    assertThat(land).as("육지 평균 " + label).isBetween(TARGET * 0.9, TARGET * 1.1);
                    // 배는 같은 어종 · 같은 등급 표라 수입이 더 많지 않다 (이동 시간만큼 조금 적다). 그래도 비용을 빼고 남는다
                    assertThat(coastal).as("연안 배 " + label).isGreaterThan(TARGET * 0.5);
                    assertThat(offshore).as("먼바다 배 " + label).isGreaterThan(TARGET * 0.5);
                }
    }

    @Test
    void grade_and_size_distributions_match_configuration_within_four_sigma() {
        int i = 0;
        Map<String, Integer> sizes = new HashMap<>();
        for (Scenario sc : SCENARIOS) {
            Result r = simulate(new Conditions(sc.zone(), sc.access(), false, "AUTUMN", "BASIC"), SEED + i++);
            for (String g : FishingRules.GRADES) {
                double cfg = r.pool().stream().filter(e -> e.species().grade().equals(g)).mapToDouble(Entry::p).sum();
                double drawn = r.byGrade().getOrDefault(g, 0) / (double) DRAWS;
                double sigma = Math.sqrt(cfg * (1 - cfg) / DRAWS);
                assertThat(Math.abs(drawn - cfg)).as(sc + " " + g).isLessThanOrEqualTo(4 * sigma + 1e-12);
            }
            r.bySize().forEach((k, v) -> sizes.merge(k, v, Integer::sum));
        }
        int total = DRAWS * SCENARIOS.size();
        for (FishingRules.SizeClass s : FishingRules.SIZES) {
            double cfg = s.share() / 100, drawn = sizes.getOrDefault(s.code(), 0) / (double) total;
            assertThat(Math.abs(drawn - cfg)).as(s.code()).isLessThanOrEqualTo(4 * Math.sqrt(cfg * (1 - cfg) / total));
        }
    }

    @Test
    void sale_price_is_base_times_size_multiplier_and_never_zero() {
        FishingRules.Species minnow = rules.byCode("MINNOW");
        FishingRules.Species grouper = rules.byCode("LONGTOOTH_GROUPER");
        assertThat(FishingRules.salePrice(minnow.price(), FishingRules.SIZES.getFirst())).isEqualTo(8); // 10 × 0.75 = 7.5 → 8냥
        assertThat(FishingRules.salePrice(grouper.price(), FishingRules.SIZES.getLast())).isEqualTo(4600); // 1,150 × 4.0 (기록급)
        assertThat(FishingRules.salePrice(1, FishingRules.SIZES.getFirst())).isEqualTo(1);
    }

    @Test
    void modifiers_change_only_in_grade_weights_and_never_guarantee_a_legend() {
        Conditions base = new Conditions("JEJU_REEF", Access.OFFSHORE_BOAT, false, "SUMMER", "BASIC");
        Conditions squid = new Conditions("JEJU_REEF", Access.OFFSHORE_BOAT, true, "WINTER", "SQUID");
        for (String g : FishingRules.GRADES) {
            double a = rules.pool(base).stream().filter(e -> e.species().grade().equals(g)).mapToDouble(Entry::p).sum();
            double b = rules.pool(squid).stream().filter(e -> e.species().grade().equals(g)).mapToDouble(Entry::p).sum();
            assertThat(b).isCloseTo(a, org.assertj.core.data.Offset.offset(1e-9));
        }
        double legend = rules.pool(squid).stream().filter(e -> e.species().grade().equals("S+")).mapToDouble(Entry::p).sum();
        assertThat(legend).isLessThan(0.05);
        // 밤에는 갈치 비중이 커진다
        Conditions day = new Conditions("SOUTH_COAST", Access.COASTAL_BOAT, false, "SPRING", "BASIC");
        Conditions night = new Conditions("SOUTH_COAST", Access.COASTAL_BOAT, true, "SPRING", "BASIC");
        assertThat(p(night, "HAIRTAIL")).isGreaterThan(p(day, "HAIRTAIL"));
        assertThat(FishingRules.isNight(19)).isTrue();
        assertThat(FishingRules.isNight(5)).isTrue();
        assertThat(FishingRules.isNight(6)).isFalse();
        assertThat(FishingRules.season(12)).isEqualTo("WINTER");
        assertThat(FishingRules.season(3)).isEqualTo("SPRING");
    }

    double p(Conditions c, String code) {
        return rules.pool(c).stream().filter(e -> e.species().code().equals(code)).mapToDouble(Entry::p).sum();
    }

    static double avg(List<Double> xs) {
        return xs.stream().mapToDouble(Double::doubleValue).average().orElse(0);
    }
}
