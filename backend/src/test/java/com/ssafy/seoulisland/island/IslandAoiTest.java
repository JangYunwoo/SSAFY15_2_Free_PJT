package com.ssafy.seoulisland.island;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.util.ArrayList;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.web.socket.WebSocketSession;

import com.ssafy.seoulisland.island.IslandAoi.Level;

/** 거리로 거르기 격자 (S5, 설계 B-1): 가까움 · 중간 · 멂 · 실내 · 세워 둔 차 */
class IslandAoiTest {

    final IslandAoi aoi = new IslandAoi(80, 200);
    int seq;

    Resident at(String place, double x, double z) {
        WebSocketSession s = mock(WebSocketSession.class);
        when(s.getId()).thenReturn("s" + (seq++));
        Resident r = new Resident(s, null, null);
        r.id = "g" + seq;
        r.place = place;
        r.x = x;
        r.z = z;
        r.joined = true;
        return r;
    }

    Map<Resident, Level> around(Resident to, Resident... all) {
        aoi.rebuild(List.of(all));
        Map<Resident, Level> out = new IdentityHashMap<>();
        aoi.around(to, out);
        return out;
    }

    @Test
    @DisplayName("바깥: 80m 안은 가까움 · 200m 안은 중간 · 그 밖은 멂(빠짐) · 나는 빠짐")
    void 거리_등급() {
        Resident me = at("world", 0, 0);
        Resident near = at("world", 79, 0);
        Resident edge = at("world", 0, -80);
        Resident mid = at("boat", 120, 120);   // 169.7m
        Resident far = at("tour", 0, 201);
        Map<Resident, Level> got = around(me, me, near, edge, mid, far);
        assertThat(got).containsEntry(near, Level.NEAR).containsEntry(edge, Level.NEAR)
                .containsEntry(mid, Level.MID).doesNotContainKey(far).doesNotContainKey(me);
    }

    @Test
    @DisplayName("격자 칸 경계 · 음수 좌표에서도 같은 거리 규칙")
    void 칸_경계() {
        Resident me = at("world", -1, -1);           // 칸 (-1,-1)
        Resident a = at("world", 1, 1);              // 칸 (0,0), 2.8m
        Resident b = at("world", -190, -1);          // 칸 (-3,-1), 189m → 중간
        Resident c = at("world", 63.9, 127.9);       // 칸 (0,1)
        Map<Resident, Level> got = around(me, me, a, b, c);
        assertThat(got).containsEntry(a, Level.NEAR).containsEntry(b, Level.MID).containsEntry(c, Level.MID);
    }

    @Test
    @DisplayName("같은 실내 장소끼리만: 가게 · 집 · 레이스 방은 거리와 상관없이 가까움, 바깥과는 서로 안 보임")
    void 실내() {
        Resident cafe1 = at("shop:cafe", 0, 0);
        Resident cafe2 = at("shop:cafe", 500, 500);
        Resident bank = at("shop:bank", 0, 0);
        Resident out = at("world", 0, 0);
        Resident race1 = at("race:11111111-1111-1111-1111-111111111111", 10, 10);
        Resident race2 = at("race:11111111-1111-1111-1111-111111111111", 300, 10);
        Resident raceOther = at("race:22222222-2222-2222-2222-222222222222", 10, 10);
        Resident[] all = {cafe1, cafe2, bank, out, race1, race2, raceOther};

        assertThat(around(cafe1, all)).containsOnlyKeys(cafe2).containsEntry(cafe2, Level.NEAR);
        assertThat(around(out, all)).as("바깥 사람은 실내 · 레이스 사람을 안 받음").isEmpty();
        assertThat(around(race1, all)).containsOnlyKeys(race2);
        assertThat(around(bank, all)).isEmpty();
    }

    @Test
    @DisplayName("주인이 실내 · 멀리 있어도 세워 둔 차가 200m 안이면 한 번 보기(GLANCE), 레이스 방 차는 아님")
    void 세워_둔_차() {
        Resident me = at("world", 0, 0);
        Resident inShop = at("shop:cafe", 3, 3);
        inShop.carOn = true;
        inShop.carX = 30;
        inShop.carZ = 0;
        Resident walkedAway = at("world", 400, 0);
        walkedAway.carOn = true;
        walkedAway.carX = -150;
        walkedAway.carZ = 0;
        Resident racer = at("race:11111111-1111-1111-1111-111111111111", 0, 0);
        racer.carOn = true;
        Resident nearWithCar = at("world", 10, 0);
        nearWithCar.carOn = true;
        nearWithCar.carX = 190;
        Map<Resident, Level> got = around(me, me, inShop, walkedAway, racer, nearWithCar);
        assertThat(got).containsEntry(inShop, Level.GLANCE).containsEntry(walkedAway, Level.GLANCE)
                .containsEntry(nearWithCar, Level.NEAR).doesNotContainKey(racer);
    }

    @Test
    @DisplayName("열차 안 사람은 바깥 사람을 보고, 바깥 사람은 열차 안 사람을 안 본다")
    void 열차() {
        Resident rider = at("train", 0, 0);
        Resident rider2 = at("train", 900, 0);
        Resident walker = at("world", 50, 0);
        assertThat(around(rider, rider, rider2, walker)).containsEntry(walker, Level.NEAR).containsEntry(rider2, Level.NEAR);
        assertThat(around(walker, rider, rider2, walker)).isEmpty();
    }

    @Test
    @DisplayName("격자로 찾은 결과 = 모든 쌍을 직접 따진 결과 (무작위 300명)")
    void 격자와_전수_비교() {
        Random rnd = new Random(7);
        String[] places = {"world", "world", "world", "boat", "tour", "train", "shop:cafe", "space:x", "race:r"};
        List<Resident> all = new ArrayList<>();
        for (int i = 0; i < 300; i++) {
            Resident r = at(places[rnd.nextInt(places.length)], rnd.nextDouble() * 520 - 200, rnd.nextDouble() * 360 - 170);
            if (rnd.nextInt(4) == 0) {
                r.carOn = true;
                r.carX = rnd.nextDouble() * 520 - 200;
                r.carZ = rnd.nextDouble() * 360 - 170;
            }
            all.add(r);
        }
        aoi.rebuild(all);
        Map<Resident, Level> got = new IdentityHashMap<>();
        for (Resident to : all) {
            aoi.around(to, got);
            for (Resident o : all) {
                assertThat(got.get(o)).as("%s(%s) → %s(%s)", to.id, to.place, o.id, o.place).isEqualTo(aoi.level(to, o));
            }
        }
    }
}
