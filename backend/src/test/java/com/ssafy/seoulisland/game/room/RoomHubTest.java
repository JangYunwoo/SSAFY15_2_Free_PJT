package com.ssafy.seoulisland.game.room;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Duration;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 공통 방 뼈대 (S7): 다른 창 · 다시 붙기 20초 · 방 수 상한 · 방마다 예외 격리 · 느린 접속이 tick 을 안 막음 · 사건 줄 상한 */
class RoomHubTest {

    final JsonMapper mapper = JsonMapper.builder().build();
    final AtomicLong clock = new AtomicLong(1_000_000);
    final Game game = new Game();
    final RoomHub<Box> hub = new RoomHub<>(new RoomHub.Spec("test", 50, 2, Duration.ofSeconds(20), "참가가 끝났어요", true), game, mapper);
    ExecutorService pool;

    {
        hub.clock(clock::get);
    }

    @AfterEach
    void stop() {
        if (pool != null) {
            pool.shutdownNow();
        }
    }

    /** 아주 작은 게임: 사람 자리 + tick 수 */
    static final class Box {
        final UUID id = UUID.randomUUID();
        final Map<UUID, Seat> players = new LinkedHashMap<>();
        int ticks;
        boolean boom;
    }

    static final class Seat {
        String socket;
        boolean left;
    }

    static class Game implements RoomGame<Box> {
        final List<UUID> left = new CopyOnWriteArrayList<>();

        @Override public UUID id(Box r) { return r.id; }
        @Override public boolean member(Box r, UUID p) { Seat s = r.players.get(p); return s != null && !s.left; }
        @Override public Collection<UUID> players(Box r) { return r.players.keySet(); }
        @Override public synchronized String attach(Box r, UUID p, String session, long now) {
            Seat s = r.players.get(p);
            if (s == null || s.left) throw new IllegalArgumentException("참가자가 아니에요");
            String old = s.socket;
            s.socket = session;
            return old;
        }
        @Override public void detach(Box r, UUID p, String session, long now) {
            Seat s = r.players.get(p);
            if (s != null && session.equals(s.socket)) s.socket = null;
        }
        @Override public void leave(Box r, UUID p, long now) {
            Seat s = r.players.get(p);
            if (s != null && !s.left) { s.left = true; s.socket = null; left.add(p); }
        }
        @Override public Object welcome(Box r, UUID p, long now) { return Map.of("t", "welcome", "n", r.ticks); }
        @Override public void onInput(RoomHub.Conn<Box> c, JsonNode m, long now) {
            if (m.path("t").asString().equals("bad")) throw new IllegalArgumentException("안 돼요");
        }
        @Override public void tick(Box r, long now) {
            if (r.boom) throw new IllegalStateException("방 하나가 고장");
            r.ticks++;
        }
        @Override public Object snapshot(Box r, UUID p, long now) { return Map.of("t", "state", "n", r.ticks); }
        @Override public String closeReason(Box r, long now) {
            return r.players.values().stream().allMatch(s -> s.left) ? "방이 끝났어요" : null;
        }
    }

