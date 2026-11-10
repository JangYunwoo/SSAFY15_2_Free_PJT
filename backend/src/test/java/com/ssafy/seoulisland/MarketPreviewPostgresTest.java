package com.ssafy.seoulisland;

import static org.assertj.core.api.Assertions.*;
import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import com.ssafy.seoulisland.market.MarketAutoReview;
import com.ssafy.seoulisland.market.MarketService;
import com.ssafy.seoulisland.market.MarketDtos.*;
import com.ssafy.seoulisland.identity.auth.AuthService;
import com.ssafy.seoulisland.mvp.ApiProblem;
import tools.jackson.databind.JsonNode;

/** 게임 화면 연결용 추가분(V12): 그림 미리보기 · 윗옷 템플릿 · 팔린 횟수 · 구매자 닉네임 · 로컬 자동 검수. */
@Tag("postgres")
@SpringBootTest
@ActiveProfiles("test")
@org.springframework.test.context.ContextConfiguration(initializers=com.ssafy.seoulisland.support.PostgresInitializer.class)
class MarketPreviewPostgresTest {
    static final byte[] PNG={(byte)0x89,'P','N','G','\r','\n',0x1A,'\n',0,0,0,13,'I','H','D','R'};
    @Autowired MarketService market;
    @Autowired MarketAutoReview autoReview;
    @Autowired AuthService auth;
    @Autowired JdbcClient db;

    UUID signup(String prefix,long coins) {
        String name=prefix+UUID.randomUUID().toString().replace("-","").substring(0,16);
        auth.signup(name,"PreviewPassword123!",name.substring(0,8),null);
        UUID account=auth.login(name,"PreviewPassword123!").accountId();
        db.sql("UPDATE players SET coin_balance=? WHERE account_id=?").params(coins,account).update();
        return account;
    }
    String nickname(UUID account) { return db.sql("SELECT nickname FROM players WHERE account_id=?").param(account).query(String.class).single(); }
    JsonNode body(Object result) { return ((com.ssafy.seoulisland.mvp.BusinessOperations.Result)result).body(); }

    @Test void preview_template_sold_count_buyer_name_and_auto_review() {
        UUID creator=signup("pc",0),buyer=signup("pb",500),stranger=signup("ps",0);
        UUID design=UUID.fromString(body(market.createDesign(creator,new CreateDesign("별 티",""),"d")).path("id").asText());
        UUID version=UUID.fromString(body(market.uploadVersion(creator,design,"top-v1",MarketFixtures.glb(false,0.1f),PNG,"v")).path("id").asText());

        // 판매 전: 제작자만 그림을 본다
        assertThat(market.preview(creator,version)).isEqualTo(PNG);
        assertThatThrownBy(()->market.preview(stranger,version)).isInstanceOf(ApiProblem.class);

        // 로컬 자동 검수: 제출한 것만, 시각이 지난 것만 승인
        assertThat(autoReview.approve(Instant.now().plusSeconds(60))).isZero();
        market.submit(creator,design,version,"s");
        assertThat(autoReview.approve(Instant.now().minusSeconds(60))).isZero();
        assertThat(autoReview.approve(Instant.now().plusSeconds(60))).isEqualTo(1);

        UUID listing=UUID.fromString(body(market.list(creator,new CreateListing(version,300L),"l")).path("id").asText());
        assertThat(market.preview(stranger,version)).as("판매 중이면 누구나").isEqualTo(PNG);
        assertThat(market.listing(listing).get("soldCount")).isEqualTo(0L);
        assertThat(market.listing(listing).get("hasPreview")).isEqualTo(true);

        market.purchase(buyer,listing,"\"1\"","p");
        assertThat(market.listing(listing).get("soldCount")).isEqualTo(1L);
        @SuppressWarnings("unchecked")
        var sales=(List<Map<String,Object>>)((Map<String,Object>)market.trades(creator,true,null,20)).get("items");
        assertThat(sales.getFirst().get("buyerNickname")).isEqualTo(nickname(buyer));
        assertThat(sales.getFirst().get("templateId")).isEqualTo("top-v1");

        // 그림 없이 올린 버전, PNG 가 아닌 그림
        UUID plain=UUID.fromString(body(market.uploadVersion(creator,design,"top-v1",MarketFixtures.glb(false,0.05f),null,"v2")).path("id").asText());
        assertThatThrownBy(()->market.preview(creator,plain)).isInstanceOf(ApiProblem.class);
        @SuppressWarnings("unchecked")
        var designs=(List<Map<String,Object>>)((Map<String,Object>)market.designs(creator,null,20)).get("items");
        @SuppressWarnings("unchecked")
        var versions=(List<Map<String,Object>>)designs.getFirst().get("versions");
        assertThat(versions.stream().filter(v->v.get("id").toString().equals(plain.toString())).findFirst().orElseThrow().get("hasPreview")).isEqualTo(false);
        assertThatThrownBy(()->market.uploadVersion(creator,design,"top-v1",MarketFixtures.glb(false,0.02f),"GIF89a..".getBytes(),"v3"))
            .isInstanceOf(ApiProblem.class);
    }
}
