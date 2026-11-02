package com.ssafy.seoulisland.economy;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.UUID;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.support.PostgresInitializer;

/**
 * 13번 7장 · 10장 #3 (정할 것 #9): 시즌 보상은 SEASON_REWARD 로 GAME_REWARD 하루 한도 밖 · 28일 8,000 상한 ·
 * 수입 원장 fatigue_bps=10000 · 플래그를 끄면 예전 GAME_REWARD. 하루 경계(KST 05:00) 앞뒤.
 */
@Tag("postgres")
@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class SeasonRewardsPostgresTest {
    static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");

    @Autowired JdbcClient db;
    @Autowired SeasonRewards seasons;
    @Autowired CoinLedger ledger;
    @Autowired DailyGameRewardCap gameCap;
    @Autowired IncomeFatigue income;
    @Autowired TransactionTemplate tx;

    UUID player() {
        UUID account = UUID.randomUUID(), id = UUID.randomUUID();
        db.sql("INSERT INTO accounts(id) VALUES(?)").param(account).update();
        db.sql("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES(?,?,?,0)").params(id, account, "sr" + id.toString().substring(0, 8)).update();
        return id;
    }

    long balance(UUID p) { return db.sql("SELECT coin_balance FROM players WHERE id=?").param(p).query(Long.class).single(); }

    long sum(UUID p, String reason) {
        return db.sql("SELECT COALESCE(SUM(amount),0) FROM coin_transactions WHERE player_id=? AND reason_type=?").params(p, reason).query(Long.class).single();
    }

    void ledgerRow(UUID p, long amount, String reason, Instant at) {
        db.sql("UPDATE players SET coin_balance = coin_balance + ? WHERE id=?").params(amount, p).update();
        db.sql("INSERT INTO coin_transactions(player_id, amount, balance_after, reason_type, created_at) VALUES (?, ?, (SELECT coin_balance FROM players WHERE id=?), ?, ?)")
                .params(p, amount, p, reason, Timestamp.from(at)).update();
    }

    SeasonRewards.Paid pay(SeasonRewards s, UUID p, long amount, Instant now, boolean legacyDailyCap) {
        return tx.execute(status -> {
            db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(p).query(UUID.class).single();
            return s.pay(p, IncomeSource.RACING, amount, UUID.randomUUID(), null, now, true, legacyDailyCap);
        });
    }

    @Test
    void seasonRewardIsOutsideTheDailyGameCapAndDoesNotConsumeIt() {
        UUID p = player();
        Instant now = Instant.now();
        ledgerRow(p, 2_990, "GAME_REWARD", now.minusSeconds(60)); // 오늘 게임 보상 한도 거의 다 씀
        // 다이아 승급 5,000 이 하루 한도(남은 10)에 잘리지 않는다
        SeasonRewards.Paid diamond = pay(seasons, p, 5_000, now, true);
        assertThat(diamond.coins()).isEqualTo(5_000);
        assertThat(diamond.reason()).isEqualTo(CoinReasonType.SEASON_REWARD);
        assertThat(balance(p)).isEqualTo(7_990);
        // 그리고 하루 한도를 잡아먹지 않는다: 게임 보상은 여전히 10 남음
        assertThat(gameCap.earnedToday(p, now)).isEqualTo(2_990);
        Long left = tx.execute(s -> gameCap.clamp(p, 500, now));
        assertThat(left).isEqualTo(10L);
        // 수입 원장: RACING 한 건 · 반복 감소 없음
        assertThat(db.sql("SELECT count(*) FROM income_events WHERE player_id=? AND content_key='RACING' AND fatigue_bps=10000 AND paid_amount=5000")
                .param(p).query(Long.class).single()).isEqualTo(1);
    }

    @Test
    void seasonCapLimitsTheRolling28DaySum() {
        UUID p = player();
        Instant now = Instant.now();
        ledgerRow(p, 6_000, "SEASON_REWARD", now.minusSeconds(29L * 24 * 3600)); // 29일 전 = 창 밖
        assertThat(pay(seasons, p, 5_000, now, false).coins()).isEqualTo(5_000);
        assertThat(pay(seasons, p, 5_000, now, false).coins()).as("8,000 상한까지만").isEqualTo(3_000);
        SeasonRewards.Paid none = pay(seasons, p, 300, now, false);
        assertThat(none.coins()).isZero();
        assertThat(none.balance()).isEqualTo(balance(p));
        assertThat(sum(p, "SEASON_REWARD")).isEqualTo(6_000 + 8_000);
        // 상한에 걸려 0 이어도 수입 원장에는 기준 금액이 남는다 (관리자 표에서 잘린 비율이 보이게)
        assertThat(db.sql("SELECT count(*) FROM income_events WHERE player_id=? AND base_amount=300 AND paid_amount=0").param(p).query(Long.class).single())
                .isEqualTo(1);
    }

    @Test
    void flagOffKeepsTheOldGameRewardPath() {
        SeasonRewards off = new SeasonRewards(db, ledger, gameCap, income, false, 8_000, 28);
        UUID p = player();
        Instant now = Instant.now();
        ledgerRow(p, 2_990, "GAME_REWARD", now.minusSeconds(60));
        SeasonRewards.Paid league = pay(off, p, 5_000, now, true);
        assertThat(league.reason()).isEqualTo(CoinReasonType.GAME_REWARD);
        assertThat(league.coins()).as("예전 리그 보상: 하루 한도에 잘림").isEqualTo(10);
        SeasonRewards.Paid cup = pay(off, p, 300, now, false);
        assertThat(cup.coins()).as("예전 컵 · 시즌 · 점검: 한도 없이 GAME_REWARD").isEqualTo(300);
        assertThat(sum(p, "SEASON_REWARD")).isZero();
    }

    @Test
    void dayBoundaryAt0500KstCountsOnlyGameRewardOnBothSides() {
        UUID p = player();
        Instant boundary = LocalDate.now(SEOUL).minusDays(1).atTime(5, 0).atZone(SEOUL).toInstant();
        Instant before = boundary.minusSeconds(30), after = boundary.plusSeconds(30);
        ledgerRow(p, 2_000, "GAME_REWARD", boundary.minusSeconds(60));   // 전날 게임 하루
        ledgerRow(p, 5_000, "SEASON_REWARD", boundary.minusSeconds(45)); // 경계 직전 시즌 보상
        ledgerRow(p, 2_500, "SEASON_REWARD", boundary.plusSeconds(10));  // 경계 직후 시즌 보상
        // 경계 앞: 게임 보상 2,000 만 센다 (시즌 보상 5,000 은 안 셈)
        assertThat(gameCap.earnedToday(p, before)).isEqualTo(2_000);
        assertThat(gameCap.clamp(p, 3_000, before)).isEqualTo(1_000);
        // 경계 뒤: 새 하루, 시즌 보상 2,500 이 있어도 한도 전부 남음
        assertThat(gameCap.earnedToday(p, after)).isZero();
        assertThat(gameCap.clamp(p, 3_000, after)).isEqualTo(3_000);
        // 시즌 상한은 하루 경계와 상관없이 28일 합계 (7,500 → 남은 500)
        assertThat(pay(seasons, p, 1_000, after, false).coins()).isEqualTo(500);
    }

    @Test
    void gameIdsMapToIncomeSources() {
        assertThat(SeasonRewards.sourceOf("kart")).isEqualTo(IncomeSource.KART);
        assertThat(SeasonRewards.sourceOf("f1")).isEqualTo(IncomeSource.RACING);
        assertThat(SeasonRewards.sourceOf("battleroyale")).isEqualTo(IncomeSource.SURVIVAL);
        assertThat(SeasonRewards.sourceOf("survivalcoop")).isEqualTo(IncomeSource.SURVIVAL);
        assertThat(SeasonRewards.sourceOf("soccer_match")).isEqualTo(IncomeSource.DUCKBOAT);
        assertThat(SeasonRewards.sourceOf("coopbuild")).isEqualTo(IncomeSource.COOP_BUILD);
        assertThat(SeasonRewards.sourceOf("catchball")).isEqualTo(IncomeSource.MINIGAME);
        assertThat(SeasonRewards.sourceOf(null)).isEqualTo(IncomeSource.MINIGAME);
    }
}
