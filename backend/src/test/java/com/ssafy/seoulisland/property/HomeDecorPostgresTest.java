package com.ssafy.seoulisland.property;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.support.PostgresInitializer;

/** 논현 홈데코 벽지 · 바닥: 냥을 내고 칠하기 · 같은 색 · 기본은 무료 · 재시도는 한 번만 빠짐 · 남의 집 · 잘못된 색 · 냥 부족 · 입장 응답에 벽지 · 바닥. */
@Tag("postgres")
@SpringBootTest
@ActiveProfiles({"test", "local"})
@ContextConfiguration(initializers = PostgresInitializer.class)
@Transactional
class HomeDecorPostgresTest {
    @Autowired JdbcClient db;
    @Autowired HomeDecorService decor;
    @Autowired HomeSiteService homes;
    @Autowired PropertyService properties;

    record Who(UUID account, UUID player) {}

    Who member(long coins) {
        UUID a = UUID.randomUUID(), p = UUID.randomUUID();
        db.sql("INSERT INTO accounts(id) VALUES(?)").param(a).update();
        db.sql("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES(?,?,?,?)").params(p, a, "w" + a.toString().substring(0, 8), coins).update();
        return new Who(a, p);
    }
    long balance(Who w) { return db.sql("SELECT coin_balance FROM players WHERE id=?").param(w.player).query(Long.class).single(); }
    String code(Runnable r) { try { r.run(); return null; } catch (ApiProblem e) { return e.code(); } }
    UUID space(Who w) {
        UUID home = UUID.fromString(homes.purchase(w.account, "pink", "cream", UUID.randomUUID().toString()).body().get("propertyId").asString());
        return db.sql("SELECT id FROM space_instances WHERE property_asset_id=?").param(home).query(UUID.class).single();
    }
    long paint(Who w, UUID space, String color, String key) { return paint(w, space, HomeDecorService.Part.WALLPAPER, color, key); }
    long paint(Who w, UUID space, HomeDecorService.Part part, String color, String key) { return decor.paint(w.account, space, part, color, key).body().get("price").asLong(); }
    long price() { return decor.price(HomeDecorService.Part.WALLPAPER); }

    @Test void paintingChargesOnceAndShowsInsideTheHome() {
        Who w = member(20_000);
        UUID space = space(w);
        long start = balance(w);

        assertThat(paint(w, space, "#3d4f7a", "k1")).isEqualTo(price());
        assertThat(paint(w, space, "#3d4f7a", "k1")).as("같은 키 재시도는 한 번만 빠짐").isEqualTo(price());
        assertThat(balance(w)).isEqualTo(start - price());
        assertThat(paint(w, space, "#3d4f7a", "k2")).as("같은 색은 무료").isZero();
        assertThat(balance(w)).isEqualTo(start - price());

        Map<String, Object> inside = properties.enter(w.account, space, Map.of("x", 0.0, "z", 0.0, "ry", 0.0));
        assertThat(inside.get("wallpaper")).isEqualTo("#3d4f7a");
        assertThat(inside.get("floor")).as("바닥은 따로 — 아직 기본").isNull();

        long floorPrice = decor.price(HomeDecorService.Part.FLOOR);
        assertThat(paint(w, space, HomeDecorService.Part.FLOOR, "#7a5a3c", "f1")).isEqualTo(floorPrice);
        assertThat(properties.placements(w.account, space).get("floor")).isEqualTo("#7a5a3c");
        assertThat(paint(w, space, HomeDecorService.Part.FLOOR, null, "f2")).isZero();
        db.sql("UPDATE players SET coin_balance=coin_balance+? WHERE id=?").params(floorPrice, w.player).update(); // 아래 잔액 확인은 벽지만 셈

        assertThat(paint(w, space, null, "k3")).as("기본 벽으로 되돌리기는 무료").isZero();
        assertThat(db.sql("SELECT wallpaper_color IS NULL FROM space_instances WHERE id=?").param(space).query(Boolean.class).single()).isTrue();
        assertThat(balance(w)).isEqualTo(start - price());
        assertThat(db.sql("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_id=? AND reason_type='SHOP_PURCHASE'").params(w.player, space)
                .query(Long.class).single()).as("벽지 1번 · 바닥 1번").isEqualTo(2);
    }

    @Test void rejectsBadColorsOthersHomesAndEmptyWallets() {
        Who w = member(20_000), other = member(20_000);
        UUID space = space(w);
        assertThat(code(() -> paint(w, space, "#FF00AA", "bad-hex"))).as("소문자 #rrggbb 만").isEqualTo("INVALID_WALLPAPER");
        assertThat(code(() -> paint(w, space, "navy", "bad-name"))).isEqualTo("INVALID_WALLPAPER");
        assertThat(code(() -> paint(other, space, "#3d4f7a", "not-mine"))).isEqualTo("SPACE_NOT_FOUND");

        db.sql("UPDATE players SET coin_balance=? WHERE id=?").params(price() - 1, w.player).update();
        assertThat(code(() -> paint(w, space, "#3d4f7a", "poor"))).isEqualTo("INSUFFICIENT_COIN");
        assertThat(paint(w, space, null, "reset-poor")).as("냥이 없어도 기본 벽은 됨").isZero();
        assertThat(code(() -> paint(w, space, HomeDecorService.Part.FLOOR, "#ABCDEF", "bad-floor"))).isEqualTo("INVALID_FLOOR");
    }
}
