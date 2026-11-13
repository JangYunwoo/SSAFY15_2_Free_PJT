package com.ssafy.seoulisland.property;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.fishing.FishingMarketService;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.support.PostgresInitializer;

/**
 * 집 수족관: 가구 배치 · 물고기 넣기/꺼내기 (OWNED → AQUARIUM → OWNED) · 중복 요청 · 수용량 · 판매 막기 · 남의 집 · 배치 저장 막기 · 다시 들어와도 그대로.
 */
@Tag("postgres")
@SpringBootTest
@ActiveProfiles({"test", "local"})
@ContextConfiguration(initializers = PostgresInitializer.class)
@Transactional
class AquariumServiceTest {
    @Autowired JdbcClient db;
    @Autowired AquariumService aquarium;
    @Autowired HomeSiteService homes;
    @Autowired PropertyService properties;
    @Autowired FishingMarketService market;
    @MockitoBean Island island;

    record Who(UUID account, UUID player) {
        PlayerPrincipal me() { return new PlayerPrincipal(account, player, "t"); }
    }

    Who member() {
        UUID a = UUID.randomUUID(), p = UUID.randomUUID();
        db.sql("INSERT INTO accounts(id) VALUES(?)").param(a).update();
        db.sql("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES(?,?,?,?)").params(p, a, "q" + a.toString().substring(0, 8), 50_000).update();
        return new Who(a, p);
    }

    UUID home(Who w) {
        UUID home = UUID.fromString(homes.purchase(w.account, "pink", "cream", UUID.randomUUID().toString()).body().get("propertyId").asString());
        return db.sql("SELECT id FROM space_instances WHERE property_asset_id=?").param(home).query(UUID.class).single();
    }

    long version(Who w, UUID space) { return ((Number) properties.placements(w.account, space).get("layoutVersion")).longValue(); }

    void place(Who w, UUID space, String... itemIds) {
        List<PropertyService.Placement> items = new java.util.ArrayList<>();
        double x = 0;
        for (String id : itemIds) {
            properties.purchaseFurniture(w.account, id, UUID.randomUUID().toString());
            items.add(new PropertyService.Placement(id, x, 0, 0, 0, 0));
            x += 3.5;
        }
        properties.saveLayout(w.account, space, version(w, space), items);
    }

    UUID fish(Who w) { return fish(w, 6); }

    UUID fish(Who w, int lengthCm) {
        UUID id = UUID.randomUUID();
        db.sql("INSERT INTO sea_fish_catches(id,player_id,species_code,length_cm,status,caught_at) VALUES (?,?,'MINNOW',?,'OWNED',now())")
                .params(id, w.player, lengthCm).update();
        return id;
    }

    void put(Who w, UUID space, UUID fish) { aquarium.put(w.account, space, UUID.randomUUID().toString(), new AquariumService.PutRequest(fish)); }

    String putCode(Who w, UUID space, UUID fish) { return code(() -> put(w, space, fish)); }

    String status(UUID fish) { return db.sql("SELECT status FROM sea_fish_catches WHERE id=?").param(fish).query(String.class).single(); }

    String code(Runnable r) {
        try { r.run(); return null; } catch (ApiProblem e) { return e.code(); }
    }

    @SuppressWarnings("unchecked")
    List<Map<String, Object>> fishIn(Who w, UUID space) { return (List<Map<String, Object>>) aquarium.view(w.account, space).get("fish"); }

    @SuppressWarnings("unchecked")
    List<Map<String, Object>> bag(Who w) { return (List<Map<String, Object>>) market.inventory(w.me()).get("items"); }

