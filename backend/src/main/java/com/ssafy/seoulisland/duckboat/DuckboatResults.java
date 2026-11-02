package com.ssafy.seoulisland.duckboat;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.*;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import com.ssafy.seoulisland.economy.CoinLegType;
import com.ssafy.seoulisland.economy.CoinReasonType;
import com.ssafy.seoulisland.economy.DailyGameRewardCap;
import com.ssafy.seoulisland.economy.IncomeSource;
import com.ssafy.seoulisland.game.xp.GameXpService;

/**
 * 끝난 오리배 방의 결과 저장 + 순위 보상 (카트 멀티 KartRoomService.settle 과 같은 방식).
 * 한 사람 한 줄씩 각자 트랜잭션 — (room_id, player_id) 유일이라 다시 불려도 두 번 주지 않는다.
 * 하루 게임 보상 한도(DailyGameRewardCap)로 줄어든 실제 금액을 결과 행에 되돌려 적어서 화면이 실제 받은 코인을 보여 준다.
 */
@Component
public class DuckboatResults {
    private static final Logger log=LoggerFactory.getLogger(DuckboatResults.class);
    public static final String OPERATION_TYPE="DUCKBOAT_ROOM";
    private final JdbcClient db; private final TransactionTemplate tx; private final DailyGameRewardCap rewardCap;
    /** 게임별 경험치 (결과 행과 같은 트랜잭션, 봇이 대신 몬 참가자 0). 없으면 주지 않음. */
    private GameXpService gameXp;
    @org.springframework.beans.factory.annotation.Autowired(required=false) void gameXpService(GameXpService gameXp){this.gameXp=gameXp;}
    public DuckboatResults(JdbcClient db,PlatformTransactionManager txManager,DailyGameRewardCap rewardCap){this.db=db;this.tx=new TransactionTemplate(txManager);this.rewardCap=rewardCap;}

    void settle(DuckboatMatch r){
        List<Map<String,Object>> rows;int humans;UUID room;
        synchronized(r){if(r.settled)return;r.settled=true;rows=r.results;humans=r.humansAtStart;room=r.id;}
        for(Map<String,Object> row:rows){
            UUID player=(UUID)row.get("player");
            try{long paid=tx.execute(status->record(room,humans,row));synchronized(r){row.put("coins",paid);}}
            catch(DuplicateKeyException e){log.info("duckboat room result already saved room={} player={}",room,player);}
            catch(RuntimeException e){log.warn("duckboat room result failed room={} player={}",room,player,e);synchronized(r){row.put("coins",0L);}}
        }
    }
    private long record(UUID room,int humans,Map<String,Object> row){
        Instant now=Instant.now();var at=now.atOffset(ZoneOffset.UTC);UUID player=(UUID)row.get("player"),op=UUID.randomUUID(),id=UUID.randomUUID();
        long rankCoins=((Number)row.get("coins")).longValue(),coins=0;
        if(rankCoins>0){db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(player).query(UUID.class).single();coins=rewardCap.clamp(player,IncomeSource.DUCKBOAT,rankCoins,now);}
        boolean finished=Boolean.TRUE.equals(row.get("finished"));
        BigDecimal time=finished&&row.get("time") instanceof Number n?BigDecimal.valueOf(n.doubleValue()).setScale(3,RoundingMode.HALF_UP):null;
        db.sql("""
                INSERT INTO business_operations(id, actor_player_id, operation_type, idempotency_key, request_hash, status, created_at)
                VALUES (?, ?, ?, ?, ?, 'COMMITTED', ?)
                """).params(op,player,OPERATION_TYPE,"duckboat-room:"+room,"0".repeat(64),at).update();
        db.sql("""
                INSERT INTO duckboat_room_results(id, room_id, player_id, business_operation_id, rank, humans, finish_time, dnf, bot_finished, awarded_coins, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """).params(id,room,player,op,row.get("rank"),humans,time,!finished,Boolean.TRUE.equals(row.get("bot")),coins,at).update();
        if(gameXp!=null)gameXp.grant(GameXpService.duckboatRoom(room,player,(Integer)row.get("rank"),finished,Boolean.TRUE.equals(row.get("bot")),time==null?null:time.doubleValue()));
        if(coins>0){
            long total=db.sql("UPDATE players SET coin_balance = coin_balance + ?, row_version = row_version + 1, updated_at = now() WHERE id = ? RETURNING coin_balance").params(coins,player).query(Long.class).single();
            db.sql("""
                    INSERT INTO coin_transactions(id, player_id, amount, balance_after, reason_type, reason_id, business_operation_id, leg_type, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """).params(UUID.randomUUID(),player,coins,total,CoinReasonType.GAME_REWARD.name(),id,op,CoinLegType.PRIMARY.name(),at).update();
        }
        return coins;
    }
}
