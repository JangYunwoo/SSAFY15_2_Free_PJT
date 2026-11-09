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
import com.ssafy.seoulisland.mvp.QuestService;
import com.ssafy.seoulisland.mvp.TaxiService;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.support.FakeIslandPositions;

/** 실제 HTTP 쿠키와 PostgreSQL을 사용한다. Mock 세션으로 JDBC 세션을 대체하지 않는다. */
@Tag("postgres")
@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles({"test","local"})
@org.springframework.test.context.ContextConfiguration(initializers=com.ssafy.seoulisland.support.PostgresInitializer.class)
@org.springframework.context.annotation.Import(FakeIslandPositions.Config.class)
class MvpPostgresTest {
    @LocalServerPort int port;
    @Autowired JsonMapper json;
    @Autowired JdbcClient db;
    @Autowired QuestService quests;
    @Autowired FakeIslandPositions positions;
    @Autowired Island island;
    static final String PASSWORD="TestPassword123!";
    static final String QUEST="FRUIT_DELIVERY_001";

    class Browser {
        final CookieManager cookies=new CookieManager(null,CookiePolicy.ACCEPT_ALL);
        final HttpClient http=HttpClient.newBuilder().cookieHandler(cookies).build();
        String token;
        HttpResponse<String> send(String method,String path,String key,Object body) throws Exception {
            var builder=HttpRequest.newBuilder(URI.create("http://localhost:"+port+"/api/v1"+path))
                .timeout(java.time.Duration.ofSeconds(10));
            if(token!=null) builder.header("X-CSRF-TOKEN",token);
            if(key!=null) builder.header("Idempotency-Key",key);
            if(body!=null) builder.header("Content-Type","application/json");
            var publisher=body==null?HttpRequest.BodyPublishers.noBody():HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body));
            return http.send(builder.method(method,publisher).build(),HttpResponse.BodyHandlers.ofString());
        }
        JsonNode call(String method,String path,String key,Object body,int expected) throws Exception {
            var response=send(method,path,key,body);
            assertThat(response.statusCode()).as("%s %s: %s",method,path,response.body()).isEqualTo(expected);
            return response.body().isBlank()?json.createObjectNode():json.readTree(response.body());
        }
        void csrf() throws Exception { token=call("GET","/auth/csrf",null,null,200).path("token").asText(); }
        String sessionId() { return cookies.getCookieStore().getCookies().stream().filter(c->c.getName().equals("SEOULISLAND_SESSION")).findFirst().orElseThrow().getValue(); }
    }
    class User extends Browser {
        final String login="u"+UUID.randomUUID().toString().replace("-", "").substring(0,18);
        UUID account,player;
        User() throws Exception {
            csrf();
            call("POST","/auth/signup",null,Map.of("loginId",login,"password",PASSWORD,"nickname",login.substring(0,8)),201);
            login();
        }
        void login() throws Exception {
            csrf();
            var result=call("POST","/auth/login",null,Map.of("loginId",login,"password",PASSWORD),200);
            account=UUID.fromString(call("GET","/me",null,null,200).path("account").path("id").asText());
            player=UUID.fromString(result.path("player").path("id").asText());
            csrf();
        }
        JsonNode write(String path,String key,Object body,int expected) throws Exception { return call("POST",path,key,body,expected); }
        UUID accept() throws Exception { return UUID.fromString(write("/quests/"+QUEST+"/accept",UUID.randomUUID().toString(),null,201).path("questRunId").asText()); }
        /** 섬 위치를 정한다 (실제로는 섬 WebSocket 이 알려 주는 값) */
        void standAt(double x,double z) { positions.put(player,x,z); }
        /** i 번째 기본 과일 바로 옆에 선다 */
        void standAtFruit(int i) { standAt(spawnX(spawn(i)),spawnZ(spawn(i))+0.5); }
        void collect(UUID run,int i) throws Exception {
            Thread.sleep(320);
            standAtFruit(i);
            write("/collectibles/10000000-0000-0000-0000-"+String.format("%012d",i)+"/collect","collect-"+run+"-"+i,Map.of("questRunId",run),200);
        }
        long balance() throws Exception { return call("GET","/me/wallet",null,null,200).path("coinBalance").asLong(); }
    }

    static UUID spawn(int i) { return UUID.fromString("10000000-0000-0000-0000-"+String.format("%012d",i)); }
    double spawnX(UUID spawn) { return db.sql("SELECT (position->>'x')::float8 FROM collectible_spawns WHERE id=?").param(spawn).query(Double.class).single(); }
    double spawnZ(UUID spawn) { return db.sql("SELECT (position->>'z')::float8 FROM collectible_spawns WHERE id=?").param(spawn).query(Double.class).single(); }

    @Test void newAccountCanRideToEveryUnvisitedDestinationWithoutStoryProgress() throws Exception {
        User user = new User(); // Real signup, login, session and CSRF; no story steps completed.
        var initial = user.call("GET", "/me/place-discoveries", null, null, 200);
        assertThat(initial.path("restricted").asBoolean()).isTrue();
        assertThat(db.sql("SELECT current_chapter FROM main_story_progress WHERE player_id=?")
                .param(user.player).query(Integer.class).single()).isEqualTo(1);
        long discovered = db.sql("SELECT count(*) FROM player_place_discoveries WHERE player_id=?")
                .param(user.player).query(Long.class).single();
        db.sql("UPDATE players SET coin_balance=100000 WHERE id=?").param(user.player).update();
        user.standAt(0, 0);
        var destinations = db.sql("SELECT place_code,display_name,center_x,center_z FROM story_discoverable_places ORDER BY place_code")
                .query(new org.springframework.jdbc.core.ColumnMapRowMapper()).list();
        assertThat(destinations).hasSizeGreaterThan(1);
        long remaining = 100000;
        for (var destination : destinations) {
            double x = ((Number)destination.get("center_x")).doubleValue();
            double z = ((Number)destination.get("center_z")).doubleValue();
            // 요금은 서버가 정한다: (거리 - 허용치 4) / 걷는 속도. 화면은 목적지만 보낸다
            long fare = TaxiService.fare(Math.max(0, Math.hypot(x, z) - 4));
            var body = Map.of("destination", destination.get("display_name"),
                    "x", x, "z", z, "placeCode", destination.get("place_code"));
            String key = UUID.randomUUID().toString();
            var first = user.write("/taxi-rides", key, body, 201);
            remaining -= fare;
            assertThat(first.path("coinBalance").asLong()).isEqualTo(remaining);
            assertThat(user.write("/taxi-rides", key, body, 201)).isEqualTo(first);
        }
        // New frontends no longer need discovery codes, including destinations with offset entrances.
        user.write("/taxi-rides", "without-discovery-code", Map.of("destination", "미방문 역 출구", "fare", 30, "x", 189.0, "z", 0.0), 201);
        assertThat(user.balance()).isEqualTo(remaining - 30);
        assertThat(db.sql("SELECT count(*) FROM player_place_discoveries WHERE player_id=?")
                .param(user.player).query(Long.class).single()).isEqualTo(discovered);
        assertThat(db.sql("SELECT current_chapter FROM main_story_progress WHERE player_id=?")
                .param(user.player).query(Integer.class).single()).isEqualTo(1);
    }

    @Test void fruit_flow_replay_relogin_and_ledger() throws Exception {
        User u=new User();
        String before=u.sessionId(); u.login();
        assertThat(u.sessionId()).isNotEqualTo(before);
        UUID run=u.accept();
        for(int i=1;i<=9;i++) u.collect(run,i);
        var denied=u.write("/quest-runs/"+run+"/claim","claim",null,422);
        assertThat(denied.path("code").asText()).isEqualTo("QUEST_NOT_READY");
        assertThat(u.balance()).isZero();
        u.collect(run,10);
        var first=u.write("/quest-runs/"+run+"/claim","claim",null,201);
        assertThat(u.write("/quest-runs/"+run+"/claim","claim",null,201)).isEqualTo(first);
        u.write("/quest-runs/"+run+"/claim","another",null,409);
        u.write("/quest-runs/"+run+"/claim","tampered",Map.of("rewardCoins",999999),400);
        assertThat(u.balance()).isEqualTo(100);
        assertThat(db.sql("SELECT quantity FROM inventory_stacks WHERE player_id=?").param(u.player).query(Integer.class).single()).isZero();
        assertThat(db.sql("SELECT count(*) FROM coin_transactions WHERE player_id=?").param(u.player).query(Long.class).single()).isEqualTo(1);
        assertThat(db.sql("SELECT sum(quantity_delta) FROM item_transactions WHERE player_id=?").param(u.player).query(Long.class).single()).isZero();
        assertThat(db.sql("SELECT count(*) FROM item_transactions WHERE player_id=?").param(u.player).query(Long.class).single()).isEqualTo(11);
        assertThat(db.sql("SELECT password_hash FROM auth_identities WHERE account_id=?").param(u.account).query(String.class).single()).startsWith("{bcrypt}$2");
        u.write("/auth/logout",null,null,204);
        u.call("GET","/me",null,null,401);
        u.login(); assertThat(u.balance()).isEqualTo(100);
        assertThat(u.call("GET","/me/quest-runs/"+run,null,null,200).path("status").asText()).isEqualTo("CLAIMED");
        assertThat(u.write("/quests/"+QUEST+"/accept","too-soon",null,409).path("code").asText()).isEqualTo("QUEST_COOLDOWN");
        db.sql("UPDATE quest_runs SET claimed_at=claimed_at-interval '3 minutes' WHERE player_id=?").param(u.player).update(); // 완료 후 2분 간격 지남
        UUID next=u.accept(); assertThat(next).isNotEqualTo(run);
        assertThat(u.call("GET","/me/quest-runs/"+next,null,null,200).path("attemptNo").asInt()).isEqualTo(2);
        u.write("/quests/"+QUEST+"/accept","active-again",null,409);
        u.write("/quest-runs/"+next+"/claim","claim",null,409);
        // 테스트 회차를 과거로 옮겨 재생성된 과일로 두 번째 퀘스트 완료를 검증한다.
        db.sql("UPDATE player_collect_events SET spawn_cycle_key='previous-cycle' WHERE player_id=?").param(u.player).update();
        for(int i=1;i<=10;i++) u.collect(next,i);
        u.write("/quest-runs/"+next+"/claim","second-claim",null,201);
        assertThat(u.balance()).isEqualTo(200);
        var page=u.call("GET","/me/coin-transactions?size=1",null,null,200);
        assertThat(page.path("items").size()).isEqualTo(1);
        assertThat(page.path("nextCursor").isNull()).isFalse();
        var last=u.call("GET","/me/coin-transactions?size=1&cursor="+page.path("nextCursor").asText(),null,null,200);
        assertThat(last.path("items").size()).isEqualTo(1);
        assertThat(last.path("items").get(0).path("id")).isNotEqualTo(page.path("items").get(0).path("id"));
        assertThat(last.path("nextCursor").isNull()).isTrue();
    }

    @Test void coin_history_allows_null_reason_id() throws Exception {
        User u=new User();
        db.sql("UPDATE players SET coin_balance=50 WHERE id=?").param(u.player).update();
        db.sql("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type) VALUES(?,?,50,50,'ADMIN_ADJUSTMENT')")
                .params(UUID.randomUUID(),u.player).update();
        var items=u.call("GET","/me/coin-transactions",null,null,200).path("items");
        assertThat(items.size()).isEqualTo(1);
        assertThat(items.get(0).path("reasonType").asText()).isEqualTo("ADMIN_ADJUSTMENT");
        assertThat(items.get(0).path("reasonId").isNull()).isTrue();
    }

    @Test void taxi_fare_is_set_by_the_server_debits_once_and_ignores_forged_fares() throws Exception {
        User u=new User();
        u.standAt(0,0);
        // 서버 요금: (189 - 허용치 4) / 걷는 속도 6.3 → 30냥. 화면은 목적지만 보낸다 (13번 9-3)
        var ride=Map.of("destination","남산타워","x",189.0,"z",0.0);
        var poor=u.write("/taxi-rides","poor",ride,422);
        assertThat(poor.path("code").asText()).isEqualTo("INSUFFICIENT_COIN");
        assertThat(poor.path("details").path("fare").asLong()).isEqualTo(30);
        db.sql("UPDATE players SET coin_balance=100 WHERE id=?").param(u.player).update();
        var first=u.write("/taxi-rides","ride-1",ride,201);
        assertThat(first.path("fare").asLong()).isEqualTo(30);
        assertThat(first.path("coinBalance").asLong()).isEqualTo(70);
        assertThat(u.write("/taxi-rides","ride-1",ride,201)).as("재전송 = 같은 응답").isEqualTo(first);
        assertThat(u.write("/taxi-rides","ride-1",Map.of("destination","남산타워","fare",1,"x",189.0,"z",0.0),201))
                .as("예전 화면이 요금을 같이 보내도 지문은 목적지만 — 같은 응답").isEqualTo(first);
        u.write("/taxi-rides","ride-1",Map.of("destination","남산타워","x",190.0,"z",0.0),409);
        u.write("/taxi-rides","ride-1",Map.of("destination","광화문","x",189.0,"z",0.0),409);
        // 위조 요금: 1 · 100만 · 음수 모두 무시하고 서버 요금 30
        assertThat(u.write("/taxi-rides","cheap",Map.of("destination","남산타워","fare",1,"x",189.0,"z",0.0),201).path("fare").asLong()).isEqualTo(30);
        assertThat(u.write("/taxi-rides","huge",Map.of("destination","남산타워","fare",1_000_000,"x",189.0,"z",0.0),201).path("coinBalance").asLong()).isEqualTo(10);
        var negative=u.write("/taxi-rides","negative",Map.of("destination","남산타워","fare",-50,"x",189.0,"z",0.0),422);
        assertThat(negative.path("code").asText()).as("잔액 부족은 422 (음수 잔액 · 500 아님)").isEqualTo("INSUFFICIENT_COIN");
        assertThat(negative.path("details").path("coinBalance").asLong()).isEqualTo(10);
        assertThat(u.write("/taxi-rides","no-spot",Map.of("destination","남산타워","fare",30),400).path("code").asText()).isEqualTo("INVALID_DESTINATION");
        u.write("/taxi-rides","blank",Map.of("destination"," ","x",189.0,"z",0.0),400);
        u.write("/taxi-rides","extra",Map.of("destination","남산타워","x",189.0,"z",0.0,"coinBalance",9999),400);
        u.write("/taxi-rides",null,ride,400);
        assertThat(u.write("/taxi-rides","too-far",Map.of("destination","잠실","x",400.0,"z",0.0),422).path("details").path("coinBalance").asLong()).isEqualTo(10);
        assertThat(u.balance()).isEqualTo(10);
        var history=u.call("GET","/me/coin-transactions",null,null,200).path("items");
        assertThat(history.size()).as("성공한 탑승 3번 = 원장 3행").isEqualTo(3);
        for (var h : history) {
            assertThat(h.path("reasonType").asText()).isEqualTo("TAXI_FARE");
            assertThat(h.path("amount").asLong()).isEqualTo(-30);
        }
        assertThat(history.get(0).path("balanceAfter").asLong()).isEqualTo(10);
        new Browser().call("POST","/taxi-rides","anon",ride,401);
    }

    @Test void cafe_coffee_debits_the_server_price_once() throws Exception {
        User u=new User();
        db.sql("UPDATE players SET coin_balance=40 WHERE id=?").param(u.player).update();
        var coffee=Map.of("menu","americano");
        assertThat(u.write("/cafe-orders","poor",coffee,422).path("code").asText()).isEqualTo("INSUFFICIENT_COIN");
        db.sql("UPDATE players SET coin_balance=100 WHERE id=?").param(u.player).update();
        var first=u.write("/cafe-orders","cup-1",coffee,201);
        assertThat(first.path("price").asLong()).isEqualTo(45);
        assertThat(first.path("coinBalance").asLong()).isEqualTo(55);
        assertThat(u.write("/cafe-orders","cup-1",coffee,201)).isEqualTo(first);
        assertThat(u.write("/cafe-orders","latte",Map.of("menu","latte"),400).path("code").asText()).isEqualTo("UNKNOWN_MENU");
        u.write("/cafe-orders","extra",Map.of("menu","americano","price",1),400);
        u.write("/cafe-orders",null,coffee,400);
        u.write("/cafe-orders","cup-2",coffee,201);
        assertThat(u.write("/cafe-orders","cup-3",coffee,422).path("details").path("coinBalance").asLong()).isEqualTo(10);
        assertThat(u.balance()).isEqualTo(10);
        var history=u.call("GET","/me/coin-transactions",null,null,200).path("items");
        assertThat(history.size()).isEqualTo(2);
        assertThat(history.get(0).path("reasonType").asText()).isEqualTo("CAFE_PURCHASE");
        assertThat(history.get(0).path("amount").asLong()).isEqualTo(-45);
        new Browser().call("POST","/cafe-orders","anon",coffee,401);
    }

    @Test void collection_replay_duplicate_throttle_and_owner_isolation() throws Exception {
        User u=new User(); User other=new User(); UUID run=u.accept();
        var body=Map.of("questRunId",run);
        String path="/collectibles/10000000-0000-0000-0000-000000000001/collect";
        u.standAtFruit(1);
        var first=u.write(path,"c1",body,200);
        assertThat(u.write(path,"c1",body,200)).isEqualTo(first);
        u.write(path,"duplicate",body,409);
        u.write("/collectibles/10000000-0000-0000-0000-000000000002/collect","c1",body,409);
        other.write(path,"foreign",body,404);
        other.write("/quest-runs/"+run+"/claim","foreign",null,404);
        other.call("GET","/me/quest-runs/"+run,null,null,404);
        assertThat(other.balance()).isZero();
        assertThat(db.sql("SELECT quantity FROM inventory_stacks WHERE player_id=?").param(other.player).query(Integer.class).single()).isZero();
        db.sql("UPDATE player_collect_events SET collected_at=clock_timestamp()+interval '1 second' WHERE player_id=?").param(u.player).update();
        u.standAtFruit(2);
        u.write("/collectibles/10000000-0000-0000-0000-000000000002/collect","fast",body,429);
        u.write(path,"unknown-field",Map.of("questRunId",run,"quantity",99),400);
    }

    @Test void concurrent_claims_with_different_and_same_keys_pay_once() throws Exception {
        for(boolean sameKey:List.of(false,true)) {
            User u=new User(); UUID run=u.accept(); for(int i=1;i<=10;i++) u.collect(run,i);
            try(var pool=Executors.newFixedThreadPool(8)) {
                CountDownLatch gate=new CountDownLatch(1); var tasks=new ArrayList<Future<Integer>>();
                for(int i=0;i<8;i++) {
                    final String key=sameKey?"same-key":"claim-"+i;
                    tasks.add(pool.submit(() -> { gate.await(); try { return quests.claim(u.account,run,key).status(); }
                        catch(ApiProblem e) { return e.status(); } }));
                }
                gate.countDown(); var statuses=new ArrayList<Integer>();
                for(var task:tasks) statuses.add(task.get(15,TimeUnit.SECONDS));
                assertThat(statuses.stream().filter(s->s==201).count()).isEqualTo(sameKey?8:1);
                assertThat(statuses).allMatch(s->s==201 || s==409);
                assertThat(u.balance()).isEqualTo(100);
                assertThat(db.sql("SELECT count(*) FROM coin_transactions WHERE player_id=?").param(u.player).query(Long.class).single()).isEqualTo(1);
            }
        }
    }

    @Test void csrf_validation_authentication_and_five_users() throws Exception {
        Browser anonymous=new Browser();
        anonymous.call("GET","/me",null,null,401);
        anonymous.call("POST","/auth/signup",null,Map.of(),400);
        var ids=new HashSet<UUID>();
        for(int i=0;i<5;i++) {
            User u=new User(); ids.add(u.player); assertThat(u.balance()).isZero();
            u.write("/quests/"+QUEST+"/accept",null,null,400);
            u.write("/quests/"+QUEST+"/accept","bad key",null,400);
            u.write("/auth/login",null,Map.of("loginId",u.login,"password","wrong-password"),401);
            u.write("/auth/signup",null,Map.of("loginId",u.login,"password",PASSWORD,"nickname","새이름"),409);
            u.call("GET","/me/coin-transactions?cursor=bad",null,null,400);
            u.call("GET","/me/coin-transactions?size=0",null,null,400);
        }
        assertThat(ids).hasSize(5);
    }

    @Test void late_database_failure_rolls_back_fruit_and_operation() throws Exception {
        User u=new User(); UUID run=u.accept(); for(int i=1;i<=10;i++) u.collect(run,i);
        db.sql("UPDATE players SET coin_balance=? WHERE id=?").params(Long.MAX_VALUE-50,u.player).update();
        u.write("/quest-runs/"+run+"/claim","overflow",null,409);
        assertThat(db.sql("SELECT quantity FROM inventory_stacks WHERE player_id=?").param(u.player).query(Integer.class).single()).isEqualTo(10);
        assertThat(u.call("GET","/me/quest-runs/"+run,null,null,200).path("status").asText()).isEqualTo("READY_TO_CLAIM");
        assertThat(db.sql("SELECT count(*) FROM business_operations WHERE actor_player_id=? AND operation_type='QUEST_CLAIM'").param(u.player).query(Long.class).single()).isZero();
        db.sql("UPDATE players SET coin_balance=0 WHERE id=?").param(u.player).update();
        u.write("/quest-runs/"+run+"/claim","overflow",null,201);
        assertThat(u.balance()).isEqualTo(100);
    }

    List<HttpResponse<String>> concurrentHttp(User user,String path,Object body,String keyPrefix,boolean sameKey) throws Exception {
        try(var pool=Executors.newFixedThreadPool(8)) {
            var gate=new CountDownLatch(1);
            var futures=new ArrayList<Future<HttpResponse<String>>>();
            for(int i=0;i<8;i++) {
                String key=keyPrefix+(sameKey?"":i);
                futures.add(pool.submit(() -> { gate.await(); return user.send("POST",path,key,body); }));
            }
            gate.countDown();
            var responses=new ArrayList<HttpResponse<String>>();
            for(var future:futures) responses.add(future.get(15,TimeUnit.SECONDS));
            return responses;
        }
    }

    @Test void concurrent_http_accept_collect_and_claim_keep_one_operation() throws Exception {
        User u=new User();
        var accepts=concurrentHttp(u,"/quests/"+QUEST+"/accept",null,"http-accept-",false);
        assertThat(accepts.stream().filter(r->r.statusCode()==201).count()).isEqualTo(1);
        assertThat(accepts).allMatch(r->r.statusCode()==201 || r.statusCode()==409);
        UUID run=UUID.fromString(json.readTree(accepts.stream().filter(r->r.statusCode()==201).findFirst().orElseThrow().body()).path("questRunId").asText());
        assertThat(db.sql("SELECT count(*) FROM quest_runs WHERE player_id=?").param(u.player).query(Long.class).single()).isEqualTo(1);

        // 전용 스폰의 재생 간격을 길게 두어 테스트 도중 회차가 바뀌는 영향을 막는다.
        UUID spawn=UUID.randomUUID();
        db.sql("INSERT INTO collectible_spawns(id,spawn_code,item_definition_id,position,respawn_seconds,active) SELECT ?,?,item_definition_id,position,2147483647,true FROM collectible_spawns WHERE spawn_code='FRUIT_01'")
            .params(spawn,"TEST_"+spawn.toString().substring(0,20)).update();
        u.standAtFruit(1);
        var collects=concurrentHttp(u,"/collectibles/"+spawn+"/collect",Map.of("questRunId",run),"http-collect-",false);
        assertThat(collects.stream().filter(r->r.statusCode()==200).count()).isEqualTo(1);
        assertThat(collects).allMatch(r->r.statusCode()==200 || r.statusCode()==409);
        assertThat(db.sql("SELECT quantity FROM inventory_stacks WHERE player_id=?").param(u.player).query(Integer.class).single()).isEqualTo(1);
        for(int i=2;i<=10;i++) u.collect(run,i);

        List<HttpResponse<String>> claims;
        try(var readers=Executors.newFixedThreadPool(1)) {
            var walletReads=readers.submit(() -> {
                var snapshots=new ArrayList<JsonNode>();
                for(int i=0;i<25;i++) snapshots.add(u.call("GET","/me/wallet",null,null,200));
                return snapshots;
            });
            claims=concurrentHttp(u,"/quest-runs/"+run+"/claim",null,"http-claim-",false);
            for(var wallet:walletReads.get(20,TimeUnit.SECONDS)) {
                long ledgerSum=0;
                for(var transaction:wallet.path("recentTransactions")) ledgerSum+=transaction.path("amount").asLong();
                assertThat(wallet.path("coinBalance").asLong()).isEqualTo(ledgerSum);
            }
        }
        assertThat(claims.stream().filter(r->r.statusCode()==201).count()).isEqualTo(1);
        assertThat(claims).allMatch(r->r.statusCode()==201 || r.statusCode()==409);
        int winner=0;
        while(claims.get(winner).statusCode()!=201) winner++;
        var result=json.readTree(claims.get(winner).body());
        for(var replay:concurrentHttp(u,"/quest-runs/"+run+"/claim",null,"http-claim-"+winner,true)) {
            assertThat(replay.statusCode()).isEqualTo(201);
            assertThat(json.readTree(replay.body())).isEqualTo(result);
        }
        assertThat(u.balance()).isEqualTo(100);
        assertThat(db.sql("SELECT quantity FROM inventory_stacks WHERE player_id=?").param(u.player).query(Integer.class).single()).isZero();
        assertThat(db.sql("SELECT count(*) FROM coin_transactions WHERE player_id=?").param(u.player).query(Long.class).single()).isEqualTo(1);
        assertThat(db.sql("SELECT count(*) FROM item_transactions WHERE player_id=?").param(u.player).query(Long.class).single()).isEqualTo(11);
        assertThat(db.sql("SELECT count(*) FROM business_operations WHERE actor_player_id=?").param(u.player).query(Long.class).single()).isEqualTo(12);
    }

    @Test void browser_cookie_cors_catalog_and_legacy_policy_match_runtime() throws Exception {
        Browser anonymous=new Browser();
        var response=anonymous.send("GET","/auth/csrf",null,null);
        assertThat(response.statusCode()).isEqualTo(200);
        String cookie=response.headers().firstValue("Set-Cookie").orElseThrow();
        assertThat(cookie).containsIgnoringCase("HttpOnly").containsIgnoringCase("SameSite=Lax");
        var preflight=HttpRequest.newBuilder(URI.create("http://localhost:"+port+"/api/v1/quests/"+QUEST+"/accept"))
            .header("Origin","http://localhost:5173")
            .header("Access-Control-Request-Method","POST")
            .header("Access-Control-Request-Headers","content-type,x-csrf-token,idempotency-key")
            .method("OPTIONS",HttpRequest.BodyPublishers.noBody()).build();
        var cors=anonymous.http.send(preflight,HttpResponse.BodyHandlers.ofString());
        assertThat(cors.statusCode()).isEqualTo(200);
        assertThat(cors.headers().firstValue("Access-Control-Allow-Origin")).contains("http://localhost:5173");
        assertThat(cors.headers().firstValue("Access-Control-Allow-Credentials")).contains("true");
        User u=new User();
        var catalog=u.call("GET","/quests",null,null,200);
        assertThat(catalog.get(0).path("code").asText()).isEqualTo(QUEST);
        assertThat(catalog.get(0).path("rewardCoins").asInt()).isEqualTo(100);
        assertThat(catalog.get(0).path("objectiveConfig").path("targetCount").asInt()).isEqualTo(10);
        assertThat(u.call("GET","/collectibles",null,null,200).size()).isGreaterThanOrEqualTo(10);
        var legacy=anonymous.http.send(HttpRequest.newBuilder(URI.create("http://localhost:"+port+"/api/games")).GET().build(),HttpResponse.BodyHandlers.ofString());
        assertThat(legacy.statusCode()).isEqualTo(401); // 옛 손님 API 는 지웠다 — 기본 차단
    }

    @Test void fruit_collect_needs_the_server_island_position_next_to_the_fruit() throws Exception {
        User u=new User(); UUID run=u.accept();
        var body=Map.of("questRunId",run);
        String path="/collectibles/"+spawn(1)+"/collect";
        // 섬에 접속하지 않았으면 (서버가 아는 위치 없음) 어디서도 못 줍는다
        assertThat(u.write(path,"offline",body,409).path("code").asText()).isEqualTo("NOT_ON_ISLAND");
        // 섬 반대편에서 요청만 보내도 안 된다
        u.standAt(spawnX(spawn(1))+60,spawnZ(spawn(1)));
        assertThat(u.write(path,"far",body,422).path("code").asText()).isEqualTo("SPAWN_TOO_FAR");
        u.standAt(spawnX(spawn(1))+6,spawnZ(spawn(1)));
        u.write(path,"just-too-far",body,422);
        assertThat(db.sql("SELECT count(*) FROM player_collect_events WHERE player_id=?").param(u.player).query(Long.class).single()).isZero();
        // 줍는 거리(1.2) + 허용치 안이면 줍는다
        u.standAt(spawnX(spawn(1))+3,spawnZ(spawn(1)));
        assertThat(u.write(path,"near",body,200).path("questRun").path("currentCount").asInt()).isEqualTo(1);
    }

    @Test void fruit_collect_uses_the_real_island_websocket_position() throws Exception {
        User u=new User(); UUID run=u.accept();
        var body=Map.of("questRunId",run);
        String path="/collectibles/"+spawn(1)+"/collect";
        double fx=spawnX(spawn(1)), fz=spawnZ(spawn(1));
        var headers=new org.springframework.web.socket.WebSocketHttpHeaders();
        headers.add("Cookie","SEOULISLAND_SESSION="+u.sessionId());
        var inbox=new LinkedBlockingQueue<String>();
        var ws=new org.springframework.web.socket.client.standard.StandardWebSocketClient().execute(new org.springframework.web.socket.handler.TextWebSocketHandler() {
            @Override protected void handleTextMessage(org.springframework.web.socket.WebSocketSession s,org.springframework.web.socket.TextMessage m) { inbox.add(m.getPayload()); }
        },headers,URI.create("ws://localhost:"+port+"/ws/island")).get(5,TimeUnit.SECONDS);
        try {
            ws.sendMessage(new org.springframework.web.socket.TextMessage(json.writeValueAsString(Map.of("t","hello","name","과일","look",Map.of("type","cat"),"x",fx+80,"z",fz,"pl","world"))));
            String m; do { m=inbox.poll(5,TimeUnit.SECONDS); assertThat(m).as("welcome").isNotNull(); } while(!m.contains("\"welcome\""));
            assertThat(u.write(path,"ws-far",body,422).path("code").asText()).isEqualTo("SPAWN_TOO_FAR");
            // 가게 안 좌표는 섬 지도 좌표가 아니다
            moveAndWait(ws,u,fx,fz,"shop:home",false);
            assertThat(u.write(path,"ws-inside",body,409).path("code").asText()).isEqualTo("NOT_ON_ISLAND");
            moveAndWait(ws,u,fx,fz+0.5,"world",true);
            u.write(path,"ws-near",body,200);
        } finally { ws.sendMessage(new org.springframework.web.socket.TextMessage("{\"t\":\"bye\"}")); ws.close(); }
    }

    void moveAndWait(org.springframework.web.socket.WebSocketSession ws,User u,double x,double z,String place,boolean outdoors) throws Exception {
        ws.sendMessage(new org.springframework.web.socket.TextMessage(json.writeValueAsString(Map.of("t","move","x",x,"y",0,"z",z,"yaw",0,"a","idle","pl",place))));
        long until=System.currentTimeMillis()+5000;
        while(System.currentTimeMillis()<until) {
            double[] at=island.outdoorPositionOf(u.player);
            if(outdoors ? at!=null && Math.abs(at[0]-x)<0.01 && Math.abs(at[1]-z)<0.01 : at==null) return;
            Thread.sleep(20);
        }
        throw new AssertionError("섬 위치가 반영되지 않았다");
    }

    @Test void taxi_fare_is_computed_from_the_server_island_position() throws Exception {
        User u=new User();
        db.sql("UPDATE players SET coin_balance=500 WHERE id=?").param(u.player).update();
        // 630 칸 떨어진 곳: (630 - 4) / 6.3 → 100냥
        var far=new HashMap<String,Object>(Map.of("destination","롯데월드타워","x",630.0,"z",0.0));
        assertThat(u.write("/taxi-rides","offline",far,409).path("code").asText()).isEqualTo("NOT_ON_ISLAND");
        u.standAt(0,0);
        far.put("fare",5); // 예전 화면이 적게 보낸 요금: 받기만 하고 서버 요금을 뗀다
        var paid=u.write("/taxi-rides","paid",far,201);
        assertThat(paid.path("fare").asLong()).isEqualTo(100);
        assertThat(paid.path("coinBalance").asLong()).isEqualTo(400);
        assertThat(u.write("/taxi-rides","no-destination",Map.of("destination","롯데월드타워"),400).path("code").asText()).isEqualTo("INVALID_DESTINATION");
        // 가까운 곳은 최소 요금
        assertThat(u.write("/taxi-rides","short",Map.of("destination","광화문","x",10.0,"z",0.0),201).path("coinBalance").asLong()).isEqualTo(395);
        assertThat(TaxiService.fare(0)).isEqualTo(5);
        assertThat(TaxiService.fare(630)).isEqualTo(100);
        assertThat(TaxiService.fare(1e9)).as("상한").isEqualTo(TaxiService.MAX_FARE);
    }

    @Test void fruit_quest_has_a_daily_limit_and_cooldown() throws Exception {
        var policy=json.readTree(db.sql("SELECT objective_config::text FROM quest_definitions WHERE code=?").param(QUEST).query(String.class).single());
        assertThat(policy.path("dailyLimit").asInt()).isEqualTo(5);
        assertThat(policy.path("cooldownSeconds").asInt()).isEqualTo(120);
        // 오늘 이미 5번 완료 (2분 간격은 지남): 더 받을 수 없다
        User u=new User();
        var now=java.time.Instant.now();
        var start=QuestService.periodStart(now).plusSeconds(1);
        var done=java.sql.Timestamp.from(now.minusSeconds(180).isBefore(start)?start:now.minusSeconds(180));
        for(int i=1;i<=5;i++)
            db.sql("INSERT INTO quest_runs(id,player_id,quest_definition_id,attempt_no,status,target_count,reward_coins_snapshot,content_version_id,accepted_at,claimed_at) SELECT ?,?,id,?,'CLAIMED',10,reward_coins,content_version_id,?,? FROM quest_definitions WHERE code=?")
                .params(UUID.randomUUID(),u.player,i,done,done,QUEST).update();
        assertThat(u.write("/quests/"+QUEST+"/accept","sixth",null,409).path("code").asText()).isEqualTo("QUEST_DAILY_LIMIT");
        // 네 번째까지는 받을 수 있다
        db.sql("DELETE FROM quest_runs WHERE player_id=? AND attempt_no=5").param(u.player).update();
        u.write("/quests/"+QUEST+"/accept","fifth",null,201);
    }
    @Test void abandonPreservesBagAndCannotProgressOrClaimOldRun() throws Exception {
        User me=new User(), other=new User();
        UUID run=me.accept(); me.collect(run,1);
        long coins=me.balance();
        int bag=db.sql("SELECT quantity FROM inventory_stacks WHERE player_id=? AND item_definition_id=(SELECT id FROM item_definitions WHERE code='FRUIT')").param(me.player).query(Integer.class).single();
        other.write("/quest-runs/"+run+"/abandon","foreign-abandon",null,404);
        String key="abandon:"+run;
        var first=me.write("/quest-runs/"+run+"/abandon",key,null,200);
        assertThat(first.path("status").asText()).isEqualTo("ABANDONED");
        assertThat(me.write("/quest-runs/"+run+"/abandon",key,null,200)).isEqualTo(first);
        me.write("/quest-runs/"+run+"/abandon","retry:"+run,null,200);
        me.write("/quest-runs/"+run+"/claim","claim-abandoned",null,422);
        me.write("/collectibles/"+spawn(2)+"/collect","collect-abandoned",Map.of("questRunId",run),409);
        assertThat(me.balance()).isEqualTo(coins);
        assertThat(db.sql("SELECT quantity FROM inventory_stacks WHERE player_id=? AND item_definition_id=(SELECT id FROM item_definitions WHERE code='FRUIT')").param(me.player).query(Integer.class).single()).isEqualTo(bag);
        UUID fresh=me.accept(); assertThat(fresh).isNotEqualTo(run);
        assertThat(me.call("GET","/me/quest-runs/"+fresh,null,null,200).path("currentCount").asInt()).isEqualTo(bag);
        me.login();
        assertThat(me.call("GET","/me/quest-runs/"+run,null,null,200).path("status").asText()).isEqualTo("ABANDONED");
    }

    @Test void abandonedDailyAndOnceQuestsCanBeAcceptedAgainWithoutBonusOrReward() throws Exception {
        User me=new User();
        var daily=quests.quests().stream().filter(q -> "DAILY".equals(q.get("repeatType")) && Boolean.TRUE.equals(q.get("dailyAvailable"))).findFirst().orElseThrow();
        String once=db.sql("SELECT code FROM quest_definitions WHERE repeat_type='ONCE' AND prerequisite_quest_id IS NULL AND status='ACTIVE' LIMIT 1").query(String.class).single();
        for (String code:List.of((String)daily.get("code"),once)) {
            String run=me.write("/quests/"+code+"/accept",UUID.randomUUID().toString(),null,201).path("questRunId").asText();
            me.write("/quest-runs/"+run+"/abandon",UUID.randomUUID().toString(),null,200);
            var fresh=me.write("/quests/"+code+"/accept",UUID.randomUUID().toString(),null,201);
            assertThat(fresh.path("currentCount").asInt()).isZero();
            assertThat(fresh.path("questRunId").asText()).isNotEqualTo(run);
        }
        assertThat(me.call("GET","/me/daily-quest-bonus",null,null,200).path("completed").asInt()).isZero();
        assertThat(db.sql("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='QUEST_REWARD'").param(me.player).query(Long.class).single()).isZero();
    }

    @Test void abandonRejectsClaimedExpiredAndUnknownRunsAndIgnoresClientFields() throws Exception {
        User me=new User(); UUID run=me.accept();
        me.write("/quest-runs/"+run+"/abandon","body-abandon",Map.of("rewardCoins",10000),400);
        for (String state:List.of("CLAIMED","EXPIRED")) {
            db.sql("UPDATE quest_runs SET status=? WHERE id=?").params(state,run).update();
            me.write("/quest-runs/"+run+"/abandon",UUID.randomUUID().toString(),null,409);
        }
        me.write("/quest-runs/"+UUID.randomUUID()+"/abandon","missing-abandon",null,404);
    }

    @Test void reacceptWithEnoughCollectedItemsIsReadyWithoutDuplicatingInventory() throws Exception {
        User me=new User(); UUID old=me.accept();
        int target=db.sql("SELECT target_count FROM quest_runs WHERE id=?").param(old).query(Integer.class).single();
        db.sql("UPDATE inventory_stacks SET quantity=?,reserved_quantity=2 WHERE player_id=? AND item_definition_id=(SELECT id FROM item_definitions WHERE code='FRUIT')").params(target+2,me.player).update();
        me.write("/quest-runs/"+old+"/abandon","abandon-stock:"+old,null,200);
        UUID fresh=me.accept();
        var detail=me.call("GET","/me/quest-runs/"+fresh,null,null,200);
        assertThat(detail.path("status").asText()).isEqualTo("READY_TO_CLAIM");
        assertThat(detail.path("currentCount").asInt()).isEqualTo(target);
        assertThat(db.sql("SELECT quantity FROM inventory_stacks WHERE player_id=? AND item_definition_id=(SELECT id FROM item_definitions WHERE code='FRUIT')").param(me.player).query(Integer.class).single()).isEqualTo(target+2);
        me.write("/quest-runs/"+fresh+"/claim","claim-stock:"+fresh,null,201);
        assertThat(db.sql("SELECT quantity FROM inventory_stacks WHERE player_id=? AND item_definition_id=(SELECT id FROM item_definitions WHERE code='FRUIT')").param(me.player).query(Integer.class).single()).isEqualTo(2);
    }

}
