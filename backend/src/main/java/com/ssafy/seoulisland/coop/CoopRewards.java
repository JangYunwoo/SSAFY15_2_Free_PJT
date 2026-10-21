package com.ssafy.seoulisland.coop;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.mvp.BusinessOperations;

/**
 * 협동 퀘스트 보상 지급 (game result → player wallet).
 *
 * <p>한 판 · 한 사람당 업무 작업 키 {@code coop:{sessionId}} 하나만 쓴다.
 * 업무 작업 키 유일 제약과 player 행 잠금 때문에 같은 판 보상을 몇 번 불러도, 동시에 불러도
 * 원장은 한 줄만 생기고 다음 호출은 저장된 응답을 그대로 돌려받는다. 금액은 서버가 계산한 결과에서만 온다.
 */
@Service
public class CoopRewards {

    static final String OPERATION = "COOP_REWARD";

    private final JdbcClient db;
    private final BusinessOperations operations;

    public CoopRewards(JdbcClient db, BusinessOperations operations) {
        this.db = db;
        this.operations = operations;
    }

    /** @return 지급 뒤 코인 잔액 */
    @Transactional
    public long pay(UUID sessionId, UUID playerId, int amount) {
        db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(playerId).query(UUID.class).single();
        String request = "coop:" + sessionId + ":" + amount;
        var result = operations.execute(playerId, OPERATION, "coop:" + sessionId, request, 201, op -> {
            long balance = db.sql("UPDATE players SET coin_balance=coin_balance+?,row_version=row_version+1,updated_at=now() WHERE id=? RETURNING coin_balance")
                    .params(amount, playerId).query(Long.class).single();
            db.sql("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id) VALUES(?,?,?,?,'GAME_REWARD',?,?)")
                    .params(UUID.randomUUID(), playerId, amount, balance, sessionId, op).update();
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("operationId", op);
            body.put("sessionId", sessionId);
            body.put("grantedCoins", amount);
            body.put("coinBalance", balance);
            return body;
        });
        return result.body().path("coinBalance").asLong();
    }
}
