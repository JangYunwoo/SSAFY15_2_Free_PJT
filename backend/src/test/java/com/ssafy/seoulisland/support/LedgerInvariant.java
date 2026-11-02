package com.ssafy.seoulisland.support;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;

/**
 * 원장 · 잔액 불변식 (11번 문서 5-3). 부동산 · 대출 악용 테스트가 끝에 부른다.
 *
 * <ol>
 *   <li>잔액 ≥ 0</li>
 *   <li>표시 시점(테스트가 잔액을 직접 바꾼 뒤) 잔액 + 그 뒤 원장 합 = 지금 잔액</li>
 *   <li>한 업무 작업 안에 PROPERTY_BUY · PROPERTY_SELL · LOAN_DISBURSE 는 많아야 1건씩</li>
 *   <li>그 플레이어가 거친 필지마다 풀리지 않은 보유는 많아야 1건, BURNED 인 그의 부동산은 모두 released_at 이 있음</li>
 *   <li>그의 ACTIVE 대출 담보는 모두 풀리지 않은 집</li>
 * </ol>
 */
public final class LedgerInvariant {
    private LedgerInvariant() {}

    /** 잔액과 지금까지의 원장 합을 적어 둔다. 테스트가 잔액을 직접 바꿀 때마다 다시 잡는다. */
    public record Mark(UUID player, long balance, long ledgerSum) {}

    public static Mark mark(JdbcClient db, UUID player) {
        return new Mark(player, balance(db, player), ledgerSum(db, player));
    }

    public static void check(JdbcClient db, Mark mark) {
        UUID p = mark.player();
        long now = balance(db, p);
        assertThat(now).as("잔액 음수 아님").isGreaterThanOrEqualTo(0);
        assertThat(now - mark.balance()).as("잔액 변화 = 표시 뒤 원장 합").isEqualTo(ledgerSum(db, p) - mark.ledgerSum());
        assertThat(count(db, """
                SELECT count(*) FROM (
                    SELECT business_operation_id, reason_type FROM coin_transactions
                    WHERE player_id=? AND business_operation_id IS NOT NULL AND reason_type IN ('PROPERTY_BUY','PROPERTY_SELL','LOAN_DISBURSE')
                    GROUP BY business_operation_id, reason_type HAVING count(*) > 1) d
                """, p)).as("한 작업에 구매 · 판매 · 대출 지급은 1건씩").isZero();
        assertThat(count(db, """
                SELECT count(*) FROM (
                    SELECT pi.parcel_id FROM property_instances pi
                    WHERE pi.released_at IS NULL AND pi.parcel_id IN (
                        SELECT pi2.parcel_id FROM property_instances pi2 JOIN owned_assets oa ON oa.id=pi2.owned_asset_id WHERE oa.owner_player_id=?)
                    GROUP BY pi.parcel_id HAVING count(*) > 1) d
                """, p)).as("필지 하나에 풀리지 않은 보유 1건").isZero();
        assertThat(count(db, """
                SELECT count(*) FROM owned_assets oa JOIN property_instances pi ON pi.owned_asset_id=oa.id
                WHERE oa.owner_player_id=? AND oa.lifecycle_status='BURNED' AND pi.released_at IS NULL
                """, p)).as("BURNED 부동산은 풀림").isZero();
        assertThat(count(db, """
                SELECT count(*) FROM loans l
                LEFT JOIN property_instances pi ON pi.owned_asset_id=l.collateral_asset_id AND pi.released_at IS NULL
                WHERE l.player_id=? AND l.status='ACTIVE' AND pi.owned_asset_id IS NULL
                """, p)).as("ACTIVE 대출 담보는 풀리지 않은 집").isZero();
    }

    private static long balance(JdbcClient db, UUID p) {
        return db.sql("SELECT coin_balance FROM players WHERE id=?").param(p).query(Long.class).single();
    }

    private static long ledgerSum(JdbcClient db, UUID p) {
        return count(db, "SELECT COALESCE(sum(amount),0) FROM coin_transactions WHERE player_id=?", p);
    }

    private static long count(JdbcClient db, String sql, UUID p) {
        return db.sql(sql).param(p).query(Long.class).single();
    }
}
