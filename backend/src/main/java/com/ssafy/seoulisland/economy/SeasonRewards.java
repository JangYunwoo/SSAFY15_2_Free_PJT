package com.ssafy.seoulisland.economy;

import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * 시즌 · 이벤트 보상 지급 (13번 7장 · 10장 #3, 정할 것 #9). 레이싱 리그 단계 · 시즌 보상, 레이스 컵, 게임 시즌 참가, 점검 종료 보상.
 *
 * <p>{@code SEASON_REWARD_SPLIT} 켜짐(기본): 원장 사유 {@link CoinReasonType#SEASON_REWARD} 로 따로 적어
 * 게임 보상({@code GAME_REWARD}) 하루 한도를 잡아먹지 않고 그 한도에 잘리지도 않는다. 반복 감소 없음.
 * 대신 계정마다 최근 {@code window-days}(기본 28일 = 시즌 길이) 합계 상한 {@code cap}(기본 8,000냥) 안에서만 준다.
 * 수입 원장({@code income_events})에는 콘텐츠 수입원으로 {@code fatigue_bps=10000} 한 건을 남긴다.
 *
 * <p>꺼짐(롤백): 예전 그대로 {@code GAME_REWARD}. 리그 보상만 예전처럼 하루 한도 · 반복 감소를 거친다 ({@code legacyDailyCap}).
 *
 * <p>호출자는 같은 트랜잭션에서 그 플레이어의 {@code players} 행을 먼저 {@code FOR UPDATE} 로 잠근다 (상한 합계와 지급이 한 줄로).
 */
@Component
public class SeasonRewards {

    /** 지급 결과. coins = 칭호 보너스와 상한을 반영한 실제 지급액, balance = 지급 뒤 잔액, reason = 쓴 원장 사유. */
    public record Paid(long coins, long balance, CoinReasonType reason) {
    }

    private final JdbcClient db;
    private final CoinLedger ledger;
    private final DailyGameRewardCap gameCap;
    private final IncomeFatigue income;
    private final boolean split;
    private final long cap;
    private final Duration window;

    public SeasonRewards(JdbcClient db, CoinLedger ledger, DailyGameRewardCap gameCap, IncomeFatigue income,
            @Value("${app.economy.season-reward.split:true}") boolean split,
            @Value("${app.economy.season-reward.cap:8000}") long cap,
            @Value("${app.economy.season-reward.window-days:28}") long windowDays) {
        this.db = db;
        this.ledger = ledger;
        this.gameCap = gameCap;
        this.income = income;
        this.split = split;
        this.cap = cap;
        this.window = Duration.ofDays(windowDays);
    }

    public boolean split() {
        return split;
    }

    public long cap() {
        return cap;
    }

    /** 최근 시즌 창(기본 28일) 안에 받은 SEASON_REWARD 합계. */
    public long earnedInWindow(UUID player, Instant now) {
        return db.sql("""
                SELECT COALESCE(SUM(amount), 0) FROM coin_transactions
                WHERE player_id = ? AND reason_type = ? AND created_at > ?
                """).params(player, CoinReasonType.SEASON_REWARD.name(), Timestamp.from(now.minus(window)))
                .query(Long.class).single();
    }

    /**
     * 시즌 보상 한 건 지급.
     *
     * @param source         수입 원장에 남길 콘텐츠 (null 이면 기록 없음)
     * @param amount         규칙이 정한 금액 (서버 값)
     * @param reasonId       원장 사유 대상
     * @param operation      {@code business_operations.id} (멱등 행)
     * @param activityDay    수입 원장 기록이 5막 활동일도 남기는지 (예약 작업 지급은 false)
     * @param legacyDailyCap 플래그가 꺼졌을 때 예전처럼 게임 보상 하루 한도 · 반복 감소를 거치는지
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public Paid pay(UUID player, IncomeSource source, long amount, UUID reasonId, UUID operation, Instant now,
            boolean activityDay, boolean legacyDailyCap) {
        if (!split) {
            long coins = amount <= 0 ? 0 : legacyDailyCap ? gameCap.clamp(player, source, amount, now)
                    : DevelopmentIncomeBonus.apply(db, player, CoinReasonType.GAME_REWARD, amount);
            long balance = coins > 0 ? ledger.credit(player, coins, CoinReasonType.GAME_REWARD, reasonId, operation, CoinLegType.PRIMARY)
                    : balance(player);
            return new Paid(coins, balance, CoinReasonType.GAME_REWARD);
        }
        amount = DevelopmentIncomeBonus.apply(db, player, CoinReasonType.SEASON_REWARD, amount);
        long coins = amount <= 0 ? 0 : Math.min(amount, Math.max(0, cap - earnedInWindow(player, now)));
        long balance = coins > 0 ? ledger.credit(player, coins, CoinReasonType.SEASON_REWARD, reasonId, operation, CoinLegType.PRIMARY)
                : balance(player);
        if (amount > 0) income.record(player, source, amount, coins, IncomeFatigue.FULL_BPS, now, activityDay);
        return new Paid(coins, balance, CoinReasonType.SEASON_REWARD);
    }

    private long balance(UUID player) {
        return db.sql("SELECT coin_balance FROM players WHERE id = ?").param(player).query(Long.class).single();
    }

    /** 게임 id (게임 시즌 · 게임방) → 수입 원장 콘텐츠. 모르는 id 는 미니게임. */
    public static IncomeSource sourceOf(String game) {
        if (game == null) return IncomeSource.MINIGAME;
        return switch (game) {
            case "kart" -> IncomeSource.KART;
            case "racing", "f1" -> IncomeSource.RACING;
            case "battle", "battleroyale", "survival", "survivalcoop" -> IncomeSource.SURVIVAL;
            case "duckboat", "soccer", "soccer_match" -> IncomeSource.DUCKBOAT;
            case "coop", "coopbuild" -> IncomeSource.COOP_BUILD;
            default -> IncomeSource.MINIGAME;
        };
    }
}
