package com.ssafy.seoulisland.coop;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.coop.CoopSettings.Point;
import com.ssafy.seoulisland.coop.CoopSettings.Site;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;

import tools.jackson.databind.json.JsonMapper;

/** 현장당 판 하나 · 참가 검증 · 잠금 순서 · 정산 재시도 (Island · DB 는 가짜) */
class CoopServiceTest {

    static final Site HERE = CoopSessionTest.SITE;
    static final Site THERE = new Site("t", "다른 현장", 100, 100, 6, new Point(0, 1), HERE.slots(), HERE.spawns());

    final Island island = mock(Island.class);
    final CoopRewards rewards = mock(CoopRewards.class);
    final CoopSites sites = mock(CoopSites.class);
    final CoopSettings settings = new CoopSettings(2, 4, 3_000, 300_000, 60_000, 600_000, 120_000,
            1, 3, 5_000, 2, 4_000, 1.2, 0.5, 30, 60, 30, 180_000, List.of(HERE, THERE));
    final CoopService coop = new CoopService(settings, island, rewards, sites);
    final JsonMapper json = JsonMapper.builder().build();

    UUID at(double x, double z) {
        UUID id = UUID.randomUUID();
        when(island.positionOf(id)).thenReturn(new double[] {x, z});
        return id;
    }

    @Test void 협동_입장은_같은_방에_모이고_기존_근무와_섞이지_않는다(){
        UUID a=at(0,0),b=at(0,0),c=at(0,0);
        var first=coop.joinTeam(a,"a","s");var second=coop.joinTeam(b,"b","s");
        assertThat(first).containsEntry("team",true).containsEntry("minPlayers",2);
        assertThat(first.get("sessionId")).isEqualTo(second.get("sessionId"));
        assertThatThrownBy(()->coop.join(c,"c","s",1)).extracting("code").isEqualTo("SESSION_MODE_MISMATCH");
        assertThatThrownBy(()->coop.joinTeam(at(50,0),"멀리","s")).extracting("code").isEqualTo("NOT_AT_SITE");
        coop.leave(a);coop.leave(b);var legacy=coop.join(c,"c","s",1);
        assertThat(legacy).containsEntry("team",false).containsEntry("shiftMinutes",1);
        assertThatThrownBy(()->coop.joinTeam(a,"a","s")).extracting("code").isEqualTo("SESSION_MODE_MISMATCH");
    }

    @Test
    void 모르는_현장과_현장_밖_참가는_거부한다() {
        UUID a = at(0, 0);
        assertThatThrownBy(() -> coop.join(a, "a", "nope")).extracting("code").isEqualTo("SITE_NOT_FOUND");
        UUID far = at(50, 0);
        assertThatThrownBy(() -> coop.join(far, "f", "s")).extracting("code").isEqualTo("NOT_AT_SITE");
        UUID offIsland = UUID.randomUUID(); // 섬 소켓이 없음
        assertThatThrownBy(() -> coop.join(offIsland, "o", "s")).extracting("code").isEqualTo("NOT_AT_SITE");
    }

    @Test
    void 다른_현장에_참여_중이면_거부한다() {
        UUID a = at(0, 0);
        coop.join(a, "a", "s");
        when(island.positionOf(a)).thenReturn(new double[] {100, 100});
        assertThatThrownBy(() -> coop.join(a, "a", "t")).isInstanceOf(ApiProblem.class).extracting("code").isEqualTo("ALREADY_IN_SESSION");
    }

    @Test
    void 동시에_E를_눌러도_현장당_대기_판은_하나다() throws Exception {
        for (int round = 0; round < 20; round++) {
            CoopService fresh = new CoopService(settings, island, rewards, sites);
            List<UUID> ids = new ArrayList<>();
            for (int i = 0; i < 4; i++) {
                ids.add(at(0, 0));
            }
            ExecutorService pool = Executors.newFixedThreadPool(4);
            CountDownLatch go = new CountDownLatch(1);
            List<Future<?>> fs = new ArrayList<>();
            for (UUID id : ids) {
                fs.add(pool.submit(() -> { go.await(); return fresh.join(id, "p", "s"); }));
            }
            go.countDown();
            for (Future<?> f : fs) {
                f.get(5, TimeUnit.SECONDS);
            }
            pool.shutdown();
            assertThat(fresh.size()).isEqualTo(1);
        }
    }

    @Test
    void 끝난_판이_정산_대기로_남아_있어도_새_판을_만든다() {
        UUID a = at(0, 0), b = at(0, 0);
        coop.join(a, "a", "s");
        coop.join(b, "b", "s");
        coop.ready(a, true);
        coop.ready(b, true);
        long t = CoopService.now();
        coop.tick(t + 3_100);
        doAnswer(inv -> { throw new IllegalStateException("db down"); }).when(rewards).pay(any(), any(), anyInt());
        coop.tick(t + 400_000); // 시간 초과로 끝 (기여 0 → 보상 없음)
        UUID c = at(0, 0);
        coop.join(c, "c", "s");
        assertThat(coop.size()).isEqualTo(2);
    }