    @Test void soldRecordDisplaysWithoutReturningToBagOrPayingTwice() {
        Who w = member(), other = member();
        UUID space = home(w);
        place(w, space, "aquarium_small");
        UUID f = fish(w, 12);
        db.sql("UPDATE sea_fish_catches SET status='SOLD', sold_at=now(), sold_price=20, sale_price=20 WHERE id=?").param(f).update();
        assertThat(aquarium.records(w.account, space).get("items").toString()).contains(f.toString());
        assertThat(code(() -> aquarium.records(other.account, space))).isNotNull();
        put(w, space, f);
        assertThat(status(f)).isEqualTo("SOLD");
        assertThat(fishIn(w, space)).singleElement().satisfies(m -> assertThat(m.get("recordOnly")).isEqualTo(true));
        assertThat(bag(w)).isEmpty();
        assertThat(market.showcase(w.me(), f).get("lengthCm")).isEqualTo(12);
        assertThat(code(() -> market.showcase(other.me(), f))).isEqualTo("FISH_NOT_OWNED");
        assertThat(aquarium.put(w.account, space, "record-repeat", new AquariumService.PutRequest(f)).duplicate()).isTrue();
        assertThat(fishIn(w, space)).hasSize(1);
        assertThat(code(() -> properties.saveLayout(w.account, space, version(w, space), List.of()))).isEqualTo("AQUARIUM_NOT_EMPTY");
        aquarium.take(w.account, space, f, "record-take");
        assertThat(status(f)).isEqualTo("SOLD");
        assertThat(bag(w)).isEmpty();
        assertThat(fishIn(w, space)).isEmpty();
        assertThat(aquarium.take(w.account, space, f, "record-take-again").duplicate()).isTrue();
        assertThat(db.sql("SELECT sold_price FROM sea_fish_catches WHERE id=?").param(f).query(Integer.class).single()).isEqualTo(20);
    }

    @Test void soldRecordStillRespectsTankSizeAndCapacity() {
        Who w = member(); UUID space = home(w); place(w, space, "aquarium_small");
        UUID f = fish(w, 300);
        db.sql("UPDATE sea_fish_catches SET status='SOLD', sold_at=now(), sold_price=20 WHERE id=?").param(f).update();
        assertThat(putCode(w, space, f)).isEqualTo("AQUARIUM_TOO_SMALL");
        assertThat(status(f)).isEqualTo("SOLD");
    }

    @Test void putAndTakeMoveTheFishExactlyOnce() {
        Who w = member();
        UUID space = home(w);
        place(w, space, "aquarium_small");
        UUID f = fish(w);

        var put = aquarium.put(w.account, space, "put-1", new AquariumService.PutRequest(f));
        assertThat(put.duplicate()).isFalse();
        assertThat(status(f)).isEqualTo("AQUARIUM");
        assertThat(bag(w)).as("가방과 수족관에 동시에 있지 않음").noneMatch(m -> f.equals(m.get("id")));
        assertThat(fishIn(w, space)).extracting(m -> m.get("id")).containsExactly(f);

        assertThat(aquarium.put(w.account, space, "put-1", new AquariumService.PutRequest(f)).duplicate()).as("같은 키 재시도").isTrue();
        assertThat(aquarium.put(w.account, space, "put-2", new AquariumService.PutRequest(f)).duplicate()).as("두 번 누름").isTrue();
        assertThat(fishIn(w, space)).hasSize(1);

        assertThat(aquarium.take(w.account, space, f, "take-1").duplicate()).isFalse();
        assertThat(status(f)).isEqualTo("OWNED");
        assertThat(aquarium.take(w.account, space, f, "take-2").duplicate()).as("두 번 꺼내도 한 번만").isTrue();
        assertThat(bag(w)).filteredOn(m -> f.equals(m.get("id"))).hasSize(1);
        assertThat(fishIn(w, space)).isEmpty();
        assertThat(db.sql("SELECT count(*) FROM sea_fish_catches WHERE player_id=?").param(w.player).query(Long.class).single())
                .as("복제 · 분실 없음").isEqualTo(1);
    }

