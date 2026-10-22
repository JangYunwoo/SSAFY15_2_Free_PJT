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
import com.ssafy.seoulisland.mvp.TaxiService;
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
    @Autowired PropertyShop shop;
    UUID account() {
        UUID a=UUID.randomUUID(),p=UUID.randomUUID();
        db.sql("INSERT INTO accounts(id) VALUES(?)").param(a).update();
        db.sql("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES(?,?,?,100000)").params(p,a,"catalog-"+a.toString().substring(0,8)).update();
        return a;
    }
    UUID parcel(String code) {return db.sql("SELECT id FROM property_parcels WHERE parcel_code=?").param(code).query(UUID.class).single();}
    UUID buy(UUID a,String code) {return UUID.fromString(properties.purchase(a,parcel(code),UUID.randomUUID().toString()).body().get("propertyId").asText());}
    @Test void tenListingsHaveIndependentRatesAndSharedApartmentUnits() {
        var rows=db.sql("SELECT property_class,exterior_style,base_price,income_per_minute-maintenance_per_minute AS net FROM property_parcels WHERE property_class IN ('HOME','APARTMENT','SHOP')")
            .query((r,n)->java.util.List.of(r.getString(1),r.getString(2),r.getLong(3),r.getLong(4))).list();
        assertThat(rows).hasSize(10);
        assertThat(rows.stream().map(r->r.get(1)).distinct()).hasSize(10);
        assertThat(rows.stream().map(r->r.get(2)).distinct()).hasSize(10);
        assertThat(rows.stream().map(r->r.get(3)).distinct()).hasSize(10);
        UUID a=account(),b=account();
        UUID p1=buy(a,"JONGNO-301"),p2=buy(b,"JONGNO-302");
        assertThat(p1).isNotEqualTo(p2);
        assertThat(db.sql("SELECT count(DISTINCT si.id) FROM space_instances si WHERE si.property_asset_id IN (?,?)").params(p1,p2).query(Long.class).single()).isEqualTo(2);
        assertThat(economy.parcel(a,parcel("JONGNO-301"))).containsEntry("buildingCode","JONGNO-SKY").containsEntry("unitLabel","301호").containsEntry("netIncomePerMinute",28L);
        assertThat(economy.mine(a).get("items").toString()).contains("unitLabel=301호","netIncomePerMinute=28");
    }
    @Test void shopTradesPersistStocksAndWalletWithoutDuplicateCharging() {
        UUID a=account(),id=buy(a,"SEONGSU-SHOP");
        var bought=shop.trade(a,id,"PROPERTY_BREAD","BUY",2,"bread-buy");
        assertThat(bought.body().get("coinBalance").asLong()).isEqualTo(93440);
        assertThat(shop.trade(a,id,"PROPERTY_BREAD","BUY",2,"bread-buy").body().get("coinBalance").asLong()).isEqualTo(93440);
        assertThat(shop.stock(a,id).toString()).contains("quantity=2");
        assertThat(shop.trade(a,id,"PROPERTY_BREAD","SELL",1,"bread-sell").body().get("coinBalance").asLong()).isEqualTo(93464);
        assertThatThrownBy(()->shop.trade(a,id,"PROPERTY_BREAD","SELL",2,"oversell")).isInstanceOf(ApiProblem.class);
    }
    @Test void anotherPlayerCannotOperateShop() {
        UUID a=account(),id=buy(a,"SEONGSU-SHOP"),b=account();
        assertThatThrownBy(()->shop.stock(b,id)).isInstanceOf(ApiProblem.class);
    }
    @Test void listingRatesDriveActualMinuteClaims() {
        UUID a=account(),id=buy(a,"BUKCHON-HOME");
        db.sql("UPDATE property_instances SET income_calculated_at=now()-interval '2 minutes 1 second' WHERE owned_asset_id=?").param(id).update();
        assertThat(economy.claim(a,id,"minute-claim").body().get("claimedIncome").asLong()).isEqualTo(20);
    }
}
