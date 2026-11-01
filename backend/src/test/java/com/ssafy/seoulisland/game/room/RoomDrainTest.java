package com.ssafy.seoulisland.game.room;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicLong;

import org.junit.jupiter.api.Test;
import org.springframework.web.socket.WebSocketSession;

import com.ssafy.seoulisland.mvp.ApiProblem;

import tools.jackson.databind.json.JsonMapper;

/** 배포 drain (S8, 설계 D-2): 새 방 거절 · 돌던 방은 끝까지 · 시간이 다 되면 점검 종료 + 보상 한 번 · 인스턴스 색 소켓 주소 */
class RoomDrainTest {

    final AtomicLong clock = new AtomicLong(1_000_000);
    final RoomHubTest.Game game = new RoomHubTest.Game();
    final RoomHub<RoomHubTest.Box> hub = new RoomHub<>(new RoomHub.Spec("test", 50, 10, Duration.ofSeconds(20), "참가가 끝났어요", true), game,
            JsonMapper.builder().build());
    final RoomDrain drain = new RoomDrain("", Duration.ofMinutes(10), Duration.ZERO);
    final List<String> paid = new CopyOnWriteArrayList<>();

    {
        hub.clock(clock::get);
        drain.clock(clock::get);
        drain.rewarder((g, room, player) -> paid.add(RoomDrainRewards.key(g, room, player)));
        hub.drain(drain);
    }

    RoomHubTest.Box open(UUID... people) {
        RoomHubTest.Box r = new RoomHubTest.Box();
        for (UUID p : people) r.players.put(p, new RoomHubTest.Seat());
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

    @Test
    void drain_중엔_새_방을_거절하고_돌던_방은_끝까지_간다() {
        UUID a = UUID.randomUUID(), b = UUID.randomUUID();
        RoomHubTest.Box r = open(a, b);
        hub.requireSlot(() -> new IllegalStateException("BUSY")); // drain 전엔 받음

        Map<String, Object> status = drain.begin();
        assertThat(status).containsEntry("draining", true).containsEntry("rooms", 1);
        assertThat(status.get("games")).isEqualTo(Map.of("test", 1));
        assertThatThrownBy(() -> hub.requireSlot(() -> new IllegalStateException("BUSY")))
                .isInstanceOf(ApiProblem.class).hasMessageContaining("점검 준비");

        hub.tick();
        assertThat(r.ticks).isEqualTo(1); // 판은 그대로 돈다
        clock.addAndGet(9 * 60_000);
        drain.check(); // 아직 시간 안
        assertThat(hub.rooms).containsKey(r.id);

        game.leave(r, a, clock.get()); // 판이 끝나 모두 나감 → 방이 스스로 닫힘
        game.leave(r, b, clock.get());
        hub.tick();
        assertThat(drain.rooms()).isZero();
        assertThat(drain.status()).containsEntry("rooms", 0).containsEntry("ended", false);
        assertThat(paid).isEmpty();
    }

    @Test
    void 시간이_다_되면_남은_방을_점검_종료로_닫고_참가자마다_보상_한_번() throws Exception {
        UUID a = UUID.randomUUID(), b = UUID.randomUUID(), gone = UUID.randomUUID();
        RoomHubTest.Box r = open(a, b, gone);
        game.leave(r, gone, clock.get()); // 이미 나간 사람은 보상 없음
        WebSocketSession s = socket("a");
        hub.attach(r, a, s);

        drain.begin();
        clock.addAndGet(10 * 60_000);
        drain.check();
        assertThat(hub.rooms).isEmpty();
        assertThat(hub.membership).isEmpty();
        verify(s).close(argThat(st -> st.getCode() == 1000 && st.getReason().equals(RoomDrain.ENDED)));
        assertThat(paid).containsExactlyInAnyOrder(RoomDrainRewards.key("test", r.id, a), RoomDrainRewards.key("test", r.id, b));
        assertThat(drain.status()).containsEntry("ended", true).containsEntry("rooms", 0);

        drain.check(); // 다시 불러도 그대로
        drain.endAll();
        assertThat(paid).hasSize(2);
        assertThatThrownBy(() -> hub.requireSlot(() -> new IllegalStateException("BUSY"))).isInstanceOf(ApiProblem.class);
    }

    @Test
    void 종료_신호는_drain_을_시작하고_기다릴_시간이_없으면_바로_닫는다() {
        UUID a = UUID.randomUUID();
        open(a);
        var ctx = mock(org.springframework.context.ApplicationContext.class);
        drain.onShutdown(new org.springframework.context.event.ContextClosedEvent(ctx));
        assertThat(drain.draining()).isTrue();
        assertThat(hub.rooms).isEmpty();
        assertThat(paid).hasSize(1);
    }

    @Test
    void 인스턴스_색이_있으면_소켓_주소에_박힌다() {
        UUID room = UUID.randomUUID();
        assertThat(hub.socketPath(room)).isEqualTo("/ws/test/" + room); // 색 없음 = 예전 그대로
        assertThat(hub.addressed(room, Map.of("id", room))).containsEntry("ws", "/ws/test/" + room).containsEntry("id", room);

        RoomDrain blue = new RoomDrain(" Blue ", Duration.ofMinutes(10), Duration.ZERO);
        RoomHub<RoomHubTest.Box> kart = new RoomHub<>(new RoomHub.Spec("kart", 100, 40, Duration.ofSeconds(20), null, false, "kart-race"), game,
                JsonMapper.builder().build());
        kart.drain(blue);
        assertThat(kart.socketPath(room)).isEqualTo("/ws/blue/kart-race/" + room);
        assertThat(blue.instance()).isEqualTo("blue");
        assertThat(new RoomDrain("purple", Duration.ofMinutes(10), Duration.ZERO).socketPath("soccer", room)).isEqualTo("/ws/soccer/" + room);
        assertThat(new RoomDrain("", Duration.ofMinutes(10), Duration.ZERO).instance()).isEqualTo("default");

        // 서버는 두 주소 모두 받는다 (방 번호는 늘 마지막 칸)
        assertThat(RoomSocketHandler.paths("soccer")).containsExactly("/ws/soccer/*", "/ws/*/soccer/*");
    }

    @org.junit.jupiter.api.Test
    void 운영_화면_상태에_서버별_사용량과_한도가_실린다() {
        ServerCapacity cap = new ServerCapacity(2_190, 2_190);
        cap.register("soccer", () -> 108);
        cap.register("battle", () -> 406);
        RoomDrain d = new RoomDrain("", Duration.ofMinutes(10), Duration.ZERO);
        org.assertj.core.api.Assertions.assertThat(d.status()).doesNotContainKey("capacity");
        d.capacity(cap);
        org.assertj.core.api.Assertions.assertThat(d.status().get("capacity")).isEqualTo(Map.of("arena",
                Map.of("used", 514, "budget", 2_190, "unit", "KB/s", "games", Map.of("soccer", 108, "battle", 406))));
    }

    @Test
    void drain_시작_알림은_처음_한_번만_가고_상태에_fact_가_실린다() {
        java.util.concurrent.atomic.AtomicInteger begun = new java.util.concurrent.atomic.AtomicInteger();
        drain.onBegin(begun::incrementAndGet);
        drain.onBegin(() -> {
            throw new IllegalStateException("한 알림이 실패해도 drain 은 시작");
        });
        drain.fact("islandOwner", () -> true);
        assertThat(begun).hasValue(0);
        drain.begin();
        drain.begin();
        assertThat(begun).hasValue(1);
        assertThat(drain.draining()).isTrue();
        assertThat(drain.status()).containsEntry("islandOwner", true);
    }
}
