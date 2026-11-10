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
    void 사람이_빠른_매칭을_누르면_상주_방에_먼저_들어오고_사람이_충분하면_에이전트가_비켜_준다() {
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
        assertThat(room.agentSeats()).as("사람이 넷이면 에이전트는 하나만 남김").isEqualTo(1);
        assertThat(service.residentState(a) == null || service.residentState(a).get("roomId").equals(roomId)).isTrue();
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
