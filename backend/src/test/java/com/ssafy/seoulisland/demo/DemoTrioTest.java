package com.ssafy.seoulisland.demo;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.simple.JdbcClient;
import com.ssafy.seoulisland.island.Island;

/** 시연 NPC 다영(예전 종빈) · 현민: 평소 자리 · 동작 · 외형 · 스위치. */
class DemoTrioTest {
    final Island island = mock(Island.class);
    final JdbcClient db = mock(JdbcClient.class, RETURNS_DEEP_STUBS);

    DemoTrio trio(boolean on) { return new DemoTrio(on, island, db); }

    @Test void bothStandAtTheirHomeDoingTheirOwnThing() {
        var list = trio(true).wire(1000, false);
        assertThat(list).extracting(e -> e.get("id")).containsExactly("npc-hyunmin", "npc-jongbin");
        assertThat(list).extracting(e -> e.get("name")).containsExactly("현민", "다영");
        assertThat(list).extracting(e -> e.get("a")).containsExactly("bench", "bench"); // 2026-11-22: 둘 다 길가 벤치에 앉아 있음
        assertThat(list.getFirst()).containsEntry("x", -22.2).containsEntry("z", 90.0).containsEntry("yaw", 2.54).containsEntry("pl", "world").doesNotContainKey("look");
    }
    @Test void hyunminLooksLikeSatoruAndJongbinLikeTheOther() {
        assertThat(DemoTrio.DEFS).extracting(DemoTrio.Def::name, DemoTrio.Def::lookNickname)
                .containsExactly(tuple("현민", "종빈 사토루"), tuple("다영", "MC 종빈"));
    }
    @Test void eachHasABigFishToShowSilently() {
        var t = trio(true);
        t.showFish("hyunmin");
        verify(island).announce(argThat(m -> "fish-showcase".equals(m.get("t")) && "npc-hyunmin".equals(m.get("id"))
                && "참다랑어".equals(((Map<?, ?>) m.get("fish")).get("name")) && !m.containsKey("text")));
        assertThat(DemoTrio.DEFS).allSatisfy(d -> assertThat(d.fish()).containsKeys("id", "speciesCode", "name", "lengthCm", "color", "shape"));
        verify(island, never()).announce(argThat(m -> "chat".equals(m.get("t"))));
    }
    // 2026-11-20: 외형은 그 플레이어가 섬에서 보이는 그대로 (기본 생김새 + 입은 옷) — 없는 열을 읽어 늘 기본 모습이던 문제
    @Test void theLookIsWhatThatPlayerWearsOnTheIslandOrTheDefaultWhenMissing() {
        UUID satoru = UUID.randomUUID();
        when(db.sql(anyString()).param(any()).query(UUID.class).optional()).thenReturn(Optional.of(satoru), Optional.empty());
        var customization = mock(com.ssafy.seoulisland.mvp.CustomizationService.class);
        var worn = tools.jackson.databind.json.JsonMapper.builder().build().createObjectNode().put("top", "hoodie").put("hat", "beanie");
        when(customization.lookOf(satoru)).thenReturn(worn);
        var t = trio(true);
        t.customization(customization);
        t.loadLooks();
        var list = t.wire(1000, true);
        var hyunmin = (tools.jackson.databind.JsonNode) list.get(0).get("look");
        assertThat(hyunmin.path("top").asText()).isEqualTo("hoodie"); // 그 플레이어가 입은 옷 그대로
        assertThat(hyunmin.path("hat").asText()).isEqualTo("beanie");
        assertThat(hyunmin.path("shirt").isString()).as("11-22: shirt 가 없어도 화면이 버리지 않게 채움").isTrue();
        // 2026-11-21: 다영은 플레이어 외형을 못 찾아도 정해 둔 옷을 입은 기본 생김새 (빈 외형이면 화면이 기본 남자 모습으로 그렸다)
        assertThat(((tools.jackson.databind.JsonNode) list.get(1).get("look")).path("outer").asText()).isEqualTo("zipup_hotpink_half");
        verify(db, atLeastOnce()).sql(DemoCast.BY_NICKNAME);
    }
    @Test void aBrokenLookNeverStopsThem() {
        when(db.sql(anyString()).param(any()).query(UUID.class).optional()).thenThrow(new IllegalStateException("db down"));
        var t = trio(true);
        t.customization(mock(com.ssafy.seoulisland.mvp.CustomizationService.class));
        assertThatCode(t::loadLooks).doesNotThrowAnyException();
        assertThat(t.wire(1000, true).getFirst().get("look")).isEqualTo(Map.of());
    }
    @Test void eachTickTellsTheWholeIsland() {
        trio(true).tick(1000);
        verify(island).announce(argThat(m -> "demo-npc".equals(m.get("t")) && ((List<?>) m.get("list")).size() == 2));
    }
    @Test void theSwitchOffKeepsThemAway() {
        var t = trio(false);
        t.start();
        assertThat(t.enabled()).isFalse();
        verifyNoInteractions(island);
    }

