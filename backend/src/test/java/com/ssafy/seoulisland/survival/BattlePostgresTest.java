package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Fresh PostgreSQL 16 with all Flyway migrations and production transaction proxies. */
@org.junit.jupiter.api.Tag("postgres")
@org.springframework.boot.test.context.SpringBootTest(webEnvironment=org.springframework.boot.test.context.SpringBootTest.WebEnvironment.RANDOM_PORT)
@org.springframework.test.context.ActiveProfiles({"test","local"})
@org.springframework.test.context.ContextConfiguration(initializers=com.ssafy.seoulisland.support.PostgresInitializer.class)
class BattlePostgresTest {
    @org.springframework.boot.test.web.server.LocalServerPort int port;
    @org.springframework.beans.factory.annotation.Autowired BattleStore store;
    @org.springframework.beans.factory.annotation.Autowired JdbcTemplate sql;
    @org.springframework.beans.factory.annotation.Autowired JsonMapper mapper;
    UUID player(){UUID account=UUID.randomUUID(),id=UUID.randomUUID();
        sql.update("INSERT INTO accounts(id) VALUES(?)",account);
        sql.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES(?,?,?,0)",id,account,"battle-"+id.toString().substring(0,8));return id;}
    JsonNode art(){
        List<Integer> pixels=new ArrayList<>(Collections.nCopies(64*40*4,0));for(int i=0;i<24;i++)pixels.set(i*4+3,255);
        return mapper.valueToTree(Map.of("pixels",pixels,"grip",Map.of("x",.2,"y",.5),"muzzle",Map.of("x",.8,"y",.5)));
    }
    BattleMatch match(){
        BattleMatch r=new BattleMatch(0,new Random(1));for(int i=0;i<4;i++){UUID id=player();r.join(id,"p",mapper.readTree("{}"),null,0);r.attach(id,"s"+i,0);}r.start(0);return r;
    }
    @Test void artworkRevisionRejectsLostUpdatesAndBankIsCompactCosmeticOnly(){
        UUID id=player();store.saveArt(id,"rifle",art(),0);store.saveArt(id,"rifle",art(),1);
        assertThatThrownBy(()->store.saveArt(id,"rifle",art(),1)).isInstanceOf(IllegalArgumentException.class);
        JsonNode bank=store.bank(id);assertThat(bank.path("rifle").path("revision").asInt()).isEqualTo(2);
        assertThat(Base64.getDecoder().decode(bank.path("rifle").path("art").path("pixels64").asText())).hasSize(64*40*4);
        assertThat(bank.path("rifle").path("art").has("damage")).isFalse();
        assertThat(mapper.valueToTree(store.artworks(id)).path("rifle").path("art").path("pixels").size()).isEqualTo(64*40*4);
    }
    @Test void resultCommitIsAtomicAndRepeatedFinishDoesNotDuplicateRecords(){
        BattleMatch r=match();store.startedSnapshot(BattleStore.startOf(r));for(var p:r.players.values())p.placement=1;r.phase="finished";
        store.finishedSnapshot(BattleStore.resultOf(r));store.finishedSnapshot(BattleStore.resultOf(r));
        assertThat(sql.queryForObject("SELECT COUNT(*) FROM battle_results WHERE match_id=?",Integer.class,r.id)).isEqualTo(4);
        assertThat(sql.queryForObject("SELECT status FROM battle_matches WHERE id=?",String.class,r.id)).isEqualTo("finished");
        assertThatThrownBy(()->store.startedSnapshot(BattleStore.startOf(r))).isInstanceOf(IllegalArgumentException.class);
    }
    @Test void resultsKeepLeftAndIdleSignalsForStoryCredit(){
        BattleMatch r=match();store.startedSnapshot(BattleStore.startOf(r));var fighters=new ArrayList<>(r.players.values());
        for(var p:fighters)p.placement=2;fighters.get(0).placement=1;fighters.get(0).damage=40;fighters.get(1).left=true;fighters.get(2).telemetry.armed(3,"rifle");
        r.phase="finished";store.finishedSnapshot(BattleStore.resultOf(r));
        assertThat(sql.queryForObject("SELECT engaged FROM battle_results WHERE match_id=? AND player_id=?",Boolean.class,r.id,fighters.get(0).id)).isTrue();
        assertThat(sql.queryForObject("SELECT left_match FROM battle_results WHERE match_id=? AND player_id=?",Boolean.class,r.id,fighters.get(1).id)).isTrue();
        assertThat(sql.queryForObject("SELECT engaged FROM battle_results WHERE match_id=? AND player_id=?",Boolean.class,r.id,fighters.get(2).id)).isTrue();
        assertThat(sql.queryForObject("SELECT engaged FROM battle_results WHERE match_id=? AND player_id=?",Boolean.class,r.id,fighters.get(3).id)).isFalse();
    }
    @Test void practiceMatchesStoreOnlyTheHumanOnceWithoutXp(){
        UUID me=player();BattleMatch r=new BattleMatch(0,new Random(2));r.difficulty="hard";r.join(me,"p",mapper.readTree("{}"),null,0);r.addPracticeBots(0);
        assertThatThrownBy(()->BattleStore.resultOf(r)).isInstanceOf(IllegalArgumentException.class);
        r.players.get(me).placement=3;r.players.get(me).kills=1;r.players.get(me).damage=55;
        BattleStore.PracticeResult result=BattleStore.practiceResultOf(r);
        assertThat(result.rows()).singleElement().extracting(BattleStore.Row::playerId).isEqualTo(me);
        store.practiceFinished(result);store.practiceFinished(result);
        assertThat(sql.queryForObject("SELECT count(*) FROM battle_practice_results WHERE player_id=?",Integer.class,me)).isOne();
        assertThat(sql.queryForObject("SELECT difficulty||':'||participants||':'||placement||':'||engaged FROM battle_practice_results WHERE player_id=?",String.class,me)).isEqualTo("hard:8:3:true");
        assertThat(sql.queryForObject("SELECT count(*) FROM battle_results WHERE player_id=?",Integer.class,me)).isZero();
    }
    long coins(UUID id){return sql.queryForObject("SELECT COALESCE(SUM(amount),0) FROM coin_transactions WHERE player_id=? AND reason_type='GAME_REWARD'",Long.class,id);}
    /** 13번 7장: 확정된(finished) 경기만 서버 순위 · 처치로 순위 코인 — 두 번 확정 · 중단된 판 · 나간 사람은 더 주지 않는다 */
    @Test void finishedMatchPaysServerRankCoinsOnceAndAbortedMatchPaysNothing(){
        BattleMatch r=match();store.startedSnapshot(BattleStore.startOf(r));var f=new ArrayList<>(r.players.values());
        for(int i=0;i<4;i++){f.get(i).placement=i+1;f.get(i).damage=10;f.get(i).survived=60;}
        f.get(0).kills=2;f.get(3).left=true;
        r.phase="finished";BattleStore.Result result=BattleStore.resultOf(r);
        store.finishedSnapshot(result);store.finishedSnapshot(result);
        assertThat(coins(f.get(0).id)).as("1위: 참가 20 + 순위 100 + 처치 20").isEqualTo(140);
        assertThat(coins(f.get(1).id)).as("2위: 참가 20 + 순위 50").isEqualTo(70);
        assertThat(coins(f.get(2).id)).as("하위 절반: 참가분만").isEqualTo(20);
        assertThat(coins(f.get(3).id)).as("경기 중 나감").isZero();
        assertThat(sql.queryForObject("SELECT count(*) FROM business_operations WHERE operation_type='BATTLE_REWARD' AND idempotency_key=?",Integer.class,"battle:"+r.id)).isEqualTo(3);
        assertThat(sql.queryForObject("SELECT count(*) FROM income_events WHERE player_id=? AND content_key='SURVIVAL'",Integer.class,f.get(0).id)).isOne();
        BattleMatch gone=match();store.startedSnapshot(BattleStore.startOf(gone));store.aborted(gone.id,BattleStore.ALL_LEFT);
        for(var p:gone.players.values())assertThat(coins(p.id)).isZero();
    }
    @Test void failedResultTransactionRollsBackEveryParticipant(){
        BattleMatch r=match();store.startedSnapshot(BattleStore.startOf(r));var last=new ArrayList<>(r.players.values()).getLast();sql.update("DELETE FROM players WHERE id=?",last.id);
        for(var p:r.players.values())p.placement=1;
        assertThatThrownBy(()->store.finishedSnapshot(BattleStore.resultOf(r))).isInstanceOf(Exception.class);
        assertThat(sql.queryForObject("SELECT COUNT(*) FROM battle_results WHERE match_id=?",Integer.class,r.id)).isZero();
        assertThat(sql.queryForObject("SELECT status FROM battle_matches WHERE id=?",String.class,r.id)).isEqualTo("playing");
    }
    @Test void concurrentFinishesCommitExactlyOneWholeResult()throws Exception{
        BattleMatch r=match();store.startedSnapshot(BattleStore.startOf(r));for(var p:r.players.values())p.placement=1;
        BattleStore.Result result=BattleStore.resultOf(r);var ready=new java.util.concurrent.CountDownLatch(2);var go=new java.util.concurrent.CountDownLatch(1);
        try(var workers=java.util.concurrent.Executors.newFixedThreadPool(2)){
            java.util.concurrent.Callable<Void> finish=()->{ready.countDown();go.await();store.finishedSnapshot(result);return null;};
            var first=workers.submit(finish);var second=workers.submit(finish);assertThat(ready.await(5,java.util.concurrent.TimeUnit.SECONDS)).isTrue();go.countDown();
            first.get(10,java.util.concurrent.TimeUnit.SECONDS);second.get(10,java.util.concurrent.TimeUnit.SECONDS);
        }
        assertThat(sql.queryForObject("SELECT COUNT(*) FROM battle_results WHERE match_id=?",Integer.class,r.id)).isEqualTo(4);
        assertThat(sql.queryForObject("SELECT status FROM battle_matches WHERE id=?",String.class,r.id)).isEqualTo("finished");
    }
    @Test void recoveryAbortsOnlyUnfinishedPreviousRunAndKeepsConfirmedResults(){
        BattleMatch a=match(),b=match();store.startedSnapshot(BattleStore.startOf(a));store.startedSnapshot(BattleStore.startOf(b));for(var p:a.players.values())p.placement=1;store.finishedSnapshot(BattleStore.resultOf(a));
        BattleStore next=new BattleStore(JdbcClient.create(sql.getDataSource()),mapper);next.abortPreviousRun();
        assertThat(sql.queryForObject("SELECT status FROM battle_matches WHERE id=?",String.class,a.id)).isEqualTo("finished");
        assertThat(sql.queryForObject("SELECT status FROM battle_matches WHERE id=?",String.class,b.id)).isEqualTo("aborted");
        assertThat(sql.queryForObject("SELECT COUNT(*) FROM battle_results WHERE match_id=?",Integer.class,a.id)).isEqualTo(4);
    }

    // ---- 경기 요약 (5번 추가할 일 2장 B-2) ----
    Map<String,Object> summary(UUID id){return sql.queryForMap("SELECT status,game_mode,humans::int AS humans,elapsed_seconds,end_reason,ended_by FROM battle_matches WHERE id=?",id);}
    @Test void finishedMatchStoresModeHumansElapsedAndEndReasonFromServerState(){
        BattleMatch r=match();store.startedSnapshot(BattleStore.startOf(r));
        assertThat(summary(r.id)).containsEntry("status","playing").containsEntry("game_mode","solo").containsEntry("humans",4).containsEntry("end_reason",null);
        r.phase="playing";r.elapsed=412.35;var ps=new ArrayList<>(r.players.values());for(int i=1;i<4;i++)r.hurt(ps.get(i),100,ps.getFirst());r.resolveDeaths(r.lastStep);
        assertThat(r.endReason).isEqualTo("last_standing");
        store.finishedSnapshot(BattleStore.resultOf(r));
        assertThat(summary(r.id)).containsEntry("status","finished").containsEntry("elapsed_seconds",412.35).containsEntry("end_reason","last_standing").containsEntry("ended_by",null);
    }
    @Test void timeLimitEndIsStored(){
        BattleMatch r=match();store.startedSnapshot(BattleStore.startOf(r));r.phase="playing";r.elapsed=360;r.finishAtLimit(0);
        store.finishedSnapshot(BattleStore.resultOf(r));
        assertThat(summary(r.id)).containsEntry("elapsed_seconds",360.0).containsEntry("end_reason","time_limit");
    }
    @Test void countdownCancelStoresCountdownCancelAndUnknownReasonIsRefused(){
        BattleMatch r=match();store.startedSnapshot(BattleStore.startOf(r));
        assertThatThrownBy(()->store.aborted(r.id,"last_standing")).isInstanceOf(IllegalArgumentException.class);
        assertThat(summary(r.id)).containsEntry("status","playing");
        store.aborted(r.id,BattleStore.COUNTDOWN_CANCEL);
        assertThat(summary(r.id)).containsEntry("status","aborted").containsEntry("end_reason","countdown_cancel").containsEntry("elapsed_seconds",null);
    }
    @Test void serverRestartMarksUnfinishedMatchesServerStop(){
        BattleMatch r=match();store.startedSnapshot(BattleStore.startOf(r));
        new BattleStore(JdbcClient.create(sql.getDataSource()),mapper).abortPreviousRun();
        assertThat(summary(r.id)).containsEntry("status","aborted").containsEntry("end_reason","server_stop");
    }
    BattleMatch lobby(BattleService service){
        BattleMatch r=new BattleMatch(0,new Random(3));
        for(int i=0;i<4;i++){UUID id=player();r.join(id,"p",mapper.readTree("{}"),null,0);r.attach(id,"c"+i,0);}
        service.rooms.put(r.id,r);return r;
    }
    void awaitReason(UUID id,String reason)throws Exception{
        long deadline=System.nanoTime()+java.util.concurrent.TimeUnit.SECONDS.toNanos(5);
        while(System.nanoTime()<deadline&&!reason.equals(summary(id).get("end_reason")))Thread.sleep(20);
        assertThat(summary(id)).containsEntry("status","aborted").containsEntry("end_reason",reason);
    }
    @Test void serviceCountdownCancelGoesThroughPersistenceAsCountdownCancel()throws Exception{
        BattleService service=new BattleService(store,mapper,16,5_000);
        try{
            BattleMatch r=lobby(service);var start=service.start(r,0);
            long deadline=System.nanoTime()+java.util.concurrent.TimeUnit.SECONDS.toNanos(5);
            while(System.nanoTime()<deadline&&!start.isDone()){service.tickAt(100);Thread.sleep(10);}
            start.get(1,java.util.concurrent.TimeUnit.SECONDS);assertThat(r.phase).isEqualTo("countdown");
            assertThat(summary(r.id)).containsEntry("status","playing").containsEntry("humans",4);
            var leaver=r.players.values().iterator().next();r.detach(leaver.id,leaver.socket,200);
            service.tickAt(200);assertThat(r.phase).isEqualTo("waiting");awaitReason(r.id,"countdown_cancel");
        }finally{service.close();}
    }
    /** 5번 추가할 일 4장 D-4 (H3): 사람이 전부 나간(같은 순간 만료) 일반 판 → aborted · all_left, battle_results 0줄, 경험치 0. 저장은 persistence 스레드 */
    @Test void d04_everyoneLeftIsAbortedAsAllLeftWithNoResultsOrXp()throws Exception{
        BattleService service=new BattleService(store,mapper,16,5_000);
        try{
            BattleMatch r=match();store.startedSnapshot(BattleStore.startOf(r));service.rooms.put(r.id,r);
            r.tick(3_050);assertThat(r.phase).isEqualTo("playing");
            for(var p:r.players.values())service.membership.put(p.id,r.id);
            // 모두 같은 순간 끊겨 30초 유예가 함께 지남 (한 명씩 나가면 마지막 생존자가 last_standing 으로 이긴다, D-4b)
            long at=r.lastStep;for(var p:r.players.values()){p.survived=120;p.damage=30;r.detach(p.id,p.socket,at);}
            service.tickAt(at+30_000);assertThat(r.endReason).isEqualTo("all_left");awaitReason(r.id,"all_left");
            assertThat(sql.queryForObject("SELECT COUNT(*) FROM battle_results WHERE match_id=?",Integer.class,r.id)).isZero();
            assertThat(sql.queryForObject("SELECT COUNT(*) FROM game_xp_grants WHERE source_type=? AND source_id=?",Integer.class,BattleXp.SOURCE,r.id.toString())).isZero();
            // 중단된 판은 나중에 결과를 들이밀어도 확정되지 않는다
            assertThatThrownBy(()->store.finishedSnapshot(BattleStore.resultOf(r))).isInstanceOf(IllegalArgumentException.class);
            assertThat(summary(r.id)).containsEntry("status","aborted").containsEntry("end_reason","all_left");
        }finally{service.close();}
    }
    @Test void serviceCloseAbortsCommittedStartAsServerStop()throws Exception{
        BattleService service=new BattleService(store,mapper,16,5_000);
        BattleMatch r=lobby(service);service.start(r,0);
        service.close();awaitReason(r.id,"server_stop");
    }
    @Test void practiceResultStoresMatchElapsed(){
        UUID me=player();BattleMatch r=new BattleMatch(0,new Random(2));r.join(me,"p",mapper.readTree("{}"),null,0);r.addPracticeBots(0);
        r.elapsed=201.5;r.players.get(me).placement=4;store.practiceFinished(BattleStore.practiceResultOf(r));
        assertThat(sql.queryForObject("SELECT match_elapsed_seconds FROM battle_practice_results WHERE player_id=?",Double.class,me)).isEqualTo(201.5);
    }

    @Test void concurrentArtworkEditsHaveExactlyOneWinnerAndRemainAccountScoped() throws Exception {
        UUID owner=player(),other=player();store.saveArt(owner,"rifle",art(),0);
        var ready=new java.util.concurrent.CountDownLatch(2);var go=new java.util.concurrent.CountDownLatch(1);
        try(var pool=java.util.concurrent.Executors.newFixedThreadPool(2)) {
            java.util.concurrent.Callable<Boolean> edit=()->{ready.countDown();go.await();try{store.saveArt(owner,"rifle",art(),1);return true;}catch(IllegalArgumentException conflict){return false;}};
            var a=pool.submit(edit);var b=pool.submit(edit);assertThat(ready.await(5,java.util.concurrent.TimeUnit.SECONDS)).isTrue();go.countDown();
            assertThat(java.util.List.of(a.get(10,java.util.concurrent.TimeUnit.SECONDS),b.get(10,java.util.concurrent.TimeUnit.SECONDS))).containsExactlyInAnyOrder(true,false);
        }
        assertThat(mapper.valueToTree(store.artworks(owner)).path("rifle").path("revision").asInt()).isEqualTo(2);
        assertThat(mapper.valueToTree(store.artworks(other)).isEmpty()).isTrue();
    }

    class Browser {
        final java.net.CookieManager cookies=new java.net.CookieManager(null,java.net.CookiePolicy.ACCEPT_ALL);
        final java.net.http.HttpClient http=java.net.http.HttpClient.newBuilder().cookieHandler(cookies).build();
        String token;
        JsonNode call(String method,String path,Object body,int expected) throws Exception {
            var b=java.net.http.HttpRequest.newBuilder(java.net.URI.create("http://localhost:"+port+"/api/v1"+path)).timeout(java.time.Duration.ofSeconds(15));
            if(token!=null)b.header("X-CSRF-TOKEN",token);
            if(body!=null)b.header("Content-Type","application/json");
            var response=http.send(b.method(method,body==null?java.net.http.HttpRequest.BodyPublishers.noBody():java.net.http.HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(body))).build(),java.net.http.HttpResponse.BodyHandlers.ofString());
            assertThat(response.statusCode()).as("%s %s: %s",method,path,response.body()).isEqualTo(expected);
            return response.body().isBlank()?mapper.createObjectNode():mapper.readTree(response.body());
        }
        void csrf() throws Exception {token=call("GET","/auth/csrf",null,200).path("token").asText();}
        void login() throws Exception {
            String name="b"+UUID.randomUUID().toString().replace("-","").substring(0,18);csrf();
            var credentials=Map.of("loginId",name,"password","TestPassword123!","nickname",name.substring(0,8));
            call("POST","/auth/signup",credentials,201);call("POST","/auth/login",credentials,200);csrf();
        }
    }
    @Test void realSessionsRequireCsrfAndReturnValidationInsteadOf500WithoutLeakingOtherAccounts() throws Exception {
        Browser anonymous=new Browser();anonymous.call("GET","/survival/battle/artworks",null,401);
        Browser owner=new Browser(),other=new Browser();owner.login();other.login();
        var payload=Map.of("art",art(),"revision",0);String token=owner.token;owner.token=null;
        owner.call("PUT","/survival/battle/artworks/rifle",payload,403);owner.token=token;
        assertThat(owner.call("PUT","/survival/battle/artworks/rifle",payload,200).path("items").path("rifle").path("revision").asInt()).isEqualTo(1);
        assertThat(owner.call("PUT","/survival/battle/artworks/rifle",payload,400).path("code").asText()).isEqualTo("BATTLE_INVALID_REQUEST");
        assertThat(other.call("GET","/survival/battle/artworks",null,200).path("items").isEmpty()).isTrue();
        owner.call("PUT","/survival/battle/artworks/unknown",payload,400);
    }
}
