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

/**
 * 카지노 칩 escrow 원장 (서버 다듬기 S8, 설계 D-3) — 표 {@code casino_escrows}.
 *
 * <ul>
 *   <li>{@link #open}: 테이블에 앉을 때. 같은 트랜잭션에서 바이인 냥 차감(CASINO_BET) + OPEN 줄. 같은 키면 다시 하지 않음</li>
 *   <li>{@link #confirm}: 판이 끝날 때마다 확정 칩</li>
 *   <li>{@link #settle}: 일어나기 · 테이블 닫힘. 남은 칩만큼 냥(CASINO_PRIZE). OPEN → SETTLED 한 번만</li>
 *   <li>{@link #refundOpen}: 기동 때 이 프로세스 색의 OPEN 줄 = 죽기 전 테이블. 바이인 + 마지막 확정 칩 차이를 돌려줌 (REFUNDED)</li>
 * </ul>
 * 칩 → 냥은 바이인 비율 그대로 ({@code 칩 × 바이인 ÷ 바이인 칩}). 바이인이 0(지금 포커: 무료 칩 1,000)이면 냥은 움직이지 않고 줄만 남는다.
 */
@Component
public class CasinoEscrow {

    private static final Logger log = LoggerFactory.getLogger(CasinoEscrow.class);

    private final JdbcClient db;
    private final TransactionTemplate tx;
    private final RoomDrain drain;

    public CasinoEscrow(JdbcClient db, PlatformTransactionManager txManager, RoomDrain drain) {
        this.db = db;
        this.tx = new TransactionTemplate(txManager);
        this.drain = drain;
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
                    INSERT INTO casino_escrows(id,idempotency_key,game,table_id,player_id,session_id,instance,buy_in,buy_in_chips,confirmed_chips)
                    VALUES(?,?,?,?,?,?,?,?,?,?)
                    """).params(id, key, game, table, player, session, drain.instance(), buyIn, chips, chips).update();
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

    /** 판이 끝남: 확정 칩 */
    public void confirm(String key, int chips) {
        db.sql("UPDATE casino_escrows SET confirmed_chips=?,updated_at=now() WHERE idempotency_key=? AND status='OPEN'")
                .params(Math.max(0, chips), key).update();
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
        var row = db.sql("""
                UPDATE casino_escrows SET status=?,final_chips=?,payout=0,settled_at=now(),updated_at=now()
                WHERE idempotency_key=? AND status='OPEN'
                RETURNING id,player_id,buy_in,buy_in_chips
                """).params(to, Math.max(0, chips), key).query(new ColumnMapRowMapper()).optional();
        if (row.isEmpty()) {
            return null;
        }
        UUID id = (UUID) row.get().get("id");
        UUID player = (UUID) row.get().get("player_id");
        long payout = value(((Number) row.get().get("buy_in")).longValue(), ((Number) row.get().get("buy_in_chips")).intValue(), chips);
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
