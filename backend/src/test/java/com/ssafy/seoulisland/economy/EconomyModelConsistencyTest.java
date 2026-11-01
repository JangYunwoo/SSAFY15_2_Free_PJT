package com.ssafy.seoulisland.economy;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.InputStream;
import java.lang.reflect.Constructor;
import java.lang.reflect.Field;
import java.lang.reflect.Parameter;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.business.BusinessSector;
import com.ssafy.seoulisland.business.BusinessService;
import com.ssafy.seoulisland.farm.DailyCropSaleCap;
import com.ssafy.seoulisland.fishing.DailyFishSaleCap;
import com.ssafy.seoulisland.loan.LoanProperties;
import com.ssafy.seoulisland.mvp.CafeService;
import com.ssafy.seoulisland.property.PropertyEconomyProperties;
import com.ssafy.seoulisland.story.StoryPacingProperties;
import com.ssafy.seoulisland.story.StoryProgressionService;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.vehicle.VehicleWear;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 13번 3장: 경제 시뮬레이션 입력 ({@code shared/economy/economy-model.v1.json}) 이 코드 상수 · 설정 기본값 · 마이그레이션 시드와 같은지.
 *
 * <p>코드 값을 바꾸고 JSON 을 안 바꾸면 (또는 그 반대면) 빨간불이다 — 시뮬레이션 결과가 실제 게임과 어긋나지 않게.
 * 설정 기본값은 빈이 아니라 코드에 적힌 기본값(@Value 기본값 · {@code defaults()} · application.yml 의 {@code ${ENV:기본}})과 비교한다
 * (테스트 프로필 덮어쓰기에 흔들리지 않게). 가격(차 · 집)은 빈 DB 에 Flyway 를 다 적용한 시드와 비교한다.
 */
