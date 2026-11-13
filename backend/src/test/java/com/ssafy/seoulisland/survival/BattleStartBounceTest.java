package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import tools.jackson.databind.json.JsonMapper;

/** 상주 에이전트 방(사람 1 + 에이전트 2)에서 시작 → 로딩 중 브라우저가 몇 초 멈춰 로비 소켓이 끊겨도 바로 대기실로 튕기지 않는다 */
class BattleStartBounceTest {
    final JsonMapper mapper = new JsonMapper();
    final BattleStore store = mock(BattleStore.class);
    final BattleService service = new BattleService(store, mapper);
    final PlayerPrincipal me = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "사람");
    @AfterEach void close() { service.close(); }

    BattleMatch startedRoom(long now) throws Exception {
        UUID roomId = (UUID) service.seatResident(UUID.randomUUID(), "가").get("roomId");
        service.seatResident(UUID.randomUUID(), "나");
        BattleMatch room = service.room(roomId);
        when(store.bank(me.playerId())).thenReturn(mapper.readTree("{}"));
        service.queue(me, null, "garden");
        synchronized (room) { room.attach(me.playerId(), "s1", now); room.ready(me.playerId(), true); }
        assertThat(room.canStart()).isTrue();
        var started = service.start(room, now);
        long deadline = System.nanoTime() + 3_000_000_000L;
        while (!started.isDone() && System.nanoTime() < deadline) { service.tickAt(now); Thread.sleep(1); }
        started.get();
        assertThat(room.phase).isEqualTo("loading");
        return room;
    }

    @Test void 로딩_중_소켓이_끊겨도_유예_안에_다시_붙으면_로딩이_이어진다() throws Exception {
        long now = System.currentTimeMillis();
        BattleMatch room = startedRoom(now);
        UUID host = room.host;
        synchronized (room) { room.detach(me.playerId(), "s1", now + 6_000); }
        service.tickAt(now + 6_050);
        assertThat(room.phase).as("끊기자마자 취소하지 않는다").isEqualTo("loading");
        assertThat(room.member(me.playerId()).ready).as("끊겨도 준비 유지").isTrue();
        assertThat(room.host).as("방장 유지").isEqualTo(host);
        service.tickAt(now + 6_000 + BattleMatch.LOADING_RECONNECT_GRACE_MS - 100);
        assertThat(room.phase).isEqualTo("loading");
        synchronized (room) { room.attach(me.playerId(), "s2", now + 6_000 + BattleMatch.LOADING_RECONNECT_GRACE_MS - 50); }
        service.tickAt(now + 6_000 + BattleMatch.LOADING_RECONNECT_GRACE_MS + 5_000);
        assertThat(room.phase).as("다시 붙으면 유예가 지나도 그대로").isEqualTo("loading");
        assertThat(room.member(me.playerId()).ready).as("다시 붙어도 준비 유지").isTrue();
    }

    @Test void 로딩_중_유예보다_오래_끊기면_대기실로_돌아간다() throws Exception {
        long now = System.currentTimeMillis();
        BattleMatch room = startedRoom(now);
        synchronized (room) { room.detach(me.playerId(), "s1", now + 6_000); }
        service.tickAt(now + 6_000 + BattleMatch.LOADING_RECONNECT_GRACE_MS);
        assertThat(room.phase).isEqualTo("waiting");
        assertThat(room.member(me.playerId()).ready).isFalse();
        assertThat(room.players.values().stream().filter(p -> p.agent).allMatch(p -> p.ready)).as("에이전트는 다시 준비").isTrue();
    }

    @Test void 대기실에서_끊기면_예전처럼_준비가_풀린다() throws Exception {
        long now = System.currentTimeMillis();
        UUID roomId = (UUID) service.seatResident(UUID.randomUUID(), "가").get("roomId");
        service.seatResident(UUID.randomUUID(), "나");
        BattleMatch room = service.room(roomId);
        when(store.bank(me.playerId())).thenReturn(mapper.readTree("{}"));
        service.queue(me, null, "garden");
        synchronized (room) { room.attach(me.playerId(), "s1", now); room.ready(me.playerId(), true); room.detach(me.playerId(), "s1", now + 1); }
        assertThat(room.phase).isEqualTo("waiting");
        assertThat(room.member(me.playerId()).ready).isFalse();
    }

    @Test void 로딩_중_에이전트가_나가도_백엔드_로딩은_그대로() throws Exception {
        long now = System.currentTimeMillis();
        BattleMatch room = startedRoom(now);
        UUID agent = room.players.values().stream().filter(p -> p.agent).findFirst().orElseThrow().id;
        service.leave(agent, room.id);
        service.tickAt(now + 100);
        assertThat(room.phase).isEqualTo("loading");
        assertThat(room.member(agent).left).isTrue();
    }
}
