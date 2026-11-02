package com.ssafy.seoulisland.property;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.support.LedgerInvariant;
import com.ssafy.seoulisland.support.PostgresInitializer;

/**
 * 13번 9-3 · 9-4: 홈데코 칠하기 · 집 넓히기는 읽고 덮어쓰지 않고 CoinLedger 조건부 차감.
 * 실제로 커밋되는 동시 요청 (클래스에 @Transactional 없음): 잔액이 한 번 값뿐이면 1건만 성공 · 원장 1행 · 잔액 0,
 * 모자라면 422 (500 아님), 같은 키 재전송은 같은 응답 · 원장 1행, 같은 키 다른 내용은 409.
 */
@Tag("postgres")
@SpringBootTest
@ActiveProfiles({"test", "local"})
@ContextConfiguration(initializers = PostgresInitializer.class)
class HomeLedgerGuardPostgresTest {
    @Autowired JdbcClient db;
    @Autowired HomeDecorService decor;
    @Autowired HomeSiteService homes;
    @Autowired HomeSiteRules rules;

    record Who(UUID account, UUID player) {}

    Who member(long coins) {
        UUID a = UUID.randomUUID(), p = UUID.randomUUID();
        db.sql("INSERT INTO accounts(id) VALUES(?)").param(a).update();
        db.sql("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES(?,?,?,?)").params(p, a, "g" + a.toString().substring(0, 8), coins).update();
        return new Who(a, p);
    }
    long balance(Who w) { return db.sql("SELECT coin_balance FROM players WHERE id=?").param(w.player).query(Long.class).single(); }
    void setBalance(Who w, long coins) { db.sql("UPDATE players SET coin_balance=? WHERE id=?").params(coins, w.player).update(); }
    long rows(Who w, String reason) {
        return db.sql("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type=?").params(w.player, reason).query(Long.class).single();
    }
    UUID buy(Who w) { return UUID.fromString(homes.purchase(w.account, "pink", "cream", UUID.randomUUID().toString()).body().get("propertyId").asString()); }
    UUID space(UUID home) { return db.sql("SELECT id FROM space_instances WHERE property_asset_id=?").param(home).query(UUID.class).single(); }
    static String code(Callable<?> c) { try { c.call(); return "OK"; } catch (ApiProblem e) { return e.code(); } catch (Exception e) { throw new AssertionError(e); } }

    /** 두 요청을 동시에 출발시키고 결과 코드 (성공은 OK) */
    static List<String> race(Callable<?> a, Callable<?> b) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            CountDownLatch start = new CountDownLatch(1);
            List<Future<String>> jobs = new ArrayList<>();
            for (Callable<?> c : List.of(a, b)) jobs.add(pool.submit(() -> { start.await(); return code(c); }));
            start.countDown();
            List<String> out = new ArrayList<>();
            for (var f : jobs) out.add(f.get());
            return out;
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    void twoConcurrentPaintsWithCoinsForOneChargeOnce() throws Exception {
        Who w = member(rules.price + 1_000);
        UUID space = space(buy(w));
        long price = decor.price(HomeDecorService.Part.WALLPAPER);
        setBalance(w, price);
        var mark = LedgerInvariant.mark(db, w.player);
        var results = race(
                () -> decor.paint(w.account, space, HomeDecorService.Part.WALLPAPER, "#3d4f7a", "paint-a"),
                () -> decor.paint(w.account, space, HomeDecorService.Part.WALLPAPER, "#7a3d4f", "paint-b"));
        assertThat(results).containsExactlyInAnyOrder("OK", "INSUFFICIENT_COIN");
        assertThat(balance(w)).isZero();
        assertThat(rows(w, "SHOP_PURCHASE")).isOne();
        LedgerInvariant.check(db, mark);
    }

    @Test
    void paintReplayIsOneRowAndAnotherColorUnderTheSameKeyIs409() {
        Who w = member(rules.price + 5_000);
        UUID space = space(buy(w));
        var first = decor.paint(w.account, space, HomeDecorService.Part.WALLPAPER, "#3d4f7a", "same-key").body();
        var replay = decor.paint(w.account, space, HomeDecorService.Part.WALLPAPER, "#3d4f7a", "same-key").body();
        for (String f : List.of("spaceId", "wallpaper", "price", "coinBalance"))
            assertThat(replay.get(f).asString()).as("재전송 = 저장된 응답 " + f).isEqualTo(first.get(f).asString());
        assertThat(code(() -> decor.paint(w.account, space, HomeDecorService.Part.WALLPAPER, "#123456", "same-key"))).isEqualTo("IDEMPOTENCY_KEY_REUSED");
        assertThat(rows(w, "SHOP_PURCHASE")).isOne();
    }

    @Test
    void twoConcurrentExpandsBuyOneLevelAndAPoorExpandIs422() throws Exception {
        Who w = member(rules.price);
        UUID home = buy(w);
        long price = rules.level(2).price();
        setBalance(w, price * 2); // 돈은 두 번 값이 있어도 같은 단계를 두 번 사지 않는다
        var mark = LedgerInvariant.mark(db, w.player);
        var results = race(
                () -> homes.expand(w.account, home, 2, "expand-a"),
                () -> homes.expand(w.account, home, 2, "expand-b"));
        assertThat(results).containsExactlyInAnyOrder("OK", "HOME_LEVEL_CHANGED");
        assertThat(balance(w)).isEqualTo(price);
        assertThat(rows(w, "PROPERTY_BUILD")).isOne();
        LedgerInvariant.check(db, mark);

        setBalance(w, rules.level(3).price() - 1);
        var poor = LedgerInvariant.mark(db, w.player);
        assertThat(code(() -> homes.expand(w.account, home, 3, "expand-poor"))).as("잔액 부족은 422 (CHECK 위반 500 아님)").isEqualTo("INSUFFICIENT_COIN");
        assertThat(rows(w, "PROPERTY_BUILD")).isOne();
        LedgerInvariant.check(db, poor);
    }
}