    @Test void capacityDependsOnPlacedAquariums() {
        Who w = member();
        UUID space = home(w);
        assertThat(code(() -> aquarium.put(w.account, space, "none", new AquariumService.PutRequest(fish(w))))).isEqualTo("AQUARIUM_NONE");
        place(w, space, "aquarium_small");
        for (int i = 0; i < 3; i++) aquarium.put(w.account, space, "p" + i, new AquariumService.PutRequest(fish(w)));
        UUID extra = fish(w);
        assertThat(code(() -> aquarium.put(w.account, space, "p3", new AquariumService.PutRequest(extra)))).isEqualTo("AQUARIUM_FULL");
        assertThat(status(extra)).isEqualTo("OWNED");
        assertThat(aquarium.view(w.account, space).get("capacity")).isEqualTo(3);
    }

    @Test void bigFishTakeMoreRoomAndNeedABigEnoughTank() {
        Who w = member();
        UUID space = home(w);
        place(w, space, "aquarium_small"); // 3칸 · 40cm 까지
        UUID sixty = fish(w, 60), huge = fish(w, 200);
        assertThat(putCode(w, space, sixty)).as("작은 수족관엔 60cm 안 들어감").isEqualTo("AQUARIUM_TOO_SMALL");
        assertThat(putCode(w, space, huge)).isEqualTo("AQUARIUM_TOO_SMALL");
        assertThat(status(huge)).isEqualTo("OWNED");

        UUID a = fish(w, 25), b = fish(w, 35); // 1칸 + 2칸 = 3칸
        put(w, space, a);
        put(w, space, b);
        assertThat(putCode(w, space, fish(w, 10))).as("칸이 꽉 참").isEqualTo("AQUARIUM_FULL");

        // 3 + 10칸 · 큰 수족관은 길이 제한 없음 (큰 수족관 3×1 이 들어갈 빈자리를 찾아 놓음)
        properties.purchaseFurniture(w.account, "aquarium_large", UUID.randomUUID().toString());
        boolean placed = false;
        for (double z = -3; z <= 3 && !placed; z += 0.5)
            for (double x = -2; x <= 2 && !placed; x += 0.5) {
                if (Math.abs(x) < 2 && Math.abs(z) < 1.1) continue; // 작은 수족관(0,0) 자리
                double fx = x, fz = z;
                placed = code(() -> properties.saveLayout(w.account, space, version(w, space), List.of(
                        new PropertyService.Placement("aquarium_small", 0, 0, 0, 0, 0),
                        new PropertyService.Placement("aquarium_large", fx, fz, 0, 0, 0)))) == null;
            }
        assertThat(placed).as("큰 수족관 놓을 자리").isTrue();
        put(w, space, huge);  // 6칸
        UUID one20 = fish(w, 120);
        put(w, space, one20); // 4칸 → 큰 수족관 10칸 꽉 참
        assertThat(putCode(w, space, fish(w, 90))).as("90cm(4칸)는 큰 수족관에만 → 자리 없음").isEqualTo("AQUARIUM_FULL");
        Map<String, Object> view = aquarium.view(w.account, space);
        assertThat(view.get("capacity")).isEqualTo(13);
        assertThat(view.get("used")).isEqualTo(13);

        // 작은 수족관만 남기면 큰 물고기가 갈 곳이 없음 → 배치 저장 막힘
        assertThat(code(() -> properties.saveLayout(w.account, space, version(w, space),
                List.of(new PropertyService.Placement("aquarium_small", 0, 0, 0, 0, 0))))).isEqualTo("AQUARIUM_NOT_EMPTY");
        assertThat(status(huge)).isEqualTo("AQUARIUM");
    }

