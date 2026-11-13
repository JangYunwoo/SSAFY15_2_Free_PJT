package com.ssafy.seoulisland.casino;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.ColumnMapRowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.game.room.RoomDrain;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;

/**
 * 포커 자리의 예치 원장. 기존 COIN 줄과 새 LOUNGE_CHIP 줄을 같은 상태 전이로 정산한다.
 *
 * <ul>
 *   <li>{@link #openLounge}: 사람 좌석마다 공용 카지노 칩 예치. 지갑과 원장을 한 트랜잭션에서 기록한다.</li>
 *   <li>{@link #open}: 이전 COIN 줄의 호환 경로.</li>
 *   <li>{@link #confirm}: 판이 끝날 때마다 확정 칩</li>
 *   <li>{@link #settle}: 일어나기 · 테이블 닫힘. 남은 칩만큼 냥(CASINO_PRIZE). OPEN → SETTLED 한 번만</li>
 *   <li>{@link #refundOpen}: 기동 때 이 프로세스 색의 OPEN 줄 = 죽기 전 테이블. 바이인 + 마지막 확정 칩 차이를 돌려줌 (REFUNDED)</li>
 * </ul>
 * 예전 COIN 줄만 바이인 비율로 환산한다. 새 카지노 칩 줄은 1 칩을 1 칩으로 돌려준다.
 */
@Component
public class CasinoEscrow {

    private static final Logger log = LoggerFactory.getLogger(CasinoEscrow.class);

    private final JdbcClient db;
    private final TransactionTemplate tx;
    private final RoomDrain drain;
    private final BusinessOperations operations;

    public CasinoEscrow(JdbcClient db, PlatformTransactionManager txManager, RoomDrain drain, BusinessOperations operations) {
        this.db = db;
        this.tx = new TransactionTemplate(txManager);
        this.drain = drain;
        this.operations = operations;
    }



    /** 멱등 키: casino:{table}:{seat}:{session} (seat = 앉은 사람) */
    public static String key(UUID table, UUID seat, UUID session) {
        return "casino:" + table + ":" + seat + ":" + session;
    }

    /** 칩 → 냥 */
    static long value(long buyIn, int buyInChips, int chips) {
        return buyIn <= 0 || buyInChips <= 0 ? 0 : Math.max(0, chips) * buyIn / buyInChips;
    }

    /** 앉기: 바이인을 잡아 둔다. 냥이 모자라면 422 INSUFFICIENT_COIN */
    public String open(String game, UUID table, UUID player, UUID session, int chips, long buyIn) {
        return openCoin(game, table, player, session, chips, buyIn, false);
    }

    public String openPokerCoin(UUID table, UUID player, UUID session, int amount) {
        return openCoin("poker", table, player, session, amount, amount, true);
    }

    private String openCoin(String game, UUID table, UUID player, UUID session, int chips, long buyIn, boolean fee) {
        String key = key(table, player, session);
        tx.executeWithoutResult(status -> {
            long balance = db.sql("SELECT coin_balance FROM players WHERE id=? FOR UPDATE").param(player).query(Long.class).single();
            if (db.sql("SELECT 1 FROM casino_escrows WHERE idempotency_key=?").param(key).query(Integer.class).optional().isPresent()) {
                return;
            }
            if (balance < buyIn) {
                throw new ApiProblem(422, "INSUFFICIENT_COIN", "냥이 모자랍니다.", Map.of("buyIn", buyIn, "coinBalance", balance));
            }
            UUID id = UUID.randomUUID();
            db.sql("""
                    INSERT INTO casino_escrows(id,idempotency_key,game,table_id,player_id,session_id,instance,buy_in,buy_in_chips,confirmed_chips,poker_coin_fee)
                    VALUES(?,?,?,?,?,?,?,?,?,?,?)
                    """).params(id, key, game, table, player, session, drain.instance(), buyIn, chips, chips, fee).update();
            if (buyIn > 0) {
                long after = balance - buyIn;
                db.sql("UPDATE players SET coin_balance=?,row_version=row_version+1,updated_at=now() WHERE id=?").params(after, player).update();
                db.sql("""
                        INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id)
                        VALUES(?,?,?,?,'CASINO_BET',?)
                        """).params(UUID.randomUUID(), player, -buyIn, after, id).update();
            }
        });
        return key;
    }

