package com.ssafy.seoulisland.economy;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * 순자산 = 현금 + 집(보유 부동산 매입가) + 차(구매한 차종 모델 값) + 추가 자산(사업 등) − 남은 대출(원금 + 이자).
 *
 * <p>2번작업 4단계: 대출로 산 자산은 대출 잔액이 빠지므로 순자산이 늘지 않는다 — 대출만으로 최종 조건을 우회하지 못한다.
 * 자산은 시세가 아니라 실제로 낸 값(매입가 · 구매가)으로 센다 (시세 조작 · 자전거래로 부풀리지 못하게).
 * 4막 사업 자산 같은 새 항목은 {@link NetWorthContributor} 빈으로 붙인다.
 */
@Service
public class NetWorthService {
    public record NetWorth(long cash, long property, long vehicles, Map<String, Long> extra, long loans, long total) {}

    private final JdbcClient db;
    private final List<NetWorthContributor> contributors;

    public NetWorthService(JdbcClient db, List<NetWorthContributor> contributors) {
        this.db = db;
        this.contributors = contributors;
    }

    public NetWorth of(UUID playerId) {
        long cash = db.sql("SELECT COALESCE((SELECT coin_balance FROM players WHERE id=?),0)").param(playerId).query(Long.class).single();
        long property = db.sql("""
                SELECT COALESCE(SUM(pi.purchase_price),0) FROM property_instances pi
                JOIN owned_assets oa ON oa.id=pi.owned_asset_id
                WHERE oa.owner_player_id=? AND oa.asset_type='PROPERTY' AND oa.lifecycle_status='ACTIVE' AND pi.released_at IS NULL
                """).param(playerId).query(Long.class).single();
        long vehicles = db.sql("SELECT COALESCE(SUM(price_paid),0) FROM player_vehicle_models WHERE player_id=?")
                .param(playerId).query(Long.class).single();
        long loans = db.sql("SELECT COALESCE(SUM(principal_left+interest_left),0) FROM loans WHERE player_id=? AND status='ACTIVE'")
                .param(playerId).query(Long.class).single();
        Map<String, Long> extra = new LinkedHashMap<>();
        long extraTotal = 0;
        for (NetWorthContributor c : contributors) {
            long v = Math.max(0, c.value(playerId));
            extra.put(c.key(), v);
            extraTotal = Math.addExact(extraTotal, v);
        }
        long total = Math.addExact(Math.addExact(Math.addExact(cash, property), vehicles), extraTotal) - loans;
        return new NetWorth(cash, property, vehicles, extra, loans, total);
    }
}
