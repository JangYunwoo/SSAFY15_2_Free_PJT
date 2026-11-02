package com.ssafy.seoulisland.admin.economy;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.admin.economy.EconomyAnomalyRules.Event;
import com.ssafy.seoulisland.admin.economy.EconomyAnomalyRules.Rule;
import com.ssafy.seoulisland.admin.economy.EconomyAnomalyRules.Thresholds;
import com.ssafy.seoulisland.global.error.ApiV1Exception;

/** 13번 8장 이상 거래 규칙 · 분포 숫자 · 쿼리 값 검사 (DB 없는 단위 테스트, 규칙마다 걸림 · 안 걸림 둘 다). */
class EconomyAnomalyRulesTest {

    private static final Thresholds T = Thresholds.defaults();
    private static final Instant T0 = Instant.parse("2026-11-01T00:00:00Z");

    private static List<Event> every(int count, long amount, Duration gap) {
        List<Event> list = new ArrayList<>();
        for (int i = 0; i < count; i++) {
            list.add(new Event(T0.plus(gap.multipliedBy(i)), amount));
        }
        return list;
    }

    @Test
    @DisplayName("시간당 과다: p99 × 3 초과만, 표본이 적거나 p99 가 없으면 판정 안 함")
    void hourly() {
        assertThat(EconomyAnomalyRules.hourlyExcess(3001, 1000.0, 20, T)).isTrue();
        assertThat(EconomyAnomalyRules.hourlyExcess(3000, 1000.0, 20, T)).as("경계는 통과").isFalse();
        assertThat(EconomyAnomalyRules.hourlyExcess(9000, 1000.0, 19, T)).as("표본 부족").isFalse();
        assertThat(EconomyAnomalyRules.hourlyExcess(9000, null, 100, T)).isFalse();
        assertThat(EconomyAnomalyRules.hourlyExcess(9000, 0.0, 100, T)).isFalse();
    }

    @Test
    @DisplayName("한도 고속 도달: 게임 3,000 을 30분 안 · 낚시 1,500 을 20분 안에 채우면 걸림")
    void capFast() {
        // 100냥씩 30번 · 1분 간격 → 29분에 3,000
        List<Event> fast = every(30, 100, Duration.ofMinutes(1));
        assertThat(EconomyAnomalyRules.fastestFill(fast, 3000)).contains(Duration.ofMinutes(29));
        assertThat(EconomyAnomalyRules.capFast(fast, 3000, T.gameWindow())).isTrue();
        // 2분 간격 → 58분: 안 걸림
        List<Event> slow = every(30, 100, Duration.ofMinutes(2));
        assertThat(EconomyAnomalyRules.capFast(slow, 3000, T.gameWindow())).isFalse();
        // 한도 못 채움
        assertThat(EconomyAnomalyRules.fastestFill(every(10, 100, Duration.ofSeconds(1)), 3000)).isEmpty();
        // 아침에 한 번 받고 저녁에 몰아서 채움 → 가장 짧은 구간으로 잰다
        List<Event> mixed = new ArrayList<>(List.of(new Event(T0, 100)));
        every(15, 200, Duration.ofMinutes(1)).forEach(e -> mixed.add(new Event(e.at().plus(Duration.ofHours(10)), e.amount())));
        assertThat(EconomyAnomalyRules.fastestFill(mixed, 3000)).contains(Duration.ofMinutes(14));
        // 낚시 1,500: 300 × 5, 5분 간격 → 20분 (경계 포함 걸림) · 6분 간격 → 24분 안 걸림
        assertThat(EconomyAnomalyRules.capFast(every(5, 300, Duration.ofMinutes(5)), 1500, T.fishWindow())).isTrue();
        assertThat(EconomyAnomalyRules.capFast(every(5, 300, Duration.ofMinutes(6)), 1500, T.fishWindow())).isFalse();
    }

    @Test
    @DisplayName("몰아주기: 같은 두 계정 3회 이상 + 시세 3배 이상 · 1/3 이하 / 새 계정 7일 안 5,000 초과")
    void funnel() {
        assertThat(EconomyAnomalyRules.funnelPair(3, 3000, 1000.0, T)).isTrue();
        assertThat(EconomyAnomalyRules.funnelPair(3, 333, 1000.0, T)).isTrue();
        assertThat(EconomyAnomalyRules.funnelPair(3, 1500, 1000.0, T)).as("시세 근처").isFalse();
        assertThat(EconomyAnomalyRules.funnelPair(2, 9000, 1000.0, T)).as("2회는 안 걸림").isFalse();
        assertThat(EconomyAnomalyRules.funnelPair(5, 9000, null, T)).isFalse();
        assertThat(EconomyAnomalyRules.funnelNewAccount(Duration.ofDays(2), 5001, T)).isTrue();
        assertThat(EconomyAnomalyRules.funnelNewAccount(Duration.ofDays(2), 5000, T)).isFalse();
        assertThat(EconomyAnomalyRules.funnelNewAccount(Duration.ofDays(7), 50_000, T)).as("7일 지난 계정").isFalse();
    }