    /** Reserve one real lounge-chip stack. The escrow key remains stable across retries. */
    public String openLounge(String game, UUID table, UUID player, UUID session, int chips) {
        String key = key(table, player, session);
        tx.executeWithoutResult(status -> {
            db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(player).query(UUID.class).single();
            operations.execute(player, "POKER_BUYIN", table + ":" + session, key + ":" + chips, 200, op -> {
                if (db.sql("SELECT 1 FROM casino_escrows WHERE idempotency_key=?").param(key).query(Integer.class).optional().isPresent()) return Map.of("key",key);
                db.sql("INSERT INTO casino_lounge_wallets(player_id,balance,last_grant_date) VALUES(?,0,CURRENT_DATE) ON CONFLICT(player_id) DO NOTHING").param(player).update();
                long after = changeLounge(player, -chips, op, "POKER_BUYIN");
                db.sql("""
                    INSERT INTO casino_escrows(id,idempotency_key,game,table_id,player_id,session_id,instance,buy_in,buy_in_chips,confirmed_chips,currency)
                    VALUES(?,?,?,?,?,?,?,?,?,?,'LOUNGE_CHIP')
                    """).params(UUID.randomUUID(),key,game,table,player,session,drain.instance(),chips,chips,chips).update();
                return Map.of("key",key,"balance",after);
            });
        });
        return key;
    }

    private long changeLounge(UUID player, long delta, UUID op, String reason) {
        long balance = db.sql("SELECT balance FROM casino_lounge_wallets WHERE player_id=? FOR UPDATE").param(player).query(Long.class).optional()
            .orElseThrow(() -> new ApiProblem(409,"LOUNGE_NOT_ENTERED","먼저 카지노 로비에 입장해 주세요."));
        long after = Math.addExact(balance,delta);
        if (after < 0) throw new ApiProblem(422,"INSUFFICIENT_CHIPS","카지노 칩이 부족해요.");
        db.sql("UPDATE casino_lounge_wallets SET balance=? WHERE player_id=?").params(after,player).update();
        db.sql("INSERT INTO casino_lounge_ledger(id,player_id,operation_id,reason,amount,balance_after) VALUES(?,?,?,?,?,?)")
            .params(UUID.randomUUID(),player,op,reason,delta,after).update();
        return after;
    }

    public long loungeBalance(UUID player) {
        return db.sql("SELECT balance FROM casino_lounge_wallets WHERE player_id=?").param(player).query(Long.class).optional().orElse(0L);
    }

    public long coinBalance(UUID player) {
        return db.sql("SELECT coin_balance FROM players WHERE id=?").param(player).query(Long.class).single();
    }

    public record Reservation(UUID table, UUID player, UUID session, int chips) {}

    /** A new set reserves every eligible human atomically; a concurrent exchange cannot partially seat a set. */
    public void reserveSet(List<Reservation> seats) {
        tx.executeWithoutResult(status -> seats.stream().sorted(java.util.Comparator.comparing(Reservation::player))
            .forEach(s -> openLounge("poker",s.table(),s.player(),s.session(),s.chips())));
    }

    public void reserveCoinSet(List<Reservation> seats) {
        tx.executeWithoutResult(status -> seats.stream().sorted(java.util.Comparator.comparing(Reservation::player))
            .forEach(s -> openPokerCoin(s.table(), s.player(), s.session(), s.chips())));
    }

    public void replacePokerCoinSet(Map<String,Integer> previous,List<Reservation> replacements) {
        replacePokerSet(previous,replacements,"COIN");
    }

    public void replacePokerSet(Map<String,Integer> previous,List<Reservation> replacements,String currency) {
        tx.executeWithoutResult(status -> {
            replacements.stream().map(Reservation::player).distinct().sorted().forEach(p -> db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(p).query(UUID.class).single());
            previous.entrySet().stream().sorted(Map.Entry.comparingByKey()).forEach(row -> {
                if (close(row.getKey(), "SETTLED", row.getValue()) == null) throw new IllegalStateException("포커 예치를 찾을 수 없어요");
            });
            replacements.stream().sorted(java.util.Comparator.comparing(Reservation::player))
                .forEach(s -> { if ("LOUNGE_CHIP".equals(currency)) openLounge("poker",s.table(),s.player(),s.session(),s.chips()); else openPokerCoin(s.table(), s.player(), s.session(), s.chips()); });
        });
    }

    /** 판이 끝남: 확정 칩 */
    public void confirm(String key, int chips) {
        db.sql("UPDATE casino_escrows SET confirmed_chips=?,updated_at=now() WHERE idempotency_key=? AND status='OPEN'")
                .params(Math.max(0, chips), key).update();
    }

    public void confirmSet(Map<String,Integer> stacks) {
        tx.executeWithoutResult(status -> stacks.entrySet().stream().sorted(Map.Entry.comparingByKey()).forEach(row -> confirm(row.getKey(),row.getValue())));
    }

    /** 일어나기 · 테이블 닫힘: 남은 칩을 냥으로. 이미 정산했으면 0 */
    public long settle(String key, int chips) {
        Long paid = tx.execute(status -> close(key, "SETTLED", chips));
        return paid == null ? 0 : paid;
    }

