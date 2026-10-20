package com.ssafy.seoulisland;

import static org.assertj.core.api.Assertions.assertThat;
import java.net.*;
import java.net.http.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Bean;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import com.ssafy.seoulisland.mvp.QuestService;

/** 12/12 퀘스트 체인: 선행 잠금, 방문 지점, 밤 조건, 중복 보상 차단, 재로그인 복구를 실제 HTTP·PostgreSQL로 확인한다. */
@Tag("postgres")
@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles({"test","local"})
@org.springframework.test.context.ContextConfiguration(initializers=com.ssafy.seoulisland.support.PostgresInitializer.class)
class QuestChainPostgresTest {
    /** 테스트가 섬 시계를 낮·밤으로 옮길 수 있는 시계. */
    static class MovableClock extends Clock {
        volatile Instant now=Instant.now();
        @Override public ZoneId getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(ZoneId zone) { return this; }
        @Override public Instant instant() { return now; }
        /** 섬 시계가 hour 시가 되는 가장 가까운 실제 시각으로 옮긴다. */
        void islandHour(double hour) {
            Instant t=Instant.now();
            double diff=((hour-QuestService.islandHour(t))%24+24)%24; // 게임 시간
            now=t.plusMillis((long)(diff*60*0.7*1000)); // 게임 1분 = 실제 0.7초
        }
    }
    @TestConfiguration static class Clocks { @Bean MovableClock questClock() { return new MovableClock(); } }

    @LocalServerPort int port;
    @Autowired JsonMapper json;
    @Autowired JdbcClient db;
    @Autowired MovableClock clock;
    static final String PASSWORD="TestPassword123!";

