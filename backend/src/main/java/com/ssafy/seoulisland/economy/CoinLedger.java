package com.ssafy.seoulisland.economy;

import java.time.Instant;
import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 냥 잔액을 바꾸는 단 하나의 길 (13번 9-2). 잔액은 조건부 증감으로만 바꾸고, 같은 자리에서 원장({@code coin_transactions})과
 * 수입 원장({@code income_events}, 수입원이 있을 때)을 함께 쓴다. {@code SET coin_balance = ?} 덮어쓰기는 쓰지 않는다.
 *
 * <p>호출자는 같은 트랜잭션에서 그 플레이어의 {@code players} 행을 먼저 {@code FOR UPDATE} 로 잠가야 한다
 * (한 사람의 돈 동작을 한 줄로 세우고, 잔액 확인 · 한도 · 피로도 계산이 같은 값을 보게).
 * 잠금이 없어도 차감은 {@code WHERE coin_balance >= ?} 조건이라 음수 잔액이나 DB CHECK 위반(500)으로 새지 않는다.
 *
 * <p>새 · 고친 돈 경로는 이 클래스를 쓴다. 옛 경로 목록은 {@code NoDirectCoinBalanceWriteTest} 가 들고 있고 고칠 때마다 줄인다.
 */
@Component
public class CoinLedger {
    private final JdbcClient db;
    private final IncomeFatigue income;

    public CoinLedger(JdbcClient db, IncomeFatigue income) {
        this.db = db;
        this.income = income;
    }

    /**
     * 차감. 잔액이 모자라면 422 {@code INSUFFICIENT_COIN} {@code {price, coinBalance}} (아무것도 바꾸지 않음).
     *
     * @param reasonId  원장의 사유 대상 (가리킬 것이 없으면 작업 id)
     * @param operation {@code business_operations.id} (없으면 null)
     * @return 차감 뒤 잔액
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public long debit(UUID player, long amount, CoinReasonType reason, UUID reasonId, UUID operation, CoinLegType leg) {
        if (amount <= 0) throw new IllegalArgumentException("차감 금액은 양수여야 합니다: " + amount);
        Long after = db.sql("""
                UPDATE players SET coin_balance = coin_balance - ?, row_version = row_version + 1, updated_at = now()
                WHERE id = ? AND coin_balance >= ? RETURNING coin_balance
                """).params(amount, player, amount).query(Long.class).optional().orElse(null);
        if (after == null) {
            Long balance = db.sql("SELECT coin_balance FROM players WHERE id = ?").param(player).query(Long.class).optional()
                    .orElseThrow(() -> new ApiProblem(401, "AUTH_REQUIRED", "플레이어를 찾을 수 없습니다."));
            throw new ApiProblem(422, "INSUFFICIENT_COIN", "냥이 모자라요.", Map.of("price", amount, "coinBalance", balance));
        }
        write(player, -amount, after, reason, reasonId, operation, leg);
        return after;
    }

    /** 지급 (수입 원장 없이: 환불 · 되돌림 · 이동 등). @return 지급 뒤 잔액 */
    @Transactional(propagation = Propagation.MANDATORY)
    public long credit(UUID player, long amount, CoinReasonType reason, UUID reasonId, UUID operation, CoinLegType leg) {
        return credit(player, amount, reason, reasonId, operation, leg, null, Instant.now());
    }

    /**
     * 지급 + 수입 원장. {@code source} 가 있으면 {@code income_events} 에 (기준 = 지급 = amount, 100%) 한 건을 같이 쓴다.
     * 피로도 · 한도로 깎은 금액을 쓰는 경로는 깎은 뒤의 금액을 넘기고 기준 금액 기록은 {@link IncomeFatigue#record} 를 직접 쓴다.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public long credit(UUID player, long amount, CoinReasonType reason, UUID reasonId, UUID operation, CoinLegType leg,
            IncomeSource source, Instant now) {
        if (amount <= 0) throw new IllegalArgumentException("지급 금액은 양수여야 합니다: " + amount);
        Long after = db.sql("""
                UPDATE players SET coin_balance = coin_balance + ?, row_version = row_version + 1, updated_at = now()
                WHERE id = ? RETURNING coin_balance
                """).params(amount, player).query(Long.class).optional()
                .orElseThrow(() -> new ApiProblem(401, "AUTH_REQUIRED", "플레이어를 찾을 수 없습니다."));
        write(player, amount, after, reason, reasonId, operation, leg);
        if (source != null) income.record(player, source, amount, amount, IncomeFatigue.FULL_BPS, now);
        return after;
    }

    private void write(UUID player, long amount, long after, CoinReasonType reason, UUID reasonId, UUID operation, CoinLegType leg) {
        db.sql("""
                INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id,leg_type)
                VALUES(?,?,?,?,?,?,?,?)
                """).params(UUID.randomUUID(), player, amount, after, reason.name(), reasonId, operation,
                (leg == null ? CoinLegType.PRIMARY : leg).name()).update();
    }

    /** Marketplace supplement; never changes the buyer's payment or the conserved trade amounts. Returns the extra paid. */
    @Transactional(propagation = Propagation.MANDATORY)
    public long creditDevelopmentBonus(UUID player, long base, CoinReasonType earnedReason, UUID reasonId, UUID operation) {
        long bonus = DevelopmentIncomeBonus.apply(db, player, earnedReason, base) - base;
        if (bonus > 0) credit(player, bonus, CoinReasonType.DEVELOPMENT_INCOME_BONUS, reasonId, operation, CoinLegType.DEVELOPMENT_BONUS);
        return bonus;
    }
}
