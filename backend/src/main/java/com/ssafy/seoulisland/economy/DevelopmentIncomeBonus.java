package com.ssafy.seoulisland.economy;

import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;

/** Permanent development-title benefit. Apply once to earned income before fatigue and payout caps. */
public final class DevelopmentIncomeBonus {
    private DevelopmentIncomeBonus() {}

    public static int percent(int xp) {
        if (xp >= 2000) return 20;
        if (xp >= 1000) return 15;
        if (xp >= 500) return 10;
        if (xp >= 200) return 5;
        return 0;
    }

    /** Total including the highest title's bonus; fractional nyang are discarded. */
    public static long amount(long base, int percent) {
        if (percent < 0 || percent > 20) throw new IllegalArgumentException("Invalid development income bonus: " + percent);
        if (base <= 0 || percent == 0) return base;
        long bonus = Math.addExact(Math.multiplyExact(base / 100, percent), base % 100 * percent / 100);
        return Math.addExact(base, bonus);
    }

    /** Refunds, principal, transfers, admin adjustments and gambling never create earned-income bonuses. */
    public static boolean eligible(CoinReasonType reason) {
        if (reason == null) return false;
        return switch (reason) {
            case QUEST_REWARD, GAME_REWARD, FARM_CROP_SELL, FISH_SALE, PROPERTY_INCOME,
                    BUSINESS_SETTLEMENT, QA_REWARD, MAIN_STORY_REWARD, FISH_COLLECTION_REWARD,
                    SEASON_REWARD, MARKET_SELL, DESIGN_LICENSE_SELL, CREATOR_ROYALTY -> true;
            default -> false;
        };
    }

    /** Caller holds the player's existing money-operation lock, also used by learning XP claims. */
    public static long apply(JdbcClient db, UUID player, CoinReasonType reason, long base) {
        if (base <= 0 || !eligible(reason)) return base;
        return amount(base, percent(db, player));
    }

    public static int percent(JdbcClient db, UUID player) {
        int xp = db.sql("SELECT COALESCE((SELECT total_xp FROM development_xp_accounts WHERE player_id=?),0)")
                .param(player).query(Integer.class).single();
        return percent(xp);
    }
}
