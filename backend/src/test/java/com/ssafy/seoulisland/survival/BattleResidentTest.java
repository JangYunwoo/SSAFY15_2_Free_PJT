package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 배틀 상주 에이전트 (작업지시 3번): 실제 자리 · 준비 · 사람이 빠른 매칭으로 먼저 들어옴 · 사람 먼저 · 방 수 상한 · 자동 시작 */
class BattleResidentTest {
    final JsonMapper mapper = new JsonMapper();
    final BattleStore store = mock(BattleStore.class);
    final BattleService service = new BattleService(store, mapper);

    @AfterEach
    void close() {
        service.close();
    }

    PlayerPrincipal human() {
        var p = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "사람");
        when(store.bank(p.playerId())).thenReturn(mapper.readTree("{}"));
        return p;
    }

    @Test
    void 에이전트_셋이_한_상주_방에_실제_자리로_앉고_준비_완료_넷째는_새_방_방_수는_상한까지() {
        UUID a = UUID.randomUUID(), b = UUID.randomUUID(), c = UUID.randomUUID(), d = UUID.randomUUID();
        Map<String, Object> first = service.seatResident(a, "가");
        service.seatResident(b, "나");
        Map<String, Object> third = service.seatResident(c, "다");
        assertThat(third.get("roomId")).isEqualTo(first.get("roomId"));
        BattleMatch room = service.room((UUID) first.get("roomId"));
        assertThat(room.resident).isTrue();
        assertThat(room.agentSeats()).isEqualTo(3);
        assertThat(room.players.values()).allSatisfy(p -> assertThat(p.connected() && p.ready && p.agent && p.bot).isTrue());
        assertThat(room.canStart()).as("에이전트끼리는 시작하지 않음 (사람이 없음)").isTrue();
        service.tickAt(System.currentTimeMillis());
        assertThat(room.phase).as("사람이 없으면 기다린다").isEqualTo("waiting");

        Map<String, Object> fourth = service.seatResident(d, "라");
        assertThat(fourth.get("roomId")).as("한 방에 셋까지 → 새 상주 방").isNotEqualTo(first.get("roomId"));
        assertThat(service.seatResident(d, "라").get("roomId")).as("다시 불러도 같은 방").isEqualTo(fourth.get("roomId"));
        for (int i = 0; i < 2; i++) service.seatResident(UUID.randomUUID(), "더" + i);
        assertThatThrownBy(() -> service.seatResident(UUID.randomUUID(), "넘침")).hasMessageContaining("상주 방이 이미 다 찼어요");
        assertThat(service.residentRooms()).hasSize(2);
    }

    @Test
    void 사람이_빠른_매칭을_누르면_상주_방에_먼저_들어오고_에이전트는_꽉_찰_때만_비켜_준다() {
        UUID a = UUID.randomUUID();
        Map<String, Object> seat = service.seatResident(a, "가");
        service.seatResident(UUID.randomUUID(), "나");
        service.seatResident(UUID.randomUUID(), "다");
        UUID roomId = (UUID) seat.get("roomId");
        JsonNode joined = mapper.valueToTree(service.queue(human(), null, "garden"));
        assertThat(joined.path("id").asText()).isEqualTo(roomId.toString());
        BattleMatch room = service.room(roomId);
        assertThat(room.humans()).isEqualTo(1);
        assertThat(room.firstHumanAt).isPositive();
        for (int i = 0; i < 3; i++) service.queue(human(), null, "garden");
        assertThat(room.humans()).isEqualTo(4);
        assertThat(room.agentSeats()).as("자리가 남으면 에이전트는 그대로").isEqualTo(3);
        for (int i = 0; i < 4; i++) service.queue(human(), null, "garden");
        assertThat(room.humans()).as("사람 8명이면 에이전트는 모두 비켜 줌").isEqualTo(8);
        assertThat(room.agentSeats()).isZero();
        assertThat(service.residentState(a)).isNull();
    }

    void connectAndReady(BattleMatch room, UUID player, long now) {
        synchronized (room) {
            room.attach(player, "s-" + player, now);
            room.ready(player, true);
        }
    }

    @Test
    void 상주_방에서_사람이_준비해도_바로_시작하지_않고_방장인_사람이_시작을_눌러야_시작한다() throws Exception {
        long now = System.currentTimeMillis();
        UUID roomId = (UUID) service.seatResident(UUID.randomUUID(), "가").get("roomId");
        service.seatResident(UUID.randomUUID(), "나");
        service.seatResident(UUID.randomUUID(), "다");
        BattleMatch room = service.room(roomId);
        assertThat(room.host).as("에이전트는 방장이 되지 않는다").isNull();
        PlayerPrincipal me = human();
        service.queue(me, null, "garden");
        assertThat(room.host).as("처음 들어온 사람이 방장").isEqualTo(me.playerId());
        connectAndReady(room, me.playerId(), now);
        assertThat(room.canStart()).isTrue();
        assertThat(room.startReason()).isEqualTo("모두 준비됐어요. 방장이 시작을 눌러 주세요");
        for (int i = 0; i < 20; i++) service.tickAt(now + 60_000L * i);
        assertThat(room.phase).as("방장이 오래 가만히 있어도 자동 시작 없음").isEqualTo("waiting");
        assertThat(room.member(me.playerId()).left).isFalse();
        org.mockito.Mockito.verify(store, org.mockito.Mockito.never()).startedSnapshot(org.mockito.ArgumentMatchers.any());

        var started = service.start(room, now);
        long deadline = System.nanoTime() + java.util.concurrent.TimeUnit.SECONDS.toNanos(3);
        while (!started.isDone() && System.nanoTime() < deadline) {
            service.tickAt(now);
            Thread.sleep(1);
        }
        started.get(1, java.util.concurrent.TimeUnit.SECONDS);
        assertThat(room.phase).as("방장이 시작하면 FPS 준비 단계로").isEqualTo("loading");
    }

    @Test
    void 방장은_사람끼리만_넘어가고_사람이_없으면_방장이_없다() {
        long now = System.currentTimeMillis();
        UUID roomId = (UUID) service.seatResident(UUID.randomUUID(), "가").get("roomId");
        BattleMatch room = service.room(roomId);
        PlayerPrincipal first = human(), second = human();
        service.queue(first, null, "garden");
        service.queue(second, null, "garden");
        connectAndReady(room, first.playerId(), now);
        connectAndReady(room, second.playerId(), now);
        synchronized (room) { room.detach(first.playerId(), "s-" + first.playerId(), now); }
        assertThat(room.host).as("방장 연결이 끊기면 다음 사람").isEqualTo(second.playerId());
        service.leave(second.playerId(), roomId);
        assertThat(room.host).as("연결이 끊긴 사람이라도 사람에게").isEqualTo(first.playerId());
        service.leave(first.playerId(), roomId);
        assertThat(room.host).as("사람이 없으면 에이전트에게 넘기지 않는다").isNull();
        service.seatResident(UUID.randomUUID(), "나");
        assertThat(room.host).isNull();
    }

    @Test
    void 상주_방은_10분이_지나도_닫히지_않고_사람을_기다린다() {
        long now = System.currentTimeMillis();
        UUID roomId = (UUID) service.seatResident(UUID.randomUUID(), "가").get("roomId");
        PlayerPrincipal me = human();
        service.queue(me, null, "garden");
        connectAndReady(service.room(roomId), me.playerId(), now);
        service.tickAt(now + 3_600_000L);
        assertThat(service.rooms).containsKey(roomId);
        assertThat(service.membership.get(me.playerId())).isEqualTo(roomId);

        PlayerPrincipal other = human();
        UUID custom = UUID.fromString(mapper.valueToTree(service.create(other, null, "보통 방", "public")).path("id").asText());
        service.tickAt(System.currentTimeMillis() + 601_000L);
        assertThat(service.rooms).as("보통 대기실은 10분이 지나면 닫힘").doesNotContainKey(custom);
        assertThat(service.rooms).containsKey(roomId);
    }

    @Test
    void 카운트다운이_취소돼도_에이전트는_준비_상태로_남는다() {
        long now = System.currentTimeMillis();
        BattleMatch room = new BattleMatch(now, new java.util.Random(3));
        room.manualStart = true;
        room.resident = true;
        room.seatAgent(UUID.randomUUID(), "가", null, now);
        PlayerPrincipal me = human();
        room.join(me.playerId(), "사람", null, null, now);
        room.attach(me.playerId(), "s", now);
        room.ready(me.playerId(), true);
        room.start(now);
        assertThat(room.phase).isEqualTo("countdown");
        room.detach(me.playerId(), "s", now + 10);
        room.tick(now + 20);
        assertThat(room.phase).isEqualTo("waiting");
        assertThat(room.players.values().stream().filter(p -> p.agent)).allSatisfy(p -> assertThat(p.ready).isTrue());
        assertThat(room.host).isEqualTo(me.playerId());
    }

    @Test
    void 꽉_찬_상주_방에_사람이_오면_에이전트_한_명이_자리를_비켜_준다() {
        long now = System.currentTimeMillis();
        Map<String, Object> seat = service.seatResident(UUID.randomUUID(), "가");
        BattleMatch room = service.room((UUID) seat.get("roomId"));
        synchronized (room) {
            for (int i = 0; i < 7; i++) room.seatAgent(UUID.randomUUID(), "꽉" + i, null, now);
        }
        assertThat(room.players).hasSize(8);
        JsonNode joined = mapper.valueToTree(service.queue(human(), null, "garden"));
        assertThat(joined.path("id").asText()).isEqualTo(room.id.toString());
        assertThat(room.players).hasSize(8);
        assertThat(room.humans()).isEqualTo(1);
        assertThat(room.agentSeats()).isEqualTo(7);
    }
}
