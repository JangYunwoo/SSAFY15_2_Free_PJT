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
import com.ssafy.seoulisland.mvp.ApiProblem;

/** 실제 HTTP 쿠키와 PostgreSQL을 사용한다. Mock 세션으로 JDBC 세션을 대체하지 않는다. */
@Tag("postgres")
@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles({"test","local"})
@org.springframework.test.context.ContextConfiguration(initializers=com.ssafy.seoulisland.support.PostgresInitializer.class)
class MvpPostgresTest {
    @LocalServerPort int port;
    @Autowired JsonMapper json;
    @Autowired JdbcClient db;
    @Autowired QuestService quests;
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
        void collect(UUID run,int i) throws Exception {
            Thread.sleep(320);
            write("/collectibles/10000000-0000-0000-0000-"+String.format("%012d",i)+"/collect","collect-"+run+"-"+i,Map.of("questRunId",run),200);
        }
        long balance() throws Exception { return call("GET","/me/wallet",null,null,200).path("coinBalance").asLong(); }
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

    @Test void taxi_fare_debits_once_and_refuses_bad_fares() throws Exception {
        User u=new User();
        var ride=Map.of("destination","남산타워","fare",30);
        assertThat(u.write("/taxi-rides","poor",ride,422).path("code").asText()).isEqualTo("INSUFFICIENT_COIN");
        db.sql("UPDATE players SET coin_balance=100 WHERE id=?").param(u.player).update();
        var first=u.write("/taxi-rides","ride-1",ride,201);
        assertThat(first.path("coinBalance").asLong()).isEqualTo(70);
        assertThat(u.write("/taxi-rides","ride-1",ride,201)).isEqualTo(first);
        u.write("/taxi-rides","ride-1",Map.of("destination","남산타워","fare",31),409);
        assertThat(u.write("/taxi-rides","cheap",Map.of("destination","남산타워","fare",1),400).path("code").asText()).isEqualTo("INVALID_FARE");
        u.write("/taxi-rides","huge",Map.of("destination","남산타워","fare",1_000_000),400);
        u.write("/taxi-rides","negative",Map.of("destination","남산타워","fare",-50),400);
        u.write("/taxi-rides","blank",Map.of("destination"," ","fare",30),400);
        u.write("/taxi-rides","extra",Map.of("destination","남산타워","fare",30,"coinBalance",9999),400);
        u.write("/taxi-rides",null,ride,400);
        assertThat(u.write("/taxi-rides","too-far",Map.of("destination","잠실","fare",71),422).path("details").path("coinBalance").asLong()).isEqualTo(70);
        assertThat(u.balance()).isEqualTo(70);
        var history=u.call("GET","/me/coin-transactions",null,null,200).path("items");
        assertThat(history.size()).isEqualTo(1);
        assertThat(history.get(0).path("reasonType").asText()).isEqualTo("TAXI_FARE");
        assertThat(history.get(0).path("amount").asLong()).isEqualTo(-30);
        assertThat(history.get(0).path("balanceAfter").asLong()).isEqualTo(70);
        new Browser().call("POST","/taxi-rides","anon",ride,401);
    }

    @Test void collection_replay_duplicate_throttle_and_owner_isolation() throws Exception {
        User u=new User(); User other=new User(); UUID run=u.accept();
        var body=Map.of("questRunId",run);
        String path="/collectibles/10000000-0000-0000-0000-000000000001/collect";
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
        assertThat(legacy.statusCode()).isEqualTo(200);
    }
}
