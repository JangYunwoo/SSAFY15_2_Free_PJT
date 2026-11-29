package com.ssafy.seoulisland;
import static com.ssafy.seoulisland.MarketFixtures.glb;

import static org.assertj.core.api.Assertions.*;
import java.net.*;
import java.net.http.*;
import java.nio.*;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import com.ssafy.seoulisland.market.MarketService;
import com.ssafy.seoulisland.mvp.ApiProblem;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 실제 PostgreSQL/Flyway/HTTP/쿠키/CSRF를 사용한다. 코인 지급과 관리자 승격만 테스트 fixture다. */
@Tag("postgres")
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles({"test","local"})
@org.springframework.test.context.ContextConfiguration(initializers=com.ssafy.seoulisland.support.PostgresInitializer.class)
class MarketPostgresTest {
    @LocalServerPort int port;
    @Autowired JsonMapper json;
    @Autowired JdbcClient db;
    @Autowired MarketService market;
    @Autowired com.ssafy.seoulisland.mvp.CustomizationService customizations;
    User admin;
    static final String PASSWORD="MarketPassword123!";

    class Browser {
        final CookieManager cookies=new CookieManager(null,CookiePolicy.ACCEPT_ALL);
        final HttpClient http=HttpClient.newBuilder().cookieHandler(cookies).build();
        String token;
        HttpRequest.Builder request(String path,String key,String match) {
            var b=HttpRequest.newBuilder(URI.create("http://localhost:"+port+"/api/v1"+path)).timeout(Duration.ofSeconds(20));
            if(token!=null) b.header("X-CSRF-TOKEN",token);
            if(key!=null) b.header("Idempotency-Key",key);
            if(match!=null) b.header("If-Match",match);
            return b;
        }
        HttpResponse<String> send(String method,String path,Object body,String key,String match) throws Exception {
            var b=request(path,key,match);
            if(body!=null) b.header("Content-Type","application/json");
            return http.send(b.method(method,body==null?HttpRequest.BodyPublishers.noBody():HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body))).build(),HttpResponse.BodyHandlers.ofString());
        }
        JsonNode call(String method,String path,Object body,String key,String match,int status) throws Exception {
            var r=send(method,path,body,key,match);
            assertThat(r.statusCode()).as("%s %s: %s",method,path,r.body()).isEqualTo(status);
            return r.body().isBlank()?json.createObjectNode():json.readTree(r.body());
        }
        JsonNode get(String path) throws Exception { return call("GET",path,null,null,null,200); }
        JsonNode post(String path,Object body,int status) throws Exception { return call("POST",path,body,UUID.randomUUID().toString(),null,status); }
        void csrf() throws Exception { token=get("/auth/csrf").path("token").asText(); }
    }
    class User extends Browser {
        final String login="mk"+UUID.randomUUID().toString().replace("-","").substring(0,18);
        UUID account,player;
        User() throws Exception {
            csrf(); post("/auth/signup",Map.of("loginId",login,"password",PASSWORD,"nickname",login.substring(0,8)),201); login();
        }
        void login() throws Exception {
            csrf(); var me=post("/auth/login",Map.of("loginId",login,"password",PASSWORD),200);
            account=UUID.fromString(get("/me").path("account").path("id").asText()); player=UUID.fromString(me.path("player").path("id").asText()); csrf();
        }
        void fund(long amount) { db.sql("UPDATE players SET coin_balance=? WHERE id=?").params(amount,player).update(); }
        long balance() throws Exception { return get("/me/wallet").path("coinBalance").asLong(); }
        UUID design(String title) throws Exception { return uuid(post("/designs",Map.of("title",title,"description","동글서울 제작 디자인"),201),"id"); }
        JsonNode upload(UUID design,String template,byte[] bytes,int expected) throws Exception {
            String boundary="market-boundary";
            byte[] head=("--"+boundary+"\r\nContent-Disposition: form-data; name=\"templateId\"\r\n\r\n"+template+
                "\r\n--"+boundary+"\r\nContent-Disposition: form-data; name=\"file\"; filename=\"design.glb\"\r\nContent-Type: model/gltf-binary\r\n\r\n").getBytes(StandardCharsets.UTF_8);
            byte[] tail=("\r\n--"+boundary+"--\r\n").getBytes(StandardCharsets.UTF_8);
            var b=request("/designs/"+design+"/versions",UUID.randomUUID().toString(),null).header("Content-Type","multipart/form-data; boundary="+boundary);
            var r=http.send(b.POST(HttpRequest.BodyPublishers.ofByteArrays(List.of(head,bytes,tail))).build(),HttpResponse.BodyHandlers.ofString());
            assertThat(r.statusCode()).as(r.body()).isEqualTo(expected); return json.readTree(r.body());
        }
        JsonNode buy(UUID listing,String key,String match,int expected) throws Exception { return call("POST","/market/listings/"+listing+"/purchase",null,key,match,expected); }
    }
    @BeforeAll void setup() throws Exception {
        admin=new User(); db.sql("UPDATE accounts SET role='ADMIN' WHERE id=?").param(admin.account).update();
    }
    static UUID uuid(JsonNode node,String key) { return UUID.fromString(node.path(key).asText()); }
    record Sale(UUID design,UUID version,UUID listing) {}
    Sale sale(User seller,String template,String title) throws Exception { return sale(seller,template,title,0.1f); }
    Sale sale(User seller,String template,String title,float shape) throws Exception {
        UUID design=seller.design(title); UUID version=uuid(seller.upload(design,template,glb(false,shape),201),"id");
        seller.post("/designs/"+design+"/submit?versionId="+version,null,200);
        admin.post("/admin/design-versions/"+version+"/moderation",Map.of("status","APPROVED","reason","파일·외형·호환 검사 확인"),200);
        UUID listing=uuid(seller.post("/market/listings",Map.of("designVersionId",version,"price",100),201),"id");
        return new Sale(design,version,listing);
    }
    @Test void debt_blocks_creation_market_until_repaid_and_preserves_retry() throws Exception {
        User seller=new User(),buyer=new User(); buyer.fund(1000);
        Sale sale=sale(seller,"chair-v1","대출 디자인");
        UUID loan=com.ssafy.seoulisland.support.LoanFixtures.active(db,buyer.player,10,0);
        String k=UUID.randomUUID().toString();
        assertThat(buyer.buy(sale.listing,k,"\"1\"",409).path("code").asText()).isEqualTo("OUTSTANDING_LOAN");
        assertThat(buyer.balance()).isEqualTo(1000);
        assertThat(seller.balance()).isZero();
        buyer.post("/loans/"+loan+"/repayments",Map.of("amount",10),201);
        var bought=buyer.buy(sale.listing,k,"\"1\"",201);
        com.ssafy.seoulisland.support.LoanFixtures.active(db,buyer.player,10,0);
        assertThat(buyer.buy(sale.listing,k,"\"1\"",201)).isEqualTo(bought);
        assertThat(buyer.balance()).isEqualTo(890);
    }

    @Autowired com.ssafy.seoulisland.identity.auth.AccountWithdrawalService withdrawals;
    @Test void retired_original_design_is_server_owned_and_buyer_cannot_relist() throws Exception {
        User seller=new User(),buyer=new User(),later=new User(); buyer.fund(1000); later.fund(1000);
        Sale sale=sale(seller,"chair-v1","서버 보관",0.0731f);
        buyer.buy(sale.listing,UUID.randomUUID().toString(),"\"1\"",201);
        withdrawals.withdraw(new com.ssafy.seoulisland.identity.auth.PlayerPrincipal(seller.account,seller.player,"test"),"DELETE",PASSWORD);
        UUID custodian=db.sql("SELECT player_id FROM server_design_custodian").query(UUID.class).single();
        assertThat(db.sql("SELECT creator_player_id FROM designs WHERE id=?").param(sale.design).query(UUID.class).single()).isEqualTo(custodian);
        assertThat(db.sql("SELECT original_player_id FROM retired_design_custody WHERE resource_kind='DESIGN' AND resource_id=?").param(sale.design).query(UUID.class).single()).isEqualTo(seller.player);
        assertThat(buyer.post("/market/listings",Map.of("designVersionId",sale.version,"price",100),403).path("code").asText()).isEqualTo("NOT_CREATOR");
        UUID copied=buyer.design("복사 판매 시도");
        UUID copyVersion=uuid(buyer.upload(copied,"chair-v1",glb(false,0.0731f),201),"id");
        buyer.post("/designs/"+copied+"/submit?versionId="+copyVersion,null,200);
        admin.post("/admin/design-versions/"+copyVersion+"/moderation",Map.of("status","APPROVED","reason","검수 테스트"),200);
        assertThat(buyer.post("/market/listings",Map.of("designVersionId",copyVersion,"price",100),409).path("code").asText()).isEqualTo("DESIGN_NOT_SELLABLE");
        later.buy(sale.listing,UUID.randomUUID().toString(),"\"2\"",201);
        assertThat(db.sql("SELECT count(*) FROM market_trades WHERE listing_id=? AND seller_player_id=?").params(sale.listing,seller.player).query(Long.class).single()).isEqualTo(1);
        assertThat(db.sql("SELECT count(*) FROM market_trades WHERE listing_id=? AND seller_player_id=?").params(sale.listing,custodian).query(Long.class).single()).isEqualTo(1);
    }

    UUID target(User owner,String template) throws Exception {
        return uuid(admin.post("/admin/players/"+owner.player+"/design-targets",Map.of("templateId",template,"reason","테스트 대상 지급"),201),"id");
    }
    UUID targetFixture(User owner,String template) {
        UUID id=UUID.randomUUID();
        db.sql("""
            INSERT INTO design_targets(id,player_id,template_id,slot,character_type)
            SELECT ?,?,id,slot,CASE WHEN category='CHARACTER' THEN 'human' ELSE 'any' END
              FROM design_templates WHERE id=?
            """).params(id,owner.player,template).update();
        return id;
    }
    JsonNode apply(User user,String type,UUID target,UUID version,int status) throws Exception {
        return user.call("PUT","/me/design-applications/"+type+"/"+target,Map.of("designVersionId",version),UUID.randomUUID().toString(),null,status);
    }


    @Test void all_market_write_routes_require_csrf_including_encoded_paths() throws Exception {
        User user=new User(); user.token=null;
        String id=UUID.randomUUID().toString();
        for(String path:List.of("/designs","/%64esigns","/market/listings","/reports",
                "/admin/design-versions/"+id+"/moderation","/admin/players/"+id+"/design-targets"))
            user.call("POST",path,Map.of(),"csrf-check",null,403);
        user.call("PUT","/me/design-applications/VEHICLE/"+id,Map.of(),"csrf-check",null,403);
        user.call("PATCH","/market/listings/"+id,Map.of(),"csrf-check","\"1\"",403);
        user.call("DELETE","/market/listings/"+id,null,"csrf-check","\"1\"",403);
    }

    @Test void stale_tab_player_header_cannot_charge_a_different_session_account() throws Exception {
        User seller=new User(),buyer=new User(); buyer.fund(100);
        Sale sale=sale(seller,"chair-v1","다른 탭 결제 경계");
        var wrong=buyer.request("/market/listings/"+sale.listing+"/purchase","stale-tab","\"1\"")
            .header("X-Player-ID",seller.player.toString()).POST(HttpRequest.BodyPublishers.noBody()).build();
        var response=buyer.http.send(wrong,HttpResponse.BodyHandlers.ofString());
        assertThat(response.statusCode()).isEqualTo(409);
        assertThat(json.readTree(response.body()).path("code").asText()).isEqualTo("SESSION_CHANGED");
        assertThat(buyer.balance()).isEqualTo(100); assertThat(seller.balance()).isEqualTo(0);
        assertThat(buyer.get("/me/licenses").path("items")).isEmpty();
        var right=buyer.request("/market/listings/"+sale.listing+"/purchase","correct-tab","\"1\"")
            .header("X-Player-ID",buyer.player.toString()).POST(HttpRequest.BodyPublishers.noBody()).build();
        assertThat(buyer.http.send(right,HttpResponse.BodyHandlers.ofString()).statusCode()).isEqualTo(201);
        assertThat(buyer.balance()).isEqualTo(0); assertThat(seller.balance()).isEqualTo(95);
        // 📱 만든 사람 메일함: 검수 승인 한 통 · 판매 한 통 (+95냥)
        assertThat(db.sql("SELECT count(*) FROM player_mail WHERE player_id=? AND kind='DESIGN_REVIEWED' AND data->>'status'='APPROVED'").param(seller.player).query(Long.class).single()).isEqualTo(1);
        assertThat(db.sql("SELECT data->>'earnings' FROM player_mail WHERE player_id=? AND kind='MARKET_SOLD'").param(seller.player).query(String.class).list()).containsExactly("95");
        assertThat(db.sql("SELECT count(*) FROM player_mail WHERE player_id=?").param(buyer.player).query(Long.class).single()).isZero();
    }

    @Test void all_five_templates_buy_apply_relogin_and_preserve_server_performance() throws Exception {
        User seller=new User(),buyer=new User(); buyer.fund(1000);
        var templates=buyer.get("/design-templates"); assertThat(templates.size()).isEqualTo(7); // V12 top-v1 은 MarketPreviewPostgresTest · hair-v1 은 아래 헤어 시험
        for(String template:List.of("vehicle-l1-v1","vehicle-l2-v1","vehicle-l3-v1","chair-v1","hat-v1")) {
            Sale sale=sale(seller,template,"시나리오 "+template); String type=template.startsWith("vehicle")?"VEHICLE":template.startsWith("chair")?"FURNITURE":"ACCESSORY";
            UUID owned=target(buyer,template); var buy=buyer.buy(sale.listing,"buy-"+template,"\"1\"",201);
            assertThat(buy.path("paidCoins").asInt()).isEqualTo(100);
            assertThat(buy.path("creatorEarnings").asInt()).isEqualTo(95);
            assertThat(buy.path("platformFee").asInt()).isEqualTo(5);
            apply(buyer,type,owned,sale.version,200);
            buyer.call("POST","/auth/logout",null,null,null,204); buyer.login();
            var targets=buyer.get("/me/design-targets").path("items");
            JsonNode restored=null; for(var item:targets) if(item.path("id").asText().equals(owned.toString())) restored=item;
            assertThat(restored).isNotNull(); assertThat(restored.path("designVersionId").asText()).isEqualTo(sale.version.toString());
            assertThat(restored.path("designUsable").asBoolean()).isTrue();
            assertThat(restored.path("appliedAt").asText()).isNotBlank();
            java.time.Instant.parse(restored.path("appliedAt").asText());
            var ownDesigns=seller.get("/me/designs").path("items");
            JsonNode ownDesign=null; for(var d:ownDesigns) if(d.path("id").asText().equals(sale.design.toString())) ownDesign=d;
            assertThat(ownDesign).isNotNull();
            assertThat(ownDesign.path("listings").get(0).path("id").asText()).isEqualTo(sale.listing.toString());
            assertThat(ownDesign.path("listings").get(0).path("price").asInt()).isEqualTo(100);
            JsonNode rules=null; for(var t:templates) if(t.path("id").asText().equals(template)) rules=t.path("rules");
            assertThat(restored.path("rules")).isEqualTo(rules);
            var file=buyer.http.send(buyer.request("/design-versions/"+sale.version+"/artifact",null,null).GET().build(),HttpResponse.BodyHandlers.ofByteArray());
            assertThat(file.statusCode()).isEqualTo(200); assertThat(file.body()).isEqualTo(glb(false,0.1f));
            buyer.call("PUT","/me/design-applications/"+type+"/"+owned,Map.of("designVersionId",sale.version,"maxSpeed",999),"tamper",null,400);
            seller.call("DELETE","/market/listings/"+sale.listing,null,"cancel-"+template, "\"1\"",200);
            apply(buyer,type,owned,sale.version,200); // 판매 중단은 기존 사용권에 영향을 주지 않는다.
        }
        assertThat(buyer.balance()).isEqualTo(500); assertThat(seller.balance()).isEqualTo(475);
        assertThat(seller.get("/me/market/earnings").path("earnedCoins").asInt()).isEqualTo(475);
        assertThat(buyer.get("/me/market/purchases").path("items").size()).isEqualTo(5);
        assertThat(seller.get("/me/market/sales").path("items").size()).isEqualTo(5);
        assertThat(buyer.get("/me/licenses").path("items").size()).isEqualTo(5);
        assertThat(admin.get("/admin/market/metrics").path("integrity").path("inconsistentTrades").asInt()).isZero();
    }

    @Test void price_etag_replay_key_reuse_cancel_and_multiple_buyers() throws Exception {
        User seller=new User(),buyer=new User(),second=new User(); buyer.fund(500); second.fund(500);
        Sale s=sale(seller,"vehicle-l1-v1","가격 테스트");
        assertThat(buyer.send("GET","/market/listings/"+s.listing,null,null,null).headers().firstValue("ETag")).contains("\"1\"");
        buyer.buy(s.listing,"missing",null,428);
        seller.call("PATCH","/market/listings/"+s.listing,Map.of("price",200),"price","\"1\"",200);
        assertThat(buyer.buy(s.listing,"stale","\"1\"",412).path("code").asText()).isEqualTo("PRICE_CHANGED");
        var first=buyer.buy(s.listing,"purchase","\"2\"",201);
        assertThat(buyer.buy(s.listing,"purchase","\"2\"",201)).isEqualTo(first);
        assertThat(buyer.buy(s.listing,"new","\"2\"",409).path("code").asText()).isEqualTo("ALREADY_LICENSED");
        assertThat(buyer.buy(s.listing,"purchase","\"1\"",409).path("code").asText()).isEqualTo("IDEMPOTENCY_KEY_REUSED");
        second.buy(s.listing,"other","\"2\"",201);
        assertThat(seller.balance()).isEqualTo(380);
        seller.call("DELETE","/market/listings/"+s.listing,null,"stop","\"2\"",200);
        assertThat(buyer.buy(s.listing,"purchase","\"2\"",201)).isEqualTo(first);
        User late=new User(); late.fund(500);
        assertThat(late.buy(s.listing,"late","\"3\"",409).path("code").asText()).isEqualTo("LISTING_NOT_ACTIVE");
        UUID relisted=uuid(seller.post("/market/listings",Map.of("designVersionId",s.version,"price",300),201),"id");
        assertThat(buyer.buy(relisted,"again","\"1\"",409).path("code").asText()).isEqualTo("ALREADY_LICENSED");
        assertThat(buyer.balance()).isEqualTo(300);
    }

    @Test void validation_ownership_moderation_and_compatibility_are_enforced() throws Exception {
        User seller=new User(),buyer=new User(); UUID design=seller.design("비공개");
        UUID version=uuid(seller.upload(design,"vehicle-l1-v1",glb(false,0.1f),201),"id");
        assertThat(buyer.call("GET","/design-versions/"+version+"/artifact",null,null,null,403).path("code").asText()).isEqualTo("LICENSE_REQUIRED");
        seller.post("/market/listings",Map.of("designVersionId",version,"price",100),409);
        buyer.post("/designs/"+design+"/submit?versionId="+version,null,404);
        seller.post("/admin/design-versions/"+version+"/moderation",Map.of("status","APPROVED","reason","우회"),403);
        admin.post("/admin/design-versions/"+version+"/moderation",Map.of("status","APPROVED","reason","초안 우회"),409);
        seller.post("/designs/"+design+"/submit",null,200);
        admin.post("/admin/design-versions/"+version+"/moderation",Map.of("status","APPROVED","reason","정상 승인"),200);
        buyer.post("/market/listings",Map.of("designVersionId",version,"price",100),403);
        UUID listing=uuid(seller.post("/market/listings",Map.of("designVersionId",version,"price",100),201),"id");
        seller.post("/market/listings",Map.of("designVersionId",version,"price",100),409);
        assertThat(buyer.buy(listing,"poor","\"1\"",422).path("code").asText()).isEqualTo("INSUFFICIENT_COIN");
        assertThat(seller.buy(listing,"own","\"1\"",409).path("code").asText()).isEqualTo("OWN_DESIGN");
        UUID owned=targetFixture(buyer,"vehicle-l1-v1");
        apply(buyer,"VEHICLE",owned,version,403);
        buyer.fund(100); buyer.buy(listing,"paid","\"1\"",201);
        apply(buyer,"VEHICLE",owned,version,200);
        apply(buyer,"VEHICLE",targetFixture(buyer,"vehicle-l2-v1"),version,422);
        apply(buyer,"FURNITURE",targetFixture(buyer,"chair-v1"),version,422);
        apply(seller,"VEHICLE",owned,version,404);
        buyer.post("/admin/players/"+buyer.player+"/design-targets",Map.of("templateId","vehicle-l3-v1"),403);
        long listingVersion=db.sql("SELECT listing_version FROM market_listings WHERE id=?").param(listing).query(Long.class).single();
        JsonNode submittedReport=buyer.post("/reports",Map.of("designVersionId",version,"reason","권리 침해 검토 요청"),201);
        UUID report=uuid(submittedReport,"id");
        assertThat(submittedReport.path("contentStatus").asText()).isEqualTo("SUSPENDED");
        assertThat(db.sql("SELECT moderation_status FROM design_versions WHERE id=?").param(version).query(String.class).single()).isEqualTo("SUSPENDED");
        assertThat(db.sql("SELECT listing_version FROM market_listings WHERE id=?").param(listing).query(Long.class).single()).isEqualTo(listingVersion+1);
        assertThat(buyer.get("/market/listings").path("items").toString()).doesNotContain(listing.toString());
        assertThat(buyer.get("/me/licenses").path("items").get(0).path("usable").asBoolean()).isFalse();
        assertThat(buyer.get("/me/design-targets").path("items").findValues("designUsable")).anyMatch(n->n.isBoolean() && !n.asBoolean());
        apply(buyer,"VEHICLE",owned,version,409);
        buyer.call("GET","/design-versions/"+version+"/artifact",null,null,null,409);
        assertThat(buyer.post("/reports",Map.of("designVersionId",version,"reason","중복 신고"),409).path("code").asText())
            .isEqualTo("CONTENT_NOT_USABLE");
        admin.post("/admin/design-versions/"+version+"/moderation",Map.of("status","SUSPENDED","reason","신고 확인","reportId",report),200);
        assertThat(admin.get("/admin/content-reports").path("items").toString()).contains("RESOLVED");
        admin.post("/admin/design-versions/"+version+"/moderation",Map.of("status","APPROVED","reason","재검수 후 복원"),200);
        apply(buyer,"VEHICLE",owned,version,200);
        buyer.call("DELETE","/me/design-applications/VEHICLE/"+owned,null,"remove",null,200);
        assertThat(db.sql("SELECT count(*) FROM design_applications WHERE target_id=?").param(owned).query(Long.class).single()).isZero();
        assertThat(db.sql("SELECT count(*) FROM asset_licenses WHERE player_id=?").param(buyer.player).query(Long.class).single()).isEqualTo(1);
    }

    @Test void approved_top_equipment_is_atomic_persistent_and_public_only_while_worn() throws Exception {
        User creator=new User();
        creator.call("PUT","/me/customization/profile",Map.of("type","human","gender","f","shirt","#FFFFFF"),"profile",null,200);
        Sale top=sale(creator,"top-v1","서버 저장 상의");
        byte[] preview={(byte)0x89,'P','N','G',0x0D,0x0A,0x1A,0x0A};
        db.sql("UPDATE design_versions SET preview=? WHERE id=?").params(preview,top.version).update();

        long revision=creator.get("/me/customization").path("revision").asLong();
        var worn=creator.call("PUT","/me/design-targets/TOP/application",
                Map.of("designVersionId",top.version,"expectedCustomizationRevision",revision,"shirt","#ff6b8b"),"wear-top",null,200);
        assertThat(worn.path("revision").asLong()).isEqualTo(revision+1);
        assertThat(worn.path("look").path("top").asText()).isEqualTo("tee");
        assertThat(worn.path("look").path("shirt").asText()).isEqualTo("#FF6B8B");
        assertThat(worn.path("look").path("print").asText()).isEqualTo(top.version.toString());
        assertThat(db.sql("SELECT count(*) FROM design_applications application JOIN design_targets target ON target.id=application.target_id WHERE target.player_id=? AND target.slot='TOP'")
                .param(creator.player).query(Long.class).single()).isEqualTo(1);
        // 친구 목록이 쓰는 한꺼번에 읽기도 한 명씩 읽은 것과 같은 그림(print)을 준다
        JsonNode batched=customizations.looksOf(java.util.List.of(creator.player)).get(creator.player);
        assertThat(batched).isEqualTo(customizations.lookOf(creator.player));
        assertThat(batched.path("print").asText()).isEqualTo(top.version.toString());

        Browser guest=new Browser();
        var publicPreview=guest.http.send(guest.request("/appearance/design-versions/"+top.version+"/preview",null,null).GET().build(),HttpResponse.BodyHandlers.ofByteArray());
        assertThat(publicPreview.statusCode()).isEqualTo(200);
        assertThat(publicPreview.body()).isEqualTo(preview);

        assertThat(creator.call("PUT","/me/design-targets/TOP/application",
                Map.of("designVersionId",top.version,"expectedCustomizationRevision",revision,"shirt","#FF6B8B"),"stale-top",null,409)
                .path("code").asText()).isEqualTo("CUSTOMIZATION_CHANGED");
        creator.call("POST","/auth/logout",null,null,null,204); creator.login();
        assertThat(creator.get("/me/customization").path("look").path("print").asText()).isEqualTo(top.version.toString());

        long current=creator.get("/me/customization").path("revision").asLong();
        var removed=creator.call("DELETE","/me/design-targets/TOP/application",
                Map.of("expectedCustomizationRevision",current),"remove-top",null,200);
        assertThat(removed.path("look").has("print")).isFalse();
        assertThat(removed.path("revision").asLong()).isEqualTo(current+1);
        assertThat(guest.http.send(guest.request("/appearance/design-versions/"+top.version+"/preview",null,null).GET().build(),HttpResponse.BodyHandlers.ofByteArray()).statusCode()).isEqualTo(404);
    }

    @Test void salon_hair_design_is_sold_and_worn_on_its_hair_shape() throws Exception {
        User seller=new User(),buyer=new User(); buyer.fund(1000);
        buyer.call("PUT","/me/customization/profile",Map.of("type","human","gender","m"),"profile",null,200);
        byte[] preview={(byte)0x89,'P','N','G',0x0D,0x0A,0x1A,0x0A};
        UUID design=seller.design("분홍 단발");
        // 헤어 작품은 머리 겉면 그림과 그 그림이 맞춰진 머리 모양이 있어야 함
        assertThatThrownBy(()->market.uploadVersion(seller.account,design,"hair-v1",glb(false,0.1f),preview,null,"no-style"))
                .isInstanceOf(ApiProblem.class).hasMessageContaining("머리 모양");
        assertThatThrownBy(()->market.uploadVersion(seller.account,design,"hair-v1",glb(false,0.1f),preview,"no-such-style","bad-style"))
                .isInstanceOf(ApiProblem.class);
        var uploaded=((com.ssafy.seoulisland.mvp.BusinessOperations.Result)market.uploadVersion(seller.account,design,"hair-v1",glb(false,0.1f),preview,"bob","hair")).body();
        UUID version=uuid(uploaded,"id");
        assertThat(uploaded.path("hairStyle").asText()).isEqualTo("bob");
        seller.post("/designs/"+design+"/submit?versionId="+version,null,200);
        admin.post("/admin/design-versions/"+version+"/moderation",Map.of("status","APPROVED","reason","헤어 그림 확인"),200);
        UUID listing=uuid(seller.post("/market/listings",Map.of("designVersionId",version,"price",100),201),"id");

        // 살롱 진열대는 템플릿으로 거름 (윗옷과 같은 CHARACTER 분류)
        var shelf=buyer.get("/market/listings?templateId=hair-v1").path("items");
        assertThat(shelf.toString()).contains(listing.toString()).contains("\"hairStyle\":\"bob\"");
        long revision=buyer.get("/me/customization").path("revision").asLong();
        assertThat(buyer.call("PUT","/me/design-targets/HAIR/application",Map.of("designVersionId",version,"expectedCustomizationRevision",revision),"wear-early",null,403)
                .path("code").asText()).isEqualTo("LICENSE_REQUIRED");
        buyer.buy(listing,"buy-hair","\"1\"",201);
        var worn=buyer.call("PUT","/me/design-targets/HAIR/application",Map.of("designVersionId",version,"expectedCustomizationRevision",revision),"wear-hair",null,200);
        assertThat(worn.path("look").path("hairPrint").asText()).isEqualTo(version.toString());
        assertThat(worn.path("look").path("hairPrintStyle").asText()).isEqualTo("bob");
        assertThat(worn.path("look").path("hairStyle").asText()).isEqualTo("bob");
        // 친구 목록이 쓰는 한꺼번에 읽기도 한 명씩 읽은 것과 같은 머리 그림을 준다 (작품이 없는 판매자와 섞어 물어도)
        var both=customizations.looksOf(java.util.List.of(seller.player,buyer.player));
        assertThat(both.get(buyer.player)).isEqualTo(customizations.lookOf(buyer.player));
        assertThat(both.get(buyer.player).path("hairPrint").asText()).isEqualTo(version.toString());
        assertThat(both.get(seller.player)).isEqualTo(customizations.lookOf(seller.player));
        assertThat(worn.path("look").path("print").isMissingNode()).isTrue(); // 상의 자리는 그대로

        // 옷장에서 머리 모양을 바꾸면 그 모양에 맞춘 헤어 작품은 벗음
        var changed=buyer.call("PUT","/me/customization/base",Map.of("hairStyle","short"),"short-hair",null,200);
        assertThat(changed.path("look").has("hairPrint")).isFalse();
    }

    @Test void unsafe_files_are_quarantined_and_template_bounds_are_checked() throws Exception {
        User user=new User(); UUID design=user.design("파일 검증");
        user.upload(design,"hat-v1","<script>alert(1)</script>".getBytes(StandardCharsets.UTF_8),422);
        user.upload(design,"hat-v1",glb(true,0.1f),422);
        user.upload(design,"hat-v1",glb(false,100f),422);
        user.upload(design,"hat-v1",glb(false,Float.NaN),422);
        assertThat(db.sql("SELECT count(*) FROM design_versions WHERE design_id=?").param(design).query(Long.class).single()).isZero();
        user.upload(design,"house-v1",glb(false,0.1f),404);
        var malformed=glb(false,0.1f); malformed[8]=0; user.upload(design,"hat-v1",malformed,422);
        user.upload(design,"hat-v1",glb(false,0.1f),201);
    }

    @Test void search_cursor_security_and_request_tampering() throws Exception {
        User seller=new User(),buyer=new User(); String query="검색"+UUID.randomUUID().toString().substring(0,8);
        Sale first=sale(seller,"hat-v1",query+" A"),second=sale(seller,"hat-v1",query+" B");
        String path="/market/listings?q="+URLEncoder.encode(query,StandardCharsets.UTF_8)+"&category=ACCESSORY&size=1";
        var page=buyer.get(path); assertThat(page.path("items").size()).isEqualTo(1); assertThat(page.path("nextCursor").isNull()).isFalse();
        var next=buyer.get(path+"&cursor="+page.path("nextCursor").asText());
        assertThat(next.path("items").size()).isEqualTo(1); assertThat(next.path("nextCursor").isNull()).isTrue();
        assertThat(next.path("items").get(0).path("id")).isNotEqualTo(page.path("items").get(0).path("id"));
        assertThat(buyer.get("/market/listings?q="+query+"&category=VEHICLE").path("items").size()).isZero();
        buyer.call("GET","/market/listings?size=0",null,null,null,400);
        buyer.call("GET","/market/listings?cursor=bad",null,null,null,400);
        buyer.call("GET","/market/listings?category=HOUSE",null,null,null,400);
        buyer.call("POST","/market/listings/"+first.listing+"/purchase",Map.of("price",1,"sellerPlayerId",buyer.player),"hack","\"1\"",400);
        buyer.call("POST","/market/listings/"+first.listing+"/purchase",null,null,"\"1\"",400);
        buyer.call("POST","/market/listings/"+first.listing+"/purchase",null,"bad key","\"1\"",400);
        var anon=new Browser(); anon.call("GET","/market/listings",null,null,null,401);
        buyer.token=null; buyer.call("POST","/market/listings/"+second.listing+"/purchase",null,"csrf","\"1\"",403);
        buyer.csrf();
        var cors=buyer.http.send(buyer.request("/market/listings/"+first.listing,null,null).header("Origin","http://localhost:5173")
            .header("Access-Control-Request-Method","PATCH").header("Access-Control-Request-Headers","if-match,idempotency-key,content-type,x-csrf-token").method("OPTIONS",HttpRequest.BodyPublishers.noBody()).build(),HttpResponse.BodyHandlers.ofString());
        assertThat(cors.statusCode()).isEqualTo(200);
    }

    @Test void concurrent_same_and_different_keys_charge_once_and_reciprocal_purchases_do_not_deadlock() throws Exception {
        for(boolean same:List.of(true,false)) {
            User seller=new User(),buyer=new User(); buyer.fund(1000); Sale s=sale(seller,"hat-v1","동시 구매");
            try(var pool=Executors.newFixedThreadPool(8)) {
                CountDownLatch start=new CountDownLatch(1); List<Future<Integer>> tasks=new ArrayList<>();
                for(int i=0;i<8;i++) { String key=same?"same":"key"+i;
                    tasks.add(pool.submit(()->{ start.await(); try { return market.purchase(buyer.account,s.listing,"\"1\"",key).status(); } catch(ApiProblem e) { return e.status(); } })); }
                start.countDown(); List<Integer> statuses=new ArrayList<>(); for(var t:tasks) statuses.add(t.get(20,TimeUnit.SECONDS));
                assertThat(statuses.stream().filter(s1->s1==201).count()).isEqualTo(same?8:1);
                assertThat(statuses).allMatch(s1->s1==201 || s1==409);
            }
            assertThat(buyer.balance()).isEqualTo(900); assertThat(seller.balance()).isEqualTo(95);
            assertThat(db.sql("SELECT count(*) FROM market_trades WHERE buyer_player_id=?").param(buyer.player).query(Long.class).single()).isEqualTo(1);
            assertThat(db.sql("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='MARKET_BUY'").param(buyer.player).query(Long.class).single()).isEqualTo(1);
        }
        User a=new User(),b=new User(); a.fund(500); b.fund(500);
        Sale sa=sale(a,"hat-v1","A"),sb=sale(b,"hat-v1","B");
        try(var pool=Executors.newFixedThreadPool(2)) {
            CountDownLatch gate=new CountDownLatch(1);
            var first=pool.submit(()->{ gate.await(); return market.purchase(a.account,sb.listing,"\"1\"","ab").status(); });
            var second=pool.submit(()->{ gate.await(); return market.purchase(b.account,sa.listing,"\"1\"","ba").status(); });
            gate.countDown(); assertThat(first.get(15,TimeUnit.SECONDS)).isEqualTo(201); assertThat(second.get(15,TimeUnit.SECONDS)).isEqualTo(201);
        }
        assertThat(a.balance()).isEqualTo(495); assertThat(b.balance()).isEqualTo(495);
    }

    @Test void late_license_failure_rolls_back_every_economic_write_and_retry_can_succeed() throws Exception {
        User seller=new User(),buyer=new User(); buyer.fund(1000); Sale s=sale(seller,"hat-v1","롤백");
        String constraint="market_test_"+UUID.randomUUID().toString().replace("-","");
        // 마지막 사용권 INSERT만 실패시켜 앞서 수행한 차감·입금·수수료·구매 기록의 롤백을 검증한다.
        db.sql("ALTER TABLE asset_licenses ADD CONSTRAINT "+constraint+" CHECK(player_id<>'"+buyer.player+"') NOT VALID").update();
        try {
            buyer.buy(s.listing,"retry","\"1\"",409);
            assertThat(buyer.balance()).isEqualTo(1000); assertThat(seller.balance()).isZero();
            assertThat(db.sql("SELECT count(*) FROM market_trades WHERE buyer_player_id=?").param(buyer.player).query(Long.class).single()).isZero();
            assertThat(db.sql("SELECT count(*) FROM business_operations WHERE actor_player_id=? AND operation_type='MARKET_BUY'").param(buyer.player).query(Long.class).single()).isZero();
            assertThat(db.sql("SELECT count(*) FROM coin_transactions WHERE player_id=?").param(buyer.player).query(Long.class).single()).isZero();
        } finally { db.sql("ALTER TABLE asset_licenses DROP CONSTRAINT "+constraint).update(); }
        buyer.buy(s.listing,"retry","\"1\"",201);
        assertThat(buyer.balance()).isEqualTo(900); assertThat(seller.balance()).isEqualTo(95);
        assertThat(admin.get("/admin/market/metrics").path("integrity").path("inconsistentTrades").asInt()).isZero();
    }

    @Test void wallet_overflow_and_low_price_rounding_preserve_coin_conservation() throws Exception {
        User seller=new User(),buyer=new User(); buyer.fund(100); seller.fund(Long.MAX_VALUE);
        Sale s=sale(seller,"hat-v1","잔액 한도");
        assertThat(buyer.buy(s.listing,"overflow","\"1\"",409).path("code").asText()).isEqualTo("WALLET_LIMIT");
        assertThat(buyer.balance()).isEqualTo(100);
        seller.fund(0); seller.call("PATCH","/market/listings/"+s.listing,Map.of("price",1),"one","\"1\"",200);
        var purchase=buyer.buy(s.listing,"one","\"2\"",201);
        assertThat(purchase.path("platformFee").asInt()).isZero(); assertThat(seller.balance()).isEqualTo(1); assertThat(buyer.balance()).isEqualTo(99);
    }

    @Test void a_purchase_racing_price_change_or_suspension_cannot_charge_an_unconfirmed_price() throws Exception {
        for(boolean suspension:List.of(false,true)) {
            User seller=new User(),buyer=new User(); buyer.fund(500); Sale s=sale(seller,"hat-v1","상태 경합");
            try(var pool=Executors.newFixedThreadPool(2)) {
                CountDownLatch gate=new CountDownLatch(1);
                var buy=pool.submit(()->{ gate.await(); try { return market.purchase(buyer.account,s.listing,"\"1\"","race-buy").status(); } catch(ApiProblem e) { return e.status(); } });
                var change=pool.submit(()->{ gate.await();
                    if(suspension) return market.moderate(admin.account,s.version,new com.ssafy.seoulisland.market.MarketDtos.Moderate(com.ssafy.seoulisland.market.MarketDtos.ModerationStatus.SUSPENDED,"경합 정지",null),"suspend-"+s.version).status();
                    return market.changeListing(seller.account,s.listing,200L,"\"1\"","race-price").status();
                });
                gate.countDown(); int status=buy.get(20,TimeUnit.SECONDS);
                assertThat(change.get(20,TimeUnit.SECONDS)).isEqualTo(200);
                assertThat(status).isIn(201,412);
                assertThat(buyer.balance()).isEqualTo(status==201?400:500);
                assertThat(seller.balance()).isEqualTo(status==201?95:0);
            }
        }
    }
}
