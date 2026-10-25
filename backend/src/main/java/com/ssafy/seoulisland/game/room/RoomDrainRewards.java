package com.ssafy.seoulisland.game.room;

import java.util.Map;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.economy.CoinLegType;
import com.ssafy.seoulisland.economy.CoinReasonType;
import com.ssafy.seoulisland.mvp.BusinessOperations;

/**
 * 점검(drain)으로 끝난 판의 참가 보상 (S8, 설계 D-2): 남은 방 참가자마다 기본 코인 {@code app.rooms.drain-reward} (기본 20).
 * 멱등 키 {@code drain:{game}:{room}:{player}} — 같은 방을 두 번 닫아도 한 번만. 회원이 아닌 번호(봇)는 건너뜀.
 */
@Component
public class RoomDrainRewards implements RoomDrain.Rewarder {

    public static final String OPERATION_TYPE = "ROOM_DRAIN_REWARD";

    private final JdbcClient db;
    private final BusinessOperations operations;
    private final TransactionTemplate tx;
    private final long coins;

    public RoomDrainRewards(JdbcClient db, BusinessOperations operations, PlatformTransactionManager txManager,
            @Value("${app.rooms.drain-reward:20}") long coins) {
        this.db = db;
        this.operations = operations;
        this.tx = new TransactionTemplate(txManager);
        this.coins = coins;
    }

    public static String key(String game, UUID room, UUID player) {
        return "drain:" + game + ":" + room + ":" + player;
    }

    @Override
    public void pay(String game, UUID room, UUID player) {
        if (coins <= 0 || player == null) {
            return;
        }
        tx.executeWithoutResult(status -> {
            // 봇 · 손님 번호는 players 에 없다
            if (db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(player).query(UUID.class).optional().isEmpty()) {
                return;
            }
            operations.execute(player, OPERATION_TYPE, key(game, room, player), game + ":" + room, 200, op -> {
                long total = db.sql("UPDATE players SET coin_balance = coin_balance + ?, row_version = row_version + 1, updated_at = now() WHERE id = ? RETURNING coin_balance")
                        .params(coins, player).query(Long.class).single();
                db.sql("""
                        INSERT INTO coin_transactions(id, player_id, amount, balance_after, reason_type, reason_id, business_operation_id, leg_type)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                        """).params(UUID.randomUUID(), player, coins, total, CoinReasonType.GAME_REWARD.name(), room, op,
                        CoinLegType.PRIMARY.name()).update();
                return Map.of("coins", coins, "coinBalance", total);
            });
        });
    }
}
