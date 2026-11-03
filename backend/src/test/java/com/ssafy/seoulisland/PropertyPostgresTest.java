package com.ssafy.seoulisland;

import static org.assertj.core.api.Assertions.assertThat;
import java.net.*;
import java.net.http.*;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** MVP 5 집·부동산. 실제 HTTP 세션과 PostgreSQL 에서 구매·소유권·공간·배치를 검증한다. */
@Tag("postgres")
@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles({"test","local"})
@org.springframework.test.context.ContextConfiguration(initializers=com.ssafy.seoulisland.support.PostgresInitializer.class)
class PropertyPostgresTest {
    @LocalServerPort int port;
    @Autowired JsonMapper json;
    @Autowired JdbcClient db;
    @Autowired com.ssafy.seoulisland.property.ResidenceFloorSweep sweep;
    static final String PASSWORD="TestPassword123!";
    static final String ALLOWANCE="{\"darkwood_wardrobe\":1,\"birch_stump_stool\":2,\"glass_terrarium\":1,\"hanging_terrarium\":1}";

    class User {
        final CookieManager cookies=new CookieManager(null,CookiePolicy.ACCEPT_ALL);
        HttpClient http=HttpClient.newBuilder().cookieHandler(cookies).build();
        final String login="h"+UUID.randomUUID().toString().replace("-", "").substring(0,18);
        String token; UUID player;
        User() throws Exception {
            csrf();
            call("POST","/auth/signup",null,Map.of("loginId",login,"password",PASSWORD,"nickname",login.substring(0,8)),201);
            login();
        }
        /** 새 브라우저로 다시 로그인 (재접속) */
        void reconnect() throws Exception { cookies.getCookieStore().removeAll(); token=null; login(); }
        void login() throws Exception {
            csrf();
            player=UUID.fromString(call("POST","/auth/login",null,Map.of("loginId",login,"password",PASSWORD),200).path("player").path("id").asText());
            csrf();
        }
        void csrf() throws Exception { token=call("GET","/auth/csrf",null,null,200).path("token").asText(); }
        HttpResponse<String> send(String method,String path,String key,Object body) throws Exception {
            var builder=HttpRequest.newBuilder(URI.create("http://localhost:"+port+"/api/v1"+path)).timeout(java.time.Duration.ofSeconds(20));
            if(token!=null) builder.header("X-CSRF-TOKEN",token);
            if(key!=null) builder.header("Idempotency-Key",key);
            if(body!=null) builder.header("Content-Type","application/json");
            var publisher=body==null?HttpRequest.BodyPublishers.noBody():HttpRequest.BodyPublishers.ofString(body instanceof String s?s:json.writeValueAsString(body));
            return http.send(builder.method(method,publisher).build(),HttpResponse.BodyHandlers.ofString());
        }
        JsonNode call(String method,String path,String key,Object body,int expected) throws Exception {
            var response=send(method,path,key,body);
            assertThat(response.statusCode()).as("%s %s: %s",method,path,response.body()).isEqualTo(expected);
            return response.body().isBlank()?json.createObjectNode():json.readTree(response.body());
        }
        JsonNode buy(UUID parcel,String key,int expected) throws Exception { return call("POST","/property-parcels/"+parcel+"/purchase",key,null,expected); }
        void coins(long amount) { db.sql("UPDATE players SET coin_balance=? WHERE id=?").params(amount,player).update(); }
        long balance() throws Exception { return call("GET","/me/wallet",null,null,200).path("coinBalance").asLong(); }
    }

    /** 테스트마다 자기 필지를 만든다 (시드 필지와 다른 테스트에 영향 없게). */
    UUID parcel(long price) {
        UUID id=UUID.randomUUID();
        db.sql("INSERT INTO property_parcels(id,parcel_code,name,district,property_type,property_class,base_price,furniture_allowance,sort_order) VALUES(?,?,?,?,'STUDIO','SMALL_GARAGE',?,CAST(? AS jsonb),1000)")
            .params(id,"T-"+id.toString().substring(0,8),"테스트 "+id.toString().substring(0,4),"종로구",price,ALLOWANCE).update();
        return id;
    }
    long count(String sql,Object... params) { return db.sql(sql).params(params).query(Long.class).single(); }

    UUID parcel(String type,String propertyClass,long price) {
        UUID id=parcel(price);
        db.sql("UPDATE property_parcels SET property_type=?,property_class=? WHERE id=?").params(type,propertyClass,id).update();
        return id;
    }

    @Test void new_build_and_invitation_writes_require_csrf() throws Exception {
        User u=new User();
        String token=u.token; u.token=null;
        try {
            u.call("POST","/me/properties/"+UUID.randomUUID()+"/build","no-csrf",Map.of("templateCode","SHOP"),403);
            u.call("POST","/spaces/"+UUID.randomUUID()+"/invitations",null,null,403);
            u.call("DELETE","/spaces/"+UUID.randomUUID()+"/invitations",null,null,403);
            u.call("POST","/property-visits",null,Map.of("code","x".repeat(32)),403);
            u.call("GET","/property-building-templates",null,null,200);
        } finally {u.token=token;}
    }

    @Test void land_build_is_atomic_idempotent() throws Exception {
        User u=new User(); u.coins(10_000);
        UUID land=parcel(700);
        db.sql("UPDATE property_parcels SET development_stage='LAND',exterior_style='LAND',property_class='LAND',furniture_allowance='{}'::jsonb WHERE id=?").param(land).update();
        var purchase=u.buy(land,"land-buy",201);
        String property=purchase.path("propertyId").asText(),space=purchase.path("spaceId").asText();
        var before=find(u.call("GET","/properties",null,null,200),land);
        assertThat(before.path("developmentStage").asText()).isEqualTo("LAND");
        u.call("POST","/spaces/"+space+"/enter",null,Map.of("returnPosition",Map.of("x",0,"z",0,"ry",0)),404);
        u.call("POST","/spaces/"+space+"/invitations",null,null,404);
        // 오래 보유한 토지여도 받을 수익은 없다 (V20261026012038 보유 수익 없음).
        db.sql("UPDATE property_instances SET income_calculated_at=now()-interval '48 hours' WHERE owned_asset_id=?").param(UUID.fromString(property)).update();
        var built=u.call("POST","/me/properties/"+property+"/build","build-one",Map.of("templateCode","WORKSHOP"),200);
        assertThat(built.path("coinBalance").asLong()).isEqualTo(6300);
        assertThat(u.call("POST","/me/properties/"+property+"/build","build-one",Map.of("templateCode","WORKSHOP"),200)).isEqualTo(built);
        u.call("POST","/me/properties/"+property+"/build","build-two",Map.of("templateCode","SHOP"),409);
        assertThat(u.balance()).isEqualTo(6300);
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='PROPERTY_BUILD'",u.player)).isEqualTo(1);
        var after=find(u.call("GET","/properties",null,null,200),land);
        assertThat(after.path("developmentStage").asText()).isEqualTo("BUILT");
        assertThat(after.path("exteriorStyle").asText()).isEqualTo("WORKSHOP");
        assertThat(after.path("name").asText()).endsWith("정비소");
        assertThat(after.path("price").asLong()).isEqualTo(3700);
        var mine=u.call("GET","/me/properties",null,null,200);
        assertThat(mine.path("items").get(0).path("claimableIncome").asLong()).isZero();
        assertThat(u.call("POST","/spaces/"+space+"/enter",null,Map.of("returnPosition",Map.of("x",1,"z",2,"ry",0)),200).path("canEdit").asBoolean()).isTrue();
    }

