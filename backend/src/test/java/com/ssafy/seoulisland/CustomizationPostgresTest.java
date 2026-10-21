package com.ssafy.seoulisland;

import static org.assertj.core.api.Assertions.*;
import java.net.*;
import java.net.http.*;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Tag;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import com.ssafy.seoulisland.support.PostgresInitializer;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Tag("postgres")
@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers=PostgresInitializer.class)
class CustomizationPostgresTest {
    @LocalServerPort int port;
    @Autowired JsonMapper json;
    @Autowired JdbcClient db;
    class Browser {
        final String login="c"+UUID.randomUUID().toString().replace("-", "").substring(0,16);
        final HttpClient http=HttpClient.newHttpClient();
        String session;
        UUID player;
        JsonNode call(String method,String path,String key,Object body,int expected) throws Exception {
            var builder=HttpRequest.newBuilder(URI.create("http://localhost:"+port+"/api/v1"+path));
            if(key!=null) builder.header("Idempotency-Key",key);
            if(session!=null) builder.header("Cookie",session);
            if(body!=null) builder.header("Content-Type","application/json");
            var response=http.send(builder.method(method,body==null?HttpRequest.BodyPublishers.noBody():HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body))).build(),HttpResponse.BodyHandlers.ofString());
            response.headers().allValues("Set-Cookie").stream().filter(c->c.startsWith("SEOULISLAND_SESSION=")).findFirst().ifPresent(c->session=c.split(";",2)[0]);
            assertThat(response.statusCode()).as("%s %s %s",method,path,response.body()).isEqualTo(expected);
            return response.body().isBlank()?json.createObjectNode():json.readTree(response.body());
        }
        Browser() throws Exception {
            var result=call("POST","/auth/signup",null,Map.of("loginId",login,"password","Testing123!","nickname",login.substring(0,8)),201);
            player=UUID.fromString(result.path("player").path("id").asText()); login();
        }
        void login() throws Exception { call("POST","/auth/login",null,Map.of("loginId",login,"password","Testing123!"),200); }
        JsonNode state() throws Exception { return call("GET","/me/customization",null,null,200); }
        JsonNode buy(String id,String key,int expected) throws Exception { return call("POST","/me/customization/purchases",key,Map.of("itemId",id,"count",1),expected); }
        JsonNode equip(String slot,String item,int expected) throws Exception { return call("PUT","/me/customization/equipment",UUID.randomUUID().toString(),Map.of("slot",slot,"itemId",item),expected); }
    }
    @Test void five_accounts_buy_equip_place_logout_and_restore_with_isolation() throws Exception {
        List<Browser> users=new ArrayList<>();
        for(int i=0;i<5;i++) {
            var b=new Browser(); users.add(b);
            b.call("PUT","/me/customization/profile",null,Map.of("type",i%2==0?"human":"cat","gender","m","shirt","#ffffff"),200);
            b.buy("hoodie_yellow","poor",422);
            db.sql("UPDATE players SET coin_balance=10000 WHERE id=?").param(b.player).update();
            b.equip("top","hoodie_yellow",422);
            var bought=b.buy("hoodie_yellow","first",200);
            assertThat(b.buy("hoodie_yellow","first",200)).isEqualTo(bought);
            b.buy("hoodie_yellow","another",200);
            assertThat(b.state().path("coins").asLong()).isEqualTo(9580);
            b.call("POST","/me/customization/purchases","first",Map.of("itemId","cap_red","count",1),409);
            b.equip("top","hoodie_yellow",200);
            b.buy("jacket_brown","jacket",200); b.equip("top","jacket_brown",200);
            b.equip("top","none",200); assertThat(b.state().path("look").path("top").asText()).isEqualTo("tee");
            b.equip("top","hoodie_yellow",200);
            for(var item:List.of("cap_red","glasses_round","backpack_yellow","face_smile")) b.buy(item,item,200);
            b.equip("hat","cap_red",200); b.equip("faceAcc","glasses_round",200); b.equip("backAcc","backpack_yellow",200); b.equip("faceItem","face_smile",200);
            b.buy("hair_curly","hair",200); b.equip("hairItem","hair_curly",i%2==0?200:422);
            b.buy("chair_wood","chair-a",200); b.buy("chair_wood","chair-b",200);
            assertThat(b.state().path("inventory").path("chair_wood").asInt()).isEqualTo(2);
            var inventory=b.call("GET","/me/inventory",null,null,200).path("items");
            assertThat(inventory.toString()).contains("chair_wood", "hoodie_yellow");
            long rev=b.state().path("revision").asLong();
            var chairs=List.of(Map.of("itemId","chair_wood","x",0,"z",0,"rot",0),Map.of("itemId","chair_wood","x",1,"z",0,"rot",1));
            b.call("PUT","/me/customization/house","unowned",Map.of("revision",rev,"items",List.of(Map.of("itemId","bed_pink","x",0,"z",0,"rot",0))),422);
            b.call("PUT","/me/customization/house","overlap",Map.of("revision",rev,"items",List.of(chairs.get(0),chairs.get(0))),422);
            b.call("PUT","/me/customization/house","quantity",Map.of("revision",rev,"items",List.of(chairs.get(0),chairs.get(1),Map.of("itemId","chair_wood","x",2,"z",0,"rot",0))),422);
            b.call("PUT","/me/customization/house","wall",Map.of("revision",rev,"items",List.of(Map.of("itemId","chair_wood","x",4.5,"z",0,"rot",0))),422);
            var saved=b.call("PUT","/me/customization/house","layout",Map.of("revision",rev,"items",chairs),200);
            assertThat(b.call("PUT","/me/customization/house","layout",Map.of("revision",rev,"items",chairs),200)).isEqualTo(saved);
            b.call("PUT","/me/customization/house","stale",Map.of("revision",rev,"items",chairs),409);
            var before=b.state(); b.call("POST","/auth/logout",null,null,204);
            b.call("GET","/me/customization",null,null,401); b.login(); assertThat(b.state()).isEqualTo(before);
            b.call("GET","/players/"+users.get(0).player+"/customization",null,null,404);
        }
        assertThat(users.get(0).state().path("house").size()).isEqualTo(2);
        var b=users.get(0); var tasks=new ArrayList<Callable<JsonNode>>();
        for(int i=0;i<4;i++) tasks.add(()->b.buy("chair_wood","concurrent",200));
        try(var pool=Executors.newFixedThreadPool(4)) { for(var result:pool.invokeAll(tasks)) result.get(); }
        assertThat(b.state().path("inventory").path("chair_wood").asInt()).isEqualTo(3);
        assertThat(users.get(1).state().path("inventory").path("chair_wood").asInt()).isEqualTo(2);
        int debits=db.sql("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='SHOP_PURCHASE'").param(b.player).query(Integer.class).single();
        assertThat(debits).isEqualTo(10);
    }
}
