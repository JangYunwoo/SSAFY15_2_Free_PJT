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

/** 논현 홈데코 벽지 · 바닥 · 문 · 계단: 냥을 내고 칠하기 · 무늬 · 같은 색 · 기본은 무료 · 재시도는 한 번만 빠짐 · 남의 집 · 잘못된 색 · 냥 부족 · 입장 응답에 벽지 · 바닥 · 무늬. */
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

    long pattern(Who w, UUID space, HomeDecorService.Part part, String id, String key) { return decor.paint(w.account, space, part, null, id, key).body().get("price").asLong(); }
    String column(UUID space, String col) { return db.sql("SELECT " + col + " FROM space_instances WHERE id=?").param(space).query(String.class).list().getFirst(); }

    @Test void patternsChargeTheirOwnPriceAndReplaceTheColor() {
        Who w = member(20_000);
        UUID space = space(w);
        long start = balance(w), tile = decor.patternPrice(HomeDecorService.Part.WALLPAPER, "pink_tile");

        paint(w, space, "#3d4f7a", "c1");
        assertThat(tile).as("무늬 값은 색 값과 따로").isNotEqualTo(price());
        assertThat(pattern(w, space, HomeDecorService.Part.WALLPAPER, "pink_tile", "p1")).as("무늬는 무늬 값").isEqualTo(tile);
        assertThat(column(space, "wallpaper_color")).as("무늬를 바르면 색은 지움 (하나만)").isNull();
        assertThat(column(space, "wallpaper_pattern")).isEqualTo("pink_tile");
        assertThat(pattern(w, space, HomeDecorService.Part.WALLPAPER, "pink_tile", "p2")).as("같은 무늬는 무료").isZero();
        assertThat(balance(w)).isEqualTo(start - price() - tile);

        long herringbone = decor.patternPrice(HomeDecorService.Part.FLOOR, "lavender_herringbone"), door = decor.patternPrice(HomeDecorService.Part.DOOR, "white_panel");
        assertThat(pattern(w, space, HomeDecorService.Part.FLOOR, "lavender_herringbone", "f1")).isEqualTo(herringbone);
        assertThat(pattern(w, space, HomeDecorService.Part.DOOR, "white_panel", "d1")).isEqualTo(door);
        Map<String, Object> inside = properties.enter(w.account, space, Map.of("x", 0.0, "z", 0.0, "ry", 0.0));
        assertThat(inside).containsEntry("wallpaper", null).containsEntry("wallpaperPattern", "pink_tile").containsEntry("floorPattern", "lavender_herringbone")
                .containsEntry("door", "white_panel").containsEntry("stairs", null);

        assertThat(paint(w, space, "#fff8ec", "c2")).as("색을 칠하면 무늬는 지움").isEqualTo(price());
        assertThat(column(space, "wallpaper_pattern")).isNull();
        assertThat(pattern(w, space, HomeDecorService.Part.DOOR, null, "d2")).as("기본 문으로 되돌리기는 무료").isZero();
        assertThat(column(space, "door_style")).isNull();
    }

    @Test void stairsNeedATwoStoryHomeAndUnknownPatternsAreRejected() {
        Who w = member(20_000);
        UUID space = space(w);
        assertThat(code(() -> pattern(w, space, HomeDecorService.Part.STAIRS, "wood_light", "s1"))).as("1단계 집은 계단이 없음").isEqualTo("NO_STAIRS");
        assertThat(pattern(w, space, HomeDecorService.Part.STAIRS, null, "s0")).as("기본 계단으로는 언제든 (무료)").isZero();
        db.sql("UPDATE space_instances SET home_level=4 WHERE id=?").param(space).update();
        assertThat(pattern(w, space, HomeDecorService.Part.STAIRS, "wood_light", "s2")).isEqualTo(decor.patternPrice(HomeDecorService.Part.STAIRS, "wood_light"));
        assertThat(column(space, "stairs_style")).isEqualTo("wood_light");

        assertThat(code(() -> pattern(w, space, HomeDecorService.Part.DOOR, "pink_tile", "bad-door"))).as("다른 곳 무늬는 안 됨").isEqualTo("INVALID_DOOR");
        assertThat(code(() -> paint(w, space, HomeDecorService.Part.DOOR, "#ffffff", "door-color"))).as("문은 색이 없음").isEqualTo("INVALID_DOOR");
        assertThat(code(() -> decor.paint(w.account, space, HomeDecorService.Part.FLOOR, "#ffffff", "lavender_herringbone", "both"))).as("색 · 무늬 둘 다는 안 됨").isEqualTo("INVALID_FLOOR");
        assertThat(code(() -> pattern(w, space, HomeDecorService.Part.WALLPAPER, "nope", "nope"))).isEqualTo("INVALID_WALLPAPER");
    }

    @Test void windowStyleSwapsTheRoomsWindowsAndShowsUpWhenEntering() {
        Who w = member(20_000);
        UUID space = space(w);
        long start = balance(w), gingham = decor.patternPrice(HomeDecorService.Part.WINDOW, "sage_gingham");
        assertThat(pattern(w, space, HomeDecorService.Part.WINDOW, "sage_gingham", "w1")).as("1단계 집도 창문은 바꿈").isEqualTo(gingham);
        assertThat(column(space, "window_style")).isEqualTo("sage_gingham");
        assertThat(pattern(w, space, HomeDecorService.Part.WINDOW, "sage_gingham", "w2")).as("같은 창문은 무료").isZero();
        assertThat(balance(w)).isEqualTo(start - gingham);
        assertThat(properties.enter(w.account, space, Map.of("x", 0.0, "z", 0.0, "ry", 0.0))).containsEntry("window", "sage_gingham");

        assertThat(code(() -> pattern(w, space, HomeDecorService.Part.WINDOW, "white_panel", "bad-window"))).as("다른 곳 무늬는 안 됨").isEqualTo("INVALID_WINDOW");
        assertThat(code(() -> paint(w, space, HomeDecorService.Part.WINDOW, "#ffffff", "window-color"))).as("창문은 색이 없음").isEqualTo("INVALID_WINDOW");
        assertThat(pattern(w, space, HomeDecorService.Part.WINDOW, null, "w3")).as("기본 창문으로 되돌리기는 무료").isZero();
        assertThat(column(space, "window_style")).isNull();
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