    @Test void failed_build_preserves_land_and_money_and_other_owners_cannot_build() throws Exception {
        User u=new User(),other=new User(); u.coins(800); other.coins(10_000);
        UUID land=parcel(700);
        db.sql("UPDATE property_parcels SET development_stage='LAND',exterior_style='LAND',property_class='LAND' WHERE id=?").param(land).update();
        String id=u.buy(land,"poor-land",201).path("propertyId").asText();
        other.call("POST","/me/properties/"+id+"/build","other-build",Map.of("templateCode","SHOP"),404);
        u.call("POST","/me/properties/"+id+"/build","bad-template",Map.of("templateCode","UNKNOWN"),404);
        u.call("POST","/me/properties/"+id+"/build","poor-build",Map.of("templateCode","COTTAGE"),422);
        u.call("POST","/me/properties/"+id+"/build","tampered-build",Map.of("templateCode","COTTAGE","price",0),400);
        assertThat(u.balance()).isEqualTo(100);
        assertThat(db.sql("SELECT development_stage FROM property_parcels WHERE id=?").param(land).query(String.class).single()).isEqualTo("LAND");
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='PROPERTY_BUILD'",u.player)).isZero();
    }

    @Test void invitations_allow_read_only_visits_and_revoke_expiry_and_sale_close_access() throws Exception {
        User owner=new User(),friend=new User(),stranger=new User(); owner.coins(5000);
        var home=owner.buy(parcel(1500),"visit-home",201);
        String space=home.path("spaceId").asText(),property=home.path("propertyId").asText();
        var position=Map.of("returnPosition",Map.of("x",3,"z",4,"ry",0));
        friend.call("POST","/spaces/"+space+"/enter",null,position,404);
        friend.call("POST","/spaces/"+space+"/invitations",null,null,404);
        var invite=owner.call("POST","/spaces/"+space+"/invitations",null,null,200);
        String code=invite.path("code").asText();
        assertThat(code).hasSize(32);
        assertThat(count("SELECT count(*) FROM space_invitations WHERE code_hash=?",code)).isZero();
        friend.call("POST","/property-visits",null,Map.of("code",code),200);
        var entry=friend.call("POST","/spaces/"+space+"/enter",null,position,200);
        assertThat(entry.path("canEdit").asBoolean()).isFalse();
        assertThat(entry.path("furnitureAllowance").size()).isZero();
        friend.call("PUT","/spaces/"+space+"/placements",null,Map.of("layoutVersion",0,"items",List.of()),404);
        stranger.call("GET","/spaces/"+space+"/placements",null,null,404);
        stranger.call("POST","/property-visits",null,Map.of("code","bad-code"),404);
        owner.call("DELETE","/spaces/"+space+"/invitations",null,null,204);
        friend.call("GET","/spaces/"+space+"/placements",null,null,404);
        friend.call("POST","/property-visits",null,Map.of("code",code),404);
        // 철회된 방문자도 돌아갈 수 있다.
        assertThat(friend.call("POST","/spaces/"+space+"/exit",null,null,200).path("returnPosition").path("x").asInt()).isEqualTo(3);
        var next=owner.call("POST","/spaces/"+space+"/invitations",null,null,200);
        db.sql("UPDATE space_invitations SET expires_at=now()-interval '1 second' WHERE id=?").param(UUID.fromString(next.path("invitationId").asText())).update();
        friend.call("POST","/property-visits",null,Map.of("code",next.path("code").asText()),404);
        next=owner.call("POST","/spaces/"+space+"/invitations",null,null,200);
        friend.call("POST","/property-visits",null,Map.of("code",next.path("code").asText()),200);
        friend.call("POST","/spaces/"+space+"/enter",null,position,200);
        owner.call("POST","/me/properties/"+property+"/sell","sell-visited-home",null,200);
        friend.call("GET","/spaces/"+space+"/placements",null,null,404);
        friend.call("GET","/me/space-presence",null,null,204);
    }

    @Test void simultaneous_builds_charge_once() throws Exception {
        User u=new User(); u.coins(10_000);
        UUID land=parcel(700);
        db.sql("UPDATE property_parcels SET development_stage='LAND',exterior_style='LAND',property_class='LAND' WHERE id=?").param(land).update();
        String id=u.buy(land,"race-land",201).path("propertyId").asText();
        var pool=Executors.newFixedThreadPool(2);
        try {
            var start=new CountDownLatch(1);
            var a=pool.submit(() -> { start.await(); return u.send("POST","/me/properties/"+id+"/build","build-a",Map.of("templateCode","GARAGE")).statusCode(); });
            var b=pool.submit(() -> { start.await(); return u.send("POST","/me/properties/"+id+"/build","build-b",Map.of("templateCode","GARAGE")).statusCode(); });
            start.countDown();
            assertThat(List.of(a.get(30,TimeUnit.SECONDS),b.get(30,TimeUnit.SECONDS))).containsExactlyInAnyOrder(200,409);
            assertThat(u.balance()).isEqualTo(7800);
        } finally { pool.shutdownNow(); }
    }

    class HomeSocket implements WebSocket.Listener, AutoCloseable {
        final BlockingQueue<JsonNode> inbox=new LinkedBlockingQueue<>();
        final StringBuilder partial=new StringBuilder();
        WebSocket socket;
        final String id;
        HomeSocket(User user) throws Exception {
            socket=user.http.newWebSocketBuilder().buildAsync(URI.create("ws://localhost:"+port+"/ws/island"),this).get(10,TimeUnit.SECONDS);
            send(Map.of("t","hello","name","방문 테스트","x",0,"z",0));
            id=await("welcome").path("you").asText();
        }
        public void onOpen(WebSocket socket) { socket.request(1); }
        public CompletionStage<?> onText(WebSocket socket,CharSequence text,boolean last) {
            partial.append(text);
            if(last) { inbox.add(json.readTree(partial.toString())); partial.setLength(0); }
            socket.request(1); return null;
        }
        void send(Object message) { socket.sendText(json.writeValueAsString(message),true).join(); }
        JsonNode await(String type) throws Exception {
            long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(8);
            while(System.nanoTime()<until) {
                var m=inbox.poll(200,TimeUnit.MILLISECONDS);
                if(m!=null && type.equals(m.path("t").asText())) return m;
            }
            throw new AssertionError("missing socket event: "+type);
        }
        /** 이 주민이 id 인 주민을 pl 장소로 보는 state 가 올 때까지 (state 는 tick 마다 바뀐 주민만 실으므로 여러 개를 본다) */
        void awaitSees(String id,String pl) throws Exception {
            long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(8);
            while(System.nanoTime()<until) {
                var m=inbox.poll(200,TimeUnit.MILLISECONDS);
                if(m==null || !"state".equals(m.path("t").asText())) continue;
                for(JsonNode p:m.path("ps")) if(id.equals(p.path("id").asText()) && pl.equals(p.path("pl").asText())) return;
            }
            throw new AssertionError("state 에 "+id+"@"+pl+" 없음");
        }
        /** 지금까지 받은 state 에 id 인 주민이 한 번이라도 있었는지 (받은 것은 비움) */
        boolean sawInState(String id) {
            var seen=new java.util.ArrayList<JsonNode>(); inbox.drainTo(seen);
            return seen.stream().filter(m->"state".equals(m.path("t").asText())).flatMap(m->java.util.stream.StreamSupport.stream(m.path("ps").spliterator(),false))
                    .anyMatch(p->id.equals(p.path("id").asText()));
        }
        public void close() { try { socket.sendText("{\"t\":\"bye\"}",true).join(); } catch (RuntimeException ignored) { } socket.abort(); }
    }