    @Test
    void 지급이_실패하면_다음_정리_때_같은_판으로_다시_시도한다() {
        UUID a = at(0, 0), b = at(0, 0);
        coop.join(a, "a", "s");
        coop.join(b, "b", "s");
        coop.ready(a, true);
        coop.ready(b, true);
        long t = CoopService.now();
        coop.tick(t + 3_100);
        CoopSession s = session();
        // b 가 자재 두 개 납품, a 가 조립 1회 → 목표 1 × 2명 = 2 중 1
        for (int i = 0; i < 2; i++) {
            Map<String, Object> m = CoopSessionTest.materials(s, t).get(0);
            s.move(b, ((Number) m.get("x")).doubleValue(), ((Number) m.get("z")).doubleValue());
            s.pick(b, (Integer) m.get("id"), t + 3_100);
            CoopSessionTest.deliverAt(s,b,0,t);
        }
        s.move(a, -2, 0);
        s.assembleStart(a, 0, t + 3_200);
        coop.tick(t + 7_300);
        when(rewards.pay(any(), any(), anyInt())).thenThrow(new IllegalStateException("db down")).thenReturn(new CoopRewards.Paid(30, 500L));
        when(sites.apply(any(), eq("s"), eq(1))).thenThrow(new IllegalStateException("db down"))
                .thenReturn(new CoopSites.Applied(true, "s", 1, 300, 0, 0));
        coop.tick(t + 303_200); // 시간 초과 → 정산 시도 (둘 다 실패)
        assertThat(s.unpaid()).isNotEmpty();
        assertThat(s.siteApply()).isEqualTo(CoopSession.SiteApply.PENDING);
        coop.sweep(t + 303_300);
        assertThat(s.siteApply()).isEqualTo(CoopSession.SiteApply.APPLIED);
        verify(sites, times(2)).apply(eq(s.id), eq("s"), eq(1));
        verify(island, never()).announce(argThat(m -> "coop.site".equals(m.get("t"))));
        verify(island, org.mockito.Mockito.atLeastOnce()).announce(argThat(m -> "coop.build".equals(m.get("t"))));
    }

    @Test
    void 게임_tick_스레드에서_끝난_판의_정산은_tick_밖_스레드에서_DB를_쓴다() throws Exception {
        // 1번 추가할 일 3: TickDbGuard event=tick_db_access 회귀 — 정산(DB)이 game-tick-* 에서 돌면 안 된다
        try (var writes = com.ssafy.seoulisland.ops.OffTickWriter.single("coop-test")) {
            coop.offTickWrites(writes);
            UUID a = at(0, 0), b = at(0, 0);
            coop.join(a, "a", "s");
            coop.join(b, "b", "s");
            coop.ready(a, true);
            coop.ready(b, true);
            long t = CoopService.now();
            coop.tick(t + 3_100);
            CoopSession s = session();
            for (int i = 0; i < 2; i++) {
                Map<String, Object> m = CoopSessionTest.materials(s, t).get(0);
                s.move(b, ((Number) m.get("x")).doubleValue(), ((Number) m.get("z")).doubleValue());
                s.pick(b, (Integer) m.get("id"), t + 3_100);
                CoopSessionTest.deliverAt(s, b, 0, t);
            }
            s.move(a, -2, 0);
            s.assembleStart(a, 0, t + 3_200);
            coop.tick(t + 7_300);
            List<String> threads = new java.util.concurrent.CopyOnWriteArrayList<>();
            when(sites.apply(any(), eq("s"), eq(1))).thenAnswer(inv -> {
                threads.add(Thread.currentThread().getName());
                return new CoopSites.Applied(true, "s", 1, 300, 0, 0);
            });
            Thread tick = new Thread(() -> coop.tick(t + 303_200), com.ssafy.seoulisland.ops.TickDbGuard.TICK_THREAD_PREFIX + "9");
            tick.start();
            tick.join(5_000);
            assertThat(writes.flush(java.time.Duration.ofSeconds(5))).isTrue();
            assertThat(threads).containsExactly("coop-test-writes");
            assertThat(s.siteApply()).isEqualTo(CoopSession.SiteApply.APPLIED);
        }
    }

