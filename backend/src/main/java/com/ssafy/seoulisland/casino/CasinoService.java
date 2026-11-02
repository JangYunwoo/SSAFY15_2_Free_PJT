package com.ssafy.seoulisland.casino;

import java.security.SecureRandom;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;

/** 서버가 릴을 뽑고 냥 원장을 한 트랜잭션으로 기록한다. 클라이언트 결과는 받지 않는다. */
@Service
public class CasinoService {
    private static final SecureRandom RANDOM = new SecureRandom();
    private final JdbcClient db;
    private final BusinessOperations operations;
    private final Island island;
    private final boolean enabled;
    private final CasinoDailyLossCap lossCap;

    public CasinoService(JdbcClient db, BusinessOperations operations, Island island,
            @Value("${app.casino.enabled:false}") boolean enabled, CasinoDailyLossCap lossCap) {
        this.lossCap = lossCap;
        this.db = db;
        this.operations = operations;
        this.island = island;
        this.enabled = enabled;
    }

    public Map<String, Object> status() {
        requireEnabled();
        return Map.of("wager", CasinoRules.WAGER, "jackpot", CasinoRules.JACKPOT, "symbolCount", 10,
                "testRules", false, "expectedReturn", CasinoRules.expectedReturn());
    }

    @Transactional
    public BusinessOperations.Result spin(UUID account, String key) {
        requireEnabled();
        requireInsideCasino(account);
        UUID player = db.sql("SELECT id FROM players WHERE account_id=? FOR UPDATE").param(account).query(UUID.class).optional()
                .orElseThrow(() -> new ApiProblem(401, "AUTH_REQUIRED", "플레이어를 찾을 수 없습니다."));
        return operations.execute(player, "CASINO_SPIN", key, "casino:777:v1:100", 201, operation -> {
            long balance = db.sql("SELECT coin_balance FROM players WHERE id=?").param(player).query(Long.class).single();
            if (balance < CasinoRules.WAGER)
                throw new ApiProblem(422, "INSUFFICIENT_COIN", "냥이 모자랍니다.",
                        Map.of("wager", CasinoRules.WAGER, "coinBalance", balance));
            if (lossCap != null) lossCap.requireRoom(player, CasinoRules.WAGER, java.time.Instant.now());

            List<Integer> reels = List.of(RANDOM.nextInt(10), RANDOM.nextInt(10), RANDOM.nextInt(10));
            long payout = CasinoRules.payout(reels);
            UUID spinId = UUID.randomUUID();
            long afterBet = balance - CasinoRules.WAGER;
            long after = afterBet + payout;
            db.sql("UPDATE players SET coin_balance=?,row_version=row_version+1,updated_at=now() WHERE id=?")
                    .params(after, player).update();
            db.sql("INSERT INTO casino_spins(id,player_id,business_operation_id,reel_a,reel_b,reel_c,wager,payout) VALUES(?,?,?,?,?,?,?,?)")
                    .params(spinId, player, operation, reels.get(0), reels.get(1), reels.get(2), CasinoRules.WAGER, payout).update();
            db.sql("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id) VALUES(?,?,?,?,'CASINO_BET',?,?)")
                    .params(UUID.randomUUID(), player, -CasinoRules.WAGER, afterBet, spinId, operation).update();
            if (payout > 0) {
                db.sql("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id,leg_type) VALUES(?,?,?,?,'CASINO_PRIZE',?,?,'PRIZE_CREDIT')")
                        .params(UUID.randomUUID(), player, payout, after, spinId, operation).update();
                // DB 커밋 전에는 당첨 소식을 내보내지 않는다. 멱등 재시도 때는 이 콜백이 등록되지 않는다.
                if (payout >= CasinoRules.JACKPOT) TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                    @Override public void afterCommit() { island.announceGangwonJackpot(account, payout); }
                });
            }
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("operationId", operation);
            body.put("spinId", spinId);
            body.put("reels", reels);
            body.put("wager", CasinoRules.WAGER);
            body.put("payout", payout);
            body.put("coinBalance", after);
            return body;
        });
    }

    private void requireEnabled() {
        if (!enabled) throw new ApiProblem(503, "CASINO_DISABLED", "카지노는 현재 개발 테스트에서만 열려 있어요.");
    }

    void requireInsideCasino(UUID account) {
        if (!island.atPokerCasino(account))
            throw new ApiProblem(403, "CASINO_TOO_FAR", "강원 아일랜드 카지노 안에서 이용해 주세요.");
    }
}
