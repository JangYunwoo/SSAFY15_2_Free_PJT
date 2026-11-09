package com.ssafy.seoulisland.economy;

import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/** Read-only compatibility: retiring business operations must not erase paid assets from net worth. */
@Component
public class LegacyBusinessAssets implements NetWorthContributor {
    private final JdbcClient db;

    public LegacyBusinessAssets(JdbcClient db) {
        this.db = db;
    }

    @Override
    public String key() { return "business"; }

    @Override
    public long value(UUID playerId) {
        return db.sql("SELECT COALESCE(SUM(registration_fee + investment_total),0) FROM business_profiles WHERE player_id=? AND status='ACTIVE'")
                .param(playerId).query(Long.class).single();
    }
}