    /** 결과 저장(DB)이 tick 스레드 밖에서, 걸려 있는 동안 두 번 걸리지 않고, 실패하면 다음 tick 에 다시 (1번 작업 4단계) */
    @Test
    void 결과저장은_tick_밖에서_한번씩() throws Exception {
        List<String> threads = new CopyOnWriteArrayList<>();
        CountDownLatch release = new CountDownLatch(1);
        java.util.concurrent.atomic.AtomicInteger calls = new java.util.concurrent.atomic.AtomicInteger();
        java.util.concurrent.atomic.AtomicBoolean saved = new java.util.concurrent.atomic.AtomicBoolean();
        RoomGame<Box> settling = new Game() {
            @Override public boolean resultPending(Box r) { return r.ticks >= 1 && !saved.get(); }
            @Override public void result(Box r) {
                threads.add(Thread.currentThread().getName());
                if (calls.incrementAndGet() == 1) {
                    try { release.await(5, TimeUnit.SECONDS); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
                    throw new IllegalStateException("DB 잠깐 실패");
                }
                saved.set(true);
            }
        };
        RoomHub<Box> h = new RoomHub<>(new RoomHub.Spec("test", 50, 2, Duration.ofSeconds(20), null, true), settling, mapper);
        pool = Executors.newSingleThreadExecutor(r -> new Thread(r, "room-results-test"));
        h.resultsWith(pool);
        Box r = new Box();
        UUID p = UUID.randomUUID();
        r.players.put(p, new Seat());
        h.opened(r, p);

        h.tick(); // ticks=1 → 결과 걸림 (실행기에서 막힘)
        h.tick();
        h.tick(); // 걸려 있는 동안은 다시 안 걸림
        Thread.sleep(50);
        assertThat(calls).hasValue(1);
        release.countDown();
        for (int i = 0; i < 100 && !saved.get(); i++) {
            Thread.sleep(20);
            h.tick(); // 실패한 뒤 다음 tick 에 다시
        }
        assertThat(saved).isTrue();
        assertThat(calls).hasValue(2);
        assertThat(threads).allMatch(t -> t.equals("room-results-test"));
        h.tick();
        Thread.sleep(50);
        assertThat(calls).hasValue(2); // 저장 뒤에는 안 부름
    }

    Box open(UUID... people) {
        Box r = new Box();
        for (UUID p : people) r.players.put(p, new Seat());
        hub.opened(r, people[0]);
        for (int i = 1; i < people.length; i++) hub.joined(people[i], r.id);
        return r;
    }

    WebSocketSession socket(String id) {
        WebSocketSession s = mock(WebSocketSession.class);
        when(s.getId()).thenReturn(id);
        when(s.isOpen()).thenReturn(true);
        return s;
    }

    List<JsonNode> sent(WebSocketSession s) throws Exception {
        var captor = org.mockito.ArgumentCaptor.forClass(TextMessage.class);
        verify(s, atLeastOnce()).sendMessage(captor.capture());
        return captor.getAllValues().stream().map(m -> mapper.readTree(m.getPayload())).toList();
    }

    @Test
    void 다른_창으로_붙으면_이전_창은_4009_로_닫히고_welcome_은_새_창에() throws Exception {
        UUID a = UUID.randomUUID();
        Box r = open(a);
        WebSocketSession old = socket("old"), now = socket("new");
        hub.attach(r, a, old);
        hub.attach(r, a, now);
        verify(old).close(argThat(s -> s.getCode() == 4009 && s.getReason().contains("다른 창")));
        assertThat(hub.connections).containsOnlyKeys("new");
        assertThat(sent(now).get(0).path("t").asString()).isEqualTo("welcome");
        hub.detach("old"); // 늦게 온 옛 창 닫힘은 새 창에 영향 없음
        assertThat(r.players.get(a).socket).isEqualTo("new");
    }

    @Test
    void 이십초_안에_다시_붙으면_그대로_지나면_나감() {
        UUID a = UUID.randomUUID(), b = UUID.randomUUID();
        Box r = open(a, b);
        hub.attach(r, a, socket("a1"));
        hub.attach(r, b, socket("b1"));
        hub.detach("a1");
        clock.addAndGet(19_000);
        hub.tick();
        assertThat(game.left).isEmpty();
        hub.attach(r, a, socket("a2")); // 시간 안: 같은 자리로
        assertThat(r.players.get(a).socket).isEqualTo("a2");

        hub.detach("a2");
        clock.addAndGet(20_001);
        hub.tick();
        assertThat(game.left).containsExactly(a);
        hub.tick();
        assertThat(hub.membership).doesNotContainKey(a).containsKey(b); // 나간 사람 소속은 지움, 남은 사람은 그대로
        assertThat(hub.rooms).containsKey(r.id);
    }

    @Test
    void 시간이_지난_뒤_붙으면_게임이_거절한다() {
        UUID a = UUID.randomUUID(), b = UUID.randomUUID();
        Box r = open(a, b);
        clock.addAndGet(25_000); // 참가만 하고 소켓을 안 붙인 채 25초
        assertThatThrownBy(() -> hub.attach(r, a, socket("late"))).isInstanceOf(IllegalArgumentException.class);
        assertThat(game.left).containsExactly(a);
        assertThat(hub.connections).isEmpty();
    }

    @Test
    void 방_수_상한() {
        open(UUID.randomUUID());
        open(UUID.randomUUID());
        assertThatThrownBy(() -> hub.requireSlot(() -> new IllegalStateException("BUSY"))).hasMessage("BUSY");
    }

    @Test
    void 나가기는_그_방일_때만_그리고_소켓은_1000_으로() throws Exception {
        UUID a = UUID.randomUUID(), b = UUID.randomUUID();
        Box r = open(a, b);
        WebSocketSession s = socket("a");
        hub.attach(r, a, s);
        assertThat(hub.leave(a, UUID.randomUUID(), "x")).isFalse(); // 옛 방 나가기
        assertThat(hub.leave(a, r.id, "방에서 나갔어요")).isTrue();
        verify(s).close(argThat(st -> st.getCode() == 1000 && st.getReason().equals("방에서 나갔어요")));
        assertThat(hub.connections).isEmpty();
        assertThat(hub.membership).containsOnlyKeys(b);
    }

    @Test
    void 규칙_위반은_denied_로() throws Exception {
        UUID a = UUID.randomUUID();
        Box r = open(a);
        WebSocketSession s = socket("a");
        hub.attach(r, a, s);
        hub.receive("a", mapper.createObjectNode().put("t", "bad"));
        assertThat(sent(s).get(1).path("message").asString()).isEqualTo("안 돼요");
    }

    @Test
    void 한_방이_예외를_내도_다른_방은_돈다() throws Exception {
        UUID a = UUID.randomUUID(), b = UUID.randomUUID();
        Box broken = open(a), fine = open(b);
        broken.boom = true;
        WebSocketSession s = socket("b");
        hub.attach(fine, b, s);
        hub.tick();
        hub.tick();
        assertThat(fine.ticks).isEqualTo(2);
        assertThat(sent(s).get(sent(s).size() - 1).path("n").asInt()).isEqualTo(2);
        assertThat(hub.rooms).containsKeys(broken.id, fine.id);
    }

    @Test
    void 모두_나간_방은_닫히고_소속도_지움() throws Exception {
        UUID a = UUID.randomUUID();
        Box r = open(a);
        WebSocketSession s = socket("a");
        hub.attach(r, a, s);
        game.leave(r, a, clock.get());
        hub.tick();
        assertThat(hub.rooms).isEmpty();
        assertThat(hub.membership).isEmpty();
        verify(s).close(argThat(st -> st.getCode() == 1000));
    }

    @Test
    void 이용_정지는_4403() throws Exception {
        UUID a = UUID.randomUUID();
        Box r = open(a);
        WebSocketSession s = socket("a");
        hub.attach(r, a, s);
        assertThat(hub.disconnect(a)).isEqualTo(1);
        verify(s).close(argThat(st -> st.getCode() == 4403));
    }

    @Test
    void 느린_접속이_tick_과_다른_사람을_막지_않고_최신_상태만_받는다() throws Exception {
        pool = Executors.newCachedThreadPool();
        hub.sendWith(pool);
        UUID a = UUID.randomUUID(), b = UUID.randomUUID();
        Box r = open(a, b);
        CountDownLatch stuck = new CountDownLatch(1);
        List<JsonNode> slowGot = new CopyOnWriteArrayList<>(), fastGot = new CopyOnWriteArrayList<>();
        WebSocketSession slow = socket("slow"), fast = socket("fast");
        doAnswer(inv -> { stuck.await(10, TimeUnit.SECONDS); slowGot.add(mapper.readTree(((TextMessage) inv.getArgument(0)).getPayload())); return null; })
                .when(slow).sendMessage(any());
        doAnswer(inv -> { fastGot.add(mapper.readTree(((TextMessage) inv.getArgument(0)).getPayload())); return null; })
                .when(fast).sendMessage(any());
        hub.attach(r, a, slow);
        hub.attach(r, b, fast);

        long started = System.nanoTime();
        for (int i = 0; i < 50; i++) hub.tick();
        long tookMs = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - started);
        assertThat(tookMs).as("50 tick 이 느린 접속을 기다리지 않음").isLessThan(1_000);
        long until = System.nanoTime() + TimeUnit.SECONDS.toNanos(5);
        while (fastGot.stream().noneMatch(m -> m.path("n").asInt() == 50) && System.nanoTime() < until) Thread.sleep(5);
        assertThat(fastGot.get(fastGot.size() - 1).path("n").asInt()).isEqualTo(50);

        stuck.countDown(); // 풀리면: welcome + 마지막 상태 하나 (중간 상태는 덮어씀)
        until = System.nanoTime() + TimeUnit.SECONDS.toNanos(5);
        while (slowGot.stream().noneMatch(m -> m.path("n").asInt() == 50) && System.nanoTime() < until) Thread.sleep(5);
        assertThat(slowGot.get(0).path("t").asString()).isEqualTo("welcome");
        assertThat(slowGot.get(slowGot.size() - 1).path("n").asInt()).isEqualTo(50);
        assertThat(slowGot.size()).isLessThanOrEqualTo(3);
        verify(slow, never()).close(any());
    }

    @Test
    void 사건이_200개_넘게_밀리면_그_접속만_4008() throws Exception {
        pool = Executors.newCachedThreadPool();
        hub.sendWith(pool);
        UUID a = UUID.randomUUID();
        Box r = open(a);
        CountDownLatch stuck = new CountDownLatch(1);
        WebSocketSession slow = socket("slow");
        doAnswer(inv -> { stuck.await(10, TimeUnit.SECONDS); return null; }).when(slow).sendMessage(any());
        hub.attach(r, a, slow);
        Thread.sleep(50); // welcome 이 소켓에 걸림
        var c = hub.connections.get("slow");
        for (int i = 0; i < RoomOutbox.EVENT_CAP + 1; i++) hub.event(c, Map.of("t", "e", "i", i));
        long until = System.nanoTime() + TimeUnit.SECONDS.toNanos(5);
        while (System.nanoTime() < until) {
            try { verify(slow).close(argThat(st -> st.getCode() == 4008)); break; } catch (AssertionError e) { Thread.sleep(10); }
        }
        verify(slow).close(argThat(st -> st.getCode() == 4008));
        stuck.countDown();
    }
}
