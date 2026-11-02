package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.*;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.coop.CoopRewards;

@Tag("postgres") @SpringBootTest @ActiveProfiles("test")
@ContextConfiguration(initializers=PostgresInitializer.class)
class SurvivalResultsPostgresTest {
    @Autowired JdbcTemplate db; @Autowired SurvivalResults results; @Autowired CoopRewards otherGame;
    @Autowired org.springframework.jdbc.core.simple.JdbcClient client;
    @Autowired org.springframework.transaction.PlatformTransactionManager manager;
    @Autowired com.ssafy.seoulisland.mvp.BusinessOperations operations;
    UUID player(){
        var account=UUID.randomUUID();var id=UUID.randomUUID();db.update("INSERT INTO accounts(id,role,status) VALUES(?,'USER','ACTIVE')",account);
        db.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES(?,?,?,0)",id,account,"s"+id.toString().substring(0,8));return id;
    }
    SurvivalMatch finished(boolean solo,int seconds,UUID... team){
        long now=System.currentTimeMillis();var r=new SurvivalMatch("test",solo?1:6,now,new Random(),solo);r.startingPlayers=team.length;
        for(var id:team){var p=r.join(id,"me",null,null,now);p.activeSeconds=seconds;p.damageDealt=1;p.kills=5;p.qualifiedBossKills=1;p.down=true;}
        r.elapsed=seconds;r.bossKills=1;r.phase="playing";r.endIfNeeded(now);return r;
    }
    int granted(SurvivalMatch r,UUID p){return ((Number)results.receipt(r.id,p).get("grantedCoins")).intValue();}
    @Test void concurrentRetriesPayOneLedgerAndPersistOneRun() throws Exception {
        var p=player();var r=finished(true,120,p);
        try(var pool=Executors.newFixedThreadPool(4)){
            var go=new CountDownLatch(1);var jobs=new ArrayList<Future<?>>();
            for(int i=0;i<4;i++)jobs.add(pool.submit(()->{go.await();results.settle(r);return null;}));go.countDown();
            for(var job:jobs)job.get(15,TimeUnit.SECONDS);
        }
        assertThat(granted(r,p)).isEqualTo(190);
        assertThat(db.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_id=?",Integer.class,p,r.id)).isEqualTo(1);
        assertThat(db.queryForObject("SELECT coin_balance FROM players WHERE id=?",Long.class,p)).isEqualTo(190L);
        r.leave(p,System.currentTimeMillis());results.settle(r);assertThat(granted(r,p)).isEqualTo(190);
    }
    @Test void firstDailyBonusIsSharedBySoloAndMultiplayerAndIdleOrLeftGetNothing(){
        var p=player();var q=player();var first=finished(true,60,p);results.settle(first);assertThat(granted(first,p)).isEqualTo(170);
        var multi=finished(false,60,p,q);results.settle(multi);assertThat(granted(multi,p)).isEqualTo(70);assertThat(granted(multi,q)).isEqualTo(170);
        var idle=finished(true,60,player());var ip=idle.players.values().iterator().next();ip.activeSeconds=0;idle.finalResult=null;results.settle(idle);assertThat(granted(idle,ip.id)).isZero();
        var left=finished(true,60,player());var lp=left.players.values().iterator().next();lp.left=true;left.finalResult=null;results.settle(left);assertThat(granted(left,lp.id)).isZero();
    }
    @Test void payoutHonorsPerRunAndSharedDailyCapsWithoutRemovingRanking(){
        var p=player();otherGame.pay(UUID.randomUUID(),p,2990);var r=finished(true,3600,p);results.settle(r);
        assertThat(granted(r,p)).isEqualTo(10);assertThat(results.receipt(r.id,p).get("requestedCoins")).isEqualTo(500);
        var next=finished(true,60,p);results.settle(next);assertThat(granted(next,p)).isZero();
        assertThat((List<?>)results.rankings(p,"solo",2,"weekly").get("items")).isNotEmpty();
    }
    @Test void failedPayoutRollsBackRunDailyBonusAndWalletThenRetriesSuccessfully(){
        var p=player();var r=finished(true,60,p);
        var failing=org.mockito.Mockito.mock(com.ssafy.seoulisland.economy.DailyGameRewardCap.class);
        org.mockito.Mockito.when(failing.clamp(org.mockito.ArgumentMatchers.eq(p),org.mockito.ArgumentMatchers.eq(com.ssafy.seoulisland.economy.IncomeSource.SURVIVAL),org.mockito.ArgumentMatchers.anyLong(),org.mockito.ArgumentMatchers.any())).thenThrow(new IllegalStateException("temporary DB failure"));
        var broken=new SurvivalResults(client,manager,operations,failing);
        assertThatThrownBy(()->broken.settle(r)).isInstanceOf(IllegalStateException.class);
        assertThat(db.queryForObject("SELECT count(*) FROM survival_runs WHERE id=?",Integer.class,r.id)).isZero();
        assertThat(db.queryForObject("SELECT count(*) FROM survival_daily_bonus WHERE player_id=?",Integer.class,p)).isZero();
        assertThat(db.queryForObject("SELECT coin_balance FROM players WHERE id=?",Long.class,p)).isZero();
        // Leaving the result screen after a normal finish must not change the frozen reward.
        r.leave(p,System.currentTimeMillis());results.settle(r);assertThat(granted(r,p)).isEqualTo(170);
    }
    @Test void rankingsSeparateModesCountsWeeksAndKeepBestTeamOnly(){
        var p=player();var q=player();var z=player();
        var low=finished(false,60,p,q);var high=finished(false,120,q,p);var three=finished(false,90,p,q,z);var single=finished(true,80,p);
        for(var r:List.of(low,high,three,single))results.settle(r);
        var ranking=results.rankings(p,"coop",2,"weekly");
        var me=(Map<?,?>)ranking.get("me");assertThat(me.get("id")).isEqualTo(high.id);assertThat(me.get("score")).isEqualTo(640);
        assertThat(((Map<?,?>)results.rankings(p,"coop",3,"weekly").get("me")).get("id")).isEqualTo(three.id);
        assertThat(((Map<?,?>)results.rankings(p,"solo",2,"weekly").get("me")).get("id")).isEqualTo(single.id);
        db.update("UPDATE survival_runs SET finished_at=? WHERE id=?",java.sql.Timestamp.from(Instant.parse("2020-01-01T00:00:00Z")),single.id);
        assertThat(results.rankings(p,"solo",2,"weekly").get("me")).isNull();assertThat(results.rankings(p,"solo",2,"all").get("me")).isNotNull();
        assertThatThrownBy(()->results.rankings(p,"coop",1,"weekly")).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(()->results.rankings(p,"solo",2,"bad")).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(()->results.receipt(single.id,player())).hasMessageContaining("저장 중");
    }
}
