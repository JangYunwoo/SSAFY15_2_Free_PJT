package com.ssafy.seoulisland.property;

import static org.assertj.core.api.Assertions.assertThat;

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

/** 단독주택 놀러 가기 · 집 앞 우체통 방명록: 누구나 구경 · 쓰기 규칙(내 집 · 거리 · 하루 3통) · 받은 사람에게 메일 한 번만. */
@Tag("postgres")
@SpringBootTest
@ActiveProfiles({"test", "local"})
@ContextConfiguration(initializers = PostgresInitializer.class)
@Import(FakeIslandPositions.Config.class)
@Transactional
class HomeGuestbookPostgresTest {
    @Autowired JdbcClient db;
    @Autowired HomeSiteService homes;
    @Autowired HomeSiteRules rules;
    @Autowired HomeGuestbookService guestbook;
    @Autowired PropertyService properties;
    @Autowired PropertyEconomyService economy;
    @Autowired FakeIslandPositions positions;

    record Who(UUID account, UUID player) {}

    Who member(long coins) {
        UUID a = UUID.randomUUID(), p = UUID.randomUUID();
        db.sql("INSERT INTO accounts(id) VALUES(?)").param(a).update();
        db.sql("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES(?,?,?,?)").params(p, a, "g" + a.toString().substring(0, 8), coins).update();
        return new Who(a, p);
    }
    String code(Runnable r) { try { r.run(); return null; } catch (ApiProblem e) { return e.code(); } }