    @Test void home_socket_uses_authorized_space_and_keeps_home_chat_out_of_world() throws Exception {
        User owner=new User(),friend=new User(),outsider=new User(); owner.coins(5000);
        String space=owner.buy(parcel(1500),"socket-home",201).path("spaceId").asText();
        var invite=owner.call("POST","/spaces/"+space+"/invitations",null,null,200);
        friend.call("POST","/property-visits",null,Map.of("code",invite.path("code").asText()),200);
        var position=Map.of("returnPosition",Map.of("x",0,"z",0,"ry",0));
        owner.call("POST","/spaces/"+space+"/enter",null,position,200);
        friend.call("POST","/spaces/"+space+"/enter",null,position,200);
        try(var a=new HomeSocket(owner);var b=new HomeSocket(friend);var c=new HomeSocket(outsider);var d=new HomeSocket(new User())) {
            var move=Map.of("t","move","pl","space:"+space,"x",1,"z",1,"y",0,"a","idle","yaw",0);
            a.send(move);
            b.send(move);
            // 같은 실내로 이동한 뒤 실제 서버 state에서 서로의 입장을 확인한다.
            a.awaitSees(b.id,"space:"+space);
            b.awaitSees(a.id,"space:"+space);
            // 실내 주민은 같은 장소의 주민만 받는다 (거리 · 장소로 거르기, IslandAoi). 그래서 위조 결과는 다른 외부인 d 가 있는
            // 공용 "shop:home" 에서 확인한다: 입장/초대 없는 c 가 남의 공간 이름을 보내도 서버는 c 를 shop:home 에 둔다.
            d.send(Map.of("t","move","pl","shop:home","x",1,"z",1,"y",0,"a","idle","yaw",0));
            c.send(move);
            d.awaitSees(c.id,"shop:home");
            assertThat(a.sawInState(c.id)).as("집 안 주민에게 위조한 외부인이 보이지 않음").isFalse();
            c.inbox.clear();
            a.send(Map.of("t","chat","text","우리 집에서만 보이는 대화"));
            assertThat(b.await("chat").path("text").asText()).isEqualTo("우리 집에서만 보이는 대화");
            Thread.sleep(300);
            assertThat(c.inbox.stream().anyMatch(m -> "chat".equals(m.path("t").asText()))).isFalse();
        }
    }

    /** 구매 → (차를 가져도) 판매 → 재접속. 보유 수익 · 차고 칸 · 주차는 없다. 인증 · Controller · Service · DB 를 모두 지난다. */
    @Test void full_journey_buy_sell_and_reconnect() throws Exception {
        User u=new User(); u.coins(10_000);
        UUID workshopParcel=parcel("DELUXE","WORKSHOP",3000), garageParcel=parcel("STUDIO","SMALL_GARAGE",1500);
        var listed=find(u.call("GET","/properties",null,null,200),workshopParcel);
        assertThat(listed.path("propertyClass").asText()).isEqualTo("WORKSHOP");
        assertThat(listed.has("garageSlots")).isFalse();
        assertThat(listed.path("netIncomePerMinute").asLong()).isZero();
        assertThat(u.call("GET","/properties/"+workshopParcel,null,null,200).path("price").asLong()).isEqualTo(3000);

        UUID workshop=UUID.fromString(u.buy(workshopParcel,"j-buy-1",201).path("propertyId").asText());
        UUID garage=UUID.fromString(u.buy(garageParcel,"j-buy-2",201).path("propertyId").asText());
        UUID car=UUID.randomUUID();
        db.sql("INSERT INTO owned_assets(id,asset_type,owner_player_id,lifecycle_status) VALUES(?,'VEHICLE',?,'ACTIVE')").params(car,u.player).update();
        db.sql("INSERT INTO vehicle_instances(owned_asset_id,vehicle_template_id) VALUES(?,(SELECT id FROM vehicle_templates LIMIT 1))").param(car).update();

        u.call("PUT","/me/vehicles/"+car+"/parking",null,Map.of("propertyId",workshop,"expectedRowVersion",0),404); // 주차 API 없음
        db.sql("UPDATE property_instances SET income_calculated_at=now()-interval '2 minutes 10 seconds' WHERE owned_asset_id=?").param(workshop).update();
        var claimed=u.call("POST","/me/properties/"+workshop+"/claim-income","j-claim",null,200);
        assertThat(claimed.path("claimedIncome").asLong()).isZero();
        var sold=u.call("POST","/me/properties/"+workshop+"/sell","j-sell",null,200);
        assertThat(sold.path("payout").asLong()).isEqualTo(2550);
        assertThat(sold.path("settledIncome").asLong()).isZero();
        assertThat(sold.path("coinBalance").asLong()).isEqualTo(10_000-3000-1500+2550);

        var ledger=new java.util.ArrayList<String>();
        u.call("GET","/me/coin-transactions",null,null,200).path("items").forEach(t->ledger.add(t.path("reasonType").asText()+":"+t.path("amount").asLong()));
        assertThat(ledger).containsExactlyInAnyOrder("PROPERTY_BUY:-3000","PROPERTY_BUY:-1500","PROPERTY_SELL:2550");
        assertThat(count("SELECT count(*) FROM asset_transfers WHERE asset_id=? AND transfer_type='SALE' AND from_player_id=? AND to_player_id IS NULL",workshop,u.player)).isEqualTo(1);

        u.reconnect();
        assertThat(u.balance()).isEqualTo(8050);
        var mine=u.call("GET","/me/properties",null,null,200);
        assertThat(mine.path("items").size()).isEqualTo(1);
        var home=mine.path("items").get(0);
        assertThat(home.path("propertyId").asText()).isEqualTo(garage.toString());
        assertThat(home.has("occupancy") || mine.has("capacity") || mine.has("vehicles")).isFalse();
        assertThat(count("SELECT count(*) FROM owned_assets WHERE id=? AND owner_player_id=? AND lifecycle_status='ACTIVE'",car,u.player)).as("차는 그대로").isEqualTo(1);
        var history=u.call("GET","/me/property-transfers",null,null,200).path("items");
        assertThat(history.get(0).path("transferType").asText()).isEqualTo("SALE");
        assertThat(history.get(0).path("counterparty").asText()).isEqualTo("시스템 매입");
        assertThat(find(u.call("GET","/properties",null,null,200),workshopParcel).path("status").asText()).isEqualTo("AVAILABLE");
    }