    @Test
    @DisplayName("원장 불일치 · 직접 쓰기 흔적: 차이 ≠ 0 / 지난 스냅샷보다 차이가 바뀜 (첫 계산은 비교 안 함)")
    void ledger() {
        assertThat(EconomyAnomalyRules.ledgerMismatch(0)).isFalse();
        assertThat(EconomyAnomalyRules.ledgerMismatch(-5)).isTrue();
        assertThat(EconomyAnomalyRules.directWrite(true, 100, 100)).as("옛 차이 그대로").isFalse();
        assertThat(EconomyAnomalyRules.directWrite(true, 100, 600)).isTrue();
        assertThat(EconomyAnomalyRules.directWrite(true, 0, 500)).isTrue();
        assertThat(EconomyAnomalyRules.directWrite(false, 0, 500)).isFalse();
    }

    @Test
    @DisplayName("카지노: 하루 순이익 20,000 초과 · 7일 RTP 1.2 초과 (건 돈 1,000 미만은 판정 안 함)")
    void casino() {
        assertThat(EconomyAnomalyRules.casinoProfit(20_001, T)).isTrue();
        assertThat(EconomyAnomalyRules.casinoProfit(20_000, T)).isFalse();
        assertThat(EconomyAnomalyRules.casinoRtp(1000, 1300, T)).isTrue();
        assertThat(EconomyAnomalyRules.casinoRtp(1000, 1200, T)).isFalse();
        assertThat(EconomyAnomalyRules.casinoRtp(999, 5000, T)).isFalse();
    }

    @Test
    @DisplayName("규칙 코드는 마이그레이션 CHECK 와 같은 9개")
    void ruleCodes() {
        assertThat(Rule.values()).extracting(Enum::name).containsExactly("HOURLY_EXCESS", "CAP_FAST_GAME", "CAP_FAST_FISH",
                "FUNNEL_PAIR", "FUNNEL_NEW_ACCOUNT", "LEDGER_MISMATCH", "DIRECT_WRITE", "CASINO_PROFIT", "CASINO_RTP");
    }

    @Test
    @DisplayName("분포: 분위 · 지니 · 상위 몫 (빈 값은 0)")
    void stats() {
        Map<String, Double> equal = EconomyStats.distribution(new long[] {100, 100, 100, 100});
        assertThat(equal.get("gini")).isZero();
        assertThat(equal.get("p50")).isEqualTo(100.0);
        assertThat(equal.get("total")).isEqualTo(400.0);
        Map<String, Double> one = EconomyStats.distribution(new long[] {0, 0, 0, 1000});
        assertThat(one.get("gini")).isEqualTo(0.75);
        assertThat(one.get("top10Share")).isEqualTo(1.0);
        assertThat(one.get("max")).isEqualTo(1000.0);
        assertThat(EconomyStats.distribution(new long[0]).get("p50")).isZero();
        assertThat(EconomyStats.quartiles(new long[] {1, 2, 3, 4, 5}).get("p25")).isEqualTo(2.0);
    }

    @Test
    @DisplayName("쿼리 값: 범위 · 목록 밖 · 주입 글자는 400, 빈 값은 기본")
    void params() {
        assertThat(EconomyParams.days(null, 14)).isEqualTo(14);
        assertThat(EconomyParams.days("90", 14)).isEqualTo(90);
        assertThat(EconomyParams.limit(" 500 ", 1)).isEqualTo(500);
        assertThat(EconomyParams.source("fish_sale")).isEqualTo("FISH_SALE");
        assertThat(EconomyParams.source("FARMING")).isEqualTo("FARMING");
        assertThat(EconomyParams.source("")).isNull();
        assertThat(EconomyParams.rule("ledger_mismatch")).isEqualTo(Rule.LEDGER_MISMATCH);
        assertThat(EconomyParams.openOnly("all")).isFalse();
        for (String bad : List.of("0", "91", "-1", "1e2", "14;DROP TABLE players", "99999", "abc")) {
            assertThatThrownBy(() -> EconomyParams.days(bad, 14)).as(bad).isInstanceOf(ApiV1Exception.class);
        }
        for (String bad : List.of("0", "501", "1 OR 1=1")) {
            assertThatThrownBy(() -> EconomyParams.limit(bad, 1)).as(bad).isInstanceOf(ApiV1Exception.class);
        }
        for (String bad : List.of("FISH_SALE' OR '1'='1", "NOPE", "x".repeat(41), "GAME_REWARD--")) {
            assertThatThrownBy(() -> EconomyParams.source(bad)).as(bad).isInstanceOf(ApiV1Exception.class);
        }
        assertThatThrownBy(() -> EconomyParams.rule("LEDGER_MISMATCH' --")).isInstanceOf(ApiV1Exception.class);
        assertThatThrownBy(() -> EconomyParams.openOnly("closed")).isInstanceOf(ApiV1Exception.class);
    }
}
