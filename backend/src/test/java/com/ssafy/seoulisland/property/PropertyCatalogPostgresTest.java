package com.ssafy.seoulisland.property;

import static org.assertj.core.api.Assertions.*;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Tag;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.transaction.annotation.Transactional;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.mvp.ApiProblem;

@Tag("postgres")
@SpringBootTest
@ActiveProfiles({"test","local"})
@ContextConfiguration(initializers=PostgresInitializer.class)
@Transactional
class PropertyCatalogPostgresTest {
    @Autowired JdbcClient db;
    @Autowired PropertyEconomyService economy;
    @Autowired PropertyService properties;
    @Autowired PropertyDevelopment development;
    // V68 부터 지도에 건물이 없는 카탈로그 매물(정원 · 북촌 · 한남 주택, 강남 리프 오피스텔 · 하늘아파트는 V20261029061652 에서 없앰)은 새로 팔지 않는다.
    //  이미 산 주민이 쓰는 그 매물의 가격 · 수익 · 판매 규칙을 그대로 검사하려고 테스트 트랜잭션 안에서만 다시 연다 (끝나면 되돌아감)
    static final String UNPLACED = "('GARDEN-HOME','BUKCHON-HOME','HANNAM-HOME','GANGNAM-OFFICE-601','GANGNAM-OFFICE-602')";
    @org.junit.jupiter.api.BeforeEach void reopenUnplacedCatalogForThisTest() { db.sql("UPDATE property_parcels SET sale_status='AVAILABLE' WHERE parcel_code IN " + UNPLACED).update(); }
    UUID account() {
        UUID a=UUID.randomUUID(),p=UUID.randomUUID();
        db.sql("INSERT INTO accounts(id) VALUES(?)").param(a).update();
        db.sql("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES(?,?,?,100000)").params(p,a,"catalog-"+a.toString().substring(0,8)).update();
        return a;
    }
    UUID parcel(String code) {return db.sql("SELECT id FROM property_parcels WHERE parcel_code=?").param(code).query(UUID.class).single();}
    UUID buy(UUID a,String code) {return UUID.fromString(properties.purchase(a,parcel(code),UUID.randomUUID().toString()).body().get("propertyId").asText());}
    @Test void housingListingsHaveIndependentRatesAndSharedApartmentUnits() {
        // 재오픈한 기존 주택 3개를 검사한다. 다른 테스트가 만든 세대와 신규 카탈로그는 제외한다.
        var rows=db.sql("SELECT property_class,exterior_style,base_price,income_per_minute-maintenance_per_minute AS net FROM property_parcels WHERE parcel_code IN ('GARDEN-HOME','BUKCHON-HOME','HANNAM-HOME')")
            .query((r,n)->java.util.List.of(r.getString(1),r.getString(2),r.getLong(3),r.getLong(4))).list();
        assertThat(rows).hasSize(3);
        assertThat(rows.stream().map(r->r.get(1)).distinct()).hasSize(3);
        assertThat(rows.stream().map(r->r.get(2)).distinct()).hasSize(3);
        assertThat(rows.stream().map(r->r.get(3)).distinct()).as("V20261026012038: 보유 수익 없음").containsExactly(0L);
        UUID a=account(),b=account();
        UUID p1=buy(a,"SONGPA-APT1-301"),p2=buy(b,"SONGPA-APT1-401");
        assertThat(p1).isNotEqualTo(p2);
        assertThat(db.sql("SELECT count(DISTINCT si.id) FROM space_instances si WHERE si.property_asset_id IN (?,?)").params(p1,p2).query(Long.class).single()).isEqualTo(2);
        assertThat(economy.parcel(a,parcel("SONGPA-APT1-301"))).containsEntry("buildingCode","SONGPA-APT1").containsEntry("unitLabel","301호").containsEntry("netIncomePerMinute",0L);
        assertThat(economy.mine(a).get("items").toString()).contains("unitLabel=301호","netIncomePerMinute=0");
    }
    @Test void shopsCannotBeListedInspectedPurchasedOrBuilt() {
        UUID a=account(),id=parcel("SEONGSU-SHOP");
        // Even an accidentally re-enabled historic parcel must remain inaccessible.
        db.sql("UPDATE property_parcels SET sale_status='AVAILABLE' WHERE id=?").param(id).update();
        assertThat(economy.parcels(a).toString()).doesNotContain("propertyClass=SHOP");
        assertThatThrownBy(()->economy.parcel(a,id)).isInstanceOf(ApiProblem.class);
        assertThatThrownBy(()->buy(a,"SEONGSU-SHOP")).isInstanceOf(ApiProblem.class);
        assertThat(development.templates().toString()).doesNotContain("propertyClass=SHOP");
    }
    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.CsvSource({"ACTIVE,2400,600", "ACTIVE,121,50", "ACTIVE,59,0", "SUSPENDED,2400,0"})
    void retirementRefundsPurchaseAndEarnedIncomeExactlyOnceAndPreservesLayout(String lifecycle,int elapsed,long earned) throws Exception {
        UUID a=account(),p=db.sql("SELECT id FROM players WHERE account_id=?").param(a).query(UUID.class).single();
        UUID asset=UUID.randomUUID(),space=UUID.randomUUID();
        db.sql("UPDATE property_parcels SET income_per_minute=40,maintenance_per_minute=15 WHERE parcel_code='SEONGSU-SHOP'").update();
        db.sql("INSERT INTO owned_assets(id,asset_type,owner_player_id,lifecycle_status) VALUES(?,'PROPERTY',?,?)").params(asset,p,lifecycle).update();
        db.sql("INSERT INTO property_instances(owned_asset_id,parcel_id,property_type,purchase_price,income_calculated_at) VALUES(?,?,'STUDIO',6500,now()-make_interval(secs=>?))").params(asset,parcel("SEONGSU-SHOP"),elapsed).update();
        db.sql("INSERT INTO space_instances(id,property_asset_id) VALUES(?,?)").params(space,asset).update();
        db.sql("INSERT INTO placed_assets(id,space_id,item_code,position_x,position_z) VALUES(?,?,'birch_stump_stool',0,0)").params(UUID.randomUUID(),space).update();
        String migration;
        try(var resource=getClass().getResourceAsStream("/db/migration/V51__retire_property_shops.sql")) {
            migration=new String(resource.readAllBytes(),java.nio.charset.StandardCharsets.UTF_8);
        }
        db.sql(migration).update();
        assertThat(db.sql("SELECT coin_balance FROM players WHERE id=?").param(p).query(Long.class).single()).isEqualTo(106500+earned);
        assertThat(db.sql("SELECT income_refund FROM property_shop_retirements WHERE property_asset_id=?").param(asset).query(Long.class).single()).isEqualTo(earned);
        assertThat(db.sql("SELECT lifecycle_status FROM owned_assets WHERE id=?").param(asset).query(String.class).single()).isEqualTo("BURNED");
        assertThat(db.sql("SELECT released_at IS NOT NULL FROM property_instances WHERE owned_asset_id=?").param(asset).query(Boolean.class).single()).isTrue();
        assertThat(db.sql("SELECT count(*) FROM space_instances WHERE id=?").param(space).query(Long.class).single()).isEqualTo(1);
        assertThat(db.sql("SELECT count(*) FROM placed_assets WHERE space_id=?").param(space).query(Long.class).single()).isEqualTo(1);
        assertThat(properties.heldCount(p)).isZero();
        assertThat(economy.mine(a).get("items").toString()).doesNotContain(asset.toString());
        assertThatThrownBy(()->economy.claim(a,asset,"retired-claim")).isInstanceOf(ApiProblem.class);
        db.sql(migration).update();
        assertThat(db.sql("SELECT coin_balance FROM players WHERE id=?").param(p).query(Long.class).single()).isEqualTo(106500+earned);
        assertThat(db.sql("SELECT count(*) FROM coin_transactions WHERE reason_id=?").param(asset).query(Long.class).single()).isEqualTo(earned>0?2:1);
    }
    @Test void farmIslandPurchaseIncomeSaleWithoutOpeningAHouse() {
        UUID a=account(),other=account();
        assertThat(economy.parcels(a).toString()).doesNotContain("propertyClass=FARMLAND","FARMISLAND-F01");
        assertThatThrownBy(()->buy(a,"NODEUL-FARM")).isInstanceOf(ApiProblem.class);
        assertThatThrownBy(()->buy(a,"FARMISLAND-F01")).isInstanceOf(ApiProblem.class);
        assertThatThrownBy(()->buy(a,"FARMISLAND")).as("V68: 섬 전체는 새로 팔지 않음").isInstanceOf(ApiProblem.class);
        // 이미 산 주민의 흐름을 보려고 이 테스트 동안만 다시 연다
        db.sql("UPDATE property_parcels SET sale_status='AVAILABLE' WHERE parcel_code='FARMISLAND'").update();
        try {
        assertThat(economy.parcel(a,parcel("FARMISLAND"))).containsEntry("areaM2",280).containsEntry("developmentStage","BUILT").containsEntry("netIncomePerMinute",0L);
        UUID id=buy(a,"FARMISLAND");
        assertThatThrownBy(()->buy(other,"FARMISLAND")).isInstanceOf(ApiProblem.class);
        UUID space=db.sql("SELECT id FROM space_instances WHERE property_asset_id=?").param(id).query(UUID.class).single();
        assertThat(economy.mine(a).get("items").toString()).contains("propertyClass=FARM","parcelCode=FARMISLAND");
        assertThatThrownBy(()->properties.enter(a,space,java.util.Map.of("x",0.0,"z",0.0,"ry",0.0))).isInstanceOf(ApiProblem.class);
        assertThatThrownBy(()->development.build(a,id,"COTTAGE","farm-build")).isInstanceOf(ApiProblem.class);
        db.sql("UPDATE property_instances SET income_calculated_at=now()-interval '2 minutes 1 second' WHERE owned_asset_id=?").param(id).update();
        assertThat(economy.claim(a,id,"farm-claim").body().get("claimedIncome").asLong()).as("보유 수익 없음").isZero();
        assertThat(economy.claim(a,id,"farm-claim").body().get("claimedIncome").asLong()).isZero();
        var sold=economy.sell(a,id,"farm-sale");
        assertThat(sold.body().get("payout").asLong()).isEqualTo(10200);
        assertThat(economy.sell(a,id,"farm-sale").body().get("coinBalance").asLong()).isEqualTo(sold.body().get("coinBalance").asLong());
        UUID again=buy(other,"FARMISLAND");
        assertThat(again).isNotEqualTo(id);
        economy.sell(other,again,"farm-sale-again"); // 다른 테스트(FarmIslandOwnershipPostgresTest)가 같은 섬을 살 수 있게 비워 둠
        } finally { db.sql("UPDATE property_parcels SET sale_status='DISABLED' WHERE parcel_code='FARMISLAND'").update(); }
    }
    // V20261026012038: 부동산은 사고팔기만 — 오래 가지고 있어도 받을 수익 0 · 원장에 수익 기록 없음 · 모든 등급 · 필지 수익 0
    @Test void holdingAPropertyNeverEarnsIncome() {
        UUID a=account(),id=buy(a,"BUKCHON-HOME");
        db.sql("UPDATE property_instances SET income_calculated_at=now()-interval '2 hours' WHERE owned_asset_id=?").param(id).update();
        assertThat(economy.claim(a,id,"minute-claim").body().get("claimedIncome").asLong()).isZero();
        assertThat(db.sql("SELECT count(*) FROM coin_transactions WHERE reason_id=? AND reason_type='PROPERTY_INCOME'").param(id).query(Long.class).single()).isZero();
        assertThat(db.sql("SELECT count(*) FROM property_class_configs WHERE income_per_minute<>0 OR maintenance_per_minute<>0").query(Long.class).single()).isZero();
        assertThat(db.sql("SELECT count(*) FROM property_parcels WHERE COALESCE(income_per_minute,0)<>0 OR COALESCE(maintenance_per_minute,0)<>0 OR description LIKE '%순수익%' OR description LIKE '%주거 수익%'").query(Long.class).single()).isZero();
    }
    // 보유 수익을 없애는 마이그레이션: 그때까지 쌓인 수익(ACTIVE · 완전한 분 · 최대 24분)은 한 번 정산하고, 다시 돌려도 더 주지 않음
    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.CsvSource({"ACTIVE,2400,600", "ACTIVE,121,50", "ACTIVE,59,0", "SUSPENDED,2400,0"})
    void noHoldingIncomeMigrationPaysWhatWasEarnedOnce(String lifecycle,int elapsed,long earned) throws Exception {
        UUID a=account(),p=db.sql("SELECT id FROM players WHERE account_id=?").param(a).query(UUID.class).single(),asset=UUID.randomUUID();
        db.sql("UPDATE property_parcels SET income_per_minute=40,maintenance_per_minute=15 WHERE parcel_code='HANNAM-HOME'").update();
        db.sql("INSERT INTO owned_assets(id,asset_type,owner_player_id,lifecycle_status) VALUES(?,'PROPERTY',?,?)").params(asset,p,lifecycle).update();
        db.sql("INSERT INTO property_instances(owned_asset_id,parcel_id,property_type,purchase_price,income_calculated_at) VALUES(?,?,'STUDIO',3000,now()-make_interval(secs=>?))").params(asset,parcel("HANNAM-HOME"),elapsed).update();
        String migration;
        try(var resource=getClass().getResourceAsStream("/db/migration/V20261026012038__property_no_holding_income.sql")) {
            migration=new String(resource.readAllBytes(),java.nio.charset.StandardCharsets.UTF_8);
        }
        try {
            db.sql(migration).update();
            assertThat(db.sql("SELECT coin_balance FROM players WHERE id=?").param(p).query(Long.class).single()).isEqualTo(100000+earned);
            assertThat(db.sql("SELECT count(*) FROM coin_transactions WHERE reason_id=? AND reason_type='PROPERTY_INCOME'").param(asset).query(Long.class).single()).isEqualTo(earned>0?1:0);
            assertThat(db.sql("SELECT income_per_minute FROM property_parcels WHERE parcel_code='HANNAM-HOME'").query(Long.class).single()).isZero();
            db.sql(migration).update();
            assertThat(db.sql("SELECT coin_balance FROM players WHERE id=?").param(p).query(Long.class).single()).as("다시 돌려도 한 번만").isEqualTo(100000+earned);
        } finally {
            db.sql("UPDATE property_instances SET released_at=now() WHERE owned_asset_id=?").param(asset).update();
            db.sql("UPDATE owned_assets SET lifecycle_status='BURNED' WHERE id=?").param(asset).update();
        }
    }
    // 안에 있는 동안 집이 팔리면(압류도 같은 terminate) 기록이 지워져도 나가기가 404 로 붙잡지 않고 들어가기 전 섬 위치를 준다
    @Test void someoneInsideASoldHomeCanStillLeaveToWhereTheyCameFrom() {
        UUID a=account(),stranger=account(),parcelId=UUID.randomUUID();
        db.sql("INSERT INTO property_parcels(id,parcel_code,name,district,property_type,property_class,base_price,furniture_allowance,sort_order) VALUES(?,?,'나가기 테스트 집','종로구','STUDIO','SMALL_GARAGE',100,'{}'::jsonb,3000)")
            .params(parcelId,"EXIT-"+parcelId.toString().substring(0,8)).update();
        var bought=properties.purchase(a,parcelId,"exit-buy").body();
        UUID home=UUID.fromString(bought.get("propertyId").asText()),space=UUID.fromString(bought.get("spaceId").asText());
        properties.enter(a,space,java.util.Map.of("x",3.0,"z",4.0,"ry",0.0));
        economy.sell(a,home,"exit-sell");
        var left=properties.exit(a,space);
        assertThat(left).containsEntry("spaceId",space);
        assertThat(left.get("returnPosition").toString()).contains("3").contains("4");
        assertThat(properties.presence(a)).isNull();
        assertThat(properties.exit(a,space)).as("다시 보내도 같음").containsEntry("spaceId",space);
        // 들어간 적 없는 사람에게는 팔린 집이어도 자기 마지막 위치만 줄 뿐 (공간 내용은 주지 않음)
        assertThat(properties.exit(stranger,space)).containsEntry("spaceId",space).doesNotContainKey("items");
    }
    @Test void officetelUnitsHaveSeparateOwnersInteriorsRatesAndSale() {
        UUID a=account(),b=account();
        var first=properties.purchase(a,parcel("GANGNAM-OFFICE-601"),"office-buy");
        UUID one=UUID.fromString(first.body().get("propertyId").asText());
        assertThat(properties.purchase(a,parcel("GANGNAM-OFFICE-601"),"office-buy").body().get("propertyId").asText()).isEqualTo(one.toString());
        UUID two=buy(b,"GANGNAM-OFFICE-602");
        assertThat(one).isNotEqualTo(two);
        assertThat(db.sql("SELECT count(DISTINCT id) FROM space_instances WHERE property_asset_id IN (?,?)").params(one,two).query(Long.class).single()).isEqualTo(2);
        assertThat(economy.parcel(a,parcel("GANGNAM-OFFICE-601"))).containsEntry("propertyClass","OFFICETEL").containsEntry("unitLabel","601호").containsEntry("buildingCode","GANGNAM-LEAF").containsEntry("price",5000L).containsEntry("netIncomePerMinute",0L);
        assertThat(economy.parcel(b,parcel("GANGNAM-OFFICE-602"))).containsEntry("price",5000L).containsEntry("netIncomePerMinute",0L);
        UUID space=UUID.fromString(first.body().get("spaceId").asText());
        assertThat(properties.enter(a,space,java.util.Map.of("x",0.0,"z",0.0,"ry",0.0))).containsEntry("spaceId",space);
        assertThat(properties.enter(b,space,java.util.Map.of("x",0.0,"z",0.0,"ry",0.0))).containsEntry("canEdit",false);
        assertThatThrownBy(()->properties.saveLayout(b,space,1,java.util.List.of())).isInstanceOf(ApiProblem.class);
        db.sql("UPDATE property_instances SET income_calculated_at=now()-interval '2 minutes 1 second' WHERE owned_asset_id=?").param(one).update();
        assertThat(economy.claim(a,one,"office-income").body().get("claimedIncome").asLong()).isZero();
        assertThat(economy.mine(a).get("items").toString()).contains("propertyClass=OFFICETEL","unitLabel=601호");
        assertThat(economy.sell(a,one,"office-sale").body().get("payout").asLong()).isEqualTo(4250);
    }
}
