package com.ssafy.seoulisland.property;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.support.FakeIslandPositions;
import com.ssafy.seoulisland.support.PostgresInitializer;

/** 배치형 단독주택: 사기(1인 1채 · 대출로 사기) · 빈 땅에 놓기(칸 지도 · 근처 · 간격) · 이사비 · 색칠비 · 판매 · 압류하면 내림 · 운영자 철거 · 송파 단독주택 철거 마이그레이션. */
@Tag("postgres")
@SpringBootTest
@ActiveProfiles({"test", "local"})
@ContextConfiguration(initializers = PostgresInitializer.class)
@Import(FakeIslandPositions.Config.class)
@Transactional
class HomeSitePostgresTest {
    @Autowired JdbcClient db;
    @Autowired HomeSiteService homes;
    @Autowired HomeSiteRules rules;
    @Autowired PropertyEconomyService economy;
    @Autowired PropertyService properties;
    @Autowired FakeIslandPositions positions;
    @Autowired com.ssafy.seoulisland.loan.LoanService loans;
    @Autowired com.ssafy.seoulisland.admin.content.AdminHomeSiteService adminHomes;
    @Autowired com.ssafy.seoulisland.identity.auth.AuthService auth;

    record Who(UUID account, UUID player) {}

    Who member(long coins) {
        UUID a = UUID.randomUUID(), p = UUID.randomUUID();
        db.sql("INSERT INTO accounts(id) VALUES(?)").param(a).update();
        db.sql("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES(?,?,?,?)").params(p, a, "h" + a.toString().substring(0, 8), coins).update();
        return new Who(a, p);
    }
    long balance(Who w) { return db.sql("SELECT coin_balance FROM players WHERE id=?").param(w.player).query(Long.class).single(); }
    String code(Runnable r) { try { r.run(); return null; } catch (ApiProblem e) { return e.code(); } catch (com.ssafy.seoulisland.global.error.ApiV1Exception e) { return e.code().name(); } }