    @Test void purchase_debits_once_and_creates_owned_property_space_and_ledger() throws Exception {
        User u=new User(); u.coins(2000); UUID parcel=parcel(1500);
        var listed=find(u.call("GET","/properties",null,null,200),parcel);
        assertThat(listed.path("status").asText()).isEqualTo("AVAILABLE");
        assertThat(listed.path("price").asLong()).isEqualTo(1500);

        var first=u.buy(parcel,"buy-1",201);
        assertThat(first.path("price").asLong()).isEqualTo(1500);
        assertThat(first.path("coinBalance").asLong()).isEqualTo(500);
        assertThat(u.buy(parcel,"buy-1",201)).isEqualTo(first); // 같은 키 재전송은 같은 응답, 차감 없음
        assertThat(u.balance()).isEqualTo(500);

        UUID asset=UUID.fromString(first.path("propertyId").asText());
        assertThat(db.sql("SELECT owner_player_id FROM owned_assets WHERE id=? AND asset_type='PROPERTY' AND lifecycle_status='ACTIVE'").param(asset).query(UUID.class).single()).isEqualTo(u.player);
        assertThat(count("SELECT count(*) FROM asset_transfers WHERE asset_id=? AND transfer_type='CREATE'",asset)).isEqualTo(1);
        var history=u.call("GET","/me/coin-transactions",null,null,200).path("items");
        assertThat(history.size()).isEqualTo(1);
        assertThat(history.get(0).path("reasonType").asText()).isEqualTo("PROPERTY_BUY");
        assertThat(history.get(0).path("amount").asLong()).isEqualTo(-1500);

        var mine=u.call("GET","/me/properties",null,null,200).path("items");
        assertThat(mine.size()).isEqualTo(1);
        assertThat(mine.get(0).path("spaceId").asText()).isEqualTo(first.path("spaceId").asText());
        assertThat(find(u.call("GET","/properties",null,null,200),parcel).path("status").asText()).isEqualTo("MINE");
        assertThat(find(new User().call("GET","/properties",null,null,200),parcel).path("status").asText()).isEqualTo("SOLD");
    }

    @Test void insufficient_coin_changes_nothing() throws Exception {
        User u=new User(); u.coins(1499); UUID parcel=parcel(1500);
        var denied=u.buy(parcel,"poor",422);
        assertThat(denied.path("code").asText()).isEqualTo("INSUFFICIENT_COIN");
        assertThat(denied.path("details").path("coinBalance").asLong()).isEqualTo(1499);
        assertThat(u.balance()).isEqualTo(1499);
        assertThat(count("SELECT count(*) FROM property_instances WHERE parcel_id=?",parcel)).isZero();
        assertThat(count("SELECT count(*) FROM business_operations WHERE actor_player_id=?",u.player)).isZero();
        assertThat(u.call("GET","/me/properties",null,null,200).path("items").size()).isZero();
        u.coins(1500);
        assertThat(u.buy(parcel,"poor",201).path("coinBalance").asLong()).isZero(); // 거절은 기록되지 않아 같은 키로 다시 살 수 있다
    }

    @Test void duplicate_purchase_and_tampering_are_refused() throws Exception {
        User u=new User(), other=new User(); u.coins(5000); other.coins(5000); UUID parcel=parcel(1000);
        u.buy(parcel,"first",201);
        assertThat(u.buy(parcel,"second",409).path("code").asText()).isEqualTo("ALREADY_OWNED");
        assertThat(other.buy(parcel,"late",409).path("code").asText()).isEqualTo("PARCEL_SOLD");
        u.buy(parcel,"first-other",409);
        u.call("POST","/property-parcels/"+parcel+"/purchase","first",null,201); // 원래 키는 그대로 재생
        u.call("POST","/property-parcels/"+parcel(1000)+"/purchase","first",null,409); // 같은 키를 다른 필지에
        // 가격·소유자를 보내도 받지 않는다
        UUID cheap=parcel(3000);
        assertThat(other.call("POST","/property-parcels/"+cheap+"/purchase","tamper",Map.of("price",1,"ownerPlayerId",u.player),400).path("code").asText()).isEqualTo("INVALID_REQUEST");
        other.call("POST","/property-parcels/"+UUID.randomUUID()+"/purchase","missing",null,404);
        other.call("POST","/property-parcels/"+cheap+"/purchase",null,null,400);
        db.sql("UPDATE property_parcels SET sale_status='RESERVED' WHERE id=?").param(cheap).update();
        assertThat(other.buy(cheap,"reserved",409).path("code").asText()).isEqualTo("PARCEL_NOT_FOR_SALE");
        assertThat(u.balance()).isEqualTo(4000);
        assertThat(other.balance()).isEqualTo(5000);
        assertThat(count("SELECT count(*) FROM property_instances WHERE parcel_id=?",cheap)).isZero();
        new User().send("GET","/properties",null,null); // 로그인한 사용자만
        var anon=HttpClient.newHttpClient().send(HttpRequest.newBuilder(URI.create("http://localhost:"+port+"/api/v1/property-parcels/"+parcel+"/purchase"))
            .header("Idempotency-Key","anon").POST(HttpRequest.BodyPublishers.noBody()).build(),HttpResponse.BodyHandlers.ofString());
        assertThat(anon.statusCode()).isEqualTo(401);
    }

    @Test void concurrent_purchases_sell_a_parcel_exactly_once() throws Exception {
        // 서로 다른 8명이 같은 필지를 동시에 산다
        UUID parcel=parcel(1000);
        List<User> users=new ArrayList<>();
        for(int i=0;i<8;i++) { User u=new User(); u.coins(1000); users.add(u); }
        var statuses=race(users.size(),i -> users.get(i).send("POST","/property-parcels/"+parcel+"/purchase","race",null).statusCode());
        assertThat(statuses).containsOnly(201,409);
        assertThat(statuses.stream().filter(s->s==201).count()).isEqualTo(1);
        assertThat(count("SELECT count(*) FROM property_instances WHERE parcel_id=?",parcel)).isEqualTo(1);
        assertThat(count("SELECT count(*) FROM players WHERE id = ANY(?) AND coin_balance=0",(Object)users.stream().map(u->u.player).toArray(UUID[]::new))).isEqualTo(1);

        // 한 사람이 다른 키로 / 같은 키로 동시에 누른다
        for(boolean sameKey:List.of(false,true)) {
            User u=new User(); u.coins(5000); UUID own=parcel(1000);
            var mine=race(8,i -> u.send("POST","/property-parcels/"+own+"/purchase",sameKey?"same":"k"+i,null).statusCode());
            assertThat(mine.stream().filter(s->s==201).count()).isEqualTo(sameKey?8:1);
            assertThat(u.balance()).isEqualTo(4000);
            assertThat(count("SELECT count(*) FROM coin_transactions WHERE player_id=?",u.player)).isEqualTo(1);
        }
    }

    @Test void failure_midway_rolls_back_payment_ownership_and_operation() throws Exception {
        User u=new User(); u.coins(1000); UUID parcel=parcel(800);
        db.sql("CREATE OR REPLACE FUNCTION test_fail_space() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'boom'; END $$ LANGUAGE plpgsql").update();
        db.sql("CREATE TRIGGER test_fail_space BEFORE INSERT ON space_instances FOR EACH ROW EXECUTE FUNCTION test_fail_space()").update();
        try {
            u.buy(parcel,"rollback",500);
        } finally {
            db.sql("DROP TRIGGER test_fail_space ON space_instances").update();
            db.sql("DROP FUNCTION test_fail_space()").update();
        }
        assertThat(u.balance()).isEqualTo(1000);
        assertThat(count("SELECT count(*) FROM property_instances WHERE parcel_id=?",parcel)).isZero();
        assertThat(count("SELECT count(*) FROM owned_assets WHERE owner_player_id=?",u.player)).isZero();
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE player_id=?",u.player)).isZero();
        assertThat(count("SELECT count(*) FROM business_operations WHERE actor_player_id=?",u.player)).isZero();
        assertThat(u.buy(parcel,"rollback",201).path("coinBalance").asLong()).isEqualTo(200);
    }