    /** 집 하나를 사서 빈 땅에 놓음 → propertyId (HomeSitePostgresTest 와 같은 찾기) */
    UUID placedHome(Who w, double ox) {
        UUID home = UUID.fromString(homes.purchase(w.account, "pink", "cream", UUID.randomUUID().toString()).body().get("propertyId").asString());
        for (int r = 0; r <= 12; r++) for (int dz = -r; dz <= r; dz++) for (int dx = -r; dx <= r; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dz)) != r) continue;
            double x = Math.rint(ox * 2) / 2 + dx / 2.0, z = Math.rint(114.6 * 2) / 2 + dz / 2.0;
            if (rules.spotError(x, z, 0) != null) continue;
            positions.put(w.player, x, z + 3);
            homes.place(w.account, home, x, z, 0, null, "pink", "cream", UUID.randomUUID().toString());
            return home;
        }
        throw new AssertionError("빈 땅이 없음");
    }
    double[] at(UUID home) {
        return db.sql("SELECT x, z FROM home_placements WHERE property_asset_id=?").param(home).query((rs, i) -> new double[] {rs.getDouble(1), rs.getDouble(2)}).single();
    }

    @Test void anyoneCanVisitAPlacedHomeButOnlyTheOwnerEditsIt() {
        Who owner = member(20_000), guest = member(0);
        UUID home = placedHome(owner, 148.9);
        @SuppressWarnings("unchecked") var items = (List<Map<String, Object>>) homes.list().get("items");
        Object space = items.stream().filter(h -> home.toString().equals(h.get("propertyId"))).findFirst().orElseThrow().get("spaceId");
        assertThat(space).as("공개 목록에 공간 번호").isNotNull();
        var r = properties.enter(guest.account, UUID.fromString((String) space), Map.of("x", 0.0, "z", 0.0, "ry", 0.0));
        assertThat(r.get("canEdit")).isEqualTo(false);
    }

    @Test void residenceUnitsAreOpenToAnyMemberToo() {
        Who owner = member(20_000), guest = member(0);
        UUID parcel = UUID.randomUUID();
        String building = "TV-" + parcel.toString().substring(0, 8);
        db.sql("""
            INSERT INTO property_parcels(id,parcel_code,name,district,property_type,property_class,base_price,furniture_allowance,sort_order,building_code,unit_label)
            VALUES(?,?,'테스트 세대','종로구','STUDIO','APARTMENT',1500,'{}'::jsonb,1000,?,'101호')
            """).params(parcel, building + "-101", building).update();
        String space = properties.purchase(owner.account, parcel, UUID.randomUUID().toString()).body().get("spaceId").asString();
        @SuppressWarnings("unchecked") var items = (List<Map<String, Object>>) economy.parcels(guest.account).get("items");
        var unit = items.stream().filter(i -> parcel.equals(i.get("parcelId"))).findFirst().orElseThrow();
        assertThat(unit.get("status")).isEqualTo("SOLD");
        assertThat(String.valueOf(unit.get("spaceId"))).as("남의 세대도 공간 번호로 들어감").isEqualTo(space);
        var r = properties.enter(guest.account, UUID.fromString(space), Map.of("x", 0.0, "z", 0.0, "ry", 0.0));
        assertThat(r.get("canEdit")).isEqualTo(false);
    }

    @Test void guestsLeaveNotesAtTheMailboxWithinTheRules() {
        Who owner = member(20_000), guest = member(0);
        UUID home = placedHome(owner, 148.9);
        double[] h = at(home);

        positions.clear(guest.player);
        assertThat(code(() -> guestbook.post(guest.player, home, "안녕!"))).isEqualTo("NOT_ON_ISLAND");
        positions.put(guest.player, h[0] + rules.nearRadius + 5, h[1]);
        assertThat(code(() -> guestbook.post(guest.player, home, "안녕!"))).isEqualTo("GUESTBOOK_TOO_FAR");
        positions.put(guest.player, h[0], h[1] + 3);
        assertThat(code(() -> guestbook.post(guest.player, home, "   "))).isEqualTo("GUESTBOOK_EMPTY");
        assertThat(code(() -> guestbook.post(guest.player, home, "가".repeat(HomeGuestbookService.MAX_LENGTH + 1)))).isEqualTo("GUESTBOOK_TOO_LONG");
        assertThat(code(() -> guestbook.post(owner.player, home, "내 집"))).isEqualTo("GUESTBOOK_OWN_HOME");

        assertThat(guestbook.post(guest.player, home, "  집이 정말 예뻐요  ").get("remaining")).isEqualTo(2);
        guestbook.post(guest.player, home, "또 올게요");
        guestbook.post(guest.player, home, "세 번째");
        assertThat(code(() -> guestbook.post(guest.player, home, "네 번째"))).isEqualTo("GUESTBOOK_LIMIT");

        var mine = guestbook.view(owner.player, home, null);
        assertThat(mine.get("mine")).isEqualTo(true);
        assertThat(mine.get("items").toString()).contains("집이 정말 예뻐요", "또 올게요", "세 번째").doesNotContain("  집이");
        var theirs = guestbook.view(guest.player, home, null);
        assertThat(theirs.get("mine")).isEqualTo(false);
        assertThat(theirs.get("remaining")).isEqualTo(0);

        Who other = member(0);
        positions.put(other.player, h[0], h[1] + 3);
        guestbook.post(other.player, home, "저도 놀러 왔어요");
        var others = guestbook.view(other.player, home, null);
        assertThat(others.get("items").toString()).as("손님도 다른 사람이 남긴 방명록까지 봄")
                .contains("저도 놀러 왔어요", "집이 정말 예뻐요", "또 올게요", "세 번째");
        assertThat(others.get("remaining")).isEqualTo(2);
        assertThat(guestbook.view(guest.player, home, null).get("items").toString()).contains("저도 놀러 왔어요");
        assertThat(code(() -> guestbook.view(guest.player, UUID.randomUUID(), null))).isEqualTo("HOME_NOT_FOUND");
    }

    @Test void theOwnerGetsOneMailPerNoteWhenTheyAreAround() {
        Who owner = member(20_000), guest = member(0);
        UUID home = placedHome(owner, 148.9);
        double[] h = at(home);
        positions.put(guest.player, h[0], h[1] + 3);
        guestbook.post(guest.player, home, "놀러 왔다 가요");
        guestbook.post(guest.player, home, "다음에 또!");

        assertThat(guestbook.deliverPending(owner.player)).as("섬에 들어오면 밀린 방명록을 메일로").isEqualTo(2);
        assertThat(guestbook.deliverPending(owner.player)).as("한 번만").isZero();
        var mails = db.sql("SELECT title, body FROM player_mail WHERE player_id=? AND kind='GUESTBOOK' ORDER BY id")
                .param(owner.player).query((rs, i) -> rs.getString(1) + "|" + rs.getString(2)).list();
        assertThat(mails).hasSize(2);
        assertThat(mails.get(0)).contains("님이 방명록을 남겼어요", "놀러 왔다 가요");
        assertThat(db.sql("SELECT count(*) FROM home_guestbook WHERE owner_player_id=? AND mailed_at IS NULL").param(owner.player).query(Integer.class).single()).isZero();
    }
}
