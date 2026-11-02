package com.ssafy.seoulisland.racing.league;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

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
 * 13번 10장 #3: 레이싱 리그 단계 보상은 SEASON_REWARD — 하루 게임 보상 한도를 다 써도 잘리지 않고(다이아 5,000 버그),
 * 28일 8,000 상한 안에서, 같은 보상은 동시에 두 번 불러도 한 번만.
 */
@Tag("postgres")
@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class RacingSeasonRewardPostgresTest {
    @Autowired JdbcClient db;
    @Autowired RacingRewardService rewards;
    @Autowired TransactionTemplate tx;

    UUID player() {
        UUID account = UUID.randomUUID(), id = UUID.randomUUID();
        db.sql("INSERT INTO accounts(id) VALUES(?)").param(account).update();
        db.sql("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES(?,?,?,3000)").params(id, account, "rl" + id.toString().substring(0, 8)).update();
        // 오늘 게임 보상 한도(3,000)를 다 씀
        db.sql("INSERT INTO coin_transactions(player_id, amount, balance_after, reason_type) VALUES (?, 3000, 3000, 'GAME_REWARD')").param(id).update();
        return id;
    }

    long sum(UUID p, String reason) {
        return db.sql("SELECT COALESCE(SUM(amount),0) FROM coin_transactions WHERE player_id=? AND reason_type=?").params(p, reason).query(Long.class).single();
    }

    @Test
    void promotionCoinsIgnoreTheDailyGameCapButStayWithinTheSeasonCap() {
        UUID p = player();
        tx.execute(s -> rewards.promoted(p, "silver", "platinum"));
        assertThat(sum(p, "SEASON_REWARD")).as("골드 1,000 + 플래티넘 2,500 — 하루 한도에 안 잘림").isEqualTo(3_500);
        tx.execute(s -> rewards.promoted(p, "platinum", "diamond"));
        assertThat(sum(p, "SEASON_REWARD")).as("다이아 5,000 은 28일 상한 8,000 까지만 (4,500)").isEqualTo(8_000);
        assertThat(db.sql("SELECT coins FROM racing_rewards WHERE player_id=? AND code='promo:diamond'").param(p).query(Long.class).single())
                .as("보상함에는 실제로 준 금액").isEqualTo(4_500);
        assertThat(sum(p, "GAME_REWARD")).as("게임 보상 하루 합계는 그대로").isEqualTo(3_000);
        assertThat(db.sql("SELECT coin_balance FROM players WHERE id=?").param(p).query(Long.class).single()).isEqualTo(3_000 + 8_000);
        // 다시 승급 처리해도 같은 보상은 없음
        List<String> again = tx.execute(s -> rewards.promoted(p, "silver", "diamond"));
        assertThat(again).isEmpty();
        assertThat(sum(p, "SEASON_REWARD")).isEqualTo(8_000);
    }

    @Test
    void sameRewardGrantedConcurrentlyPaysOnce() throws Exception {
        UUID p = player();
        int n = 4;
        ExecutorService pool = Executors.newFixedThreadPool(n);
        CountDownLatch go = new CountDownLatch(1);
        try {
            List<Future<Boolean>> calls = new ArrayList<>();
            for (int i = 0; i < n; i++)
                calls.add(pool.submit(() -> {
                    go.await();
                    return tx.execute(s -> rewards.grant(p, new RacingRewardService.Grant("promo:gold", "coins", null, "골드", null, 1_000, null)));
                }));
            go.countDown();
            int granted = 0;
            for (Future<Boolean> f : calls) if (Boolean.TRUE.equals(f.get(60, TimeUnit.SECONDS))) granted++;
            assertThat(granted).isEqualTo(1);
        } finally {
            pool.shutdownNow();
        }
        assertThat(sum(p, "SEASON_REWARD")).isEqualTo(1_000);
        assertThat(db.sql("SELECT count(*) FROM business_operations WHERE actor_player_id=? AND operation_type='RACING_REWARD'").param(p).query(Long.class).single())
                .isEqualTo(1);
    }
}