    @Test void enter_exit_and_reconnect_restore_space_and_world_position() throws Exception {
        User u=new User(); u.coins(1000);
        UUID space=UUID.fromString(u.buy(parcel(1000),"home",201).path("spaceId").asText());
        u.call("GET","/me/space-presence",null,null,204);
        var entered=u.call("POST","/spaces/"+space+"/enter",null,Map.of("returnPosition",Map.of("x",12.5,"z",-30,"ry",1.2)),200);
        assertThat(entered.path("spaceId").asText()).isEqualTo(space.toString());
        assertThat(entered.path("returnPosition").path("x").asDouble()).isEqualTo(12.5);

        u.reconnect(); // 공간 안에서 창을 닫고 다시 접속
        var presence=u.call("GET","/me/space-presence",null,null,200);
        assertThat(presence.path("spaceId").asText()).isEqualTo(space.toString());
        assertThat(u.call("GET","/me/profile",null,null,200).path("position").path("z").asDouble()).isEqualTo(-30);
        // 다시 들어가도 처음 들어갈 때의 섬 위치를 지킨다
        u.call("POST","/spaces/"+space+"/enter",null,Map.of("returnPosition",Map.of("x",0,"z",0,"ry",0)),200);

        var exited=u.call("POST","/spaces/"+space+"/exit",null,null,200);
        assertThat(exited.path("returnPosition").path("x").asDouble()).isEqualTo(12.5);
        assertThat(exited.path("returnPosition").path("z").asDouble()).isEqualTo(-30);
        assertThat(u.call("POST","/spaces/"+space+"/exit",null,null,200).path("returnPosition").path("x").asDouble()).isEqualTo(12.5); // 재시도 안전
        u.call("GET","/me/space-presence",null,null,204);

        u.call("POST","/spaces/"+space+"/enter",null,Map.of("returnPosition",Map.of("x","a","z",0,"ry",0)),400);
        u.call("POST","/spaces/"+space+"/enter",null,Map.of("returnPosition",Map.of("x",1,"z",0,"ry",0,"spaceOwner","me")),400);
        u.call("POST","/spaces/"+space+"/enter",null,Map.of("returnPosition",Map.of("x",1e9,"z",0,"ry",0)),400);
        u.call("GET","/me/space-presence",null,null,204);
    }

    @Test void layout_saves_restores_and_rejects_bad_or_stale_writes() throws Exception {
        User u=new User(); u.coins(1000);
        UUID space=UUID.fromString(u.buy(parcel(1000),"home",201).path("spaceId").asText());
        var empty=u.call("GET","/spaces/"+space+"/placements",null,null,200);
        assertThat(empty.path("layoutVersion").asLong()).isZero();
        assertThat(empty.path("furnitureAllowance").path("birch_stump_stool").asInt()).isEqualTo(2);

        var items=List.of(Map.of("itemId","darkwood_wardrobe","x",-3.5,"z",-1.5,"rot",1),Map.of("itemId","birch_stump_stool","x",1.25,"z",0.5,"rot",3),Map.of("itemId","birch_stump_stool","x",2.25,"z",0.5,"rot",0));
        var saved=u.call("PUT","/spaces/"+space+"/placements",null,Map.of("layoutVersion",0,"items",items),200);
        assertThat(saved.path("layoutVersion").asLong()).isEqualTo(1);
        assertThat(saved.path("items").size()).isEqualTo(3);

        u.reconnect();
        var restored=u.call("GET","/spaces/"+space+"/placements",null,null,200);
        assertThat(restored.path("items").get(0).path("itemId").asText()).isEqualTo("darkwood_wardrobe");
        assertThat(restored.path("items").get(0).path("x").asDouble()).isEqualTo(-3.5);
        assertThat(restored.path("items").get(0).path("rot").asInt()).isEqualTo(1);
        assertThat(restored.path("items").get(1).path("x").asDouble()).isEqualTo(1.25);

        // 늦게 도착한 옛 버전 저장은 덮어쓰지 않는다
        assertThat(u.call("PUT","/spaces/"+space+"/placements",null,Map.of("layoutVersion",0,"items",List.of()),409).path("code").asText()).isEqualTo("STALE_VERSION");
        String path="/spaces/"+space+"/placements";
        assertThat(u.call("PUT",path,null,Map.of("layoutVersion",1,"items",List.of(Map.of("itemId","tee","x",0,"z",0,"rot",0))),400).path("code").asText()).isEqualTo("INVALID_PLACEMENT");
        u.call("PUT",path,null,Map.of("layoutVersion",1,"items",List.of(Map.of("itemId","nope","x",0,"z",0,"rot",0))),400);
        u.call("PUT",path,null,Map.of("layoutVersion",1,"items",List.of(Map.of("itemId","darkwood_wardrobe","x",9,"z",0,"rot",0))),400);
        u.call("PUT",path,null,Map.of("layoutVersion",1,"items",List.of(Map.of("itemId","darkwood_wardrobe","x",0,"z",3.5,"rot",0))),400);
        u.call("PUT",path,null,Map.of("layoutVersion",1,"items",List.of(Map.of("itemId","darkwood_wardrobe","x",0,"z",0,"rot",4))),400);
        u.call("PUT",path,null,Map.of("layoutVersion",1,"items",List.of(Map.of("itemId","darkwood_wardrobe","x",0,"z",0,"rot",0,"ownerId","x"))),400);
        assertThat(u.call("PUT",path,null,Map.of("layoutVersion",1,"items",List.of(Map.of("itemId","white_toilet","x",0,"z",0,"rot",0))),422).path("code").asText()).isEqualTo("FURNITURE_NOT_OWNED");
        var twoBeds=List.of(Map.of("itemId","darkwood_wardrobe","x",-2,"z",0,"rot",0),Map.of("itemId","darkwood_wardrobe","x",2,"z",0,"rot",0));
        u.call("PUT",path,null,Map.of("layoutVersion",1,"items",twoBeds),422);
        var overlapping=List.of(Map.of("itemId","birch_stump_stool","x",0,"z",0,"rot",0),Map.of("itemId","birch_stump_stool","x",0,"z",0,"rot",0));
        u.call("PUT",path,null,Map.of("layoutVersion",1,"items",overlapping),400);
        assertThat(u.call("GET",path,null,null,200)).isEqualTo(restored); // 거절된 저장은 아무것도 바꾸지 않음

        assertThat(u.call("PUT",path,null,Map.of("layoutVersion",1,"items",List.of()),200).path("items").size()).isZero();
    }

