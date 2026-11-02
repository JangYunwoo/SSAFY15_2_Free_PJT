package com.ssafy.seoulisland.economy;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Random;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicInteger;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.support.LedgerInvariant;
import com.ssafy.seoulisland.support.PostgresInitializer;

/**
 * 13번 9-2 불변식: {@link CoinLedger} 로 무작위 지급 · 차감 수백 건 (여러 스레드 동시) 뒤
 * 모든 계정 잔액 = Σ원장, 잔액 ≥ 0, 수입원이 있는 지급만 income_events 1건씩.
 * 잔액이 모자란 차감은 422 INSUFFICIENT_COIN 이고 DB CHECK 위반(500)으로 새지 않는다.
 */
@Tag("postgres")
@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class LedgerInvariantPostgresTest {
    @Autowired JdbcClient db;
    @Autowired CoinLedger ledger;
    @Autowired TransactionTemplate tx;

    private UUID player() {
        UUID account = UUID.randomUUID(), id = UUID.randomUUID();
        db.sql("INSERT INTO accounts(id) VALUES(?)").param(account).update();
        db.sql("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES(?,?,?,0)").params(id, account, "lg" + id.toString().substring(0, 8)).update();
        return id;
    }

    private long balance(UUID p) { return db.sql("SELECT coin_balance FROM players WHERE id=?").param(p).query(Long.class).single(); }
    private long count(String sql, Object... args) { return db.sql(sql).params(args).query(Long.class).single(); }

    @Test
    void randomConcurrentOperationsKeepBalanceEqualToTheLedger() throws Exception {
        List<UUID> players = new ArrayList<>();
        for (int i = 0; i < 6; i++) players.add(player());
        var marks = players.stream().map(p -> LedgerInvariant.mark(db, p)).toList();
        AtomicInteger credits = new AtomicInteger(), sourced = new AtomicInteger(), debits = new AtomicInteger(), refused = new AtomicInteger();
        ExecutorService pool = Executors.newFixedThreadPool(6);
        CountDownLatch start = new CountDownLatch(1);
        List<Future<?>> jobs = new ArrayList<>();
        for (int t = 0; t < 6; t++) {
            Random rnd = new Random(1_300 + t);
            jobs.add(pool.submit(() -> {
                start.await();
                for (int i = 0; i < 60; i++) {
                    UUID p = players.get(rnd.nextInt(players.size()));
                    long amount = 1 + rnd.nextInt(400);
                    int kind = rnd.nextInt(10);
                    boolean lock = rnd.nextBoolean(); // 잠금 없이 불러도 조건부 차감이라 음수가 되지 않아야 한다
                    try {
                        tx.executeWithoutResult(s -> {
                            if (lock) db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(p).query(UUID.class).single();
                            if (kind < 4) {
                                ledger.debit(p, amount, CoinReasonType.SHOP_PURCHASE, UUID.randomUUID(), null, CoinLegType.PRIMARY);
                                debits.incrementAndGet();
                            } else if (kind < 7) {
                                ledger.credit(p, amount, CoinReasonType.QUEST_REWARD, UUID.randomUUID(), null, CoinLegType.PRIMARY,
                                        IncomeSource.DELIVERY, Instant.now());
                                sourced.incrementAndGet();
                                credits.incrementAndGet();
                            } else {
                                ledger.credit(p, amount, CoinReasonType.REFUND, UUID.randomUUID(), null, CoinLegType.PRIMARY);
                                credits.incrementAndGet();
                            }
                        });
                    } catch (ApiProblem e) {
                        assertThat(e.status()).isEqualTo(422);
                        assertThat(e.code()).isEqualTo("INSUFFICIENT_COIN");
                        assertThat(((Number) e.details().get("price")).longValue()).isEqualTo(amount);
                        refused.incrementAndGet();
                    }
                }
                return null;
            }));
        }
        start.countDown();
        for (Future<?> f : jobs) f.get();
        pool.shutdown();

        assertThat(credits.get() + debits.get() + refused.get()).isEqualTo(360);
        assertThat(refused.get()).as("잔액이 모자란 차감도 섞였다").isPositive();
        assertThat(debits.get()).isPositive();
        for (var mark : marks) LedgerInvariant.check(db, mark);
        for (UUID p : players) {
            assertThat(balance(p)).as("잔액 = Σ원장").isEqualTo(count("SELECT COALESCE(sum(amount),0) FROM coin_transactions WHERE player_id=?", p));
            assertThat(count("SELECT count(*) FROM coin_transactions WHERE player_id=? AND balance_after < 0", p)).isZero();
        }
        long rows = 0, incomes = 0;
        for (UUID p : players) {
            rows += count("SELECT count(*) FROM coin_transactions WHERE player_id=?", p);
            incomes += count("SELECT count(*) FROM income_events WHERE player_id=?", p);
        }
        assertThat(rows).as("성공한 동작마다 원장 1행").isEqualTo(credits.get() + debits.get());
        assertThat(incomes).as("수입원이 있는 지급만 income_events").isEqualTo(sourced.get());
    }

    @Test
    void twoConcurrentDebitsForOneAffordableAmountChargeOnce() throws Exception {
        UUID p = player();
        tx.executeWithoutResult(s -> ledger.credit(p, 500, CoinReasonType.REFUND, UUID.randomUUID(), null, CoinLegType.PRIMARY));
        ExecutorService pool = Executors.newFixedThreadPool(2);
        CountDownLatch start = new CountDownLatch(1);
        List<Future<String>> jobs = new ArrayList<>();
        for (int i = 0; i < 2; i++) {
            jobs.add(pool.submit(() -> {
                start.await();
                try {
                    tx.executeWithoutResult(s -> ledger.debit(p, 500, CoinReasonType.SHOP_PURCHASE, UUID.randomUUID(), null, CoinLegType.PRIMARY));
                    return "OK";
                } catch (ApiProblem e) {
                    return e.code();
                }
            }));
        }
        start.countDown();
        List<String> results = new ArrayList<>();
        for (var f : jobs) results.add(f.get());
        pool.shutdown();
        assertThat(results).containsExactlyInAnyOrder("OK", "INSUFFICIENT_COIN");
        assertThat(balance(p)).isZero();
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='SHOP_PURCHASE'", p)).isOne();
    }

    @Test
    void ledgerRefusesNonPositiveAmountsAndNeedsATransaction() {
        UUID p = player();
        assertThatThrownBy(() -> tx.executeWithoutResult(s -> ledger.debit(p, 0, CoinReasonType.SHOP_PURCHASE, null, null, null)))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> tx.executeWithoutResult(s -> ledger.credit(p, -5, CoinReasonType.REFUND, null, null, null)))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> ledger.credit(p, 5, CoinReasonType.REFUND, null, null, null))
                .as("호출자 트랜잭션(잠금) 밖에서는 못 씀").isInstanceOf(org.springframework.transaction.IllegalTransactionStateException.class);
        assertThat(balance(p)).isZero();
    }
}