    @Test void packingRulesMatchTheClient() {
        assertThat(AquariumRules.slots(30)).isEqualTo(1);
        assertThat(AquariumRules.slots(30.5)).isEqualTo(2);
        assertThat(AquariumRules.slots(80)).isEqualTo(2);
        assertThat(AquariumRules.slots(150)).isEqualTo(4);
        assertThat(AquariumRules.slots(350)).isEqualTo(6);
        assertThat(AquariumRules.smallestTankFor(40)).isEqualTo("aquarium_small");
        assertThat(AquariumRules.smallestTankFor(41)).isEqualTo("aquarium_medium");
        assertThat(AquariumRules.smallestTankFor(400)).isEqualTo("aquarium_large");
        // 큰 물고기부터, 들어갈 수 있는 가장 작은 수족관에
        var at = AquariumRules.pack(List.of("aquarium_large", "aquarium_small"), List.of(
                new AquariumRules.Fish("a", 10), new AquariumRules.Fish("b", 200), new AquariumRules.Fish("c", 35))).orElseThrow();
        assertThat(at).containsExactly(1, 0, 1);
        assertThat(AquariumRules.pack(List.of("aquarium_large"), List.of(new AquariumRules.Fish("a", 200), new AquariumRules.Fish("b", 160)))).isEmpty();
    }

    @Test void fishInTheAquariumCannotBeSold() {
        Who w = member();
        UUID space = home(w);
        place(w, space, "aquarium_small");
        UUID f = fish(w), other = fish(w);
        aquarium.put(w.account, space, "p", new AquariumService.PutRequest(f));
        when(island.atNoryangjinMarket(w.account)).thenReturn(true);
        assertThat(code(() -> market.sell(w.me(), f, "sell-1"))).isNotNull();
        market.sellAll(w.me(), "sell-all");
        assertThat(status(f)).as("판매 전체에서도 빠짐").isEqualTo("AQUARIUM");
        assertThat(status(other)).isEqualTo("SOLD");
    }

    @Test void onlyTheOwnerChangesTheAquariumAndOnlyTheirOwnBagFish() {
        Who owner = member(), visitor = member();
        UUID space = home(owner);
        place(owner, space, "aquarium_small");
        UUID mine = fish(owner), theirs = fish(visitor);
        aquarium.put(owner.account, space, "p", new AquariumService.PutRequest(mine));

        assertThat(code(() -> aquarium.put(visitor.account, space, "v", new AquariumService.PutRequest(theirs)))).isEqualTo("SPACE_NOT_FOUND");
        assertThat(code(() -> aquarium.take(visitor.account, space, mine, "v2"))).isEqualTo("FISH_NOT_IN_AQUARIUM");
        assertThat(code(() -> aquarium.put(owner.account, space, "o", new AquariumService.PutRequest(theirs)))).as("남의 물고기").isEqualTo("FISH_NOT_IN_BAG");
        assertThat(status(mine)).isEqualTo("AQUARIUM");
        assertThat(status(theirs)).isEqualTo("OWNED");

        Map<String, Object> visit = aquarium.view(visitor.account, space);
        assertThat(visit.get("canEdit")).as("방문자는 구경만").isEqualTo(false);
        assertThat((List<?>) visit.get("fish")).hasSize(1);
    }

    @Test void aquariumWithFishCannotBeRemovedUntilEmptied() {
        Who w = member();
        UUID space = home(w);
        place(w, space, "aquarium_small");
        UUID f = fish(w);
        aquarium.put(w.account, space, "p", new AquariumService.PutRequest(f));

        assertThat(code(() -> properties.saveLayout(w.account, space, version(w, space), List.of()))).isEqualTo("AQUARIUM_NOT_EMPTY");
        // 옮기기는 됨 (수용량 그대로)
        properties.saveLayout(w.account, space, version(w, space), List.of(new PropertyService.Placement("aquarium_small", 0.5, 0, 1, 0, 0)));
        assertThat(fishIn(w, space)).as("다시 불러와도 그대로").hasSize(1);
        aquarium.take(w.account, space, f, "t");
        properties.saveLayout(w.account, space, version(w, space), List.of());
        assertThat(aquarium.view(w.account, space).get("capacity")).isEqualTo(0);
    }
}