    // 벽걸이(hanging_terrarium)는 등이 벽(바닥 끝 ±4.8 · ±3.8)에서 0.6 안 · 바닥 가구와는 겹쳐도 됨 · 벽걸이끼리는 안 됨
    @Test void wall_items_hang_on_a_wall_and_only_collide_with_their_own_layer() throws Exception {
        User u=new User(); u.coins(1000);
        UUID space=UUID.fromString(u.buy(parcel(1000),"wall-home",201).path("spaceId").asText());
        String path="/spaces/"+space+"/placements";
        var wardrobe=Map.of("itemId","darkwood_wardrobe","x",1.5,"z",-3.1,"rot",0);
        var hang=Map.of("itemId","hanging_terrarium","x",1.5,"z",-3.1,"rot",0); // 등 -3.6 → 벽 -3.8 까지 0.2
        var middle=Map.of("itemId","hanging_terrarium","x",1.5,"z",-2.6,"rot",0); // 틈 0.7
        assertThat(u.call("PUT",path,null,Map.of("layoutVersion",0,"items",List.of(middle)),400).path("code").asText()).isEqualTo("INVALID_PLACEMENT");
        u.call("PUT",path,null,Map.of("layoutVersion",0,"items",List.of(Map.of("itemId","hanging_terrarium","x",4.1,"z",0,"rot",1))),400); // rot 1 은 등이 -x
        assertThat(u.call("PUT",path,null,Map.of("layoutVersion",0,"items",List.of(wardrobe,hang)),200).path("items").size()).isEqualTo(2);
        var twoOnWall=List.of(hang,Map.of("itemId","hanging_terrarium","x",2,"z",-3.1,"rot",0));
        assertThat(u.call("PUT",path,null,Map.of("layoutVersion",1,"items",twoOnWall),400).path("code").asText()).isEqualTo("INVALID_PLACEMENT");
        u.call("PUT",path,null,Map.of("layoutVersion",1,"items",List.of(Map.of("itemId","hanging_terrarium","x",-4.1,"z",0,"rot",1))),200);
    }

    // 올려놓기: 소품(양 무드등)은 받침(롱 콘솔) 칸 안이면 받침과 겹쳐도 됨 · 놓는 순서 상관없음 · 같은 받침 위 소품끼리는 안 됨 · 걸치면 바닥 가구라 콘솔과 겹침
    @Test void tabletop_items_sit_on_surfaces_and_only_collide_with_each_other() throws Exception {
        User u=new User(); u.coins(5000);
        UUID space=UUID.fromString(u.buy(parcel(1000),"top-home",201).path("spaceId").asText());
        u.call("POST","/me/customization/purchases","top-console",Map.of("itemId","wood_long_console","count",1),200);
        u.call("POST","/me/customization/purchases","top-lamps",Map.of("itemId","sheep_mood_lamp","count",2),200);
        String path="/spaces/"+space+"/placements";
        var console3=Map.of("itemId","wood_long_console","x",0,"z",-3.1,"rot",0); // 칸 -1.5..1.5 × -3.6..-2.6
        var lamp=Map.of("itemId","sheep_mood_lamp","x",0,"z",-3.1,"rot",0);
        assertThat(u.call("PUT",path,null,Map.of("layoutVersion",0,"items",List.of(lamp,console3)),200).path("items").size()).isEqualTo(2);
        assertThat(u.call("PUT",path,null,Map.of("layoutVersion",1,"items",List.of(console3,lamp,lamp)),400).path("code").asText()).isEqualTo("INVALID_PLACEMENT");
        u.call("PUT",path,null,Map.of("layoutVersion",1,"items",List.of(console3,Map.of("itemId","sheep_mood_lamp","x",1.5,"z",-3.1,"rot",0))),400);
        assertThat(u.call("PUT",path,null,Map.of("layoutVersion",1,"items",List.of(console3,lamp,Map.of("itemId","sheep_mood_lamp","x",1,"z",-3.1,"rot",0))),200)
                .path("items").size()).isEqualTo(3);
    }

    @Test void shelf_items_keep_their_shelf_and_only_collide_on_the_same_shelf() throws Exception {
        User u=new User(); u.coins(5000);
        UUID space=UUID.fromString(u.buy(parcel(1000),"shelf-home",201).path("spaceId").asText());
        u.call("POST","/me/customization/purchases","shelf-hutch",Map.of("itemId","wood_wall_hutch","count",1),200);
        u.call("POST","/me/customization/purchases","shelf-clocks",Map.of("itemId","classic_alarm_clock","count",2),200);
        String path="/spaces/"+space+"/placements";
        var hutch=Map.of("itemId","wood_wall_hutch","x",0,"z",-3.1,"rot",0); // 칸 -1..1 × -3.6..-2.6 · 단 0.75 · 1.3 · 1.8
        var low=Map.of("itemId","classic_alarm_clock","x",0.5,"z",-3.1,"rot",0);
        var top=Map.of("itemId","classic_alarm_clock","x",0.5,"z",-3.1,"rot",0,"shelf",2);
        var saved=u.call("PUT",path,null,Map.of("layoutVersion",0,"items",List.of(hutch,low,top)),200).path("items");
        assertThat(saved.get(1).has("shelf")).isFalse(); // 윗면 (0) 은 보내지 않음
        assertThat(saved.get(2).path("shelf").asInt()).isEqualTo(2);
        assertThat(u.call("PUT",path,null,Map.of("layoutVersion",1,"items",List.of(hutch,low,low)),400).path("code").asText()).isEqualTo("INVALID_PLACEMENT");
        assertThat(u.call("PUT",path,null,Map.of("layoutVersion",1,"items",List.of(hutch,low,Map.of("itemId","classic_alarm_clock","x",0.5,"z",-3.1,"rot",0,"shelf",3))),400)
                .path("code").asText()).isEqualTo("INVALID_PLACEMENT");
        u.reconnect();
        assertThat(u.call("GET",path,null,null,200).path("items").get(2).path("shelf").asInt()).isEqualTo(2);
    }

    @Test void purchased_furniture_is_paid_once_and_shared_between_owned_homes() throws Exception {
        User u=new User(); u.coins(5000);
        UUID first=UUID.fromString(u.buy(parcel(1000),"first-home",201).path("spaceId").asText());
        UUID second=UUID.fromString(u.buy(parcel(1000),"second-home",201).path("spaceId").asText());
        String path="/furniture/cream_sofa/purchase";
        assertThat(u.call("POST",path,"no-price",Map.of("price",1),400).path("code").asText()).isEqualTo("INVALID_REQUEST");
        var bought=u.call("POST",path,"sofa-1",null,201);
        assertThat(bought.path("price").asLong()).isEqualTo(1300);
        assertThat(bought.path("coinBalance").asLong()).isEqualTo(1700);
        assertThat(u.call("POST",path,"sofa-1",null,201)).isEqualTo(bought);
        assertThat(u.balance()).isEqualTo(1700);
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='SHOP_PURCHASE'",u.player)).isEqualTo(1);

        String firstPath="/spaces/"+first+"/placements", secondPath="/spaces/"+second+"/placements";
        assertThat(u.call("GET",firstPath,null,null,200).path("furnitureAllowance").path("cream_sofa").asInt()).isEqualTo(1);
        var sofa=List.of(Map.of("itemId","cream_sofa","x",0,"z",0,"rot",0));
        u.call("PUT",firstPath,null,Map.of("layoutVersion",0,"items",sofa),200);
        assertThat(u.call("GET",secondPath,null,null,200).path("furnitureAllowance").path("cream_sofa").asInt()).isZero();
        assertThat(u.call("PUT",secondPath,null,Map.of("layoutVersion",0,"items",sofa),422).path("code").asText()).isEqualTo("FURNITURE_NOT_OWNED");
        u.call("PUT",firstPath,null,Map.of("layoutVersion",1,"items",List.of()),200);
        assertThat(u.call("GET",secondPath,null,null,200).path("furnitureAllowance").path("cream_sofa").asInt()).isEqualTo(1);
        u.call("PUT",secondPath,null,Map.of("layoutVersion",0,"items",sofa),200);
        u.reconnect();
        assertThat(u.call("GET",secondPath,null,null,200).path("items").get(0).path("itemId").asText()).isEqualTo("cream_sofa");
        assertThat(u.call("GET",firstPath,null,null,200).path("furnitureAllowance").path("cream_sofa").asInt()).isZero();
    }

