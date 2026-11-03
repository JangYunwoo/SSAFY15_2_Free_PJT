package com.ssafy.seoulisland.casino;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import com.ssafy.seoulisland.farm.FarmInventory;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;

@Service
public class CasinoSlotService {
    static final int WAGER = 10;
    static final int JACKPOT = WAGER * 100;
    private final JdbcClient db;
    private final BusinessOperations operations;
    private final CasinoWallet wallet;
    private final Island island;
    private final CasinoSlotDraw draw;
    private final boolean enabled;

    public CasinoSlotService(JdbcClient db, BusinessOperations operations, FarmInventory inventory,
            Island island, CasinoSlotDraw draw, @Value("${app.casino.enabled:false}") boolean enabled) {
        this.db = db;
        this.operations = operations;
        this.wallet = new CasinoWallet(db);
        this.island = island;
        this.draw = draw;
        this.enabled = enabled;
    }

    record Spin(UUID id, UUID operation, String key, List<Integer> reels, int wager, int payout, long balance, Instant created) {
        Map<String,Object> view() {
            return Map.of("currency",CasinoChipService.ITEM_CODE,"operationId",operation,"spinId",id,
                    "idempotencyKey",key,"reels",reels,"wager",wager,"payout",payout,
                    "chipBalance",balance,"createdAt",created.toString());
        }
    }

    @Transactional(readOnly=true,isolation=org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public Map<String,Object> status(PlayerPrincipal me) {
        requireInside(me);
        long held = wallet.balance(me.playerId());
        Map<String,Object> result = new LinkedHashMap<>();
        result.put("currency",CasinoChipService.ITEM_CODE);
        result.put("wager",WAGER);
        result.put("jackpot",JACKPOT);
        result.put("symbolCount",10);
        result.put("testRules",false);
        result.put("expectedReturn",expectedReturn());
        result.put("paytable",Map.of("jackpot",JACKPOT,"triple",payout(List.of(0,0,0)),
                "twoSevens",payout(List.of(7,7,0)),"oneSeven",payout(List.of(7,0,0))));
        result.put("chipBalance",held);
        result.put("lastSpin",db.sql("""
                SELECT s.*,b.idempotency_key FROM casino_chip_spins s
                JOIN business_operations b ON b.id=s.business_operation_id
                WHERE s.player_id=? ORDER BY s.created_at DESC,s.id DESC LIMIT 1
                """).param(me.playerId()).query((rs,row)->new Spin(rs.getObject("id",UUID.class),
                        rs.getObject("business_operation_id",UUID.class),rs.getString("idempotency_key"),
                        List.of(rs.getInt("reel_a"),rs.getInt("reel_b"),rs.getInt("reel_c")),
                        rs.getInt("wager"),rs.getInt("payout"),rs.getLong("chip_balance_after"),rs.getTimestamp("created_at").toInstant()).view())
                .optional().orElse(null));
        return result;
    }

    @Transactional
    public BusinessOperations.Result spin(PlayerPrincipal me, String key) {
        requireInside(me);
        UUID player=db.sql("SELECT id FROM players WHERE id=? AND account_id=? FOR UPDATE")
                .params(me.playerId(),me.accountId()).query(UUID.class).optional()
                .orElseThrow(()->new ApiProblem(401,"AUTH_REQUIRED","플레이어를 찾을 수 없습니다."));
        return operations.execute(player,"CASINO_CHIP_SPIN",key,"casino-chip:777:v1:1",201,operation->{
            long held=wallet.balance(player);
            if (held < WAGER)
                throw new ApiProblem(422,"INSUFFICIENT_CHIP","슬롯을 돌리려면 카지노 칩 10개가 필요해요.");
            long pendingRoulette=db.sql("SELECT coalesce(sum(amount::bigint*20),0) FROM casino_roulette_wheel_bets WHERE player_id=? AND payout IS NULL")
                    .param(player).query(Long.class).single();
            if (held-WAGER+JACKPOT+pendingRoulette > Integer.MAX_VALUE)
                throw new ApiProblem(422,"CHIP_LIMIT","당첨금을 보관할 공간이 부족해요. 칩을 먼저 환전해 주세요.");
            List<Integer> reels=draw.next();
            int payout=payout(reels);
            UUID spinId=UUID.randomUUID();
            long after=wallet.change(player,-WAGER,"CASINO_CHIP_SLOT_BET",operation);
            if (payout>0) after=wallet.change(player,payout,"CASINO_CHIP_SLOT_PRIZE",operation);
            Instant created=db.sql("""
                    INSERT INTO casino_chip_spins(id,player_id,business_operation_id,reel_a,reel_b,reel_c,wager,payout,chip_balance_after,created_at)
                    VALUES(?,?,?,?,?,?,?,?,?,clock_timestamp()) RETURNING created_at
                    """).params(spinId,player,operation,reels.get(0),reels.get(1),reels.get(2),WAGER,payout,after)
                    .query((rs,row)->rs.getTimestamp(1).toInstant()).single();
            return new Spin(spinId,operation,key,reels,WAGER,payout,after,created).view();
        });
    }

    static int payout(List<Integer> reels) {
        long amount = CasinoRules.payout(reels);
        return amount == CasinoRules.JACKPOT ? JACKPOT : Math.toIntExact(amount * WAGER / CasinoRules.WAGER);
    }

    static double expectedReturn() {
        long total = 0;
        for (int a=0; a<10; a++) for (int b=0; b<10; b++) for (int c=0; c<10; c++)
            total += payout(List.of(a,b,c));
        return total / (1000.0 * WAGER);
    }

    private void requireInside(PlayerPrincipal me) {
        if (!enabled) throw new ApiProblem(503,"CASINO_DISABLED","카지노가 잠시 닫혔어요.");
        if (!island.atPokerCasino(me.accountId())) throw new ApiProblem(403,"CASINO_TOO_FAR","카지노 안에서 슬롯머신을 이용해 주세요.");
    }
}