    @Test
    void 섬_접속이_끊기면_판에서_오프라인으로_표시한다() {
        UUID a = at(0, 0);
        coop.join(a, "a", "s");
        coop.memberLeft(a);
        assertThat(CoopSessionTest.player(session(), a).get("online")).isEqualTo(false);
        coop.memberJoined(a);
        assertThat(CoopSessionTest.player(session(), a).get("online")).isEqualTo(true);
    }

    @Test
    void 참가자가_아니면_coop_메시지를_무시한다() {
        UUID stranger = UUID.randomUUID();
        coop.memberMessage(stranger, 0, 0, "coop.pick", json.readTree("{\"t\":\"coop.pick\",\"id\":1}"));
        verify(island, never()).tell(any(), anyMap());
    }

    @Test
    void 작업장_위치는_섬_위치에_덮이지_않고_같은_판에만_전달한다() {
        UUID a=at(0,0),b=at(0,0);
        coop.join(a,"a","s");coop.join(b,"b","s");
        String id=session().id.toString();
        coop.memberMessage(a,100,100,"coop.move",json.readTree("{\"sessionId\":\""+id+"\",\"x\":0,\"z\":2.9,\"yaw\":1}"));
        coop.memberMoved(a,999,999);
        assertThat(CoopSessionTest.player(session(),a).get("z")).isEqualTo(2.9);
        verify(island).tell(eq(b),argThat(m->"coop.pose".equals(m.get("t"))));
        coop.memberMessage(a,0,0,"coop.move",json.readTree("{\"sessionId\":\"old-session\",\"x\":0,\"z\":3,\"yaw\":1}"));
        assertThat(CoopSessionTest.player(session(),a).get("z")).isEqualTo(2.9);
        coop.memberLeft(a);coop.memberJoined(a);
        assertThat(CoopSessionTest.player(session(),a).get("z")).isEqualTo(2.9);
    }

    /**
     * Island 는 자기 잠금을 쥔 채 coop 를 부르고, coop 는 메시지를 Island 로 보낸다.
     * coop 가 판을 잠근 채 Island 를 부르면 틱 스레드와 소켓 스레드가 서로 기다리며 멈춘다.
     */
    @Test
    void 섬_메시지_처리와_서버_틱이_동시에_돌아도_멈추지_않는다() throws Exception {
        Object islandLock = new Object();
        doAnswer(inv -> { synchronized (islandLock) { Thread.sleep(0, 50_000); } return null; }).when(island).tell(any(), anyMap());
        doAnswer(inv -> { synchronized (islandLock) { return null; } }).when(island).announce(anyMap());
        UUID a = at(0, 0), b = at(0, 0);
        coop.join(a, "a", "s");
        coop.join(b, "b", "s");
        coop.ready(a, true);
        coop.ready(b, true);
        long t0 = CoopService.now();
        coop.tick(t0 + 3_100);
        var msg = json.readTree("{\"t\":\"coop.deliver\",\"sessionId\":\""+session().id+"\",\"slot\":0,\"task\":0}");

        ExecutorService pool = Executors.newFixedThreadPool(2);
        Future<?> socket = pool.submit(() -> {
            for (int i = 0; i < 3_000; i++) {
                synchronized (islandLock) { // Island.receive 처럼 Island 잠금 안에서 부름
                    coop.memberMoved(a, i % 2, 0);
                    coop.memberMessage(b, 0, 1, "coop.deliver", msg);
                }
            }
        });
        Future<?> ticker = pool.submit(() -> {
            for (int i = 0; i < 3_000; i++) {
                coop.tick(t0 + 3_200 + i);
            }
        });
        socket.get(20, TimeUnit.SECONDS);
        ticker.get(20, TimeUnit.SECONDS);
        pool.shutdown();
    }

    private CoopSession session() {
        try {
            var f = CoopService.class.getDeclaredField("sessions");
            f.setAccessible(true);
            @SuppressWarnings("unchecked")
            List<CoopSession> list = (List<CoopSession>) f.get(coop);
            return list.get(list.size() - 1);
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException(e);
        }
    }
    @Test
    void 새_멀티_작업장은_프로토콜을_명시하고_이전_작업장과_섞이지_않는다(){
        UUID a=at(0,0),b=at(0,0);
        assertThat(coop.joinTeam(a,"가","s",true)).containsEntry("labGame",true);
        assertThatThrownBy(()->coop.joinTeam(b,"나","s")).extracting("code").isEqualTo("SESSION_MODE_MISMATCH");
        assertThat(coop.joinTeam(b,"나","s",true)).containsEntry("labGame",true);
        coop.ready(a,true);var ready=coop.ready(b,true);coop.tick(((Number)ready.get("startAt")).longValue());
        assertThat(coop.me(a)).containsKey("lab").containsEntry("status","PLAYING");
        assertThat(((Map<?,?>)coop.me(a).get("lab")).containsKey("workers")).isTrue();
    }

}