    /** 기동: 이 프로세스 색의 OPEN 줄을 바이인 + 마지막 확정 칩 차이로 돌려준다 */
    @EventListener(ApplicationReadyEvent.class)
    public int refundOpen() {
        List<Map<String, Object>> open = db.sql("SELECT idempotency_key,confirmed_chips FROM casino_escrows WHERE status='OPEN' AND instance=? ORDER BY created_at")
                .param(drain.instance()).query(new ColumnMapRowMapper()).list();
        int n = 0;
        for (Map<String, Object> row : open) {
            String key = (String) row.get("idempotency_key");
            int chips = ((Number) row.get("confirmed_chips")).intValue();
            try {
                if (tx.execute(status -> close(key, "REFUNDED", chips)) != null) {
                    n++;
                }
            } catch (RuntimeException e) {
                log.warn("카지노 escrow 돌려주기 실패 key={}", key, e);
            }
        }
        if (n > 0) {
            log.info("카지노 escrow: 지난 프로세스의 열린 자리 {}개를 돌려줬어요", n);
        }
        return n;
    }

    /** OPEN → SETTLED | REFUNDED 한 번만. 바뀌었으면 지급액, 이미 닫혔으면 null */
    private Long close(String key, String to, int chips) {
        var kind = db.sql("SELECT currency,player_id,status,game FROM casino_escrows WHERE idempotency_key=?").param(key).query(new ColumnMapRowMapper()).optional();
        if (kind.isPresent() && "LOUNGE_CHIP".equals(kind.get().get("currency"))) {
            if (!"OPEN".equals(kind.get().get("status"))) return null;
            UUID player = (UUID) kind.get().get("player_id");
            db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(player).query(UUID.class).single();
            if (!db.sql("SELECT status FROM casino_escrows WHERE idempotency_key=?").param(key).query(String.class).single().equals("OPEN")) return null;
            String operationKey = "poker-" + key.substring(key.lastIndexOf(':') + 1) + ("REFUNDED".equals(to) ? "-refund" : "-settle");
            var result = operations.execute(player,"POKER_SETTLEMENT",operationKey,key+":"+to+":"+chips,200,op -> {
                var row = db.sql("""
                    UPDATE casino_escrows SET status=?,final_chips=?,payout=0,settled_at=now(),updated_at=now()
                    WHERE idempotency_key=? AND status='OPEN' RETURNING id,buy_in,buy_in_chips
                    """).params(to,Math.max(0,chips),key).query(new ColumnMapRowMapper()).optional();
                if (row.isEmpty()) return Map.of("paid",0L);
                UUID id = (UUID) row.get().get("id");
                long gross = value(((Number)row.get().get("buy_in")).longValue(),((Number)row.get().get("buy_in_chips")).intValue(),chips);
                long fee = "marble".equals(kind.get().get("game")) ? 0 : CasinoDealerFee.amount(((Number)row.get().get("buy_in_chips")).longValue(),gross);
                long payout = gross-fee;
                db.sql("UPDATE casino_escrows SET payout=? WHERE id=?").params(payout,id).update();
                if (gross > 0) changeLounge(player,gross,op,"POKER_SETTLEMENT");
                if (fee > 0) changeLounge(player,-fee,op,"DEALER_FEE");
                return Map.of("paid",payout);
            });
            return result.body().get("paid").asLong();
        }
        var row = db.sql("""
                UPDATE casino_escrows SET status=?,final_chips=?,payout=0,settled_at=now(),updated_at=now()
                WHERE idempotency_key=? AND status='OPEN'
                RETURNING id,player_id,buy_in,buy_in_chips,poker_coin_fee
                """).params(to, Math.max(0, chips), key).query(new ColumnMapRowMapper()).optional();
        if (row.isEmpty()) {
            return null;
        }
        UUID id = (UUID) row.get().get("id");
        UUID player = (UUID) row.get().get("player_id");
        long buyIn = ((Number) row.get().get("buy_in")).longValue();
        long gross = value(buyIn, ((Number) row.get().get("buy_in_chips")).intValue(), chips);
        long payout = gross - (Boolean.TRUE.equals(row.get().get("poker_coin_fee")) ? CasinoDealerFee.amount(buyIn, gross) : 0);
        if (payout > 0) {
            db.sql("UPDATE casino_escrows SET payout=? WHERE id=?").params(payout, id).update();
            long after = db.sql("UPDATE players SET coin_balance=coin_balance+?,row_version=row_version+1,updated_at=now() WHERE id=? RETURNING coin_balance")
                    .params(payout, player).query(Long.class).single();
            db.sql("""
                    INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,leg_type)
                    VALUES(?,?,?,?,'CASINO_PRIZE',?,'PRIZE_CREDIT')
                    """).params(UUID.randomUUID(), player, payout, after, id).update();
        }
        return payout;
    }
}
