package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.*;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.json.JsonMapper;

/** 조작 방지 회귀 테스트 중 실제 PostgreSQL 이 필요한 것 (5번 추가할 일 3장 C-19 · C-20). 나머지는 {@link BattleAntiCheatTest}. */
@org.junit.jupiter.api.Tag("postgres")
@org.springframework.boot.test.context.SpringBootTest(webEnvironment=org.springframework.boot.test.context.SpringBootTest.WebEnvironment.RANDOM_PORT)
@org.springframework.test.context.ActiveProfiles({"test","local"})
@org.springframework.test.context.ContextConfiguration(initializers=com.ssafy.seoulisland.support.PostgresInitializer.class)
class BattleAntiCheatPostgresTest {
    @org.springframework.beans.factory.annotation.Autowired BattleStore store;
    @org.springframework.beans.factory.annotation.Autowired JdbcTemplate sql;
    @org.springframework.beans.factory.annotation.Autowired JsonMapper mapper;
    UUID player(){UUID account=UUID.randomUUID(),id=UUID.randomUUID();
        sql.update("INSERT INTO accounts(id) VALUES(?)",account);
        sql.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES(?,?,?,0)",id,account,"anti-"+id.toString().substring(0,8));return id;}
    /** 4명이 끝까지 싸운 판: 경험치가 실제로 나가는 결과 (생존 60초 이상) */
    BattleMatch finished(){
        BattleMatch r=new BattleMatch(0,new Random(1));for(int i=0;i<4;i++){UUID id=player();r.join(id,"p",mapper.readTree("{}"),null,0);r.attach(id,"s"+i,0);}r.start(0);
        int rank=1;for(var p:r.players.values()){p.placement=rank++;p.survived=120;p.damage=30;}
        return r;
    }
    int results(BattleMatch r){return sql.queryForObject("SELECT COUNT(*) FROM battle_results WHERE match_id=?",Integer.class,r.id);}
    int grants(BattleMatch r){return sql.queryForObject("SELECT COUNT(*) FROM game_xp_grants WHERE source_type=? AND source_id=?",Integer.class,BattleXp.SOURCE,r.id.toString());}
    int maxGrantsPerPlayer(BattleMatch r){return sql.queryForObject("SELECT COALESCE(MAX(n),0) FROM (SELECT COUNT(*) n FROM game_xp_grants WHERE source_type=? AND source_id=? GROUP BY player_id) t",Integer.class,BattleXp.SOURCE,r.id.toString());}

    @Test void c19_sameResultTwiceAndConcurrentlyRecordsOneRowAndOneXpGrantPerPlayer()throws Exception{
        BattleMatch sequential=finished();store.startedSnapshot(BattleStore.startOf(sequential));sequential.phase="finished";
        var result=BattleStore.resultOf(sequential);store.finishedSnapshot(result);store.finishedSnapshot(result);
        assertThat(results(sequential)).isEqualTo(4);assertThat(grants(sequential)).isEqualTo(4);assertThat(maxGrantsPerPlayer(sequential)).isEqualTo(1);

        BattleMatch raced=finished();store.startedSnapshot(BattleStore.startOf(raced));raced.phase="finished";
        var same=BattleStore.resultOf(raced);var ready=new CountDownLatch(2);var go=new CountDownLatch(1);
        try(var workers=Executors.newFixedThreadPool(2)){
            Callable<Void> finish=()->{ready.countDown();go.await();store.finishedSnapshot(same);return null;};
            var a=workers.submit(finish);var b=workers.submit(finish);assertThat(ready.await(5,TimeUnit.SECONDS)).isTrue();go.countDown();
            a.get(20,TimeUnit.SECONDS);b.get(20,TimeUnit.SECONDS);
        }
        assertThat(results(raced)).isEqualTo(4);assertThat(grants(raced)).isEqualTo(4);assertThat(maxGrantsPerPlayer(raced)).isEqualTo(1);
        assertThat(sql.queryForObject("SELECT status FROM battle_matches WHERE id=?",String.class,raced.id)).isEqualTo("finished");
    }
    @Test void c20_abortedMatchCannotBeFinishedAndGrantsNothing(){
        BattleMatch r=finished();store.startedSnapshot(BattleStore.startOf(r));store.aborted(r.id,BattleStore.COUNTDOWN_CANCEL);r.phase="finished";
        assertThatThrownBy(()->store.finishedSnapshot(BattleStore.resultOf(r))).isInstanceOf(IllegalArgumentException.class);
        assertThat(results(r)).isZero();assertThat(grants(r)).isZero();
        assertThat(sql.queryForObject("SELECT status FROM battle_matches WHERE id=?",String.class,r.id)).isEqualTo("aborted");
    }
}
