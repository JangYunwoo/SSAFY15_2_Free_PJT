package com.ssafy.seoulisland.property;

import static org.assertj.core.api.Assertions.*;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.transaction.annotation.Transactional;
import com.ssafy.seoulisland.farm.FarmService;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.TaxiService;
import com.ssafy.seoulisland.support.PostgresInitializer;

@Tag("postgres")
@SpringBootTest
@ActiveProfiles({"test","local"})
@ContextConfiguration(initializers=PostgresInitializer.class)
@Transactional
class FarmIslandOwnershipPostgresTest {
    @Autowired JdbcClient db;
    @Autowired PropertyService properties;
    @Autowired PropertyEconomyService economy;
    @Autowired FarmService farms;
    @Autowired TaxiService taxi;

    UUID account() {
        UUID a=UUID.randomUUID(),p=UUID.randomUUID();
        db.sql("INSERT INTO accounts(id) VALUES(?)").param(a).update();
        db.sql("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES(?,?,?,100000)")
            .params(p,a,"island-"+a.toString().substring(0,8)).update();
        return a;
    }
    UUID parcel(String code) {
        return db.sql("SELECT id FROM property_parcels WHERE parcel_code=?").param(code).query(UUID.class).single();
    }
    // V68 부터 농장섬 전체는 새로 팔지 않는다. 이미 산 주민의 흐름(농사 · 무료 택시 · 판매)을 보려고 이 테스트 동안만 다시 연다
    @org.junit.jupiter.api.BeforeEach void reopenLegacyIslandSale() { db.sql("UPDATE property_parcels SET sale_status='AVAILABLE' WHERE parcel_code='FARMISLAND'").update(); }
    @org.junit.jupiter.api.AfterEach void closeLegacyIslandSale() { db.sql("UPDATE property_parcels SET sale_status='DISABLED' WHERE parcel_code='FARMISLAND'").update(); }
    UUID buy(UUID a) {
        return UUID.fromString(properties.purchase(a,parcel("FARMISLAND"),UUID.randomUUID().toString()).body().get("propertyId").asText());
    }
    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(booleans={true,false})
    void islandIsSeparateFromFivePropertyLimitRegardlessOfPurchaseOrder(boolean islandFirst) {
        UUID a=account();
        UUID p=db.sql("SELECT id FROM players WHERE account_id=?").param(a).query(UUID.class).single();
        var homes=db.sql("SELECT id FROM property_parcels WHERE property_class IN ('HOME','APARTMENT','OFFICETEL') AND sale_status='AVAILABLE' ORDER BY parcel_code LIMIT 6")
            .query(UUID.class).list();
        assertThat(homes).hasSize(6);
        if(islandFirst) buy(a);
        for(UUID home:homes.subList(0,5)) properties.purchase(a,home,UUID.randomUUID().toString());
        assertThat(properties.heldCount(p)).isEqualTo(5);
        if(!islandFirst) {
            var requirements=(Map<?,?>)economy.parcel(a,parcel("FARMISLAND")).get("requirements");
            assertThat(requirements.get("blockers").toString()).doesNotContain("PROPERTY_LIMIT_REACHED");
            buy(a);
        }
        assertThat(economy.mine(a).get("heldProperties")).isEqualTo(5L);
        assertThat(((java.util.List<?>)economy.mine(a).get("items"))).hasSize(6);
        assertThat(economy.parcels(a).get("heldProperties")).isEqualTo(5L);
        var requirements=(Map<?,?>)economy.parcel(a,homes.get(5)).get("requirements");
        assertThat(requirements.get("blockers").toString()).contains("PROPERTY_LIMIT_REACHED");
        long balance=db.sql("SELECT coin_balance FROM players WHERE id=?").param(p).query(Long.class).single();
        assertThatThrownBy(()->properties.purchase(a,homes.get(5),UUID.randomUUID().toString()))
            .isInstanceOf(ApiProblem.class).hasMessageContaining("5개");
        assertThat(db.sql("SELECT coin_balance FROM players WHERE id=?").param(p).query(Long.class).single()).isEqualTo(balance);
        db.sql("UPDATE owned_assets SET lifecycle_status='SUSPENDED' WHERE id=(SELECT owned_asset_id FROM property_instances WHERE parcel_id=? AND released_at IS NULL)")
            .param(homes.get(0)).update();
        assertThat(properties.heldCount(p)).isEqualTo(5);
    }
    @Test void islandOwnerFarmsTravelsFreeAndLosesAccessAfterSelling() {
        UUID owner=account(),other=account(),asset=buy(owner);
        assertThat(farms.mine(owner).get("farms").toString()).contains("parcelCode=FARMISLAND","plotCount=4");
        assertThat(farms.mine(other).get("farms").toString()).isEqualTo("[]");
        farms.buySeeds(owner,"LETTUCE",1,"seeds");
        farms.plant(owner,asset,0,"LETTUCE","plant");
        assertThat(farms.mine(owner).get("farms").toString()).contains("cropCode=LETTUCE");
        assertThatThrownBy(()->farms.water(other,asset,0,"other-water")).isInstanceOf(ApiProblem.class);
        assertThat(taxi.ride(owner,"농장섬",0,"island-free",parcel("FARMISLAND")).body().get("fare").asLong()).isZero();
        assertThatThrownBy(()->taxi.ride(other,"농장섬",0,"other-free",parcel("FARMISLAND"))).isInstanceOf(ApiProblem.class);
        economy.sell(owner,asset,"sell-island");
        assertThat(farms.mine(owner).get("farms").toString()).isEqualTo("[]");
        assertThatThrownBy(()->farms.water(owner,asset,0,"sold-water")).isInstanceOf(ApiProblem.class);
        assertThatThrownBy(()->taxi.ride(owner,"농장섬",0,"sold-free",parcel("FARMISLAND"))).isInstanceOf(ApiProblem.class);
        UUID next=buy(other);
        assertThat(next).isNotEqualTo(asset);
        assertThat(farms.mine(other).get("farms").toString()).contains("parcelCode=FARMISLAND").doesNotContain("cropCode=LETTUCE");
    }

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.CsvSource({"NODEUL-FARM,1200,8", "FARMISLAND-F01,500,0"})
    void conversionRefundsOldLandIncomeExpansionAndPlantedSeedOnceAndKeepsHistory(String code,long price,long earned) throws Exception {
        UUID a=account(),p=db.sql("SELECT id FROM players WHERE account_id=?").param(a).query(UUID.class).single();
        UUID asset=UUID.randomUUID();
        db.sql("UPDATE property_parcels SET income_per_minute=7,maintenance_per_minute=3 WHERE parcel_code='NODEUL-FARM'").update();
        db.sql("INSERT INTO owned_assets(id,asset_type,owner_player_id,lifecycle_status) VALUES(?,'PROPERTY',?,'ACTIVE')").params(asset,p).update();
        db.sql("INSERT INTO property_instances(owned_asset_id,parcel_id,property_type,purchase_price,income_calculated_at) VALUES(?,?,'STUDIO',?,now()-interval '2 minutes 1 second')")
            .params(asset,parcel(code),price).update();
        db.sql("INSERT INTO farm_instances(owned_asset_id,plot_count) VALUES(?,6)").param(asset).update();
        db.sql("INSERT INTO farm_plots(property_asset_id,slot_index,crop_code,planted_at) VALUES(?,0,'LETTUCE',now())").param(asset).update();
        db.sql("INSERT INTO item_definitions(code,name,item_type,base_price,stackable,tradable) VALUES('SEED_LETTUCE','상추 씨앗','RESOURCE',20,TRUE,FALSE) ON CONFLICT(code) DO NOTHING").update();
        db.sql("INSERT INTO coin_transactions(player_id,amount,balance_after,reason_type,reason_id) VALUES(?,-400,100000,'FARM_EXPAND',?)").params(p,asset).update();
        String migration;
        try(var resource=getClass().getResourceAsStream("/db/migration/V58__farm_island_ownership.sql")) {
            migration=new String(resource.readAllBytes(),StandardCharsets.UTF_8);
        }
        // 이미 끝까지 마이그레이션된 DB 에서 V58 의 데이터 변환만 다시 돌린다: 외관 스타일 제약 재생성은 V58 시점 목록이라
        // 뒤 마이그레이션이 추가한 외관(V63 송파 주거 세대 APT_SONGPA·OFFICE_SONGPA 등)을 가진 행 때문에 실패하므로 뺀다
        int from=migration.indexOf("ALTER TABLE property_parcels DROP CONSTRAINT property_parcels_exterior_style_check;");
        int to=migration.indexOf("ALTER TABLE property_parcels DROP CONSTRAINT ck_property_development;");
        assertThat(from).isPositive().isLessThan(to);
        migration=migration.substring(0,from)+migration.substring(to);
        db.sql(migration).update();
        long expected=100000+price+earned+420;
        assertThat(db.sql("SELECT coin_balance FROM players WHERE id=?").param(p).query(Long.class).single()).isEqualTo(expected);
        assertThat(db.sql("SELECT purchase_refund,income_refund,cultivation_refund FROM property_farm_retirements WHERE property_asset_id=?")
            .param(asset).query((r,n)->Map.of("purchase",r.getLong(1),"income",r.getLong(2),"cultivation",r.getLong(3))).single())
            .containsExactlyInAnyOrderEntriesOf(Map.of("purchase",price,"income",earned,"cultivation",420L));
        assertThat(db.sql("SELECT crop_code FROM farm_plots WHERE property_asset_id=?").param(asset).query(String.class).single()).isEqualTo("LETTUCE");
        assertThat(db.sql("SELECT lifecycle_status FROM owned_assets WHERE id=?").param(asset).query(String.class).single()).isEqualTo("BURNED");
        assertThat(economy.mine(a).get("items").toString()).doesNotContain(asset.toString());
        db.sql(migration).update();
        assertThat(db.sql("SELECT coin_balance FROM players WHERE id=?").param(p).query(Long.class).single()).isEqualTo(expected);
        assertThat(db.sql("SELECT count(*) FROM coin_transactions WHERE reason_id=? AND reason_type IN ('REFUND','PROPERTY_INCOME')")
            .param(asset).query(Long.class).single()).isEqualTo(earned>0?2:1);
    }
}