    // ── 동행 (커밋 5) ──
    final UUID me = UUID.randomUUID(), other = UUID.randomUUID();
    List<Island.ConversationResident> live = new ArrayList<>();
    Island.ConversationResident at(UUID id, double x, double z, String place) { return new Island.ConversationResident(id, "p" + id, "진행자", place, x, z, "c" + id); }
    DemoTrio live(double x, double z) {
        live.clear(); live.add(at(me, x, z, "world")); live.add(at(other, x + 1, z, "world"));
        when(island.conversationResidents()).thenAnswer(i -> List.copyOf(live));
        return trio(true);
    }
    void walk(DemoTrio t, double toX, double toZ, int ticks, long[] clock) {
        var start = live.getFirst();
        for (int k = 1; k <= ticks; k++) {
            double f = (double) k / ticks;
            live.set(0, at(me, start.x() + (toX - start.x()) * f, start.z() + (toZ - start.z()) * f, start.place()));
            clock[0] += DemoTrio.TICK_MS; t.tick(clock[0]);
        }
    }
    static double[] pos(DemoTrio t, String code) { var n = t.npcs.get(code); return new double[]{n.x, n.z}; }

    @Test void doubleClickFollowsWithAWaveAndAgainSendsHomeWithAWave() {
        var t = live(-12.5, 93);
        var r = t.toggle(me, "hyunmin", 0);
        assertThat(r.following()).isTrue();
        assertThat(t.followersOf(me)).extracting(DemoTrio.Def::code).containsExactly("hyunmin");
        assertThatThrownBy(() -> t.toggle(other, "hyunmin", 0)).hasFieldOrPropertyWithValue("code", "AGENT_TAKEN");
        assertThat(t.toggle(me, "hyunmin", 1).following()).isFalse();
        assertThat(t.followersOf(me)).isEmpty();
        verify(island, times(2)).announce(argThat(m -> "emote".equals(m.get("t")) && "npc-hyunmin".equals(m.get("id")) && "wave".equals(m.get("e"))));
    }
    @Test void callingFromFarAwayOrIndoorsIsRefused() {
        var t = live(200, 200);
        assertThatThrownBy(() -> t.toggle(me, "jongbin", 0)).hasFieldOrPropertyWithValue("code", "AGENT_NOT_NEAR");
        live.set(0, at(me, -18.5, 92, "space:" + UUID.randomUUID()));
        assertThatThrownBy(() -> t.toggle(me, "jongbin", 0)).hasFieldOrPropertyWithValue("code", "AGENT_NOT_NEAR");
        assertThatThrownBy(() -> t.toggle(me, "nobody", 0)).hasFieldOrPropertyWithValue("code", "NPC_NOT_FOUND");
    }
    @Test void bothWalkBehindThePresenterInLineAlongItsPath() {
        var t = live(-15, 93);
        long[] clock = {0};
        t.toggle(me, "hyunmin", 0); t.toggle(me, "jongbin", 1);
        walk(t, -15, 123, 60, clock); // 30m 북쪽으로 12초
        for (int k = 0; k < 20; k++) { clock[0] += DemoTrio.TICK_MS; t.tick(clock[0]); }
        double first = 123 - pos(t, "hyunmin")[1], second = 123 - pos(t, "jongbin")[1];
        assertThat(first).isBetween(DemoTrio.GAP - 0.5, DemoTrio.GAP + 0.5);
        assertThat(second).isBetween(DemoTrio.GAP + DemoTrio.GAP_STEP - 0.5, DemoTrio.GAP + DemoTrio.GAP_STEP + 0.5);
        assertThat(pos(t, "hyunmin")[0]).isCloseTo(-15, within(0.6));
        assertThat(t.npcs.get("hyunmin").anim).isEqualTo("idle");
    }
    @Test void theyWaitOutsideWhileThePresenterIsInAGameOrShop() {
        var t = live(-15, 93);
        long[] clock = {0};
        t.toggle(me, "hyunmin", 0);
        walk(t, -15, 100, 20, clock);
        double[] before = pos(t, "hyunmin");
        live.set(0, at(me, 0, 0, "game:stairs"));
        for (int k = 0; k < 10; k++) { clock[0] += DemoTrio.TICK_MS; t.tick(clock[0]); }
        assertThat(pos(t, "hyunmin")).containsExactly(before);
        assertThat(t.followersOf(me)).hasSize(1);
    }
    @Test void afterAFarDriveTheyComeBackFromBehindOutOfSight() {
        var t = live(-15, 93);
        long[] clock = {0};
        t.toggle(me, "hyunmin", 0);
        when(island.conversationVehicle(me)).thenReturn(new Island.ConversationVehicle(me, "p" + me, "c" + me, "world", 0, 0, 0, UUID.randomUUID(), null, false, true, true, null, me, List.of()));
        walk(t, -15, 293, 25, clock); // 200m 를 5초 (차를 몰고)
        double[] at = pos(t, "hyunmin");
        assertThat(293 - at[1]).as("운전 중에는 뛰어서 뒤따를 뿐 옮겨 오지 않음").isGreaterThan(DemoTrio.SNAP);
        when(island.conversationVehicle(me)).thenReturn(null); // 내림
        clock[0] += DemoTrio.TICK_MS; t.tick(clock[0]);
        assertThat(293 - pos(t, "hyunmin")[1]).as("진행자 뒤 약 SNAP_BEHIND (발자국 간격만큼 차이)").isBetween(DemoTrio.SNAP_BEHIND - 2, DemoTrio.SNAP_BEHIND + 9);
    }
    @Test void sentHomeTheyWalkBackAlongTheirPathThenResumeTheirOwnThing() {
        var t = live(-12.5, 93);
        long[] clock = {0};
        t.toggle(me, "hyunmin", 0);
        walk(t, -12.5, 110, 30, clock);
        t.toggle(me, "hyunmin", clock[0]);
        live.set(0, at(me, -12.5, 110, "world"));
        clock[0] += DemoTrio.TICK_MS; t.tick(clock[0]);
        assertThat(t.npcs.get("hyunmin").anim).isEqualTo("walk");
        for (int k = 0; k < 200 && t.npcs.get("hyunmin").mode != DemoTrio.Mode.HOME; k++) { clock[0] += DemoTrio.TICK_MS; t.tick(clock[0]); }
        var n = t.npcs.get("hyunmin");
        assertThat(n.mode).isEqualTo(DemoTrio.Mode.HOME);
        assertThat(n.anim).isEqualTo("bench");
        assertThat(new double[]{n.x, n.z}).containsExactly(-22.2, 90.0);
    }
    @Test void aLostPresenterEndsTheFollow() {
        var t = live(-12.5, 93);
        t.toggle(me, "hyunmin", 0);
        live.removeFirst();
        t.tick(DemoTrio.OWNER_LOST_MS + 1000);
        assertThat(t.followersOf(me)).isEmpty();
    }
    // ── 차 (3차) ──
    Island.ConversationVehicle car(boolean driving) { return new Island.ConversationVehicle(me, "p" + me, "c" + me, "world", 0, 0, 0, UUID.randomUUID(), null, false, driving, driving, null, me, List.of()); }
    @Test void drivingAsksOncePerDriveAndAcceptingSeatsThemInTheBack() {
        var t = live(-12.5, 93);
        long[] clock = {0};
        t.toggle(me, "hyunmin", 0); t.toggle(me, "jongbin", 1);
        when(island.conversationVehicle(me)).thenReturn(car(true));
        for (int k = 0; k < 5; k++) { clock[0] += DemoTrio.TICK_MS; t.tick(clock[0]); }
        verify(island, times(1)).sendToPlayer(eq(me), argThat(m -> "demo-ride".equals(m.get("t")) && "hyunmin".equals(m.get("code"))));
        verify(island, times(1)).sendToPlayer(eq(me), argThat(m -> "demo-ride".equals(m.get("t")) && "jongbin".equals(m.get("code"))));
        assertThat(t.ride(other, "hyunmin", true)).as("다른 사람은 못 태움").isFalse();
        assertThat(t.ride(me, "hyunmin", false)).as("거절").isFalse();
        assertThat(t.ride(me, "hyunmin", true)).isTrue();
        assertThat(t.ride(me, "jongbin", true)).isTrue();
        walk(t, -12.5, 150, 20, clock);
        var w = t.wire(clock[0], false);
        assertThat(w.get(0)).containsEntry("on", "p" + me).containsEntry("st", 2).containsEntry("a", "sit");
        assertThat(w.get(1)).containsEntry("on", "p" + me).containsEntry("st", 3);
        // 내림: 같이 내려 진행자 뒤에서 따라온다 · 다음 운전에 다시 묻는다
        when(island.conversationVehicle(me)).thenReturn(null);
        clock[0] += DemoTrio.TICK_MS; t.tick(clock[0]);
        w = t.wire(clock[0], false);
        assertThat(w.get(0).get("on")).isNull();
        assertThat(150 - (double) w.get(0).get("z")).isBetween(0.0, 6.0);
        when(island.conversationVehicle(me)).thenReturn(car(true));
        clock[0] += DemoTrio.TICK_MS; t.tick(clock[0]);
        verify(island, times(2)).sendToPlayer(eq(me), argThat(m -> "demo-ride".equals(m.get("t")) && "hyunmin".equals(m.get("code"))));
    }
    @Test void aDeclinedRideJustRunsBehindTheCar() {
        var t = live(-12.5, 93);
        long[] clock = {0};
        t.toggle(me, "hyunmin", 0);
        when(island.conversationVehicle(me)).thenReturn(car(true));
        walk(t, -12.5, 120, 10, clock);
        assertThat(t.wire(clock[0], false).get(0).get("on")).isNull();
        assertThat(t.npcs.get("hyunmin").anim).isEqualTo("run");
        assertThat(t.ride(me, "hyunmin", true)).as("나중에라도 수락하면 탐").isTrue();
        when(island.conversationVehicle(me)).thenReturn(null);
        assertThat(t.ride(me, "hyunmin", true)).as("차를 몰지 않을 때 늦게 온 수락은 무시").isFalse();
    }
    // ── 집 (3차) ──
    @Test void theyComeIntoTheHomeLookAroundAndLeaveWithThePresenter() {
        var t = live(-15, 93);
        long[] clock = {0};
        t.toggle(me, "hyunmin", 0); t.toggle(me, "jongbin", 1);
        walk(t, -15, 110, 20, clock);
        String home = "space:" + UUID.randomUUID();
        live.set(0, at(me, 0, 4, home));
        clock[0] += DemoTrio.TICK_MS; t.tick(clock[0]);
        var w = t.wire(clock[0], false);
        assertThat(w).allSatisfy(e -> assertThat(e).containsEntry("pl", home));
        assertThat(Math.hypot((double) w.get(0).get("x"), (double) w.get(0).get("z") - 4)).isLessThan(2);
        // 진행자가 집 안을 걸어 다님 → 따라감
        walk(t, 3, 0, 15, clock);
        walk(t, -3, -2, 15, clock);
        double[] following = pos(t, "hyunmin");
        assertThat(Math.hypot(following[0] + 3, following[1] + 2)).isLessThan(4);
        // 진행자가 가만히 있음 → 진행자가 지나간 자리로 둘러보러 간다
        boolean roamed = false;
        for (int k = 0; k < 60; k++) { clock[0] += DemoTrio.TICK_MS; t.tick(clock[0]); if ("walk".equals(t.npcs.get("hyunmin").anim)) roamed = true; }
        assertThat(roamed).isTrue();
        // 진행자가 나감 → 같이 섬으로, 진행자 옆에
        live.set(0, at(me, -15, 110.5, "world"));
        clock[0] += DemoTrio.TICK_MS; t.tick(clock[0]);
        w = t.wire(clock[0], false);
        assertThat(w).allSatisfy(e -> assertThat(e).containsEntry("pl", "world"));
        assertThat(Math.hypot((double) w.get(0).get("x") + 15, (double) w.get(0).get("z") - 110.5)).isLessThan(3);
    }
    @Test void sentHomeFromInsideAHouseTheyStepOutAndWalkBack() {
        var t = live(-12.5, 93);
        long[] clock = {0};
        t.toggle(me, "hyunmin", 0);
        walk(t, -12.5, 105, 20, clock);
        live.set(0, at(me, 0, 4, "space:" + UUID.randomUUID()));
        clock[0] += DemoTrio.TICK_MS; t.tick(clock[0]);
        t.toggle(me, "hyunmin", clock[0]);
        assertThat(t.npcs.get("hyunmin").place).isEqualTo("world");
        for (int k = 0; k < 200 && t.npcs.get("hyunmin").mode != DemoTrio.Mode.HOME; k++) { clock[0] += DemoTrio.TICK_MS; t.tick(clock[0]); }
        assertThat(pos(t, "hyunmin")).containsExactly(-22.2, 90.0);
    }
    // ── 게임이 끝나면 각자 자리로 (3차) ──
    @Test void afterAMinigameTheyComeOutAndKeepFollowingWithoutAWave() {
        var t = live(-12.5, 93);
        long[] clock = {0};
        t.toggle(me, "hyunmin", 0);
        live.set(0, at(me, 0, 0, "mini:stairsrelay"));
        for (int k = 0; k < 5; k++) { clock[0] += DemoTrio.TICK_MS; t.tick(clock[0]); }
        assertThat(t.followersOf(me)).as("게임 중에는 기다림").hasSize(1);
        walk(t, -12.5, 94, 1, clock);
        live.set(0, at(me, -12.5, 100, "world"));
        for (int k = 0; k < 10; k++) { clock[0] += DemoTrio.TICK_MS; t.tick(clock[0]); }
        assertThat(t.followersOf(me)).as("게임이 끝나도 계속 따라옴").hasSize(1);
        assertThat(t.npcs.get("hyunmin").mode).isEqualTo(DemoTrio.Mode.FOLLOW);
        verify(island, times(1)).announce(argThat(m -> "emote".equals(m.get("t")) && "wave".equals(m.get("e")))); // 부를 때 한 번뿐
    }
    @Test void theWatcherSeesTheResidentsEachTickOutsideTheLock() {
        var t = live(-12.5, 93);
        List<Integer> seen = new ArrayList<>();
        t.watch(list -> { assertThat(Thread.holdsLock(t)).isFalse(); seen.add(list.size()); });
        t.tick(200);
        assertThat(seen).containsExactly(2);
    }
}
