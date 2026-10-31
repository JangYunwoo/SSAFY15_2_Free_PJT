package com.ssafy.seoulisland.casino;

import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import com.ssafy.seoulisland.mvp.ApiProblem;

/** All callers hold the player lock inside their business operation transaction. */
public final class CasinoWallet {
    private final JdbcClient db;

    public CasinoWallet(JdbcClient db) { this.db = db; }

    public long balance(UUID player) {
        return db.sql("SELECT balance FROM casino_lounge_wallets WHERE player_id=?")
                .param(player).query(Long.class).optional().orElse(0L);
    }

    public long change(UUID player, long amount, String reason, UUID operation) {
        db.sql("INSERT INTO casino_lounge_wallets(player_id,balance,last_grant_date) VALUES(?,0,(now() AT TIME ZONE 'Asia/Seoul')::date) ON CONFLICT(player_id) DO NOTHING")
                .param(player).update();
        long held = db.sql("SELECT balance FROM casino_lounge_wallets WHERE player_id=? FOR UPDATE")
                .param(player).query(Long.class).single();
        long after = Math.addExact(held, amount);
        if (after < 0) throw new ApiProblem(422, "INSUFFICIENT_CHIP", "카지노 칩이 모자라요.");
        db.sql("UPDATE casino_lounge_wallets SET balance=? WHERE player_id=?").params(after, player).update();
        db.sql("INSERT INTO casino_lounge_ledger(id,player_id,operation_id,reason,amount,balance_after) VALUES(?,?,?,?,?,?)")
                .params(UUID.randomUUID(), player, operation, reason, amount, after).update();
        return after;
    }
}
