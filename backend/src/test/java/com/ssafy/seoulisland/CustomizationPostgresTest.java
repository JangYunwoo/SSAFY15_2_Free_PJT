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
    @Test void wardrobe_changes_base_look_for_free_and_saves_and_wears_outfits() throws Exception {
        Browser human=new Browser(), cat=new Browser();
        human.call("PUT","/me/customization/profile",null,Map.of("type","human","gender","f","skin","#ffdcbf"),200);
        cat.call("PUT","/me/customization/profile",null,Map.of("type","cat","gender","m"),200);
        db.sql("UPDATE players SET coin_balance=5000 WHERE id=?").param(human.player).update();
        human.buy("eyes_sparkle","eyes",200); human.equip("eyeItem","eyes_sparkle",200);
        human.buy("nose_tall","nose",200); human.equip("noseItem","nose_tall",200);
        human.buy("mouth_tongue","mouth",200); human.equip("mouthItem","mouth_tongue",200);
        human.buy("brows_arch","brows",200); human.equip("browItem","brows_arch",200);
        human.buy("cheek_star","cheek",200); human.equip("cheekItem","cheek_star",200);
        assertThat(human.state().path("look").path("brows").asText()).isEqualTo("arch");
        assertThat(human.state().path("look").path("cheek").asText()).isEqualTo("star");
        human.equip("cheekItem","brows_arch",422); // 다른 부위 아이템은 못 낌
        assertThat(human.state().path("look").path("eyes").asText()).isEqualTo("sparkle");
        assertThat(human.state().path("look").path("nose").asText()).isEqualTo("tall");
        human.buy("hair_curly","hair",200); human.equip("hairItem","hair_curly",200);
        long coins=human.state().path("coins").asLong();

        // 얼굴 · 머리 · 색은 무료 · 눈 · 입을 고르면 그 부위 성형외과 아이템만, 머리 모양을 고르면 헤어 아이템을 벗음
        var look=human.call("PUT","/me/customization/base","face",Map.of("eyes","round","mouth","cat","brows","thick","skin","#d9a273"),200).path("look");
        assertThat(look.path("eyes").asText()).isEqualTo("round");
        assertThat(look.path("mouth").asText()).isEqualTo("cat");
        assertThat(look.path("skin").asText()).isEqualTo("#d9a273");
        assertThat(look.path("nose").asText()).isEqualTo("tall");
        assertThat(look.path("brows").asText()).isEqualTo("thick");
        assertThat(look.path("cheek").asText()).isEqualTo("star");
        var equipped=human.state().path("equipped");
        assertThat(equipped.has("eyeItem")).isFalse();
        assertThat(equipped.has("mouthItem")).isFalse();
        assertThat(equipped.has("browItem")).isFalse();
        assertThat(equipped.path("cheekItem").asText()).isEqualTo("cheek_star");
        assertThat(equipped.path("noseItem").asText()).isEqualTo("nose_tall");
        look=human.call("PUT","/me/customization/base","hair",Map.of("hairStyle","ponytail","hair","#f2d38a","shoe","#3b3b44","pants","#4a6fa5"),200).path("look");
        assertThat(look.path("hairStyle").asText()).isEqualTo("ponytail");
        assertThat(human.state().path("equipped").has("hairItem")).isFalse();
        assertThat(human.state().path("coins").asLong()).isEqualTo(coins);
        // 같은 키 재전송은 처음 응답 · 없는 모양 · 바꿀 수 없는 항목 · 동물 머리 모양은 거절
        human.call("PUT","/me/customization/base","face",Map.of("eyes","round","mouth","cat","brows","thick","skin","#d9a273"),200);
        human.call("PUT","/me/customization/base","bad-eyes",Map.of("eyes","laser"),400);
        // 성형외과 전용 모양은 옷장에서 공짜로 고를 수 없음
        human.call("PUT","/me/customization/base","clinic-eyes",Map.of("eyes","sparkle"),400);
        human.call("PUT","/me/customization/base","clinic-nose",Map.of("nose","tall"),400);
        human.call("PUT","/me/customization/base","clinic-brows",Map.of("brows","arch"),400);
        human.call("PUT","/me/customization/base","clinic-cheek",Map.of("cheek","star"),400);
        human.call("PUT","/me/customization/base","bad-key",Map.of("top","hoodie_yellow"),400);
        human.call("PUT","/me/customization/base","bad-color",Map.of("shoe","red"),400);
        cat.call("PUT","/me/customization/base","cat-hair",Map.of("hairStyle","bob"),422);
        cat.call("PUT","/me/customization/base","cat-fur",Map.of("fur","#a7b0c2"),200);

        // 코디: 지금 입은 옷을 저장 → 갈아입고 → 코디를 입으면 그대로 돌아옴
        human.buy("hoodie_yellow","hoodie",200); human.equip("top","hoodie_yellow",200);
        human.buy("cap_red","cap",200); human.equip("hat","cap_red",200);
        var saved=human.call("POST","/me/customization/outfits",null,Map.of("name","주말 나들이"),201);
        assertThat(saved.path("outfit").path("top").asText()).isEqualTo("hoodie_yellow");
        assertThat(saved.path("outfit").path("shoe").asText()).isEqualTo("#3b3b44");
        human.equip("top","none",200); human.equip("hat","none",200);
        human.call("PUT","/me/customization/base","shoe2",Map.of("shoe","#ffffff"),200);
        var worn=human.call("POST","/me/customization/outfits/"+saved.path("id").asText()+"/wear","wear-1",null,200);
        assertThat(worn.path("look").path("top").asText()).isEqualTo("hoodie_yellow");
        assertThat(worn.path("look").path("hat").asText()).isEqualTo("cap_red");
        assertThat(worn.path("look").path("shoe").asText()).isEqualTo("#3b3b44");
        assertThat(worn.path("missing").size()).isZero();
        assertThat(human.call("GET","/me/customization/outfits",null,null,200).path("items").size()).isEqualTo(1);
        // 남의 코디는 못 입고 못 지움 · 이름은 1~20자 · 10개까지
        cat.call("POST","/me/customization/outfits/"+saved.path("id").asText()+"/wear","steal",null,404);
        cat.call("DELETE","/me/customization/outfits/"+saved.path("id").asText(),null,null,204);
        assertThat(human.call("GET","/me/customization/outfits",null,null,200).path("items").size()).isEqualTo(1);
        human.call("POST","/me/customization/outfits",null,Map.of("name","   "),400);
        for(int i=2;i<=10;i++) human.call("POST","/me/customization/outfits",null,Map.of("name","코디"+i),201);
        assertThat(human.call("POST","/me/customization/outfits",null,Map.of("name","열한번째"),422).path("code").asText()).isEqualTo("OUTFIT_LIMIT");
        human.call("DELETE","/me/customization/outfits/"+saved.path("id").asText(),null,null,204);
        assertThat(human.call("GET","/me/customization/outfits",null,null,200).path("items").size()).isEqualTo(9);
    }

    @Test void saved_hair_drawing_previews_applies_and_clears_when_deleted() throws Exception {
        Browser human=new Browser(), other=new Browser(), cat=new Browser();
        human.call("PUT","/me/customization/profile",null,Map.of("type","human","gender","f"),200);
        other.call("PUT","/me/customization/profile",null,Map.of("type","human","gender","m"),200);
        cat.call("PUT","/me/customization/profile",null,Map.of("type","cat","gender","m"),200);
        db.sql("UPDATE players SET coin_balance=1000 WHERE id=?").param(human.player).update();
        human.buy("hair_curly","hair-buy",200); human.equip("hairItem","hair_curly",200);

        String id=UUID.randomUUID().toString();
        String art="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL1WQAAAABJRU5ErkJggg==";
        var drawing=Map.of("name","my hair","data",Map.of("kind","hair","art",art,"paintMode","surface","hairStyle","bob"));
        human.call("PUT","/me/creations/drawing/"+id,null,drawing,200);
        long revision=human.state().path("revision").asLong();

        var applied=human.call("PUT","/me/customization/drawn-hair","hair-apply",Map.of("creationId",id,"expectedRevision",revision),200);
        assertThat(applied.path("look").path("drawnHair").asText()).isEqualTo(id);
        assertThat(applied.path("look").path("drawnHairMode").asText()).isEqualTo("surface");
        assertThat(applied.path("look").path("hairStyle").asText()).isEqualTo("bob");
        assertThat(applied.path("equipped").has("hairItem")).isFalse();
        other.call("PUT","/me/customization/drawn-hair","steal",Map.of("creationId",id,"expectedRevision",other.state().path("revision").asLong()),404);
        human.call("PUT","/me/customization/drawn-hair","stale",Map.of("creationId",id,"expectedRevision",revision),409);

        var imageRequest=HttpRequest.newBuilder(URI.create("http://localhost:"+port+"/api/v1/appearance/drawn-hair/"+id+".png"))
                .GET().build();
        var imageResponse=human.http.send(imageRequest,HttpResponse.BodyHandlers.ofByteArray());
        assertThat(imageResponse.statusCode()).isEqualTo(200);
        assertThat(imageResponse.headers().firstValue("Content-Type")).hasValue("image/png");
        assertThat(imageResponse.body()).isNotEmpty();

        String catId=UUID.randomUUID().toString();
        cat.call("PUT","/me/creations/drawing/"+catId,null,Map.of("name","cat hair","data",Map.of("kind","hair","art",art)),200);
        cat.call("PUT","/me/customization/drawn-hair","cat-hair",Map.of("creationId",catId,"expectedRevision",cat.state().path("revision").asLong()),422);

        human.call("DELETE","/me/creations/drawing/"+id,null,null,204);
        assertThat(human.state().path("look").has("drawnHair")).isFalse();
    }

    @Test void saved_top_surface_applies_previews_and_clears_when_deleted() throws Exception {
        Browser human=new Browser(), other=new Browser();
        human.call("PUT","/me/customization/profile",null,Map.of("type","human","gender","f"),200);
        other.call("PUT","/me/customization/profile",null,Map.of("type","human","gender","m"),200);
        String id=UUID.randomUUID().toString();
        String art="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL1WQAAAABJRU5ErkJggg==";
        human.call("PUT","/me/creations/drawing/"+id,null,Map.of("name","my top","data",Map.of("kind","top","art",art,"paintMode","surface","clothingTemplate","tee-v1")),200);
        long revision=human.state().path("revision").asLong();
        var applied=human.call("PUT","/me/customization/drawn-top","top-apply",Map.of("creationId",id,"expectedRevision",revision),200);
        assertThat(applied.path("look").path("drawnTop").asText()).isEqualTo(id);
        assertThat(applied.path("look").path("drawnTopMode").asText()).isEqualTo("surface");
        assertThat(applied.path("look").path("top").asText()).isEqualTo("tee");
        other.call("PUT","/me/customization/drawn-top","steal-top",Map.of("creationId",id,"expectedRevision",other.state().path("revision").asLong()),404);
        var request=HttpRequest.newBuilder(URI.create("http://localhost:"+port+"/api/v1/appearance/drawn-top/"+id+".png")).GET().build();
        var response=human.http.send(request,HttpResponse.BodyHandlers.ofByteArray());
        assertThat(response.statusCode()).isEqualTo(200); assertThat(response.headers().firstValue("Content-Type")).hasValue("image/png");
        human.call("DELETE","/me/creations/drawing/"+id,null,null,204);
        assertThat(human.state().path("look").has("drawnTop")).isFalse();
    }

    @Test void wear_slots_layer_and_onepiece_replaces_top_and_bottom() throws Exception {
        Browser b=new Browser();
        b.call("PUT","/me/customization/profile",null,Map.of("type","human","gender","f"),200);
        db.sql("UPDATE players SET coin_balance=10000 WHERE id=?").param(b.player).update();
        for(var item:List.of("tank_white","skirt_h_black","padding_brown","necklace_gold_chain","dress_pink","zipup_pink","beanie_cat_beige","earring_silver_ring")) b.buy(item,item,200);
        // 다른 부위끼리는 같이 입음 (상의 · 하의 · 아우터 · 목 소품 · 모자 · 얼굴 소품)
        b.equip("top","tank_white",200); b.equip("bottom","skirt_h_black",200); b.equip("outer","padding_brown",200); b.equip("neckAcc","necklace_gold_chain",200);
        b.equip("hat","beanie_cat_beige",200); b.equip("faceAcc","earring_silver_ring",200);
        var look=b.state().path("look");
        assertThat(look.path("top").asText()).isEqualTo("tank_white");
        assertThat(look.path("bottom").asText()).isEqualTo("skirt_h_black");
        assertThat(look.path("outer").asText()).isEqualTo("padding_brown");
        assertThat(look.path("neckAcc").asText()).isEqualTo("necklace_gold_chain");
        // 부위가 맞지 않으면 거절 (아우터를 상의에 · 목 소품을 얼굴에)
        b.equip("top","padding_brown",422); b.equip("faceAcc","necklace_gold_chain",422);
        // 한벌옷을 입으면 상의 · 하의를 벗고 (아우터는 그대로) · 상의를 입으면 한벌옷을 벗음
        b.equip("onepiece","dress_pink",200);
        var equipped=b.state().path("equipped");
        assertThat(equipped.has("top")).isFalse(); assertThat(equipped.has("bottom")).isFalse();
        assertThat(equipped.path("onepiece").asText()).isEqualTo("dress_pink");
        assertThat(equipped.path("outer").asText()).isEqualTo("padding_brown");
        var outfit=b.call("POST","/me/customization/outfits",null,Map.of("name","원피스"),201).path("outfit");
        assertThat(outfit.path("onepiece").asText()).isEqualTo("dress_pink");
        assertThat(outfit.path("top").asText()).isEqualTo("tee"); assertThat(outfit.path("bottom").asText()).isEqualTo("pants");
        b.equip("top","tank_white",200);
        equipped=b.state().path("equipped");
        assertThat(equipped.has("onepiece")).isFalse(); assertThat(equipped.path("top").asText()).isEqualTo("tank_white");
        // 하의를 벗으면 기본 청바지 · 아우터 갈아입기
        b.equip("bottom","skirt_h_black",200); b.equip("bottom","pants",200);
        assertThat(b.state().path("equipped").has("bottom")).isFalse();
        assertThat(b.state().path("look").path("bottom").asText()).isEqualTo("pants");
        b.equip("outer","zipup_pink",200); b.equip("outer","none",200);
        assertThat(b.state().path("equipped").has("outer")).isFalse();
        // 저장한 원피스 코디를 입으면 상의를 벗고 원피스로
        var worn=b.call("POST","/me/customization/outfits/"+b.call("GET","/me/customization/outfits",null,null,200).path("items").get(0).path("id").asText()+"/wear","wear-dress",null,200);
        assertThat(worn.path("equipped").has("top")).isFalse();
        assertThat(worn.path("equipped").path("onepiece").asText()).isEqualTo("dress_pink");
        assertThat(worn.path("equipped").path("outer").asText()).isEqualTo("padding_brown");
        assertThat(worn.path("missing").size()).isZero();
    }

    /** 👗 피팅룸 한 번에 구매: 없는 것만 사고 착장 그대로 장착 · 벨이 모자라면 아무것도 안 바뀜 · 같은 키는 한 번만 */
    @Test void fitting_room_checkout_buys_missing_items_and_wears_the_outfit_at_once() throws Exception {
        Browser b=new Browser();
        b.call("PUT","/me/customization/profile",null,Map.of("type","human","gender","f"),200);
        db.sql("UPDATE players SET coin_balance=3000 WHERE id=?").param(b.player).update();
        b.buy("tank_white","owned",200); // 메리야스는 이미 가짐 (180)
        long before=b.state().path("coins").asLong();
        var outfit=Map.of("top","tank_white","bottom","slacks_black","outer","padding_brown","hat","beanie_cat_beige","neckAcc","necklace_gold_chain");
        // 모자람: 450 + 850 + 450 + 550 = 2300 > 2000 → 아무것도 안 사고 부족한 벨을 알려 줌
        db.sql("UPDATE players SET coin_balance=2000 WHERE id=?").param(b.player).update();
        var poor=b.call("POST","/me/customization/checkout","fit-poor",Map.of("outfit",outfit),422);
        assertThat(poor.path("code").asText()).isEqualTo("INSUFFICIENT_COINS");
        assertThat(poor.path("details").path("shortfall").asLong()).isEqualTo(300);
        assertThat(b.state().path("inventory").has("slacks_black")).isFalse();
        assertThat(b.state().path("equipped").has("outer")).isFalse();
        db.sql("UPDATE players SET coin_balance=? WHERE id=?").params(before,b.player).update();
        var done=b.call("POST","/me/customization/checkout","fit-1",Map.of("outfit",outfit),200);
        assertThat(done.path("spent").asLong()).isEqualTo(2300);
        assertThat(done.path("coins").asLong()).isEqualTo(before-2300);
        for(var e:outfit.entrySet()) {
            assertThat(done.path("equipped").path(e.getKey()).asText()).isEqualTo(e.getValue());
            assertThat(done.path("inventory").has(e.getValue())).isTrue();
        }
        // 같은 키 재전송은 처음 응답 그대로 (두 번 빠지지 않음)
        assertThat(b.call("POST","/me/customization/checkout","fit-1",Map.of("outfit",outfit),200).path("coins").asLong()).isEqualTo(before-2300);
        assertThat(b.state().path("coins").asLong()).isEqualTo(before-2300);
        int debits=db.sql("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='SHOP_PURCHASE' AND amount=-2300").param(b.player).query(Integer.class).single();
        assertThat(debits).isEqualTo(1);
        // 이미 가진 것만 입으면 벨이 안 듦 · 한벌옷은 상의 · 하의를 벗김 · 벗은 부위는 기본 옷
        db.sql("UPDATE players SET coin_balance=coin_balance+1000 WHERE id=?").param(b.player).update();
        b.buy("dress_pink","dress",200);
        var dress=b.call("POST","/me/customization/checkout","fit-2",Map.of("outfit",Map.of("onepiece","dress_pink","outer","none")),200);
        assertThat(dress.path("spent").asLong()).isZero();
        assertThat(dress.path("equipped").has("top")).isFalse(); assertThat(dress.path("equipped").has("bottom")).isFalse(); assertThat(dress.path("equipped").has("outer")).isFalse();
        assertThat(dress.path("equipped").path("onepiece").asText()).isEqualTo("dress_pink");
        // 잘못된 착장: 한벌옷 + 상의 · 부위가 틀린 아이템 · 옷이 아닌 부위
        b.call("POST","/me/customization/checkout","bad-1",Map.of("outfit",Map.of("onepiece","dress_pink","top","tank_white")),400);
        b.call("POST","/me/customization/checkout","bad-2",Map.of("outfit",Map.of("top","padding_brown")),400);
        b.call("POST","/me/customization/checkout","bad-3",Map.of("outfit",Map.of("hairItem","hair_curly")),400);
        b.call("POST","/me/customization/checkout","bad-4",Map.of("outfit",Map.of("onepiece","racing_suit")),422);
    }

    /** 스타킹 · 양말 · 신발 · 가방 부위 · 전신 코스튬(새우튀김 옷)은 상의 · 하의 · 아우터 · 모자 · 양말 · 신발을 벗기고, 그중 하나를 입으면 벗음 */
    @Test void legwear_bag_slots_and_full_body_costume() throws Exception {
        Browser b=new Browser();
        b.call("PUT","/me/customization/profile",null,Map.of("type","human","gender","f"),200);
        db.sql("UPDATE players SET coin_balance=20000 WHERE id=?").param(b.player).update();
        var outfit=new LinkedHashMap<String,String>();
        outfit.put("top","cami_ivory_red"); outfit.put("bottom","skirt_denim_flare"); outfit.put("stocking","stocking_red"); outfit.put("socks","socks_dot_red");
        outfit.put("shoes","shoes_white_mary"); outfit.put("faceAcc","glasses_red_square"); outfit.put("bag","bag_apple");
        // 피팅룸에서 7부위를 한 번에 (320 + 420 + 200 + 180 + 380 + 250 + 520 = 2270)
        var done=b.call("POST","/me/customization/checkout","legwear-1",Map.of("outfit",outfit),200);
        assertThat(done.path("spent").asLong()).isEqualTo(2270);
        for(var e:outfit.entrySet()) assertThat(done.path("equipped").path(e.getKey()).asText()).isEqualTo(e.getValue());
        // 가방은 등 소품과 같이 · 부위가 틀리면 거절 (가방을 등 소품에 · 양말을 스타킹에)
        b.buy("backpack_yellow","bp",200); b.equip("backAcc","backpack_yellow",200);
        assertThat(b.state().path("equipped").path("bag").asText()).isEqualTo("bag_apple");
        b.equip("backAcc","bag_apple",422); b.equip("stocking","socks_dot_red",422);
        // 코스튬: 상의 · 하의 · 양말 · 신발을 벗기고 (스타킹 · 가방 · 안경 · 등 소품은 그대로)
        b.buy("costume_shrimp","shrimp",200); b.buy("beanie_bear_pink","bear",200); b.buy("shoes_black_mary","black",200);
        b.equip("hat","beanie_bear_pink",200);
        b.equip("onepiece","costume_shrimp",200);
        var eq=b.state().path("equipped");
        for(String s:List.of("top","bottom","socks","shoes","hat")) assertThat(eq.has(s)).as(s).isFalse();
        for(String s:List.of("stocking","bag","faceAcc","backAcc")) assertThat(eq.has(s)).as(s).isTrue();
        assertThat(eq.path("onepiece").asText()).isEqualTo("costume_shrimp");
        // 신발을 신으면 코스튬을 벗음 · 보통 한벌옷은 신발과 같이
        b.equip("shoes","shoes_black_mary",200);
        assertThat(b.state().path("equipped").has("onepiece")).isFalse();
        b.buy("dress_pink","dress",200); b.equip("onepiece","dress_pink",200); b.equip("shoes","shoes_white_mary",200);
        assertThat(b.state().path("equipped").path("onepiece").asText()).isEqualTo("dress_pink");
        // 피팅룸: 코스튬과 모자를 같이 결제하려 하면 거절 · 코스튬만이면 모자 · 신발을 벗기고 입음
        b.call("POST","/me/customization/checkout","bad-costume",Map.of("outfit",Map.of("onepiece","costume_shrimp","hat","beanie_bear_pink")),400);
        var suit=b.call("POST","/me/customization/checkout","costume-1",Map.of("outfit",Map.of("onepiece","costume_shrimp","top","tee","bottom","pants","outer","none","hat","none","socks","none","shoes","none")),200);
        assertThat(suit.path("equipped").path("onepiece").asText()).isEqualTo("costume_shrimp");
        assertThat(suit.path("equipped").has("shoes")).isFalse();
        // 코디: 새 부위까지 저장 · 입으면 그대로
        var saved=b.call("POST","/me/customization/outfits",null,Map.of("name","새우"),201).path("outfit");
        assertThat(saved.path("onepiece").asText()).isEqualTo("costume_shrimp"); assertThat(saved.path("stocking").asText()).isEqualTo("stocking_red");
        assertThat(saved.path("shoes").asText()).isEqualTo("none"); assertThat(saved.path("bag").asText()).isEqualTo("bag_apple");
    }

    /** V20261027023059 wear_slots_layering: 옛 top 에 입던 재킷 · 원피스 · 멜빵 · 슈트를 새 부위로 (장착 · 저장한 코디) */
    @Test void wear_slots_migration_moves_old_top_items() throws Exception {
        Browser a=new Browser(), c=new Browser();
        for(var b:List.of(a,c)) b.call("PUT","/me/customization/profile",null,Map.of("type","human","gender","m"),200);
        db.sql("UPDATE player_customization SET equipped=CAST(? AS jsonb) WHERE player_id=?").params("{\"top\":\"jacket_brown\",\"hat\":\"cap_red\"}",a.player).update();
        db.sql("UPDATE player_customization SET equipped=CAST(? AS jsonb) WHERE player_id=?").params("{\"top\":\"overalls_denim\"}",c.player).update();
        db.sql("INSERT INTO player_outfits(player_id,name,outfit) VALUES(?,?,CAST(? AS jsonb))").params(a.player,"옛 코디","{\"top\":\"dress_pink\",\"hat\":\"none\",\"faceAcc\":\"none\",\"backAcc\":\"none\"}").update();
        db.sql("INSERT INTO player_outfits(player_id,name,outfit) VALUES(?,?,CAST(? AS jsonb))").params(a.player,"후드","{\"top\":\"hoodie_yellow\",\"hat\":\"none\",\"faceAcc\":\"none\",\"backAcc\":\"none\"}").update();
        String sql;
        try(var in=new org.springframework.core.io.ClassPathResource("db/migration/V20261027023059__wear_slots_layering.sql").getInputStream()) { sql=new String(in.readAllBytes(),java.nio.charset.StandardCharsets.UTF_8); }
        for(String statement:sql.replaceAll("(?m)^--.*$","").split(";")) if(!statement.isBlank()) db.sql(statement).update();
        var ea=json.readTree(db.sql("SELECT equipped::text FROM player_customization WHERE player_id=?").param(a.player).query(String.class).single());
        assertThat(ea.has("top")).isFalse(); assertThat(ea.path("outer").asText()).isEqualTo("jacket_brown"); assertThat(ea.path("hat").asText()).isEqualTo("cap_red");
        var ec=json.readTree(db.sql("SELECT equipped::text FROM player_customization WHERE player_id=?").param(c.player).query(String.class).single());
        assertThat(ec.has("top")).isFalse(); assertThat(ec.path("onepiece").asText()).isEqualTo("overalls_denim");
        var outfits=db.sql("SELECT name,outfit::text FROM player_outfits WHERE player_id=? ORDER BY name").param(a.player).query((rs,n)->Map.entry(rs.getString(1),rs.getString(2))).list();
        var dress=json.readTree(outfits.stream().filter(e->e.getKey().equals("옛 코디")).findFirst().orElseThrow().getValue());
        assertThat(dress.path("top").asText()).isEqualTo("tee"); assertThat(dress.path("onepiece").asText()).isEqualTo("dress_pink");
        var hoodie=json.readTree(outfits.stream().filter(e->e.getKey().equals("후드")).findFirst().orElseThrow().getValue());
        assertThat(hoodie.path("top").asText()).isEqualTo("hoodie_yellow"); assertThat(hoodie.has("onepiece")).isFalse();
        // 옮긴 뒤 화면 상태도 새 부위로 보임
        assertThat(a.state().path("look").path("outer").asText()).isEqualTo("jacket_brown");
    }

    /** V20261027143757 overalls_to_bottom_knit_slot: 한벌옷으로 입던 · 코디에 넣은 청멜빵은 하의로, 손님이 상의로 입던 청멜빵도 하의로 (상의는 그대로 · 기본 티셔츠) */
    @Test void overalls_migration_moves_onepiece_to_bottom() throws Exception {
        Browser a=new Browser();
        a.call("PUT","/me/customization/profile",null,Map.of("type","human","gender","m"),200);
        db.sql("UPDATE player_customization SET equipped=CAST(? AS jsonb) WHERE player_id=?").params("{\"onepiece\":\"overalls_denim\",\"hat\":\"cap_red\"}",a.player).update();
        db.sql("INSERT INTO player_outfits(player_id,name,outfit) VALUES(?,?,CAST(? AS jsonb))").params(a.player,"멜빵","{\"top\":\"tee\",\"bottom\":\"pants\",\"onepiece\":\"overalls_denim\",\"hat\":\"none\"}").update();
        db.sql("INSERT INTO player_outfits(player_id,name,outfit) VALUES(?,?,CAST(? AS jsonb))").params(a.player,"원피스","{\"top\":\"tee\",\"bottom\":\"pants\",\"onepiece\":\"dress_pink\",\"hat\":\"none\"}").update();
        Long guest=db.sql("INSERT INTO player(nickname,look_json,coins,created_at,updated_at) VALUES(?,?,0,now(),now()) RETURNING id").params("멜빵손님","{\"top\":\"overalls_denim\",\"bottom\":\"pants\",\"hat\":\"none\"}").query(Long.class).single();
        Long other=db.sql("INSERT INTO player(nickname,look_json,coins,created_at,updated_at) VALUES(?,?,0,now(),now()) RETURNING id").params("후드손님","{\"top\":\"hoodie_yellow\"}").query(Long.class).single();
        String sql;
        try(var in=new org.springframework.core.io.ClassPathResource("db/migration/V20261027143757__overalls_to_bottom_knit_slot.sql").getInputStream()) { sql=new String(in.readAllBytes(),java.nio.charset.StandardCharsets.UTF_8); }
        for(String statement:sql.replaceAll("(?m)^--.*$","").split(";")) if(!statement.isBlank()) db.sql(statement).update();
        var ea=json.readTree(db.sql("SELECT equipped::text FROM player_customization WHERE player_id=?").param(a.player).query(String.class).single());
        assertThat(ea.has("onepiece")).isFalse(); assertThat(ea.path("bottom").asText()).isEqualTo("overalls_denim"); assertThat(ea.path("hat").asText()).isEqualTo("cap_red");
        var outfits=db.sql("SELECT name,outfit::text FROM player_outfits WHERE player_id=? ORDER BY name").param(a.player).query((rs,n)->Map.entry(rs.getString(1),rs.getString(2))).list();
        var ov=json.readTree(outfits.stream().filter(e->e.getKey().equals("멜빵")).findFirst().orElseThrow().getValue());
        assertThat(ov.path("onepiece").asText()).isEqualTo("none"); assertThat(ov.path("bottom").asText()).isEqualTo("overalls_denim"); assertThat(ov.path("top").asText()).isEqualTo("tee");
        var dress=json.readTree(outfits.stream().filter(e->e.getKey().equals("원피스")).findFirst().orElseThrow().getValue());
        assertThat(dress.path("onepiece").asText()).isEqualTo("dress_pink");
        var gl=json.readTree(db.sql("SELECT look_json FROM player WHERE id=?").param(guest).query(String.class).single());
        assertThat(gl.path("top").asText()).isEqualTo("tee"); assertThat(gl.path("bottom").asText()).isEqualTo("overalls_denim");
        assertThat(json.readTree(db.sql("SELECT look_json FROM player WHERE id=?").param(other).query(String.class).single()).path("top").asText()).isEqualTo("hoodie_yellow");
        // 옮긴 뒤 화면 상태 · 코디 입기도 하의로
        assertThat(a.state().path("look").path("bottom").asText()).isEqualTo("overalls_denim");
    }

    /** 니트/스웨터 부위: 상의 · 하의 · 아우터와 겹쳐 입고 피팅룸 한 번에 결제 · 청멜빵은 상의와 같이 (한벌옷이 아님) · 전신 코스튬과는 같이 못 입음 */
    @Test void knit_slot_layers_with_top_and_checkout() throws Exception {
        Browser b=new Browser();
        b.call("PUT","/me/customization/profile",null,Map.of("type","human","gender","m"),200);
        db.sql("UPDATE players SET coin_balance=5000 WHERE id=?").param(b.player).update();
        var outfit=Map.of("top","shirt_gingham_blue","knit","knit_white_over","bottom","wide_pinstripe_navy","outer","jacket_beige_shirt","neckAcc","tie_red");
        var done=b.call("POST","/me/customization/checkout","knit-1",Map.of("outfit",outfit),200);
        assertThat(done.path("spent").asLong()).isEqualTo(380+480+500+650+250);
        for(var e:outfit.entrySet()) assertThat(done.path("equipped").path(e.getKey()).asText()).isEqualTo(e.getValue());
        // 니트 부위에 니트가 아닌 옷 · 니트를 다른 부위에 → 거절
        b.call("POST","/me/customization/checkout","knit-bad",Map.of("outfit",Map.of("knit","shirt_gingham_blue")),400);
        b.call("POST","/me/customization/checkout","knit-bad2",Map.of("outfit",Map.of("top","knit_white_over")),400);
        // 청멜빵은 하의: 상의와 같이 입음
        db.sql("UPDATE players SET coin_balance=coin_balance+600 WHERE id=?").param(b.player).update();
        var ov=b.call("POST","/me/customization/checkout","ov-1",Map.of("outfit",Map.of("top","shirt_gingham_blue","bottom","overalls_denim","knit","none")),200);
        assertThat(ov.path("equipped").path("bottom").asText()).isEqualTo("overalls_denim"); assertThat(ov.path("equipped").path("top").asText()).isEqualTo("shirt_gingham_blue");
        assertThat(ov.path("equipped").has("knit")).isFalse();
        // 니트 장착 · 코디 저장
        b.equip("knit","knit_white_over",200);
        var saved=b.call("POST","/me/customization/outfits",null,Map.of("name","니트"),201).path("outfit");
        assertThat(saved.path("knit").asText()).isEqualTo("knit_white_over"); assertThat(saved.path("bottom").asText()).isEqualTo("overalls_denim");
    }

    /** 벨트 부위 · 성수 편집샵 새 아이템: 피팅룸 조합을 한 번에 결제 (가진 옷은 다시 사지 않음) · 벨트는 한벌옷과 같이 둬도 됨 (그리지만 않음) · 부위가 다른 아이템은 거절 */
    @Test void belt_slot_and_new_boutique_items_checkout() throws Exception {
        Browser b=new Browser();
        b.call("PUT","/me/customization/profile",null,Map.of("type","human","gender","f"),200);
        db.sql("UPDATE players SET coin_balance=20000 WHERE id=?").param(b.player).update();
        record Fit(Map<String,String> outfit,long spent) {}
        var fits=List.of(
            new Fit(Map.of("top","crop_tee_white","bottom","shorts_denim_light","socks","socks_knee_white","shoes","boots_brown_long"),300+380+200+550),
            new Fit(Map.of("top","blouse_babydoll_white","bottom","shorts_denim_dark","bag","bag_shoulder_black"),400+380+480),
            new Fit(Map.of("top","tube_black","bottom","shorts_denim_light","belt","belt_brown_gold","faceAcc","sunglasses_brown","hat","headband_black","bag","bag_shoulder_red"),300+280+320+180+520),
            new Fit(Map.of("onepiece","dress_collar_puff_white","socks","socks_knee_white","shoes","shoes_black_mary","bag","bag_shoulder_black"),550+450),
            new Fit(Map.of("top","cami_stripe_lilac","outer","zipup_hotpink_half","bottom","skirt_pleat_navy"),260+550+420),
            new Fit(Map.of("bottom","skirt_pleat_pinkcheck","top","crop_tee_white"),420));
        int n=0;
        for(Fit f:fits) {
            var done=b.call("POST","/me/customization/checkout","summer-"+(n++),Map.of("outfit",f.outfit()),200);
            assertThat(done.path("spent").asLong()).as("%s",f.outfit()).isEqualTo(f.spent());
            for(var e:f.outfit().entrySet()) assertThat(done.path("equipped").path(e.getKey()).asText()).isEqualTo(e.getValue());
        }
        // 벨트 + 한벌옷: 같이 장착 그대로 (화면에서만 숨김)
        var dress=b.call("POST","/me/customization/checkout","summer-dress-belt",Map.of("outfit",Map.of("onepiece","dress_collar_puff_white","belt","belt_brown_gold")),200);
        assertThat(dress.path("spent").asLong()).isZero();
        assertThat(dress.path("equipped").path("belt").asText()).isEqualTo("belt_brown_gold");
        assertThat(dress.path("equipped").path("onepiece").asText()).isEqualTo("dress_collar_puff_white");
        // 벨트 부위에 벨트가 아닌 것 · 벨트를 다른 부위에 → 거절
        b.call("POST","/me/customization/checkout","summer-bad",Map.of("outfit",Map.of("belt","bag_shoulder_red")),400);
        b.call("POST","/me/customization/checkout","summer-bad2",Map.of("outfit",Map.of("bag","belt_brown_gold")),400);
        // 장착 API · 코디 저장에도 벨트 부위
        b.equip("onepiece","none",200); b.equip("belt","belt_brown_gold",200);
        assertThat(b.state().path("look").path("belt").asText()).isEqualTo("belt_brown_gold");
        var saved=b.call("POST","/me/customization/outfits",null,Map.of("name","여름"),201).path("outfit");
        assertThat(saved.path("belt").asText()).isEqualTo("belt_brown_gold");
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
            b.buy("jacket_brown","jacket",200); b.equip("top","jacket_brown",422); b.equip("outer","jacket_brown",200);
            b.equip("top","none",200); assertThat(b.state().path("look").path("top").asText()).isEqualTo("tee");
            b.equip("top","hoodie_yellow",200);
            for(var item:List.of("cap_red","glasses_round","backpack_yellow","eyes_heart")) b.buy(item,item,200);
            b.equip("hat","cap_red",200); b.equip("faceAcc","glasses_round",200); b.equip("backAcc","backpack_yellow",200); b.equip("eyeItem","eyes_heart",200);
            b.equip("noseItem","eyes_heart",422);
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
    /** 🎁 엔젤 세트: 없는 것만 할인가로 사고 세트 전체를 장착 (원피스는 상의 · 하의를 벗김) · 벨이 모자라면 아무것도 안 바뀜 · 같은 키는 한 번만 */
    @Test void angel_set_buys_missing_items_at_set_price_and_wears_them() throws Exception {
        Browser b=new Browser();
        b.call("PUT","/me/customization/profile",null,Map.of("type","human","gender","f"),200);
        db.sql("UPDATE players SET coin_balance=1000 WHERE id=?").param(b.player).update();
        var poor=b.call("POST","/me/customization/sets/set_angel","angel-poor",null,422);
        assertThat(poor.path("code").asText()).isEqualTo("INSUFFICIENT_COINS");
        assertThat(poor.path("details").path("total").asLong()).isEqualTo(1480);
        assertThat(b.state().path("inventory").has("halo_angel")).isFalse();
        db.sql("UPDATE players SET coin_balance=3000 WHERE id=?").param(b.player).update();
        b.buy("tank_white","tank",200); b.equip("top","tank_white",200);
        b.buy("halo_angel","halo",200); // 헤일로는 이미 가짐 → 나머지 1300벨어치를 세트가 비율로 (1480 × 1300 / 1650 = 1166)
        long before=b.state().path("coins").asLong();
        var done=b.call("POST","/me/customization/sets/set_angel","angel-1",null,200);
        assertThat(done.path("spent").asLong()).isEqualTo(1166);
        assertThat(done.path("coins").asLong()).isEqualTo(before-1166);
        var eq=done.path("equipped");
        assertThat(eq.path("hat").asText()).isEqualTo("halo_angel");
        assertThat(eq.path("onepiece").asText()).isEqualTo("dress_angel_ruffle");
        assertThat(eq.path("socks").asText()).isEqualTo("socks_white_knee");
        assertThat(eq.path("shoes").asText()).isEqualTo("shoes_pearl_mary");
        assertThat(eq.has("top")).isFalse();
        // 같은 키 재전송은 처음 응답 그대로 · 다시 사면 다 가져서 0벨
        assertThat(b.call("POST","/me/customization/sets/set_angel","angel-1",null,200).path("coins").asLong()).isEqualTo(before-1166);
        assertThat(b.call("POST","/me/customization/sets/set_angel","angel-2",null,200).path("spent").asLong()).isZero();
        // 따로 벗을 수 있음 · 재접속해도 그대로
        b.equip("hat","none",200);
        b.login();
        var st=b.state().path("equipped");
        assertThat(st.has("hat")).isFalse();
        assertThat(st.path("onepiece").asText()).isEqualTo("dress_angel_ruffle");
        b.call("POST","/me/customization/sets/nope","angel-bad",null,400);
    }
    /** 🎁 동화풍 세트: 같이 쓰는 아이템(흰 양말 · 빨간 메리제인)을 이미 가지면 다음 세트는 그만큼 싸게 · 섞어 입기 · 재접속해도 그대로 */
    @Test void story_sets_share_items_and_mix() throws Exception {
        Browser b=new Browser();
        b.call("PUT","/me/customization/profile",null,Map.of("type","human","gender","f"),200);
        db.sql("UPDATE players SET coin_balance=5000 WHERE id=?").param(b.player).update();
        assertThat(b.call("POST","/me/customization/sets/set_country","story-1",null,200).path("spent").asLong()).isEqualTo(1390);
        // 레드 리본 세트 1510벨어치 중 흰 양말 · 빨간 메리제인(550)은 이미 가짐 → 1360 × 960 / 1510 = 865
        var red=b.call("POST","/me/customization/sets/set_red_ribbon","story-2",null,200);
        assertThat(red.path("spent").asLong()).isEqualTo(865);
        assertThat(red.path("equipped").path("onepiece").asText()).isEqualTo("dress_red_ribbon");
        assertThat(red.path("equipped").path("hat").asText()).isEqualTo("ribbonband_red");
        // 다른 세트 모자로 바꿔 쓰기 (원피스는 그대로)
        b.equip("hat","boater_straw_red",200);
        b.login();
        var eq=b.state().path("equipped");
        assertThat(eq.path("hat").asText()).isEqualTo("boater_straw_red");
        assertThat(eq.path("onepiece").asText()).isEqualTo("dress_red_ribbon");
        assertThat(eq.path("socks").asText()).isEqualTo("socks_white");
    }
}