    class User {
        final CookieManager cookies=new CookieManager(null,CookiePolicy.ACCEPT_ALL);
        final HttpClient http=HttpClient.newBuilder().cookieHandler(cookies).build();
        final String login="q"+UUID.randomUUID().toString().replace("-","").substring(0,18);
        String token; UUID player;
        User() throws Exception {
            csrf();
            call("POST","/auth/signup",null,Map.of("loginId",login,"password",PASSWORD,"nickname",login.substring(0,8)),201);
            login();
        }
        void csrf() throws Exception { token=call("GET","/auth/csrf",null,null,200).path("token").asText(); }
        void login() throws Exception {
            csrf();
            player=UUID.fromString(call("POST","/auth/login",null,Map.of("loginId",login,"password",PASSWORD),200).path("player").path("id").asText());
            csrf();
        }
        JsonNode call(String method,String path,String key,Object body,int expected) throws Exception {
            var builder=HttpRequest.newBuilder(URI.create("http://localhost:"+port+"/api/v1"+path)).timeout(Duration.ofSeconds(10));
            if(token!=null) builder.header("X-CSRF-TOKEN",token);
            if(key!=null) builder.header("Idempotency-Key",key);
            if(body!=null) builder.header("Content-Type","application/json");
            var publisher=body==null?HttpRequest.BodyPublishers.noBody():HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body));
            var response=http.send(builder.method(method,publisher).build(),HttpResponse.BodyHandlers.ofString());
            assertThat(response.statusCode()).as("%s %s: %s",method,path,response.body()).isEqualTo(expected);
            return response.body().isBlank()?json.createObjectNode():json.readTree(response.body());
        }
        JsonNode accept(String quest,int expected) throws Exception { return call("POST","/quests/"+quest+"/accept",UUID.randomUUID().toString(),null,expected); }
        JsonNode arrive(String run,String code,double x,double z,int expected) throws Exception {
            return call("POST","/quest-runs/"+run+"/checkpoints/"+code,UUID.randomUUID().toString(),Map.of("x",x,"z",z),expected);
        }
        JsonNode claim(String run,String key,int expected) throws Exception { return call("POST","/quest-runs/"+run+"/claim",key,null,expected); }
        long balance() throws Exception { return call("GET","/me/wallet",null,null,200).path("coinBalance").asLong(); }
        /** 서버가 내려 준 지점 좌표로 모두 방문한다. */
        void visitAll(JsonNode quest,String run) throws Exception {
            for (JsonNode c : quest.path("checkpoints")) arrive(run,c.path("code").asText(),c.path("position").path("x").asDouble(),c.path("position").path("z").asDouble(),200);
        }
    }

    Map<String,JsonNode> catalog(User u) throws Exception {
        var map=new LinkedHashMap<String,JsonNode>();
        for (JsonNode q : u.call("GET","/quests",null,null,200)) map.put(q.path("code").asText(),q);
        return map;
    }

    @Test void catalog_has_complete_chain_data_with_npcs_and_reachable_targets() throws Exception {
        var quests=catalog(new User());
        assertThat(quests.keySet()).contains("FRUIT_DELIVERY_001","SEOUL_FIRST_1","SEOUL_FIRST_2","SEOUL_FIRST_3","SEOUL_FIRST_4","HANGANG_1","HANGANG_2");
        for (JsonNode q : quests.values()) {
            assertThat(q.path("npc").path("name").asText()).as(q.path("code").asText()).isNotBlank();
            assertThat(q.path("npc").path("position").has("x")).isTrue();
            assertThat(q.path("description").asText()).isNotBlank();
            if (q.path("prerequisiteCode").isTextual()) assertThat(quests).containsKey(q.path("prerequisiteCode").asText());
            if (!"VISIT".equals(q.path("objectiveConfig").path("type").asText())) continue;
            assertThat(q.path("checkpoints").size()).as(q.path("code").asText()).isPositive();
            assertThat(q.path("objectiveConfig").path("targetCount").asInt()).isEqualTo(q.path("checkpoints").size());
            assertThat(q.path("dialog").path("offer").size()).isPositive();
            assertThat(q.path("dialog").path("complete").size()).isPositive();
            for (JsonNode c : q.path("checkpoints")) assertThat(c.path("position").has("z")).isTrue();
        }
        assertThat(quests.get("SEOUL_FIRST_2").path("prerequisiteCode").asText()).isEqualTo("SEOUL_FIRST_1");
        assertThat(quests.get("HANGANG_1").path("prerequisiteCode").asText()).isEqualTo("SEOUL_FIRST_1");
        assertThat(quests.get("FRUIT_DELIVERY_001").path("prerequisiteCode").isNull()).isTrue();
    }

    @Test void chain_start_to_finish_with_locks_duplicate_blocks_and_relogin_restore() throws Exception {
        User u=new User();
        var quests=catalog(u);
        // 잠금: 선행 퀘스트 전에는 받을 수 없다.
        var locked=u.accept("SEOUL_FIRST_2",409);
        assertThat(locked.path("code").asText()).isEqualTo("QUEST_LOCKED");
        assertThat(locked.path("details").path("prerequisiteCode").asText()).isEqualTo("SEOUL_FIRST_1");
        u.accept("HANGANG_1",409);

        var run=u.accept("SEOUL_FIRST_1",201);
        String id=run.path("questRunId").asText();
        assertThat(run.path("targetCount").asInt()).isEqualTo(2);
        assertThat(run.path("reachedCheckpoints").size()).isZero();
        u.accept("SEOUL_FIRST_1",409);
        // 멀리서 보낸 도착, 다른 퀘스트의 지점, 엉뚱한 실행 형식은 진행도를 올리지 않는다.
        assertThat(u.arrive(id,"GYEONGBOK",60,60,422).path("code").asText()).isEqualTo("CHECKPOINT_TOO_FAR");
        assertThat(u.arrive(id,"SUNGNYEMUN",-0.6,7.9,404).path("code").asText()).isEqualTo("CHECKPOINT_NOT_FOUND");
        u.call("POST","/quest-runs/"+id+"/checkpoints/GYEONGBOK","bad-body",Map.of("x",2.9,"z",-5.5,"count",9),400);
        u.call("POST","/collectibles/10000000-0000-0000-0000-000000000001/collect","fruit-on-visit",Map.of("questRunId",id),422);
        assertThat(u.claim(id,"early",422).path("code").asText()).isEqualTo("QUEST_NOT_READY");

        var gyeongbok=quests.get("SEOUL_FIRST_1").path("checkpoints").get(0).path("position");
        var first=u.call("POST","/quest-runs/"+id+"/checkpoints/GYEONGBOK","arrive-1",Map.of("x",gyeongbok.path("x").asDouble()+1,"z",gyeongbok.path("z").asDouble()),200);
        assertThat(first.path("questRun").path("status").asText()).isEqualTo("IN_PROGRESS");
        // 같은 키 재전송은 같은 응답, 새 키로 다시 도착하면 중복으로 거절
        assertThat(u.call("POST","/quest-runs/"+id+"/checkpoints/GYEONGBOK","arrive-1",Map.of("x",gyeongbok.path("x").asDouble()+1,"z",gyeongbok.path("z").asDouble()),200)).isEqualTo(first);
        assertThat(u.arrive(id,"GYEONGBOK",gyeongbok.path("x").asDouble(),gyeongbok.path("z").asDouble(),409).path("code").asText()).isEqualTo("CHECKPOINT_ALREADY_REACHED");

        // 재접속 복구: 로그아웃·로그인 뒤 같은 실행과 도착 지점이 그대로
        u.call("POST","/auth/logout",null,null,204);
        u.login();
        var restored=u.call("GET","/me/quest-runs/"+id,null,null,200);
        assertThat(restored.path("currentCount").asInt()).isEqualTo(1);
        assertThat(restored.path("reachedCheckpoints").get(0).asText()).isEqualTo("GYEONGBOK");

        var done=u.arrive(id,"GWANGHWAMUN",2.2,-3.0,200);
        assertThat(done.path("questRun").path("status").asText()).isEqualTo("READY_TO_CLAIM");
        u.arrive(id,"GWANGHWAMUN",2.2,-3.0,409);

        // 동시에 다른 키로 보상을 요청해도 한 번만 지급된다.
        var pool=Executors.newFixedThreadPool(4);
        var codes=new ArrayList<Future<Integer>>();
        for (int i=0;i<4;i++) {
            String key="claim-race-"+i;
            codes.add(pool.submit(() -> {
                var b=HttpRequest.newBuilder(URI.create("http://localhost:"+port+"/api/v1/quest-runs/"+id+"/claim"))
                    .header("X-CSRF-TOKEN",u.token).header("Idempotency-Key",key).POST(HttpRequest.BodyPublishers.noBody()).build();
                return u.http.send(b,HttpResponse.BodyHandlers.ofString()).statusCode();
            }));
        }
        var statuses=new ArrayList<Integer>();
        for (var f : codes) statuses.add(f.get(20,TimeUnit.SECONDS));
        pool.shutdown();
        assertThat(statuses).containsOnly(201,409);
        assertThat(statuses.stream().filter(s -> s==201).count()).isEqualTo(1);
        assertThat(u.balance()).isEqualTo(30);
        assertThat(u.claim(id,"after",409).path("code").asText()).isEqualTo("QUEST_ALREADY_CLAIMED");
        assertThat(u.accept("SEOUL_FIRST_1",409).path("code").asText()).isEqualTo("QUEST_ALREADY_COMPLETED");
        assertThat(db.sql("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='QUEST_REWARD'").param(u.player).query(Long.class).single()).isEqualTo(1);
        assertThat(u.call("GET","/me/quest-runs/"+id,null,null,200).path("claimedAt").asText()).isNotBlank();

        // 다음 단계와 다른 체인이 열린다.
        var second=u.accept("SEOUL_FIRST_2",201).path("questRunId").asText();
        u.visitAll(quests.get("SEOUL_FIRST_2"),second);
        u.claim(second,"claim-2",201);
        String hangang=u.accept("HANGANG_1",201).path("questRunId").asText();
        u.visitAll(quests.get("HANGANG_1"),hangang);
        u.claim(hangang,"claim-h1",201);
        assertThat(u.balance()).isEqualTo(30+60+80);
        assertThat(u.call("GET","/me/quest-runs?status=CLAIMED",null,null,200).size()).isEqualTo(3);
    }

    @Test void night_checkpoint_follows_server_island_clock() throws Exception {
        User u=new User();
        var quests=catalog(u);
        for (String code : List.of("SEOUL_FIRST_1","SEOUL_FIRST_2","SEOUL_FIRST_3")) {
            String run=u.accept(code,201).path("questRunId").asText();
            u.visitAll(quests.get(code),run);
            u.claim(run,"claim-"+code,201);
        }
        String run=u.accept("SEOUL_FIRST_4",201).path("questRunId").asText();
        try {
            clock.islandHour(12);
            var day=u.arrive(run,"BUGAK_NIGHT",9.0,-12.7,422);
            assertThat(day.path("code").asText()).isEqualTo("CHECKPOINT_NOT_NIGHT");
            assertThat(u.call("GET","/me/quest-runs/"+run,null,null,200).path("currentCount").asInt()).isZero();
            clock.islandHour(22);
            assertThat(u.arrive(run,"BUGAK_NIGHT",9.0,-12.7,200).path("questRun").path("status").asText()).isEqualTo("READY_TO_CLAIM");
        } finally { clock.now=Instant.now(); }
        assertThat(u.claim(run,"night",201).path("grantedCoins").asLong()).isEqualTo(100);
        assertThat(u.balance()).isEqualTo(30+60+80+100);
    }

    @Test void island_clock_matches_frontend_formula() {
        // frontend net.islandMinutes: (7*60 + sec*(10/7)) % 1440, sec = epoch 초
        assertThat(QuestService.islandHour(Instant.ofEpochSecond(0))).isEqualTo(7.0);
        assertThat(QuestService.islandHour(Instant.ofEpochSecond(42*13))).isCloseTo(20.0,org.assertj.core.data.Offset.offset(1e-9));
        assertThat(QuestService.islandNight(Instant.ofEpochSecond(42*13))).isTrue();
        assertThat(QuestService.islandNight(Instant.ofEpochSecond(42*5))).isFalse();
    }
}
