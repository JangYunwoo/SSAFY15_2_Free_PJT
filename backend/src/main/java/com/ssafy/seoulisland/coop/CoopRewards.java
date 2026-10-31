package com.ssafy.seoulisland.coop;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.economy.DailyGameRewardCap;
import com.ssafy.seoulisland.economy.IncomeSource;
import com.ssafy.seoulisland.mvp.BusinessOperations;

/**
 * 협동 퀘스트 보상 지급 (game result → player wallet).
 *
 * <p>한 판 · 한 사람당 업무 작업 키 {@code coop:{sessionId}} 하나만 쓴다.
 * 업무 작업 키 유일 제약과 player 행 잠금 때문에 같은 판 보상을 몇 번 불러도, 동시에 불러도
 * 원장은 한 줄만 생기고 다음 호출은 저장된 응답을 그대로 돌려받는다. 금액은 서버가 계산한 결과에서만 온다.
 * 실제로 주는 금액은 하루 게임 보상 한도({@link DailyGameRewardCap})로 줄인 값이고, 저장된 응답(grantedCoins)에 남는다.
 */
@Service
public class CoopRewards {

    static final String OPERATION = "COOP_REWARD";

    private final JdbcClient db;
    private final BusinessOperations operations;
    private final DailyGameRewardCap rewardCap;

    public CoopRewards(JdbcClient db, BusinessOperations operations, DailyGameRewardCap rewardCap) {
        this.db = db;
        this.operations = operations;
        this.rewardCap = rewardCap;
    }

    /** 지급 결과: 실제로 준 코인(한도로 줄었을 수 있음) · 지급 뒤 잔액 */
    public record Paid(int granted, long coinBalance) {
    }

    /** amount = 판 결과로 계산한 보상. 실제 지급은 하루 한도 안에서만 (같은 판 재호출은 처음 지급 그대로) */
    @Transactional
    public Paid pay(UUID sessionId, UUID playerId, int amount) {
        db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(playerId).query(UUID.class).single();
        String request = "coop:" + sessionId + ":" + amount;
        var result = operations.execute(playerId, OPERATION, "coop:" + sessionId, request, 201, op -> {
            int granted = (int) rewardCap.clamp(playerId, IncomeSource.COOP_BUILD, amount, Instant.now());
            long balance = granted > 0
                    ? db.sql("UPDATE players SET coin_balance=coin_balance+?,row_version=row_version+1,updated_at=now() WHERE id=? RETURNING coin_balance")
                            .params(granted, playerId).query(Long.class).single()
                    : db.sql("SELECT coin_balance FROM players WHERE id=?").param(playerId).query(Long.class).single();
            if (granted > 0)
                db.sql("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id) VALUES(?,?,?,?,'GAME_REWARD',?,?)")
                        .params(UUID.randomUUID(), playerId, granted, balance, sessionId, op).update();
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("operationId", op);
            body.put("sessionId", sessionId);
            body.put("grantedCoins", granted);
            body.put("coinBalance", balance);
            return body;
        });
        return new Paid(result.body().path("grantedCoins").asInt(), result.body().path("coinBalance").asLong());
    }
}