    @Test void others_cannot_read_enter_or_modify_my_space() throws Exception {
        User owner=new User(), other=new User(); owner.coins(1000); other.coins(1000);
        UUID space=UUID.fromString(owner.buy(parcel(1000),"home",201).path("spaceId").asText());
        owner.call("PUT","/spaces/"+space+"/placements",null,Map.of("layoutVersion",0,"items",List.of(Map.of("itemId","glass_terrarium","x",0,"z",0,"rot",0))),200);
        assertThat(other.call("GET","/spaces/"+space+"/placements",null,null,404).path("code").asText()).isEqualTo("SPACE_NOT_FOUND");
        other.call("PUT","/spaces/"+space+"/placements",null,Map.of("layoutVersion",1,"items",List.of()),404);
        other.call("POST","/spaces/"+space+"/enter",null,Map.of("returnPosition",Map.of("x",0,"z",0,"ry",0)),404);
        other.call("POST","/spaces/"+space+"/exit",null,null,404);
        other.call("GET","/spaces/"+UUID.randomUUID()+"/placements",null,null,404);
        assertThat(other.call("GET","/me/properties",null,null,200).path("items").size()).isZero();
        assertThat(owner.call("GET","/spaces/"+space+"/placements",null,null,200).path("items").size()).isEqualTo(1);
        assertThat(owner.call("GET","/spaces/"+space+"/placements",null,null,200).path("layoutVersion").asLong()).isEqualTo(1);
    }

    @Test void seeded_parcels_are_listed_with_server_prices() throws Exception {
        var items=new User().call("GET","/properties",null,null,200).path("items");
        var codes=new ArrayList<String>(); items.forEach(i->codes.add(i.path("parcelCode").asText()));
        assertThat(codes).contains("SONGPA-APT1-101").doesNotContain("JONGNO-301","JONGNO-302","JONGNO-501"); // 하늘아파트는 없앰 (V20261029061652)
        // V20261026041813: 차고 · 정비소와 지도에 없는 빈 토지 · 차고는 판매 중지 → 목록에 없음
        assertThat(codes).doesNotContain("JONGNO-101","JONGNO-102","JONGNO-201","JONGNO-202","SEONGSU-GARAGE","BUKCHON-LAND","SEONGSU-LAND");
        for(var i:items) assertThat(i.path("price").asLong()).isPositive();
    }

    // V63 송파 주거 세대: 18개 필지 (주택 3 · 아파트 5 · 오피스텔 10) · 건물·호수 (모델하우스 둘러보기 배치는 remove_old_furniture 에서 없앰)
    @Test void songpa_residence_units_are_seeded_with_buildings() throws Exception {
        var items=new User().call("GET","/properties",null,null,200).path("items");
        var songpa=new ArrayList<JsonNode>(); items.forEach(i->{ if(i.path("parcelCode").asText().startsWith("SONGPA-")) songpa.add(i); });
        // 송파 단독주택 3채는 배치형 단독주택으로 바뀌며 판매 중지 (V20261026072951) → 아파트 5 + 오피스텔 10
        assertThat(songpa).hasSize(15);
        assertThat(songpa.stream().filter(i->i.path("propertyClass").asText().equals("HOME")).count()).isZero();
        assertThat(songpa.stream().filter(i->i.path("buildingCode").asText().equals("SONGPA-APT1")).count()).isEqualTo(5);
        assertThat(songpa.stream().filter(i->i.path("buildingCode").asText().equals("SONGPA-OFT1")).count()).isEqualTo(10);
        for(var i:songpa){
            assertThat(i.has("starterLayout")).as(i.path("parcelCode").asText()).isFalse();
            assertThat(i.path("netIncomePerMinute").asLong()).as("보유 수익 없음").isZero();
        }
        assertThat(songpa.stream().filter(i->i.path("parcelCode").asText().equals("SONGPA-OFT1-302")).findFirst().orElseThrow().path("unitLabel").asText()).isEqualTo("302호");
    }

    /** 송파 세대 하나를 복사한 테스트 필지 (시드 필지를 사지 않게) */
    UUID songpaCopy(String code) {
        UUID id=UUID.randomUUID();
        db.sql("""
            INSERT INTO property_parcels(id,parcel_code,name,district,property_type,property_class,base_price,sort_order,development_stage,exterior_style,
              income_per_minute,maintenance_per_minute,building_code,unit_label,furniture_allowance)
            SELECT ?,?,name,district,property_type,property_class,base_price,1000,development_stage,exterior_style,income_per_minute,maintenance_per_minute,
              'T-'||substr(?,1,8),unit_label,furniture_allowance FROM property_parcels WHERE parcel_code=?
            """).params(id,"T-"+id.toString().substring(0,8),id.toString(),code).update();
        return id;
    }

    /** 송파 세대를 본뜬 테스트 건물 (코드 = 건물-호수, 시드 건물을 다 사지 않게) */
    UUID songpaUnit(String building, String no, String from) {
        UUID id=UUID.randomUUID();
        db.sql("""
            INSERT INTO property_parcels(id,parcel_code,name,district,property_type,property_class,base_price,sort_order,development_stage,exterior_style,
              income_per_minute,maintenance_per_minute,building_code,unit_label,description,furniture_allowance)
            SELECT ?,?,regexp_replace(name,'[0-9]+호$',?),district,property_type,property_class,base_price,1000,development_stage,exterior_style,income_per_minute,maintenance_per_minute,
              ?,?,description,furniture_allowance FROM property_parcels WHERE parcel_code=?
            """).params(id,building+"-"+no,no+"호",building,no+"호",from).update();
        return id;
    }

