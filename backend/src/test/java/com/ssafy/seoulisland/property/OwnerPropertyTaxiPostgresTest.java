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
class OwnerPropertyTaxiPostgresTest {
    @Autowired JdbcClient db;
    @Autowired PropertyService properties;
    @Autowired TaxiService taxi;
    // V68 부터 지도에 건물이 없는 카탈로그 매물(정원 · 북촌 · 한남 주택, 하늘아파트 302 · 501호, 강남 리프 오피스텔)은 새로 팔지 않는다.
    //  이미 산 주민이 쓰는 그 매물의 가격 · 수익 · 판매 규칙을 그대로 검사하려고 테스트 트랜잭션 안에서만 다시 연다 (끝나면 되돌아감)
    static final String UNPLACED = "('GARDEN-HOME','BUKCHON-HOME','HANNAM-HOME','JONGNO-302','JONGNO-501','GANGNAM-OFFICE-601','GANGNAM-OFFICE-602')";
    @org.junit.jupiter.api.BeforeEach void reopenUnplacedCatalogForThisTest() { db.sql("UPDATE property_parcels SET sale_status='AVAILABLE' WHERE parcel_code IN " + UNPLACED).update(); }
    UUID account() {
        UUID a=UUID.randomUUID(),p=UUID.randomUUID();
        db.sql("INSERT INTO accounts(id) VALUES(?)").param(a).update();
        db.sql("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES(?,?,?,100000)").params(p,a,"catalog-"+a.toString().substring(0,8)).update();
        return a;
    }
    UUID parcel(String code) {return db.sql("SELECT id FROM property_parcels WHERE parcel_code=?").param(code).query(UUID.class).single();}
    UUID buy(UUID a,String code) {return UUID.fromString(properties.purchase(a,parcel(code),UUID.randomUUID().toString()).body().get("propertyId").asText());}
    @Test void ownedTaxiIsFreeIdempotentAndDoesNotWriteZeroLedger() {
        UUID a=account();buy(a,"GARDEN-HOME");
        String key=UUID.randomUUID().toString();
        var first=taxi.ride(a,"종로 하늘아파트 301호",0,key,parcel("GARDEN-HOME"));
        assertThat(first.body().get("fare").asLong()).isZero();
        assertThat(first.body().get("coinBalance").asLong()).isEqualTo(97500);
        var replay=taxi.ride(a,"종로 하늘아파트 301호",0,key,parcel("GARDEN-HOME")).body();
        assertThat(replay.get("operationId").asText()).isEqualTo(first.body().get("operationId").asText());
        assertThat(replay.get("coinBalance").asLong()).isEqualTo(97500);
        assertThat(db.sql("SELECT count(*) FROM coin_transactions WHERE reason_type='TAXI_FARE' AND player_id=(SELECT id FROM players WHERE account_id=?)").param(a).query(Long.class).single()).isZero();
        assertThatThrownBy(()->taxi.ride(account(),"다른 집",0,"not-owned",parcel("GARDEN-HOME"))).isInstanceOf(ApiProblem.class);
    }
    @Test void arbitraryZeroFareIsRejected() {
        assertThatThrownBy(()->taxi.ride(account(),"남산",0,"fake")).isInstanceOf(ApiProblem.class);
    }

    @Test void activeOfficetelOwnerCanTravelFreeAndOtherPlayersCannot() {
        UUID a=account();buy(a,"GANGNAM-OFFICE-601");
        var result=taxi.ride(a,"내 오피스텔",0,"office-free",parcel("GANGNAM-OFFICE-601"));
        assertThat(result.body().get("fare").asLong()).isZero();
        assertThat(result.body().get("coinBalance").asLong()).isEqualTo(94800);
        assertThatThrownBy(()->taxi.ride(account(),"다른 호실",0,"office-other",parcel("GANGNAM-OFFICE-601"))).isInstanceOf(ApiProblem.class);
    }
}
