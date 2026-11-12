package com.ssafy.seoulisland.stairs;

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

/**
 * 끝난 계단 이어달리기 방의 보상 (오리배 DuckboatResults 와 같은 방식 · 결과 표는 따로 두지 않음).
 * 받을 사람만 한 사람 한 줄씩 각자 트랜잭션 — business_operations (사람, STAIRS_RELAY_ROOM, 방) 유일이라 다시 불려도 두 번 주지 않는다.
 * 하루 게임 보상 한도(C급 미니게임 MINIGAME)로 줄어든 실제 금액을 결과 행에 되돌려 적어서 화면이 실제 받은 코인을 보여 준다.
 */
@Component
public class StairsRelayResults {
    private static final Logger log=LoggerFactory.getLogger(StairsRelayResults.class);
    public static final String OPERATION_TYPE="STAIRS_RELAY_ROOM";
    private final JdbcClient db; private final TransactionTemplate tx; private final DailyGameRewardCap rewardCap;
    public StairsRelayResults(JdbcClient db,PlatformTransactionManager txManager,DailyGameRewardCap rewardCap){this.db=db;this.tx=new TransactionTemplate(txManager);this.rewardCap=rewardCap;}

    void settle(StairsRelayMatch r){
        List<Map<String,Object>> rows;UUID room;
        synchronized(r){if(r.settled)return;r.settled=true;rows=r.results;room=r.id;}
        for(Map<String,Object> row:rows){
            long want=((Number)row.get("coins")).longValue();if(want<=0)continue;
            UUID player=(UUID)row.get("player");
            try{long paid=tx.execute(status->pay(room,player,want));synchronized(r){row.put("coins",paid);}}
            catch(DuplicateKeyException e){log.info("stairs relay reward already paid room={} player={}",room,player);}
            catch(RuntimeException e){log.warn("stairs relay reward failed room={} player={}",room,player,e);synchronized(r){row.put("coins",0L);}}
        }
    }
    private long pay(UUID room,UUID player,long want){
        Instant now=Instant.now();var at=now.atOffset(ZoneOffset.UTC);UUID op=UUID.randomUUID();
        db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(player).query(UUID.class).single();
        db.sql("""
                INSERT INTO business_operations(id, actor_player_id, operation_type, idempotency_key, request_hash, status, created_at)
                VALUES (?, ?, ?, ?, ?, 'COMMITTED', ?)
                """).params(op,player,OPERATION_TYPE,"stairs-relay:"+room,"0".repeat(64),at).update();
        long coins=rewardCap.clamp(player,IncomeSource.MINIGAME,want,now);
        if(coins<=0)return 0;
        long total=db.sql("UPDATE players SET coin_balance = coin_balance + ?, row_version = row_version + 1, updated_at = now() WHERE id = ? RETURNING coin_balance").params(coins,player).query(Long.class).single();
        db.sql("""
                INSERT INTO coin_transactions(id, player_id, amount, balance_after, reason_type, reason_id, business_operation_id, leg_type, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """).params(UUID.randomUUID(),player,coins,total,CoinReasonType.GAME_REWARD.name(),op,op,CoinLegType.PRIMARY.name(),at).update();
        return coins;
    }
}