    // 아파트 · 오피스텔 세대가 다 팔리면 바로 윗층부터 3개 층을 더 분양 (꼭대기 층 세대를 본떠서 · 같은 값)
    @Test void selling_out_a_residence_building_releases_the_next_three_floors() throws Exception {
        String building="TB"+UUID.randomUUID().toString().substring(0,6).toUpperCase();
        UUID low=songpaUnit(building,"101","SONGPA-OFT1-201"), topA=songpaUnit(building,"201","SONGPA-OFT1-601"), topB=songpaUnit(building,"202","SONGPA-OFT1-602");
        User a=new User(); a.coins(100000);
        assertThat(a.buy(low,"tb-1",201).has("releasedFloors")).isFalse();
        assertThat(a.buy(topA,"tb-2",201).has("releasedFloors")).as("한 세대가 남음").isFalse();
        var last=a.buy(topB,"tb-3",201);
        assertThat(last.path("releasedFloors").toString()).isEqualTo("[3,4,5]");
        var released=db.sql("SELECT parcel_code||'|'||unit_label||'|'||name||'|'||base_price||'|'||sale_status FROM property_parcels WHERE building_code=? AND parcel_code NOT IN (?,?,?) ORDER BY parcel_code")
                .params(building,building+"-101",building+"-201",building+"-202").query(String.class).list();
        long priceA=db.sql("SELECT base_price FROM property_parcels WHERE id=?").param(topA).query(Long.class).single();
        long priceB=db.sql("SELECT base_price FROM property_parcels WHERE id=?").param(topB).query(Long.class).single();
        assertThat(released).containsExactly(
            building+"-301|301호|송파 별빛오피스텔 301호|"+priceA+"|AVAILABLE", building+"-302|302호|송파 별빛오피스텔 302호|"+priceB+"|AVAILABLE",
            building+"-401|401호|송파 별빛오피스텔 401호|"+priceA+"|AVAILABLE", building+"-402|402호|송파 별빛오피스텔 402호|"+priceB+"|AVAILABLE",
            building+"-501|501호|송파 별빛오피스텔 501호|"+priceA+"|AVAILABLE", building+"-502|502호|송파 별빛오피스텔 502호|"+priceB+"|AVAILABLE");
        // 새 층이 남아 있는 동안은 더 풀지 않음 · 다른 주민은 읽기 전용으로 방문
        UUID five=db.sql("SELECT id FROM property_parcels WHERE parcel_code=?").param(building+"-501").query(UUID.class).single();
        User b=new User(); b.coins(100000);
        var mine=b.buy(five,"tb-4",201);
        assertThat(mine.has("releasedFloors")).isFalse();
        assertThat(a.call("POST","/spaces/"+mine.path("spaceId").asText()+"/enter",null,Map.of("returnPosition",Map.of("x",0,"z",0,"ry",0)),200).path("canEdit").asBoolean()).isFalse();
        b.call("POST","/spaces/"+mine.path("spaceId").asText()+"/enter",null,Map.of("returnPosition",Map.of("x",0,"z",0,"ry",0)),200);
    }

    // 기능 전에 이미 다 팔린 건물: 더 살 세대가 없으니 서버가 뜰 때 풀어 줌 · 한 번만
    @Test void startup_sweep_releases_floors_of_already_sold_out_buildings() {
        String building="TS"+UUID.randomUUID().toString().substring(0,6).toUpperCase();
        songpaUnit(building,"101","SONGPA-APT1-101"); songpaUnit(building,"201","SONGPA-APT1-201");
        db.sql("UPDATE property_parcels SET sale_status='RESERVED' WHERE building_code=?").param(building).update();
        assertThat(sweep.sweep().get(building)).containsExactly(3,4,5);
        assertThat(db.sql("SELECT unit_label FROM property_parcels WHERE building_code=? AND sale_status='AVAILABLE' ORDER BY parcel_code")
                .param(building).query(String.class).list()).containsExactly("301호","401호","501호");
        assertThat(sweep.sweep()).doesNotContainKey(building);
    }

    // 구매하면 빈 집 · 판매 뒤 다른 주민이 다시 사도 새 공간
    @Test void buying_a_residence_unit_starts_empty_and_resale_starts_fresh() throws Exception {
        UUID unit=songpaCopy("SONGPA-OFT1-301");
        User a=new User(); a.coins(20000);
        var bought=a.buy(unit,"songpa-a",201);
        String space=bought.path("spaceId").asText();
        var layout=a.call("GET","/spaces/"+space+"/placements",null,null,200);
        assertThat(layout.path("items").size()).isZero();
        User b=new User();
        assertThat(b.call("GET","/spaces/"+space+"/placements",null,null,200).path("canEdit").asBoolean()).isFalse();
        b.call("PUT","/spaces/"+space+"/placements",null,Map.of("layoutVersion",layout.path("layoutVersion").asLong()+1,"items",java.util.List.of()),404);
        b.coins(20000);
        b.buy(unit,"songpa-b",409);
        a.call("POST","/me/properties/"+bought.path("propertyId").asText()+"/sell","songpa-sell",null,200);
        var again=b.buy(unit,"songpa-b2",201);
        assertThat(again.path("spaceId").asText()).isNotEqualTo(space);
        assertThat(b.call("GET","/spaces/"+again.path("spaceId").asText()+"/placements",null,null,200).path("items").size()).isZero();
    }

    @Test void purchased_furniture_can_move_between_homes_without_reusing_the_same_stock() throws Exception {
        User user=new User(); user.coins(10000);
        String first=user.buy(parcel(1500),"stock-home-1",201).path("spaceId").asText();
        String second=user.buy(parcel(1500),"stock-home-2",201).path("spaceId").asText();
        user.call("POST","/me/customization/purchases","extra-chair",Map.of("itemId","birch_stump_stool","count",1),200);
        var a=user.call("GET","/spaces/"+first+"/placements",null,null,200);
        assertThat(a.path("furnitureAllowance").path("birch_stump_stool").asInt()).isEqualTo(3);
        var chairs=List.of(Map.of("itemId","birch_stump_stool","x",-1,"z",0,"rot",0),Map.of("itemId","birch_stump_stool","x",0,"z",0,"rot",0),Map.of("itemId","birch_stump_stool","x",1,"z",0,"rot",0));
        user.call("PUT","/spaces/"+first+"/placements",null,Map.of("layoutVersion",0,"items",chairs),200);
        var b=user.call("GET","/spaces/"+second+"/placements",null,null,200);
        assertThat(b.path("furnitureAllowance").path("birch_stump_stool").asInt()).isEqualTo(2);
        user.call("PUT","/spaces/"+second+"/placements",null,Map.of("layoutVersion",0,"items",chairs),422);
        user.call("PUT","/spaces/"+first+"/placements",null,Map.of("layoutVersion",1,"items",List.of()),200);
        user.call("PUT","/spaces/"+second+"/placements",null,Map.of("layoutVersion",0,"items",chairs),200);
        user.reconnect();
        assertThat(user.call("GET","/spaces/"+second+"/placements",null,null,200).path("items").size()).isEqualTo(3);
    }

    private JsonNode find(JsonNode list,UUID parcel) {
        for(var i:list.path("items")) if(i.path("parcelId").asText().equals(parcel.toString())) return i;
        throw new AssertionError("필지가 목록에 없음: "+parcel);
    }
    interface Attempt { int run(int i) throws Exception; }
    private List<Integer> race(int n,Attempt attempt) throws Exception {
        try(var pool=Executors.newFixedThreadPool(n)) {
            CountDownLatch gate=new CountDownLatch(1); var tasks=new ArrayList<Future<Integer>>();
            for(int i=0;i<n;i++) { final int k=i; tasks.add(pool.submit(() -> { gate.await(); return attempt.run(k); })); }
            gate.countDown();
            var out=new ArrayList<Integer>(); for(var t:tasks) out.add(t.get(30,TimeUnit.SECONDS)); return out;
        }
    }
}
