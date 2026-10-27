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
import com.ssafy.seoulisland.support.FakeIslandPositions;

/** 12/12 퀘스트 체인: 선행 잠금, 방문 지점, 밤 조건, 중복 보상 차단, 재로그인 복구를 실제 HTTP·PostgreSQL로 확인한다. */
@Tag("postgres")
@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles({"test","local"})
@org.springframework.test.context.ContextConfiguration(initializers=com.ssafy.seoulisland.support.PostgresInitializer.class)
@org.springframework.context.annotation.Import(FakeIslandPositions.Config.class)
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
    @Autowired FakeIslandPositions positions;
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
        /** 섬 위치를 정한다 (실제로는 섬 WebSocket 이 알려 주는 값) */
        void standAt(double x,double z) { positions.put(player,x,z); }
        /** (x,z) 에 서서 도착을 보낸다 (본문 좌표도 같은 값) */
        JsonNode arrive(String run,String code,double x,double z,int expected) throws Exception {
            standAt(x,z);
            return call("POST","/quest-runs/"+run+"/checkpoints/"+code,UUID.randomUUID().toString(),Map.of("x",x,"z",z),expected);
        }
        JsonNode claim(String run,String key,int expected) throws Exception { return call("POST","/quest-runs/"+run+"/claim",key,null,expected); }
        long balance() throws Exception { return call("GET","/me/wallet",null,null,200).path("coinBalance").asLong(); }
        /** 서버가 내려 준 지점 좌표로 모두 방문한다. */
        void visitAll(JsonNode quest,String run) throws Exception {
            for (JsonNode c : quest.path("checkpoints")) arrive(run,c.path("code").asText(),c.path("position").path("x").asDouble(),c.path("position").path("z").asDouble(),200);
        }
    }

    @Test void daily_bonus_requires_all_today_quests_and_pays_once_per_period() throws Exception {
        clock.now=Instant.parse("2026-10-20T21:00:00Z");
        var u=new User(); var other=new User();
        var state=u.call("GET","/me/daily-quest-bonus",null,null,200);
        assertThat(state.path("total").asInt()).isEqualTo(3);
        assertThat(state.path("eligible").asBoolean()).isFalse();
        u.call("POST","/me/daily-quest-bonus/claim",UUID.randomUUID().toString(),null,422);
        long rewards=0;
        for (JsonNode q : catalog(u).values()) {
            if (!"DAILY".equals(q.path("repeatType").asText()) || !q.path("dailyAvailable").asBoolean()) continue;
            // 같은 실제 날짜 안에서 섬 시각의 야간 조건도 만족한다.
            while (!QuestService.islandNight(clock.now)) clock.now=clock.now.plusSeconds(1);
            String id=u.accept(q.path("code").asText(),201).path("questRunId").asText();
            u.visitAll(q,id);
            u.claim(id,UUID.randomUUID().toString(),201);
            rewards+=q.path("rewardCoins").asLong();
        }
        state=u.call("GET","/me/daily-quest-bonus",null,null,200);
        assertThat(state.path("completed").asInt()).isEqualTo(3);
        assertThat(state.path("eligible").asBoolean()).isTrue();
        other.call("POST","/me/daily-quest-bonus/claim",UUID.randomUUID().toString(),null,422);
        String key=UUID.randomUUID().toString();
        var executor=Executors.newFixedThreadPool(2);
        JsonNode paid;
        try {
            var requests=executor.invokeAll(List.<Callable<JsonNode>>of(
                () -> u.call("POST","/me/daily-quest-bonus/claim",key,null,201),
                () -> u.call("POST","/me/daily-quest-bonus/claim",key,null,201)));
            paid=requests.get(0).get();
            assertThat(requests.get(1).get()).isEqualTo(paid);
        } finally { executor.shutdownNow(); }
        assertThat(paid.path("grantedCoins").asLong()).isEqualTo(100);
        assertThat(u.call("POST","/me/daily-quest-bonus/claim",key,null,201)).isEqualTo(paid);
        u.call("POST","/me/daily-quest-bonus/claim",UUID.randomUUID().toString(),null,409);
        assertThat(u.balance()).isEqualTo(rewards+100);
        u.login();
        assertThat(u.call("GET","/me/daily-quest-bonus",null,null,200).path("claimed").asBoolean()).isTrue();
        clock.now=Instant.parse("2026-10-21T20:00:00Z");
        state=u.call("GET","/me/daily-quest-bonus",null,null,200);
        assertThat(state.path("claimed").asBoolean()).isFalse();
        assertThat(state.path("completed").asInt()).isZero();
        u.call("POST","/me/daily-quest-bonus/claim",UUID.randomUUID().toString(),null,422);
        assertThat(u.balance()).isEqualTo(rewards+100);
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
            for (JsonNode c : q.path("checkpoints")) {
                assertThat(c.path("position").has("z")).isTrue();
                assertThat(c.path("landmarkId").asText()).isNotBlank();
                assertThat(c.path("label").asText()).doesNotContain("안내판");
            }
        }
        assertThat(quests.get("SEOUL_FIRST_2").path("prerequisiteCode").asText()).isEqualTo("SEOUL_FIRST_1");
        // 흥인지문 · 숭례문은 섬에서 빠졌다: 성문 목표는 숨기고 성문만 도는 데일리 · 반복 퀘스트는 내렸다.
        assertThat(quests).doesNotContainKeys("DAILY_GATES","REPEAT_GATE_PATROL");
        assertThat(quests.get("SEOUL_FIRST_2").path("checkpoints").findValuesAsString("code")).containsExactly("DDP");
        assertThat(quests.toString()).doesNotContain("SUNGNYEMUN","HEUNGINJIMUN","sungnyemun","heunginjimun","숭례문","흥인지문");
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
        assertThat(u.arrive(id,"DDP",30,-8.5,404).path("code").asText()).isEqualTo("CHECKPOINT_NOT_FOUND");
        u.call("POST","/quest-runs/"+id+"/checkpoints/GYEONGBOK","bad-body",Map.of("x",2.9,"z",-5.5,"count",9),400);
        u.call("POST","/collectibles/10000000-0000-0000-0000-000000000001/collect","fruit-on-visit",Map.of("questRunId",id),422);
        assertThat(u.claim(id,"early",422).path("code").asText()).isEqualTo("QUEST_NOT_READY");

        var gyeongbok=quests.get("SEOUL_FIRST_1").path("checkpoints").get(0).path("position");
        u.standAt(gyeongbok.path("x").asDouble()+1,gyeongbok.path("z").asDouble());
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

        var done=u.arrive(id,"GWANGHWAMUN",0.5,-0.7,200);
        assertThat(done.path("questRun").path("status").asText()).isEqualTo("READY_TO_CLAIM");
        u.arrive(id,"GWANGHWAMUN",0.5,-0.7,409);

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
        // 내린 성문 목표는 진행도에 안 들어간다 (행은 도착 기록 때문에 남아 있음)
        assertThat(u.arrive(second,"SUNGNYEMUN",-0.5,5.4,404).path("code").asText()).isEqualTo("CHECKPOINT_NOT_FOUND");
        u.visitAll(quests.get("SEOUL_FIRST_2"),second);
        u.claim(second,"claim-2",201);
        String hangang=u.accept("HANGANG_1",201).path("questRunId").asText();
        u.visitAll(quests.get("HANGANG_1"),hangang);
        u.claim(hangang,"claim-h1",201);
        assertThat(u.balance()).isEqualTo(30+60+80);
        assertThat(u.call("GET","/me/quest-runs?status=CLAIMED",null,null,200).size()).isEqualTo(3);
    }

    @Test void checkpoint_distance_uses_the_server_island_position_not_the_request_body() throws Exception {
        User u=new User();
        var quests=catalog(u);
        String id=u.accept("SEOUL_FIRST_1",201).path("questRunId").asText();
        var gyeongbok=quests.get("SEOUL_FIRST_1").path("checkpoints").get(0).path("position");
        double gx=gyeongbok.path("x").asDouble(), gz=gyeongbok.path("z").asDouble();
        var forged=Map.of("x",gx,"z",gz);
        // 섬에 접속하지 않았으면 본문 좌표가 지점 위여도 기록하지 않는다
        assertThat(u.call("POST","/quest-runs/"+id+"/checkpoints/GYEONGBOK",UUID.randomUUID().toString(),forged,409).path("code").asText()).isEqualTo("NOT_ON_ISLAND");
        // 실제(서버가 아는) 위치는 멀리, 본문만 지점 위로 위조
        u.standAt(gx+80,gz+80);
        assertThat(u.call("POST","/quest-runs/"+id+"/checkpoints/GYEONGBOK",UUID.randomUUID().toString(),forged,422).path("code").asText()).isEqualTo("CHECKPOINT_TOO_FAR");
        assertThat(u.call("GET","/me/quest-runs/"+id,null,null,200).path("currentCount").asInt()).isZero();
        // 실제로 가까이 있으면 본문 좌표가 엉뚱해도 (예전 브라우저 호환) 기록된다
        u.standAt(gx+1,gz);
        assertThat(u.call("POST","/quest-runs/"+id+"/checkpoints/GYEONGBOK",UUID.randomUUID().toString(),Map.of("x",999.0,"z",999.0),200)
            .path("questRun").path("currentCount").asInt()).isEqualTo(1);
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
            var day=u.arrive(run,"BUGAK_NIGHT",5.5,-42.7,422);
            assertThat(day.path("code").asText()).isEqualTo("CHECKPOINT_NOT_NIGHT");
            assertThat(u.call("GET","/me/quest-runs/"+run,null,null,200).path("currentCount").asInt()).isZero();
            clock.islandHour(22);
            assertThat(u.arrive(run,"BUGAK_NIGHT",5.5,-42.7,200).path("questRun").path("status").asText()).isEqualTo("READY_TO_CLAIM");
        } finally { clock.now=Instant.now(); }
        assertThat(u.claim(run,"night",201).path("grantedCoins").asLong()).isEqualTo(100);
        assertThat(u.balance()).isEqualTo(30+60+80+100);
    }

    @Test void daily_quests_reset_at_five_am_and_cannot_claim_an_expired_reward() throws Exception {
        try {
            clock.now=Instant.parse("2026-10-20T21:00:00Z");
            User u=new User(); var quests=catalog(u);
            var today=quests.values().stream().filter(q -> "DAILY".equals(q.path("repeatType").asText()) && q.path("dailyAvailable").asBoolean())
                .filter(q -> { for(var c:q.path("checkpoints")) if(c.path("nightOnly").asBoolean()) return false; return true; }).toList();
            String first=today.get(0).path("code").asText(), second=today.get(1).path("code").asText();
            long reward=today.get(0).path("rewardCoins").asLong();
            String id=u.accept(first,201).path("questRunId").asText();
            u.visitAll(quests.get(first),id);
            u.claim(id,"daily-reward",201); u.claim(id,"daily-reward",201);
            assertThat(u.balance()).isEqualTo(reward);
            assertThat(u.accept(first,409).path("code").asText()).isEqualTo("QUEST_DAILY_LIMIT");
            String old=u.accept(second,201).path("questRunId").asText();
            u.visitAll(quests.get(second),old);
            clock.now=Instant.parse("2026-10-21T20:00:00Z"); // 다음 날 한국시간 05:00
            u.claim(old,"expired-reward",422);
            assertThat(u.balance()).isEqualTo(reward);
            var records=u.call("GET","/me/quest-runs",null,null,200);
            assertThat(records.toString()).contains("EXPIRED");
            var next=catalog(u).values().stream().filter(q -> "DAILY".equals(q.path("repeatType").asText()) && q.path("dailyAvailable").asBoolean()).toList();
            assertThat(next).hasSize(3);
            u.accept(next.get(0).path("code").asText(),201);
            assertThat(QuestService.periodStart(Instant.parse("2026-10-21T19:59:59Z")))
                .isEqualTo(Instant.parse("2026-10-20T20:00:00Z"));
            assertThat(QuestService.periodStart(clock.instant())).isEqualTo(clock.instant());
        } finally { clock.now=Instant.now(); }
    }

    @Test void daily_rotation_is_shared_stable_and_off_menu_accepts_are_refused() throws Exception {
        try {
            clock.now=Instant.parse("2026-10-20T21:00:00Z");
            User a=new User(), b=new User(); var definitions=catalog(a);
            var daily=definitions.values().stream().filter(q->"DAILY".equals(q.path("repeatType").asText())).toList();
            assertThat(daily).hasSize(11); // DAILY_GATES 는 흥인지문 · 숭례문을 빼면서 내림
            Set<String> offered=new HashSet<>();
            for(var q:daily) if(q.path("dailyAvailable").asBoolean()) offered.add(q.path("code").asText());
            assertThat(offered).hasSize(3);
            Set<String> second=new HashSet<>();
            for(var q:catalog(b).values()) if("DAILY".equals(q.path("repeatType").asText()) && q.path("dailyAvailable").asBoolean()) second.add(q.path("code").asText());
            assertThat(second).isEqualTo(offered);
            String hidden=daily.stream().filter(q->!q.path("dailyAvailable").asBoolean()).findFirst().orElseThrow().path("code").asText();
            assertThat(a.accept(hidden,409).path("code").asText()).isEqualTo("QUEST_NOT_TODAY");
            assertThat(a.balance()).isZero();
            clock.now=clock.now.plusSeconds(86400);
            Set<String> tomorrow=new HashSet<>();
            for(var q:catalog(a).values()) if("DAILY".equals(q.path("repeatType").asText()) && q.path("dailyAvailable").asBoolean()) tomorrow.add(q.path("code").asText());
            assertThat(tomorrow).hasSize(3).isNotEqualTo(offered);
        } finally { clock.now=Instant.now(); }
    }

    @Test void repeated_quests_enforce_cooldown_daily_cap_and_reward_isolation() throws Exception {
        try {
            clock.now=Instant.parse("2026-10-20T21:00:00Z");
            User u=new User(), other=new User(); var quests=catalog(u);
            for(int i=0;i<5;i++) {
                String id=u.accept("REPEAT_RIVER_DELIVERY",201).path("questRunId").asText();
                other.claim(id,"not-my-run-"+i,404);
                u.visitAll(quests.get("REPEAT_RIVER_DELIVERY"),id);
                u.claim(id,"repeat-reward-"+i,201);
                if(i<4) assertThat(u.accept("REPEAT_RIVER_DELIVERY",409).path("code").asText()).isEqualTo("QUEST_COOLDOWN");
                clock.now=clock.now.plusSeconds(121);
            }
            assertThat(u.balance()).isEqualTo(150); assertThat(other.balance()).isZero();
            assertThat(u.accept("REPEAT_RIVER_DELIVERY",409).path("code").asText()).isEqualTo("QUEST_DAILY_LIMIT");
            clock.now=clock.now.plusSeconds(86400);
            u.accept("REPEAT_RIVER_DELIVERY",201);
        } finally { clock.now=Instant.now(); }
    }

    @Test void island_clock_matches_frontend_formula() {
        // frontend net.islandMinutes: (7*60 + sec*(10/7)) % 1440, sec = epoch 초
        assertThat(QuestService.islandHour(Instant.ofEpochSecond(0))).isEqualTo(7.0);
        assertThat(QuestService.islandHour(Instant.ofEpochSecond(42*13))).isCloseTo(20.0,org.assertj.core.data.Offset.offset(1e-9));
        assertThat(QuestService.islandNight(Instant.ofEpochSecond(42*13))).isTrue();
        assertThat(QuestService.islandNight(Instant.ofEpochSecond(42*5))).isFalse();
    }
}