@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class EconomyModelConsistencyTest {
    static final String MODEL = "../shared/economy/economy-model.v1.json";
    static final JsonMapper JSON = JsonMapper.builder().build();
    static JsonNode model;
    static String applicationYml;

    @Autowired JdbcTemplate jdbc;

    @BeforeAll
    static void load() throws Exception {
        model = JSON.readTree(Files.readString(Path.of(MODEL)));
        applicationYml = Files.readString(Path.of("src/main/resources/application.yml"));
    }

    /** 생성자 파라미터 {@code @Value("${key:기본}")} 의 기본값. */
    static long valueDefault(Class<?> type, String key) {
        for (Constructor<?> c : type.getDeclaredConstructors())
            for (Parameter p : c.getParameters()) {
                Value v = p.getAnnotation(Value.class);
                if (v != null && v.value().startsWith("${" + key + ":"))
                    return Long.parseLong(v.value().substring(key.length() + 3, v.value().length() - 1));
            }
        throw new AssertionError(type.getSimpleName() + " 에 @Value(${" + key + ":…}) 가 없습니다");
    }

    /** 생성자 파라미터 {@code @Value("${key:true|false}")} 의 기본값. */
    static boolean boolDefault(Class<?> type, String key) {
        for (Constructor<?> c : type.getDeclaredConstructors())
            for (Parameter p : c.getParameters()) {
                Value v = p.getAnnotation(Value.class);
                if (v != null && v.value().startsWith("${" + key + ":"))
                    return Boolean.parseBoolean(v.value().substring(key.length() + 3, v.value().length() - 1));
            }
        throw new AssertionError(type.getSimpleName() + " 에 @Value(${" + key + ":…}) 가 없습니다");
    }

    /** application.yml 의 {@code ${ENV:true|false}} 기본값. */
    static boolean ymlBool(String env) {
        Matcher m = Pattern.compile("\\$\\{" + env + ":(true|false)}").matcher(applicationYml);
        assertThat(m.find()).as("application.yml 에 ${" + env + ":…}").isTrue();
        return Boolean.parseBoolean(m.group(1));
    }

    /** application.yml 의 {@code ${ENV:기본}} 기본값. */
    static long ymlDefault(String env) {
        Matcher m = Pattern.compile("\\$\\{" + env + ":(-?\\d+)}").matcher(applicationYml);
        assertThat(m.find()).as("application.yml 에 ${" + env + ":…}").isTrue();
        return Long.parseLong(m.group(1));
    }

    static Object staticField(Class<?> type, String name) throws Exception {
        Field f = type.getDeclaredField(name);
        f.setAccessible(true);
        return f.get(null);
    }

    static long num(String pointer) {
        JsonNode n = model.at(pointer);
        assertThat(n.isNumber()).as(MODEL + pointer + " 숫자").isTrue();
        return n.asLong();
    }

    @Test
    void incomeSourcesMatchEnumAndEveryEnumValueIsModeled() {
        Set<String> seen = new HashSet<>();
        for (String list : new String[] { "/sources", "/excludedSources" })
            for (JsonNode s : model.at(list)) {
                JsonNode key = s.path("incomeSource");
                if (key.isNull() || key.isMissingNode()) continue;
                IncomeSource src = IncomeSource.valueOf(key.asString());
                seen.add(src.name());
                assertThat(s.path("designHourly").asLong()).as(src + " hourlyIncome").isEqualTo(src.hourlyIncome);
                assertThat(s.path("designHourlyCost").asLong()).as(src + " hourlyCost").isEqualTo(src.hourlyCost);
                if (list.equals("/sources")) {
                    assertThat(s.path("fatigue").asBoolean()).as(src + " fatigue").isEqualTo(src.fatigue);
                    assertThat(s.path("countsAsIncome").asBoolean()).as(src + " countsAsIncome").isEqualTo(src.countsAsIncome);
                    // 하루 한도 이름도 IncomeSource.dailyCap 과 같아야 한다 (GAME_REWARD · FISH_SALE)
                    if (s.has("cap") && !"NPC_REQUEST".equals(s.path("cap").asString()))
                        assertThat(src.dailyCap).as(src + " dailyCap").isEqualTo(s.path("cap").asString());
                }
            }
        for (IncomeSource s : IncomeSource.values())
            assertThat(seen).as("새 IncomeSource 는 시뮬 입력(sources 또는 excludedSources)에도 넣어야 합니다").contains(s.name());
    }

    @Test
    void capsAndFatigueMatchCodeDefaults() throws Exception {
        assertThat(num("/caps/GAME_REWARD")).isEqualTo(valueDefault(DailyGameRewardCap.class, "app.game-reward.daily-cap"))
                .isEqualTo(ymlDefault("GAME_REWARD_DAILY_CAP"));
        assertThat(num("/caps/FISH_SALE")).isEqualTo(valueDefault(DailyFishSaleCap.class, "app.fishing.daily-sale-cap"))
                .isEqualTo(ymlDefault("FISH_SALE_DAILY_CAP"));
        try (InputStream in = getClass().getResourceAsStream("/npc/requests.json")) {
            assertThat(num("/caps/NPC_REQUEST")).isEqualTo(JSON.readTree(in).path("dayCap").asLong());
        }
        assertThat(num("/caps/SEASON_REWARD")).as("시즌 보상 28일 합계 상한 (10장 #3)")
                .isEqualTo(valueDefault(SeasonRewards.class, "app.economy.season-reward.cap"))
                .isEqualTo(ymlDefault("SEASON_REWARD_CAP"));
        // 10장 #4: 작물 하루 판매 한도 (기본 꺼짐) · 하루 전체 활동 수입 소프트캡 (기본 켜짐)
        assertThat(num("/caps/FARM_SALE")).isEqualTo(valueDefault(DailyCropSaleCap.class, "app.farm.sale-cap.daily"))
                .isEqualTo(ymlDefault("FARM_SALE_DAILY_CAP_AMOUNT"));
        assertThat(num("/caps/DAILY_ACTIVE_SOFT")).isEqualTo(valueDefault(DailyActiveIncomeSoftCap.class, "app.economy.daily-active-soft-cap.threshold"))
                .isEqualTo(ymlDefault("DAILY_ACTIVE_SOFT_CAP_AMOUNT"));
        assertThat(num("/softCaps/DAILY_ACTIVE_SOFT/overBps")).as("DAILY_ACTIVE_SOFT_CAP_OVER_BPS (10장 #10)")
                .isEqualTo(valueDefault(DailyActiveIncomeSoftCap.class, "app.economy.daily-active-soft-cap.over-bps"))
                .isEqualTo(ymlDefault("DAILY_ACTIVE_SOFT_CAP_OVER_BPS"))
                .isEqualTo(DailyActiveIncomeSoftCap.DEFAULT_OVER_BPS);
        assertThat(num("/softCaps/FARM_SALE/overBps")).as("작물 한도 비율 (고나현 값)").isEqualTo(com.ssafy.seoulisland.farm.DailyCropSaleCap.OVER_BPS);
        assertThat(model.at("/softCaps/FARM_SALE/enabled").asBoolean()).as("FARM_SALE_DAILY_CAP 기본 꺼짐 (고나현 합의 전)")
                .isFalse()
                .isEqualTo(boolDefault(DailyCropSaleCap.class, "app.farm.sale-cap.enabled"))
                .isEqualTo(ymlBool("FARM_SALE_DAILY_CAP"));
        assertThat(model.at("/softCaps/DAILY_ACTIVE_SOFT/enabled").asBoolean()).as("DAILY_ACTIVE_SOFT_CAP 기본 켜짐 (정할 것 #3)")
                .isTrue()
                .isEqualTo(boolDefault(DailyActiveIncomeSoftCap.class, "app.economy.daily-active-soft-cap.enabled"))
                .isEqualTo(ymlBool("DAILY_ACTIVE_SOFT_CAP"));
        assertThat(JSON.convertValue(model.at("/softCaps/DAILY_ACTIVE_SOFT/reasons"), String[].class))
                .containsExactlyElementsOf(DailyActiveIncomeSoftCap.REASONS.stream().map(Enum::name).toList());
        assertThat(num("/fatigue/freeRuns")).isEqualTo(valueDefault(IncomeFatigue.class, "app.income.fatigue.free-runs"));
        assertThat(num("/fatigue/stepBps")).isEqualTo(valueDefault(IncomeFatigue.class, "app.income.fatigue.step-bps"));
        assertThat(num("/fatigue/floorBps")).isEqualTo(valueDefault(IncomeFatigue.class, "app.income.fatigue.floor-bps"));
    }

    @Test
    void businessSectorsMatchEnum() throws Exception {
        JsonNode b = model.at("/business");
        for (BusinessSector s : BusinessSector.values()) {
            JsonNode j = b.path("sectors").path(s.name());
            assertThat(j.isObject()).as("업종 " + s).isTrue();
            assertThat(j.path("registrationFee").asLong()).as(s + " registrationFee").isEqualTo(s.registrationFee);
            assertThat(j.path("weeklyOperatingCost").asLong()).as(s + " weeklyOperatingCost").isEqualTo(s.weeklyOperatingCost);
            assertThat(j.path("contractTarget").asInt()).as(s + " contractTarget").isEqualTo(s.contractTarget);
            assertThat(JSON.convertValue(j.path("contents"), String[].class)).as(s + " contents").containsExactlyElementsOf(s.contentKeys());
        }
        assertThat(b.path("sectors").size()).isEqualTo(BusinessSector.values().length);
        for (String[] f : new String[][] { { "bonusBps", "BONUS_BPS" }, { "bonusCap", "BONUS_CAP" }, { "rentBps", "RENT_BPS" },
                { "rentCap", "RENT_CAP" }, { "penalty", "PENALTY" }, { "taxBps", "TAX_BPS" } })
            assertThat(b.path(f[0]).asLong()).as("BusinessSector." + f[1]).isEqualTo(((Number) staticField(BusinessSector.class, f[1])).longValue());
        // 정산 식도 같은지: JSON 숫자로 시뮬과 같은 사례. 예전 식 (13번 1-4: 주 매출 1,500 → 지갑 −600) · v2 (4-1: −500, 순이익 = 지갑)
        assertThat(BusinessSector.FISHERY.settle(1_500, true, 0, false).coinDelta()).isEqualTo(-600);
        assertThat(BusinessSector.FISHERY.settle(1_500, true, 0, true).coinDelta()).isEqualTo(-500);
        assertThat(BusinessSector.FISHERY.settle(10_000, true, 0, true).netProfit()).isEqualTo(1_080);
        // 세금 기준 플래그: JSON taxV2 = application.yml BUSINESS_TAX_V2 기본 = BusinessService @Value 기본
        Matcher taxV2 = Pattern.compile("\\$\\{BUSINESS_TAX_V2:(true|false)}").matcher(applicationYml);
        assertThat(taxV2.find()).as("application.yml 에 ${BUSINESS_TAX_V2:…}").isTrue();
        assertThat(b.path("taxV2").isBoolean()).as("business.taxV2").isTrue();
        assertThat(b.path("taxV2").asBoolean()).isEqualTo(Boolean.parseBoolean(taxV2.group(1)));
        boolean valueDefault = java.util.Arrays.stream(BusinessService.class.getDeclaredConstructors())
                .flatMap(c -> java.util.Arrays.stream(c.getParameters())).map(p -> p.getAnnotation(Value.class))
                .filter(v -> v != null && v.value().startsWith("${app.story.business.tax-v2:")).map(v -> v.value().endsWith(":true}"))
                .findFirst().orElseThrow(() -> new AssertionError("BusinessService 에 @Value(${app.story.business.tax-v2:…}) 가 없습니다"));
        assertThat(valueDefault).isEqualTo(b.path("taxV2").asBoolean());
        // 사업 v2 (13번 #8): JSON business.v2 = BusinessV2Rules 상수, enabled = application.yml BUSINESS_V2_ENABLED 기본 = @Value 기본
        JsonNode v2 = b.path("v2");
        for (String[] f : new String[][] { { "baseSales", "BASE_SALES" }, { "markupBps", "MARKUP_BPS" }, { "packagingPerUnit", "PACKAGING_PER_UNIT" },
                { "sponsorSlotFee", "SPONSOR_SLOT_FEE" }, { "stallBps", "STALL_BPS" }, { "missionsMissedBps", "MISSIONS_MISSED_BPS" },
                { "startReputation", "START_REPUTATION" }, { "repMissionsDone", "REP_MISSIONS_DONE" }, { "repContractMet", "REP_CONTRACT_MET" },
                { "repPenalty", "REP_PENALTY" }, { "repOverflowUnit", "REP_OVERFLOW_UNIT" }, { "repOverflowMax", "REP_OVERFLOW_MAX" } })
            assertThat(v2.path(f[0]).asLong()).as("BusinessV2Rules." + f[1])
                    .isEqualTo(((Number) staticField(com.ssafy.seoulisland.business.BusinessV2Rules.class, f[1])).longValue());
        assertThat(JSON.convertValue(v2.path("equipmentPrice"), long[].class))
                .isEqualTo((long[]) staticField(com.ssafy.seoulisland.business.BusinessV2Rules.class, "EQUIPMENT_PRICE"));
        assertThat(JSON.convertValue(v2.path("profitCap"), long[].class))
                .isEqualTo((long[]) staticField(com.ssafy.seoulisland.business.BusinessV2Rules.class, "PROFIT_CAP"));
        Matcher v2Flag = Pattern.compile("\\$\\{BUSINESS_V2_ENABLED:(true|false)}").matcher(applicationYml);
        assertThat(v2Flag.find()).as("application.yml 에 ${BUSINESS_V2_ENABLED:…}").isTrue();
        assertThat(v2.path("enabled").asBoolean()).isEqualTo(Boolean.parseBoolean(v2Flag.group(1)));
        boolean v2Default = java.util.Arrays.stream(BusinessService.class.getDeclaredConstructors())
                .flatMap(c -> java.util.Arrays.stream(c.getParameters())).map(p -> p.getAnnotation(Value.class))
                .filter(v -> v != null && v.value().startsWith("${app.story.business.v2:")).map(v -> v.value().endsWith(":true}"))
                .findFirst().orElseThrow(() -> new AssertionError("BusinessService 에 @Value(${app.story.business.v2:…}) 가 없습니다"));
        assertThat(v2Default).isEqualTo(v2.path("enabled").asBoolean());
        assertThat(num("/finale/settlements")).isEqualTo(((Number) staticField(BusinessService.class, "STORY_SETTLEMENTS")).longValue());
        assertThat(num("/finale/profitableSettlements")).isEqualTo(((Number) staticField(BusinessService.class, "STORY_PROFITABLE")).longValue());
    }

    @Test
    void sinksLoanPropertyAndStoryMatchConfigDefaults() throws Exception {
        assertThat(num("/sinks/cafePerDay")).isEqualTo(CafeService.MENU.get("americano"));
        UpkeepProperties upkeep = UpkeepProperties.defaults();
        for (String type : new String[] { "STUDIO", "DELUXE", "PENTHOUSE" })
            assertThat(num("/sinks/upkeep/" + type)).as("upkeep " + type).isEqualTo(upkeep.home(type));
        assertThat(num("/sinks/upkeep/vehicleWeekly")).isEqualTo(upkeep.vehicleWeekly());
        assertThat(num("/sinks/upkeep/maxBilledVehicles")).isEqualTo(upkeep.maxBilledVehicles());

        LoanProperties loan = LoanProperties.defaults();
        assertThat(num("/loan/ltvPct")).isEqualTo(loan.ltvPct());
        assertThat(num("/loan/dailyRateBps")).isEqualTo(loan.dailyRateBps());
        assertThat(num("/loan/termDays")).isEqualTo(loan.termDays());
        assertThat(num("/loan/graceDays")).isEqualTo(loan.graceDays());
        assertThat(num("/loan/minCash")).isEqualTo(loan.minCash());
        assertThat(num("/loan/maxCash")).isEqualTo(loan.maxCash());
        assertThat(num("/loan/maxActive")).isEqualTo(loan.maxActive());

        PropertyEconomyProperties property = PropertyEconomyProperties.defaults();
        assertThat(model.at("/property/sellBasis").asString()).isEqualTo(property.sellBasis().name());
        assertThat(num("/property/maxHeld")).isEqualTo(property.maxHeld());
        StoryPacingProperties pacing = StoryPacingProperties.defaults();
        assertThat(num("/property/storyFirstHomeRepayBps")).isEqualTo(pacing.firstHomeRepayBps());
        assertThat(model.at("/property/storyPremiumRequiresNoLoan").asBoolean()).isEqualTo(pacing.premiumRequiresNoLoan());

        assertThat(num("/oneTime/SEOUL_ARRIVAL")).isEqualTo(((Number) staticField(StoryProgressionService.class, "SEOUL_ARRIVAL_BONUS")).longValue());
        assertThat(num("/oneTime/FARM_STARTER")).isEqualTo(((Number) staticField(StoryProgressionService.class, "FARM_STARTER_FUND")).longValue());
        assertThat(num("/oneTime/FINALE")).isEqualTo(ymlDefault("STORY_FINALE_REWARD"));
        assertThat(num("/finale/activeDays")).isEqualTo(ymlDefault("STORY_FINALE_ACTIVE_DAYS"));
    }

    /** {@code @Value("${key:true|false}")} 기본값 (불리언). */
    static boolean booleanValueDefault(Class<?> type, String key) {
        for (Constructor<?> c : type.getDeclaredConstructors())
            for (Parameter p : c.getParameters()) {
                Value v = p.getAnnotation(Value.class);
                if (v != null && v.value().startsWith("${" + key + ":"))
                    return Boolean.parseBoolean(v.value().substring(key.length() + 3, v.value().length() - 1));
            }
        throw new AssertionError(type.getSimpleName() + " 에 @Value(${" + key + ":…}) 가 없습니다");
    }

    static boolean ymlBooleanDefault(String env) {
        Matcher m = Pattern.compile("\\$\\{" + env + ":(true|false)}").matcher(applicationYml);
        assertThat(m.find()).as("application.yml 에 ${" + env + ":…}").isTrue();
        return Boolean.parseBoolean(m.group(1));
    }

    @Test
    void vehicleWearMatchesVehicleWearConstantsAndFlagDefaults() {
        // 13번 5장 · 10장 #9: 플래그 기본(꺼짐) = JSON = application.yml = @Value 기본
        JsonNode w = model.at("/vehicleWear");
        assertThat(w.path("enabled").asBoolean()).isEqualTo(ymlBooleanDefault("VEHICLE_WEAR_ENABLED"))
                .isEqualTo(booleanValueDefault(VehicleWear.class, "app.vehicle.wear.enabled")).isFalse();
        assertThat(w.path("registrationTaxEnabled").asBoolean()).isEqualTo(ymlBooleanDefault("VEHICLE_REGISTRATION_TAX_ENABLED"))
                .isEqualTo(booleanValueDefault(VehicleWear.class, "app.vehicle.registration-tax.enabled")).isFalse();
        assertThat(num("/vehicleWear/racesPerWear")).isEqualTo(VehicleWear.RACES_PER_WEAR);
        assertThat(num("/vehicleWear/wearStep")).isEqualTo(VehicleWear.WEAR_STEP);
        assertThat(num("/vehicleWear/floor")).isEqualTo(VehicleWear.FLOOR);
        assertThat(num("/vehicleWear/slowBelow")).isEqualTo(VehicleWear.SLOW_BELOW);
        assertThat(num("/vehicleWear/slowPct")).isEqualTo(VehicleWear.SLOW_PCT);
        assertThat(num("/vehicleWear/repairBpsPerPoint")).isEqualTo(VehicleWear.REPAIR_BPS_PER_POINT);
        assertThat(num("/vehicleWear/weeklyCap")).isEqualTo(VehicleWear.WEEKLY_CAP);
        assertThat(num("/vehicleWear/registrationTaxBps")).isEqualTo(VehicleWear.REGISTRATION_TAX_BPS);
        assertThat(num("/vehicleWear/freeCars")).isEqualTo(VehicleWear.FREE_CARS);
        // 시뮬과 같은 식 (test-economy-sim.mjs 와 같은 사례)
        assertThat(VehicleWear.repairCost(4_800, 50)).isEqualTo(240);
        assertThat(VehicleWear.repairCost(1_001, 90)).isEqualTo(11);
        // 홍보 전단 (사업 v2, 같은 10장 #9)
        assertThat(num("/business/v2/flyer/price")).isEqualTo(com.ssafy.seoulisland.business.BusinessV2Rules.FLYER_PRINT_PRICE);
        assertThat(num("/business/v2/flyer/reputation")).isEqualTo(com.ssafy.seoulisland.business.BusinessV2Rules.FLYER_PRINT_REPUTATION);
        assertThat(num("/business/v2/flyer/perWeek")).isEqualTo(com.ssafy.seoulisland.business.BusinessV2Rules.FLYER_PRINTS_PER_WEEK);
    }

    @Test
    void catalogPriceSnapshotMatchesMigrationSeed() {
        Long firstCar = jdbc.queryForObject("""
                SELECT MIN(g.price) FROM vehicle_models m JOIN vehicle_grades g ON g.code = m.grade_code
                WHERE m.status = 'ACTIVE' AND NOT m.starter
                """, Long.class);
        assertThat(num("/prices/firstCar")).as("가장 싼 구매 차 (고나현 값)").isEqualTo(firstCar);
        Long firstHome = jdbc.queryForObject("""
                SELECT MIN(base_price) FROM property_parcels
                WHERE property_type = ? AND property_class NOT IN ('SHOP','FARMLAND','LAND','FARM') AND parcel_code NOT LIKE 'FARMISLAND-F%' AND sale_status <> 'DISABLED'
                """, Long.class, model.at("/prices/firstHomeType").asString());
        assertThat(num("/prices/firstHome")).as("가장 싼 첫 집 (고나현 · 11번 값)").isEqualTo(firstHome);
        Map<String, Object> premium = jdbc.queryForMap(
                "SELECT MIN(base_price) AS lo, MAX(base_price) AS hi FROM property_parcels WHERE property_class='APARTMENT' AND property_type='PENTHOUSE' AND sale_status <> 'DISABLED'");
        assertThat(num("/prices/premiumApt/min")).as("프리미엄 아파트 최저").isEqualTo(((Number) premium.get("lo")).longValue());
        assertThat(num("/prices/premiumApt/max")).as("프리미엄 아파트 최고").isEqualTo(((Number) premium.get("hi")).longValue());
    }
}
