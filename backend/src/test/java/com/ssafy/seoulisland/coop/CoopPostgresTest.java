package com.ssafy.seoulisland.coop;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.support.PostgresInitializer;

/** 협동 퀘스트 정산: 보상 원장 1행 · 완공도 1회 반영 · 동시 반영 · 단계 경계 (실제 PostgreSQL) */
@Tag("postgres")
@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class CoopPostgresTest {

    static final String SITE = "gwanghwa-site";

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    CoopRewards rewards;

    @Autowired
    CoopSites sites;

    UUID player;

    @BeforeEach
    void 플레이어와_현장을_준비한다() {
        UUID account = UUID.randomUUID();
        jdbc.update("INSERT INTO accounts (id, role, status) VALUES (?, 'USER', 'ACTIVE')", account);
        player = UUID.randomUUID();
        jdbc.update("INSERT INTO players (id, account_id, nickname, coin_balance) VALUES (?, ?, ?, 0)",
                player, account, "c" + player.toString().substring(0, 8));
        sites.set(SITE, 0);
    }

    @Test
    void 같은_판_보상을_여러_번_불러도_원장은_한_줄이다() throws Exception {
        UUID session = UUID.randomUUID();
        ExecutorService pool = Executors.newFixedThreadPool(4);
        CountDownLatch go = new CountDownLatch(1);
        List<Future<CoopRewards.Paid>> fs = new ArrayList<>();
        for (int i = 0; i < 4; i++) {
            fs.add(pool.submit(() -> { go.await(); return rewards.pay(session, player, 45); }));
        }
        go.countDown();
        for (Future<CoopRewards.Paid> f : fs) {
            assertThat(f.get(10, TimeUnit.SECONDS)).isEqualTo(new CoopRewards.Paid(45, 45L));
        }
        pool.shutdown();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_id=?", Long.class, player, session)).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, player)).isEqualTo(45L);
    }

    @Test
    void 하루_게임_보상_한도를_넘으면_남은_만큼만_주고_다_차면_0이다() {
        assertThat(rewards.pay(UUID.randomUUID(), player, 2990)).isEqualTo(new CoopRewards.Paid(2990, 2990L));
        UUID clamped = UUID.randomUUID();
        assertThat(rewards.pay(clamped, player, 45)).isEqualTo(new CoopRewards.Paid(10, 3000L)); // 기본 한도 3000
        assertThat(rewards.pay(clamped, player, 45)).isEqualTo(new CoopRewards.Paid(10, 3000L)); // 같은 판 재호출은 처음 지급 그대로
        assertThat(rewards.pay(UUID.randomUUID(), player, 45)).isEqualTo(new CoopRewards.Paid(0, 3000L));
        assertThat(jdbc.queryForObject("SELECT COALESCE(SUM(amount),0) FROM coin_transactions WHERE player_id=?", Long.class, player)).isEqualTo(3000L);
        assertThat(jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, player)).isEqualTo(3000L);
    }

    @Test
    void 같은_판_완공도는_한_번만_오른다() {
        UUID session = UUID.randomUUID();
        CoopSites.Applied first = sites.apply(session, SITE, 40);
        CoopSites.Applied again = sites.apply(session, SITE, 40);
        assertThat(first.applied()).isTrue();
        assertThat(again.applied()).isFalse();
        assertThat(progress()).isEqualTo(40);
    }

    @Test
    void 두_판이_동시에_반영돼도_둘_다_더해진다() throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(2);
        CountDownLatch go = new CountDownLatch(1);
        Future<?> x = pool.submit(() -> { go.await(); return sites.apply(UUID.randomUUID(), SITE, 30); });
        Future<?> y = pool.submit(() -> { go.await(); return sites.apply(UUID.randomUUID(), SITE, 25); });
        go.countDown();
        x.get(10, TimeUnit.SECONDS);
        y.get(10, TimeUnit.SECONDS);
        pool.shutdown();
        assertThat(progress()).isEqualTo(55);
    }

    @Test
    void 단계는_20퍼센트에서_골조_100퍼센트에서_완공이고_넘친_만큼은_버린다() {
        assertThat(sites.apply(UUID.randomUUID(), SITE, 59).stage()).isZero();
        CoopSites.Applied up = sites.apply(UUID.randomUUID(), SITE, 1); // 60 = 300 의 20%
        assertThat(up.stage()).isEqualTo(1);
        assertThat(up.stageUp()).isTrue();
        CoopSites.Applied done = sites.apply(UUID.randomUUID(), SITE, 1_000);
        assertThat(done.progress()).isEqualTo(300);
        assertThat(done.stage()).isEqualTo(2);
    }

    @Test
    void 시연용_완공도_지정은_단계도_다시_계산한다() {
        assertThat(sites.set(SITE, 80).stage()).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT stage FROM site_progress WHERE site_id=?", Integer.class, SITE)).isEqualTo(1);
        assertThat(sites.set(SITE, 0).stage()).isZero();
    }

    private int progress() {
        return jdbc.queryForObject("SELECT progress FROM site_progress WHERE site_id=?", Integer.class, SITE);
    }
}
