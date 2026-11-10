package com.ssafy.seoulisland;

import static org.assertj.core.api.Assertions.*;
import java.net.*;
import java.net.http.*;
import java.util.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.ActiveProfiles;
import com.ssafy.seoulisland.market.MarketService;
import com.ssafy.seoulisland.market.MarketDtos.*;
import com.ssafy.seoulisland.identity.auth.AuthService;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 첫 테스트 뒤 서버/빈/커넥션을 실제 종료하고 새 서버에서 기존 JDBC 세션과 구매 상태를 읽는다. */
@Tag("postgres")
@TestMethodOrder(MethodOrderer.OrderAnnotation.class)
@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles({"test","local"})
@org.springframework.test.context.ContextConfiguration(initializers=com.ssafy.seoulisland.support.PostgresInitializer.class)
class MarketRestartPostgresTest {
    @LocalServerPort int port;
    @Autowired MarketService market;
    @Autowired AuthService auth;
    @Autowired JsonMapper json;
    @Autowired JdbcClient db;
    static UUID buyer,version,target;
    static String login;
    static final String PASSWORD="RestartPassword123!";
    static final HttpClient client=HttpClient.newBuilder().cookieHandler(new CookieManager(null,CookiePolicy.ACCEPT_ALL)).build();

    UUID signup(String prefix) {
        String name=prefix+UUID.randomUUID().toString().replace("-","").substring(0,16);
        auth.signup(name,PASSWORD,name.substring(0,8),null);
        return UUID.fromString(auth.login(name,PASSWORD).accountId().toString());
    }
    @Test @Order(1) @DirtiesContext(methodMode=DirtiesContext.MethodMode.AFTER_METHOD)
    void purchase_and_apply_before_application_shutdown() throws Exception {
        UUID admin=signup("ad"),creator=signup("cr");
        db.sql("UPDATE accounts SET role='ADMIN' WHERE id=?").param(admin).update();
        login="rs"+UUID.randomUUID().toString().replace("-","").substring(0,16);
        auth.signup(login,PASSWORD,login.substring(0,8),null); buyer=UUID.fromString(auth.login(login,PASSWORD).accountId().toString());
        UUID player=db.sql("SELECT id FROM players WHERE account_id=?").param(buyer).query(UUID.class).single();
        db.sql("UPDATE players SET coin_balance=500 WHERE id=?").param(player).update();
        UUID design=UUID.fromString(market.createDesign(creator,new CreateDesign("재기동 모자","지속성"),"design").body().path("id").asText());
        version=UUID.fromString(market.uploadVersion(creator,design,"hat-v1",MarketFixtures.glb(false,0.1f),null,"upload").body().path("id").asText());
        market.submit(creator,design,version,"submit");
        market.moderate(admin,version,new Moderate(ModerationStatus.APPROVED,"검수",null),"approve");
        UUID listing=UUID.fromString(market.list(creator,new CreateListing(version,100L),"listing").body().path("id").asText());
        market.purchase(buyer,listing,"\"1\"","purchase");
        target=UUID.fromString(market.provision(admin,player,"hat-v1","테스트 지급","target").body().path("id").asText());
        market.apply(buyer,"ACCESSORY",target,version,"apply");
        String token=get("/auth/csrf").path("token").asText();
        var response=client.send(HttpRequest.newBuilder(uri("/auth/login")).header("Content-Type","application/json").header("X-CSRF-TOKEN",token)
            .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(Map.of("loginId",login,"password",PASSWORD)))).build(),HttpResponse.BodyHandlers.ofString());
        assertThat(response.statusCode()).isEqualTo(200);
    }
    @Test @Order(2) void after_new_server_starts_session_license_application_and_ledger_still_exist() throws Exception {
        assertThat(get("/me/wallet").path("coinBalance").asInt()).isEqualTo(400);
        assertThat(get("/me/licenses").path("items").get(0).path("designVersionId").asText()).isEqualTo(version.toString());
        var restored=get("/me/design-targets").path("items").get(0);
        assertThat(restored.path("id").asText()).isEqualTo(target.toString());
        assertThat(restored.path("designVersionId").asText()).isEqualTo(version.toString());
        assertThat(restored.path("designUsable").asBoolean()).isTrue();
        assertThat(get("/me/market/purchases").path("items").size()).isEqualTo(1);
        var response=client.send(HttpRequest.newBuilder(uri("/design-versions/"+version+"/artifact")).GET().build(),HttpResponse.BodyHandlers.ofByteArray());
        assertThat(response.statusCode()).isEqualTo(200); assertThat(response.body()).isEqualTo(MarketFixtures.glb(false,0.1f));
    }
    URI uri(String path) { return URI.create("http://localhost:"+port+"/api/v1"+path); }
    JsonNode get(String path) throws Exception {
        var response=client.send(HttpRequest.newBuilder(uri(path)).GET().build(),HttpResponse.BodyHandlers.ofString());
        assertThat(response.statusCode()).as(response.body()).isEqualTo(200); return json.readTree(response.body());
    }
}
