package com.ssafy.seoulisland.property;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;

import org.junit.jupiter.api.Test;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.context.annotation.Configuration;

import com.ssafy.seoulisland.economy.UpkeepProperties;
import com.ssafy.seoulisland.loan.LoanProperties;

/**
 * 부동산 · 대출 · 유지비 설정 (11번 4-b). 기본값 = 예전 상수, 범위 밖이면 기동 실패.
 * 실제 스프링 바인딩 · 검증(@Validated)을 ApplicationContextRunner 로 돌린다.
 */
class PropertyEconomyPropertiesTest {
    @Configuration(proxyBeanMethods = false)
    @EnableConfigurationProperties({PropertyEconomyProperties.class, LoanProperties.class, UpkeepProperties.class})
    static class Config {}

    final ApplicationContextRunner runner = new ApplicationContextRunner().withUserConfiguration(Config.class);

    @Test void nothing_set_means_the_old_behaviour() {
        runner.run(ctx -> {
            assertThat(ctx).hasNotFailed();
            var p = ctx.getBean(PropertyEconomyProperties.class);
            assertThat(p).isEqualTo(PropertyEconomyProperties.defaults());
            assertThat(p.sellBasis()).isEqualTo(SellBasis.CURRENT);
            assertThat(p.maxHeld()).isEqualTo(5);
            assertThat(p.sellRateBp(9000)).as("비우면 DB 등급값").isEqualTo(9000);
            assertThat(p.sellFeeBp(500)).isEqualTo(500);
            assertThat(p.resaleCooldownMinutes()).as("재판매 대기 끔 (D2)").isZero();
            assertThat(p.releaseFloors()).isEqualTo(3);
            assertThat(ctx.getBean(LoanProperties.class)).isEqualTo(LoanProperties.defaults());
            var u = ctx.getBean(UpkeepProperties.class);
            assertThat(u).isEqualTo(UpkeepProperties.defaults());
            assertThat(u.homeWeekly()).isEqualTo(Map.of("STUDIO", 80L, "DELUXE", 150L, "PENTHOUSE", 400L));
            assertThat(u.vehicleWeekly()).isEqualTo(60);
            assertThat(u.maxBilledVehicles()).isEqualTo(3);
            assertThat(u.home("ODD")).as("모르는 공간 등급은 STUDIO 값 (예전 동작)").isEqualTo(80);
        });
    }

    @Test void the_env_style_keys_bind() {
        runner.withPropertyValues("app.property.max-held=3", "app.property.sell-rate-bp=8000", "app.property.sell-fee-bp=1000",
                "app.property.resale-cooldown-minutes=30", "app.property.sell-basis=MIN_PURCHASE", "app.property.release-floors=2",
                "app.loan.ltv-pct=50", "app.loan.daily-rate-bps=200", "app.loan.term-days=10", "app.loan.grace-days=3",
                "app.loan.min-cash=20", "app.loan.max-cash=300", "app.loan.max-active=2",
                "app.upkeep.home-weekly.STUDIO=90", "app.upkeep.vehicle-weekly=70", "app.upkeep.max-billed-vehicles=1").run(ctx -> {
            assertThat(ctx).hasNotFailed();
            var p = ctx.getBean(PropertyEconomyProperties.class);
            assertThat(p.maxHeld()).isEqualTo(3);
            assertThat(p.sellRateBp(9000)).isEqualTo(8000);
            assertThat(p.sellFeeBp(500)).isEqualTo(1000);
            assertThat(p.resaleCooldownMinutes()).isEqualTo(30);
            assertThat(p.sellBasis()).isEqualTo(SellBasis.MIN_PURCHASE);
            assertThat(p.releaseFloors()).isEqualTo(2);
            assertThat(ctx.getBean(LoanProperties.class)).isEqualTo(new LoanProperties(1440, 50, 200, 10, 3, 20, 300, 2));
            var u = ctx.getBean(UpkeepProperties.class);
            assertThat(u.homeWeekly()).as("일부만 넣으면 나머지는 기본값").isEqualTo(Map.of("STUDIO", 90L, "DELUXE", 150L, "PENTHOUSE", 400L));
            assertThat(u.vehicleWeekly()).isEqualTo(70);
            assertThat(u.maxBilledVehicles()).isEqualTo(1);
        });
    }

    @Test void empty_sell_rate_env_means_db_value() {
        runner.withPropertyValues("app.property.sell-rate-bp=", "app.property.sell-fee-bp=").run(ctx -> {
            assertThat(ctx).hasNotFailed();
            var p = ctx.getBean(PropertyEconomyProperties.class);
            assertThat(p.sellRateBp()).isNull();
            assertThat(p.sellFeeBp()).isNull();
        });
    }

    @Test void out_of_range_values_fail_startup() {
        for (String bad : new String[] {
                "app.loan.ltv-pct=0", "app.loan.ltv-pct=100", "app.loan.ltv-pct=-5",
                "app.loan.daily-rate-bps=-1", "app.loan.daily-rate-bps=10001",
                "app.loan.min-cash=-1", "app.loan.max-cash=-1", "app.loan.term-days=0", "app.loan.grace-days=-1",
                "app.loan.max-active=0", "app.loan.day-minutes=0",
                "app.property.sell-rate-bp=10001", "app.property.sell-fee-bp=-1", "app.property.max-held=0",
                "app.property.resale-cooldown-minutes=-1", "app.property.release-floors=0", "app.property.sell-basis=FREE_MONEY",
                "app.upkeep.vehicle-weekly=-1", "app.upkeep.max-billed-vehicles=-1",
                "app.upkeep.home-weekly.STUDIO=-80", "app.upkeep.home-weekly.CASTLE=10"}) {
            runner.withPropertyValues(bad).run(ctx -> assertThat(ctx).as(bad).hasFailed());
        }
    }

    @Test void max_cash_below_min_cash_fails_startup() {
        runner.withPropertyValues("app.loan.min-cash=300", "app.loan.max-cash=200").run(ctx -> {
            assertThat(ctx).hasFailed();
            assertThat(ctx.getStartupFailure()).rootCause().hasMessageContaining("max-cash");
        });
        runner.withPropertyValues("app.loan.min-cash=300", "app.loan.max-cash=300").run(ctx -> assertThat(ctx).hasNotFailed());
    }
}