    /** 철거한 송파 단독주택 2 자리 근처에서 문이 남쪽을 보는 빈 땅 (프론트 tests/homeSites.test.js 와 같은 찾기) */
    double[] spot(double ox) {
        for (int r = 0; r <= 12; r++) for (int dz = -r; dz <= r; dz++) for (int dx = -r; dx <= r; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dz)) != r) continue;
            double x = Math.rint(ox * 2) / 2 + dx / 2.0, z = Math.rint(114.6 * 2) / 2 + dz / 2.0;
            if (rules.spotError(x, z, 0) == null) return new double[] {x, z};
        }
        throw new AssertionError("빈 땅이 없음");
    }
    UUID buy(Who w) { return UUID.fromString(homes.purchase(w.account, "pink", "cream", UUID.randomUUID().toString()).body().get("propertyId").asString()); }

    @Test void nicknameChangesRenameOnlyTheOwnersDefaultHome() {
        Who owner = member(100_000), other = member(100_000);
        UUID home = buy(owner), otherHome = buy(other);
        String old = db.sql("SELECT nickname FROM players WHERE id=?").param(owner.player).query(String.class).single();
        var principal = new com.ssafy.seoulisland.identity.auth.PlayerPrincipal(owner.account, owner.player, old);
        principal = auth.rename(principal, "새이름");
        assertThat(economy.mine(owner.account).toString()).contains("새이름의 집");
        assertThat(economy.mine(other.account).toString()).doesNotContain("새이름의 집");
        principal = auth.paidRename(principal, "다음이름", UUID.randomUUID().toString());
        assertThat(economy.mine(owner.account).toString()).contains("다음이름의 집");
        UUID space = db.sql("SELECT id FROM space_instances WHERE property_asset_id=?").param(home).query(UUID.class).single();
        assertThat(properties.enter(owner.account, space, Map.of("x", 1.0, "z", 2.0, "ry", 0.0)).get("name")).isEqualTo("다음이름의 집");
        db.sql("UPDATE property_parcels SET name='낡은 이름의 집' WHERE id=(SELECT parcel_id FROM property_instances WHERE owned_asset_id=?)").param(home).update();
        auth.paidRename(principal, "마지막이름", UUID.randomUUID().toString());
        assertThat(economy.mine(owner.account).toString()).contains("마지막이름의 집");
        assertThat(otherHome).isNotEqualTo(home);
    }

    @Test void migrationRepairsOldHomeNamesAndPreservesOrdinaryPropertyNames() throws Exception {
        Who owner = member(100_000);
        buy(owner);
        UUID ordinary = db.sql("SELECT id FROM property_parcels WHERE parcel_code NOT LIKE 'HOMESITE-%' ORDER BY parcel_code LIMIT 1")
                .query(UUID.class).single();
        String ordinaryName = db.sql("SELECT name FROM property_parcels WHERE id=?").param(ordinary).query(String.class).single();
        db.sql("UPDATE players SET nickname='이미바뀐이름' WHERE id=?").param(owner.player).update();
        String migration = new org.springframework.core.io.ClassPathResource("db/migration/V20261104004045__repair_home_site_names.sql")
                .getContentAsString(java.nio.charset.StandardCharsets.UTF_8);

        db.sql(migration).update();

        assertThat(economy.mine(owner.account).toString()).contains("이미바뀐이름의 집");
        assertThat(db.sql("SELECT name FROM property_parcels WHERE id=?").param(ordinary).query(String.class).single()).isEqualTo(ordinaryName);
    }
    Map<String, Object> place(Who w, UUID home, double x, double z, int rot, String roof) {
        @SuppressWarnings("unchecked") Map<String, Object> m = new tools.jackson.databind.json.JsonMapper().convertValue(
                homes.place(w.account, home, x, z, rot, null, roof, "cream", UUID.randomUUID().toString()).body(), Map.class);
        return m;
    }
    static long fee(Map<String, Object> placed) { return ((Number) placed.get("fee")).longValue(); }

    @Test void buyingGivesOneUnplacedHomePerPersonOutsideTheListings() {
        Who w = member(20_000);
        UUID home = buy(w);
        assertThat(balance(w)).isEqualTo(20_000 - rules.price);
        assertThat(economy.mine(w.account).get("items").toString()).contains("homeSite=true", "placement=null", "의 집");
        assertThat(economy.parcels(w.account).toString()).doesNotContain("HOMESITE-");
        assertThat(code(() -> buy(w))).isEqualTo("HOME_LIMIT_REACHED");
        assertThat(balance(w)).isEqualTo(20_000 - rules.price);
        assertThat(db.sql("SELECT sale_status FROM property_parcels pp JOIN property_instances pi ON pi.parcel_id=pp.id WHERE pi.owned_asset_id=?").param(home).query(String.class).single())
                .as("다시 분양되지 않게").isEqualTo("DISABLED");
        assertThat(code(() -> homes.purchase(w.account, "gold", "cream", "bad-look"))).isEqualTo("INVALID_HOME_LOOK");
        assertThat(code(() -> homes.purchase(w.account, "#FF00AA", "cream", "bad-hex"))).as("직접 고른 색은 #rrggbb 소문자만").isEqualTo("INVALID_HOME_LOOK");
        assertThat(rules.validLook("#ff00aa", "#0a0b0c")).as("아무 색이나").isTrue();
    }

    @Test void placingChecksIslandPresenceDistanceBuildableLandAndGrid() {
        Who w = member(20_000);
        UUID home = buy(w);
        double[] s = spot(148.9);
        positions.clear(w.player);
        assertThat(code(() -> place(w, home, s[0], s[1], 0, "pink"))).isEqualTo("NOT_ON_ISLAND");
        positions.put(w.player, s[0] + 40, s[1]);
        assertThat(code(() -> place(w, home, s[0], s[1], 0, "pink"))).isEqualTo("HOME_TOO_FAR");
        positions.put(w.player, s[0], s[1] + 3);
        assertThat(code(() -> place(w, home, s[0] + 0.3, s[1], 0, "pink"))).isEqualTo("INVALID_HOME_SPOT");
        assertThat(code(() -> place(w, home, s[0], 120, 0, "pink"))).as("단지 길(차도) 위").isEqualTo("HOME_SPOT_BLOCKED");
        var placed = place(w, home, s[0], s[1], 0, "pink");
        assertThat(fee(placed)).isZero();
        assertThat(balance(w)).as("처음 놓기는 무료").isEqualTo(20_000 - rules.price);
        assertThat(homes.list().get("items").toString()).contains(home.toString(), "roof=pink");
        assertThat(economy.mine(w.account).get("items").toString()).contains("placement={");
    }

    @Test void moveAndRecolorCostTheirFeesAndTheSameSpotIsFree() {
        Who w = member(20_000);
        UUID home = buy(w);
        double[] a = spot(142.5), b = spot(155.3);
        positions.put(w.player, a[0], a[1] + 3);
        place(w, home, a[0], a[1], 0, "pink");
        long before = balance(w);
        assertThat(fee(place(w, home, a[0], a[1], 0, "pink"))).as("같은 자리 · 같은 색").isZero();
        assertThat(fee(place(w, home, a[0], a[1], 0, "sky"))).isEqualTo(rules.recolorFee);
        positions.put(w.player, b[0], b[1] + 3);
        assertThat(fee(place(w, home, b[0], b[1], 0, "sky"))).isEqualTo(rules.moveFee);
        assertThat(balance(w)).isEqualTo(before - rules.recolorFee - rules.moveFee);
        assertThat(db.sql("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='PROPERTY_MOVE'").param(w.player).query(Long.class).single()).isEqualTo(2);
        assertThat(db.sql("SELECT revision FROM home_placements WHERE property_asset_id=?").param(home).query(Long.class).single()).isEqualTo(3);
    }

    @Test void changingTheShapeCostsTheRecolorFeeAndNoShapeKeepsTheCurrentOne() {
        Who w = member(20_000);
        UUID home = buy(w);
        double[] a = spot(142.5);
        positions.put(w.player, a[0], a[1] + 3);
        place(w, home, a[0], a[1], 0, "pink");
        assertThat(homes.list().get("items").toString()).as("처음엔 기본 모양").contains("style=" + rules.defaultStyle());
        long before = balance(w);
        var round = homes.place(w.account, home, a[0], a[1], 0, "round", "pink", "cream", UUID.randomUUID().toString());
        assertThat(round.body().get("fee").asLong()).as("모양만 바꾸면 색칠비").isEqualTo(rules.recolorFee);
        assertThat(fee(place(w, home, a[0], a[1], 0, "pink"))).as("모양을 안 보내면 그대로").isZero();
        assertThat(balance(w)).isEqualTo(before - rules.recolorFee);
        assertThat(db.sql("SELECT house_style FROM home_placements WHERE property_asset_id=?").param(home).query(String.class).single()).isEqualTo("round");
        assertThat(economy.mine(w.account).get("items").toString()).contains("style=round");
        assertThat(code(() -> homes.place(w.account, home, a[0], a[1], 0, "castle", "pink", "cream", "bad-style"))).isEqualTo("INVALID_HOME_LOOK");
    }

    @Test void housesKeepTheirGapAndAHouseInsideMovesItsGuestsDoorstep() {
        Who a = member(20_000), b = member(20_000);
        UUID ha = buy(a), hb = buy(b);
        double[] s = spot(148.9);
        positions.put(a.player, s[0], s[1] + 3); positions.put(b.player, s[0], s[1] + 3);
        place(a, ha, s[0], s[1], 0, "pink");
        assertThat(code(() -> place(b, hb, s[0], s[1], 0, "pink"))).isEqualTo("HOME_SPOT_TAKEN");
        // 집 안에 있다가 주인이 옮기면 나올 자리가 새 문 앞
        UUID space = db.sql("SELECT id FROM space_instances WHERE property_asset_id=?").param(ha).query(UUID.class).single();
        properties.enter(a.account, space, Map.of("x", 1.0, "z", 2.0, "ry", 0.0));
        double[] t = spot(142.5);
        positions.put(a.player, t[0], t[1] + 3);
        place(a, ha, t[0], t[1], 0, "pink");
        var door = rules.door(t[0], t[1], 0);
        double rx = db.sql("SELECT (return_position->>'x')::float8 FROM player_space_presence WHERE player_id=?").param(a.player).query(Double.class).single();
        double rz = db.sql("SELECT (return_position->>'z')::float8 FROM player_space_presence WHERE player_id=?").param(a.player).query(Double.class).single();
        assertThat(rx).isCloseTo(door.retX(), org.assertj.core.data.Offset.offset(1e-9));
        assertThat(rz).isCloseTo(door.retZ(), org.assertj.core.data.Offset.offset(1e-9));
    }

    @Test void sellingTakesTheHouseOffTheIslandAndAllowsANewOne() {
        Who w = member(20_000);
        UUID home = buy(w);
        double[] s = spot(148.9);
        positions.put(w.player, s[0], s[1] + 3);
        place(w, home, s[0], s[1], 0, "pink");
        economy.sell(w.account, home, "sell-home");
        assertThat(homes.list().get("items").toString()).doesNotContain(home.toString());
        assertThat(db.sql("SELECT count(*) FROM home_placements WHERE property_asset_id=?").param(home).query(Long.class).single()).isZero();
        UUID again = buy(w);
        assertThat(again).isNotEqualTo(home);
    }

    UUID space(UUID home) { return db.sql("SELECT id FROM space_instances WHERE property_asset_id=?").param(home).query(UUID.class).single(); }
    String layout(Who w, UUID home, double x, double z, int floor) {
        long version = db.sql("SELECT layout_version FROM space_instances WHERE property_asset_id=?").param(home).query(Long.class).single();
        return code(() -> properties.saveLayout(w.account, space(home), version, List.of(new PropertyService.Placement("birch_stump_stool", x, z, 0, floor))));
    }
    String expand(Who w, UUID home, int level) { return code(() -> homes.expand(w.account, home, level, UUID.randomUUID().toString())); }

    @Test void expandingGoesOneLevelAtATimeRaisesTheHouseValueAndWidensTheRoomUpToTwoFloors() {
        long all = rules.price;
        for (int l = 2; l <= rules.maxLevel(); l++) all += rules.level(l).price();
        Who w = member(all);
        UUID home = buy(w);
        double[] s = spot(148.9);
        positions.put(w.player, s[0], s[1] + 3);
        place(w, home, s[0], s[1], 0, "pink");
        assertThat(economy.mine(w.account).get("items").toString()).contains("homeLevel=1");
        // 1단계: 예전 방 그대로 (가운데 |x| ≤ 4.1) · 2층 없음 — 방 안 자리면 가구 수량 검사(가진 가구 없음)까지 감
        assertThat(layout(w, home, 4.5, 0, 0)).isEqualTo("INVALID_PLACEMENT");
        assertThat(layout(w, home, 4.0, 0, 0)).isEqualTo("FURNITURE_NOT_OWNED");
        assertThat(layout(w, home, 0, 0, 1)).isEqualTo("INVALID_PLACEMENT");

        assertThat(expand(w, home, 3)).as("한 단계씩만").isEqualTo("HOME_LEVEL_CHANGED");
        assertThat(expand(w, home, 2)).isNull();
        assertThat(balance(w)).isEqualTo(all - rules.price - rules.level(2).price());
        assertThat(economy.mine(w.account).get("items").toString()).contains("homeLevel=2", "currentPrice=" + (rules.price + rules.level(2).price()));
        assertThat(expand(w, home, 2)).as("같은 단계를 다시 사지 않음").isEqualTo("HOME_LEVEL_CHANGED");
        assertThat(layout(w, home, 4.5, 0, 0)).as("넓어진 방").isEqualTo("FURNITURE_NOT_OWNED");
        assertThat(layout(w, home, 0, 0, 1)).as("아직 1층집").isEqualTo("INVALID_PLACEMENT");

        assertThat(expand(w, home, 3)).isNull();
        assertThat(expand(w, home, 4)).isNull();
        var stairs = HomeSiteRules.stairs(rules.level(4).halfX(), rules.level(4).halfZ());
        assertThat(layout(w, home, 0, 0, 1)).as("2층").isEqualTo("FURNITURE_NOT_OWNED");
        assertThat(layout(w, home, (stairs.x0() + stairs.x1()) / 2, stairs.z0() + 1, 0)).as("계단 자리").isEqualTo("INVALID_PLACEMENT");
        assertThat(homes.list().get("items").toString()).as("섬에서도 2층집으로").contains("level=4");
        assertThat(expand(w, home, 5)).isNull();
        assertThat(expand(w, home, 6)).isEqualTo("HOME_MAX_LEVEL");
        assertThat(balance(w)).isZero();
        assertThat(db.sql("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='PROPERTY_BUILD'").param(w.player).query(Long.class).single()).isEqualTo(rules.maxLevel() - 1);
        assertThat(db.sql("SELECT purchase_price FROM property_instances WHERE owned_asset_id=?").param(home).query(Long.class).single()).as("담보 가격도").isEqualTo(all);
    }

    @Test void expandingNeedsTheCoinsAndOnlyWorksOnMyOwnHome() {
        Who w = member(rules.price), other = member(100_000);
        UUID home = buy(w);
        assertThat(expand(w, home, 2)).isEqualTo("INSUFFICIENT_COIN");
        assertThat(expand(other, home, 2)).isEqualTo("PROPERTY_NOT_OWNED");
        assertThat(db.sql("SELECT home_level FROM space_instances WHERE property_asset_id=?").param(home).query(Integer.class).single()).isEqualTo(1);
    }

    @Test void aMortgageBuysAHomeSiteThatIsTheCollateralAndForeclosureTakesItDown() {
        Who w = member(rules.price - 2_000); // 2,000냥 모자람
        long limit = rules.price * com.ssafy.seoulisland.loan.LoanProperties.defaults().ltvPct() / 100;
        assertThat(code(() -> loans.mortgageHome(w.account, "pink", "cream", limit + 1, "too-much"))).isEqualTo("LOAN_LIMIT");
        assertThat(code(() -> loans.mortgageHome(w.account, "pink", "cream", 1_000, "too-little"))).isEqualTo("INSUFFICIENT_COIN");
        var bought = loans.mortgageHome(w.account, "sky", "mint", 2_000, "mortgage-home").body();
        UUID home = UUID.fromString(bought.get("propertyId").asString());
        assertThat(bought.get("homeSite").asBoolean()).isTrue();
        assertThat(balance(w)).isZero();
        String loan = db.sql("SELECT id::text FROM loans WHERE collateral_asset_id=? AND status='ACTIVE' AND kind='MORTGAGE'").param(home).query(String.class).single();
        assertThat(code(() -> loans.mortgageHome(w.account, "pink", "cream", 2_000, "second"))).as("1인 1채").isEqualTo("HOME_LIMIT_REACHED");
        double[] s = spot(148.9);
        positions.put(w.player, s[0], s[1] + 3);
        place(w, home, s[0], s[1], 0, "sky");
        db.sql("UPDATE loans SET created_at=now()-interval '22 days', accrued_until=now()-interval '22 days', due_at=now()-interval '8 days', foreclose_at=now()-interval '1 second' WHERE id=?::uuid").param(loan).update();
        assertThat(loans.forecloseDue()).anyMatch(f -> f.loans().contains(UUID.fromString(loan)));
        assertThat(db.sql("SELECT count(*) FROM home_placements WHERE property_asset_id=?").param(home).query(Long.class).single()).isZero();
        assertThat(homes.list().get("items").toString()).doesNotContain(home.toString());
    }

    @Test void anAdminTakesAHouseDownTheOwnerKeepsItAndCannotPlaceUntilTheBanEnds() {
        Who w = member(20_000), admin = member(0);
        UUID home = buy(w);
        double[] s = spot(148.9), t = spot(142.5);
        positions.put(w.player, s[0], s[1] + 3);
        place(w, home, s[0], s[1], 0, "pink");
        assertThat(adminHomes.list(null, null)).anyMatch(h -> h.get("propertyId").equals(home));
        assertThat(code(() -> adminHomes.remove(admin.player, home, new com.ssafy.seoulisland.admin.content.AdminHomeSiteService.Remove(" ", null, 0), "ip")))
                .as("사유 필수").isEqualTo("INVALID_REQUEST");
        var out = adminHomes.remove(admin.player, home, new com.ssafy.seoulisland.admin.content.AdminHomeSiteService.Remove("역 입구 막기", "다른 곳에 지어 주세요", 24), "ip");
        assertThat(out.get("banUntil")).isNotNull();
        assertThat(db.sql("SELECT count(*) FROM home_placements WHERE property_asset_id=?").param(home).query(Long.class).single()).isZero();
        assertThat(economy.mine(w.account).get("items").toString()).as("집은 그대로 내 것").contains(home.toString(), "placement=null");
        assertThat(db.sql("SELECT count(*) FROM admin_actions WHERE action='HOME_SITE_REMOVE' AND target_id=?").param(home.toString()).query(Long.class).single()).isEqualTo(1);
        assertThat(db.sql("SELECT count(*) FROM player_mail WHERE player_id=? AND kind='ADMIN_NOTICE'").param(w.player).query(Long.class).single()).isEqualTo(1);
        positions.put(w.player, t[0], t[1] + 3);
        assertThat(code(() -> place(w, home, t[0], t[1], 0, "pink"))).isEqualTo("HOME_PLACEMENT_BANNED");
        assertThat(code(() -> adminHomes.remove(admin.player, home, new com.ssafy.seoulisland.admin.content.AdminHomeSiteService.Remove("또 철거", null, 0), "ip"))).isEqualTo("NOT_FOUND");
        assertThat(adminHomes.lift(admin.player, w.player, "소명 받음", "ip").get("changed")).isEqualTo(true);
        long before = balance(w);
        assertThat(fee(place(w, home, t[0], t[1], 0, "pink"))).as("철거 뒤 다시 놓기는 무료").isZero();
        assertThat(balance(w)).isEqualTo(before);
        assertThat(adminHomes.lift(admin.player, w.player, "다시", "ip").get("changed")).isEqualTo(false);
    }

    @Test void retiringSongpaHousesRefundsOwnersOnceAndMovesVisitorsOut() throws Exception {
        Who w = member(1000), guest = member(0);
        UUID parcel = db.sql("SELECT id FROM property_parcels WHERE parcel_code='SONGPA-H2-101'").query(UUID.class).single();
        UUID asset = UUID.randomUUID(), space = UUID.randomUUID();
        db.sql("INSERT INTO owned_assets(id,asset_type,owner_player_id,lifecycle_status) VALUES(?,'PROPERTY',?,'ACTIVE')").params(asset, w.player).update();
        db.sql("INSERT INTO property_instances(owned_asset_id,parcel_id,property_type,purchase_price,income_calculated_at) VALUES(?,?,'STUDIO',3400,now())").params(asset, parcel).update();
        db.sql("INSERT INTO space_instances(id,property_asset_id) VALUES(?,?)").params(space, asset).update();
        db.sql("INSERT INTO placed_assets(id,space_id,item_code,position_x,position_z) VALUES(?,?,'birch_stump_stool',0,0)").params(UUID.randomUUID(), space).update();
        db.sql("INSERT INTO player_space_presence(player_id,space_id,return_position) VALUES(?,?,'{\"x\":7,\"z\":8,\"ry\":0}'::jsonb)").params(guest.player, space).update();
        String migration;
        try (var in = getClass().getResourceAsStream("/db/migration/V20261026072951__retire_songpa_houses.sql")) {
            migration = new String(in.readAllBytes(), java.nio.charset.StandardCharsets.UTF_8);
        }
        db.sql(migration).update();
        assertThat(balance(w)).isEqualTo(1000 + 3400);
        assertThat(db.sql("SELECT lifecycle_status FROM owned_assets WHERE id=?").param(asset).query(String.class).single()).isEqualTo("BURNED");
        assertThat(db.sql("SELECT count(*) FROM placed_assets WHERE space_id=?").param(space).query(Long.class).single()).isZero();
        assertThat(db.sql("SELECT count(*) FROM player_space_presence WHERE player_id=?").param(guest.player).query(Long.class).single()).isZero();
        assertThat(db.sql("SELECT last_position::text FROM players WHERE id=?").param(guest.player).query(String.class).single()).contains("7").contains("8");
        assertThat(db.sql("SELECT count(*) FROM player_mail WHERE player_id=? AND kind='ADMIN_NOTICE'").param(w.player).query(Long.class).single()).isEqualTo(1);
        assertThat(db.sql("SELECT sale_status FROM property_parcels WHERE id=?").param(parcel).query(String.class).single()).isEqualTo("DISABLED");
        db.sql(migration).update();
        assertThat(balance(w)).as("다시 돌려도 한 번만").isEqualTo(1000 + 3400);
        assertThat(List.of(db.sql("SELECT count(*) FROM coin_transactions WHERE reason_id=? AND reason_type='REFUND'").param(asset).query(Long.class).single())).containsExactly(1L);
    }
}
