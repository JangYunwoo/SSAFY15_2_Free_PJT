package com.ssafy.seoulisland.casino;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.farm.FarmInventory;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;

/** The cashier and every casino game share one persisted chip balance. */
@Service
public class CasinoChipService {
    public static final String ITEM_CODE = "CASINO_CHIP";
    public static final int NYANG_PER_CHIP = 100;
    private static final int MAX_PER_EXCHANGE = 1_000_000;

    private final JdbcClient db;
    private final BusinessOperations operations;
    private final FarmInventory inventory;
    private final Island island;
    private final CasinoWallet wallet;
    private final CasinoDailyLossCap lossCap;

    public CasinoChipService(JdbcClient db, BusinessOperations operations, FarmInventory inventory, Island island,
            CasinoDailyLossCap lossCap) {
        this.db = db;
        this.lossCap = lossCap;
        this.wallet = new CasinoWallet(db);
        this.operations = operations;
        this.inventory = inventory;
        this.island = island;
    }

    public record ExchangeRequest(String direction, int quantity) {}

    @Transactional(readOnly = true)
    public Map<String, Object> balance(PlayerPrincipal me) {
        requireCasino(me);
        UUID player = player(me, false);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("coinBalance", coins(player));
        out.put("chipBalance", chips(player));
        out.put("nyangPerChip", NYANG_PER_CHIP);
        out.put("dailyLoss", lossCap.view(player, Instant.now()));
        return out;
    }

    @Transactional
    public BusinessOperations.Result exchange(PlayerPrincipal me, ExchangeRequest request, String key) {
        requireCasino(me);
        if (request == null || !("BUY".equals(request.direction()) || "SELL".equals(request.direction())))
            throw new ApiProblem(400, "INVALID_DIRECTION", "환전 방향을 선택해 주세요.");
        int quantity = request.quantity();
        if (quantity < 1 || quantity > MAX_PER_EXCHANGE)
            throw new ApiProblem(400, "INVALID_QUANTITY", "칩은 한 번에 1~1,000,000개 환전할 수 있어요.");
        UUID player = player(me, true);
        String direction = request.direction();
        return operations.execute(player, "CASINO_CHIP_EXCHANGE", key,
                "casino-chip:v1:" + direction + ":" + quantity, 200, operation -> {
                    long amount = Math.multiplyExact((long) quantity, NYANG_PER_CHIP);
                    long held = chips(player);
                    long balance;
                    long after;
                    if ("BUY".equals(direction)) {
                        long pendingPayout = db.sql("SELECT coalesce(sum(amount::bigint*20),0) FROM casino_roulette_wheel_bets WHERE player_id=? AND payout IS NULL")
                                .param(player).query(Long.class).single();
                        if ((long) held + quantity + pendingPayout > Integer.MAX_VALUE)
                            throw new ApiProblem(422, "CHIP_LIMIT", "가방에 더 많은 칩을 보관할 수 없어요.");
                        lossCap.requireRoom(player, amount, Instant.now());
                        balance = inventory.debit(player, amount, "CASINO_CHIP_BUY", operation, operation);
                        after = wallet.change(player, quantity, "CASINO_CHIP_BUY", operation);
                    } else {
                        if (held < quantity) throw new ApiProblem(422, "INSUFFICIENT_CHIP", "카지노 칩이 모자라요.");
                        lossCap.requireCashable(player, quantity);
                        after = wallet.change(player, -quantity, "CASINO_CHIP_SELL", operation);
                        balance = inventory.credit(player, amount, "CASINO_CHIP_SELL", operation, operation);
                    }
                    return Map.of("direction", direction, "quantity", quantity, "coinBalance", balance,
                            "chipBalance", after, "nyangPerChip", NYANG_PER_CHIP);
                });
    }

    private void requireCasino(PlayerPrincipal me) {
        if (!island.atPokerCasino(me.accountId()))
            throw new ApiProblem(403, "NOT_AT_CASINO", "카지노 안 환전 창구에서 이용해 주세요.");
    }

    private UUID player(PlayerPrincipal me, boolean lock) {
        return db.sql("SELECT id FROM players WHERE id=? AND account_id=?" + (lock ? " FOR UPDATE" : ""))
                .params(me.playerId(), me.accountId()).query(UUID.class).optional()
                .orElseThrow(() -> new ApiProblem(401, "AUTH_REQUIRED", "플레이어를 찾을 수 없습니다."));
    }

    private long coins(UUID player) {
        return db.sql("SELECT coin_balance FROM players WHERE id=?").param(player).query(Long.class).single();
    }

    private long chips(UUID player) { return wallet.balance(player); }
}
