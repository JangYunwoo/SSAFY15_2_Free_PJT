package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.UUID;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;

import tools.jackson.databind.json.JsonMapper;

/** 사람이 안 오면 상주 에이전트끼리 가상 경기 (10분 타이머 · 사람이 있으면 멈춤) · 보상 절반 · 교대 쉼 */
class BattleSimulatedTest {
    static final long MIN = 60_000;
    final JsonMapper mapper = new JsonMapper();
    final BattleStore store = mock(BattleStore.class);
    final BattleService service = new BattleService(store, mapper);

    @AfterEach
    void close() {
        service.close();
    }

    List<UUID> seat(int n) {
        List<UUID> out = new ArrayList<>();
        for (int i = 0; i < n; i++) {
            UUID id = UUID.randomUUID();
            service.seatResident(id, "에이" + i);
            out.add(id);
        }
        return out;
    }

    @Test
    void 사람_없이_10분이_지나면_가상_경기로_저장하고_에이전트는_방을_비우고_교대_쉰다() {
        List<UUID> agents = seat(3);
        UUID roomId = service.membership.get(agents.get(0));
        long t0 = System.currentTimeMillis();
        service.tickAt(t0);
        service.tickAt(t0 + 9 * MIN);
        assertThat(service.room(roomId).agentSeats()).as("10분 전엔 그대로").isEqualTo(3);
        verify(store, never()).simulatedSnapshot(any(), anyString());

        service.tickAt(t0 + 10 * MIN);
        ArgumentCaptor<BattleStore.Result> saved = ArgumentCaptor.forClass(BattleStore.Result.class);
        verify(store, timeout(3_000)).simulatedSnapshot(saved.capture(), anyString());
        BattleStore.Result result = saved.getValue();
        assertThat(result.simulated()).isTrue();
        assertThat(result.id()).as("방 id 와 다른 경기 id").isNotEqualTo(roomId);
        assertThat(result.rows()).extracting(BattleStore.Row::playerId).containsExactlyInAnyOrderElementsOf(agents);
        assertThat(result.rows()).extracting(BattleStore.Row::placement).containsExactlyInAnyOrder(1, 2, 3);

        assertThat(service.rooms).as("빈 방은 닫히고 다음 에이전트 · 사람이 새로 연다").doesNotContainKey(roomId);
        assertThat(service.membership).isEmpty();
        Map<String, Object> mine = service.residentState(agents.get(0));
        assertThat(mine.get("phase")).isEqualTo("finished");
        assertThat(mine.get("simulated")).isEqualTo(true);
        service.leave(agents.get(0), roomId);
        assertThat(service.residentState(agents.get(0))).as("나가면 결과도 지움").isNull();

        assertThatThrownBy(() -> service.seatResident(agents.get(1), "에이1"))
            .isInstanceOf(ApiProblem.class).hasMessageContaining("교대");
        assertThat(service.agentUnavailable(agents.get(2))).as("AI로 채우기에서도 빠짐").isTrue();
        service.restingUntil.put(agents.get(1), System.currentTimeMillis() - 1);
        assertThat(service.seatResident(agents.get(1), "에이1").get("phase")).as("쉬는 시간이 지나면 다시 앉음").isEqualTo("waiting");
    }

    @Test
    void 사람이_있으면_타이머가_멈추고_사람이_나간_때부터_다시_10분() {
        List<UUID> agents = seat(3);
        UUID roomId = service.membership.get(agents.get(0));
        BattleMatch room = service.room(roomId);
        long t0 = System.currentTimeMillis();
        service.tickAt(t0);
        var me = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "사람");
        when(store.bank(me.playerId())).thenReturn(mapper.readTree("{}"));
        service.queue(me, null, "garden");
        synchronized (room) { room.attach(me.playerId(), "s", t0); }
        service.tickAt(t0 + 5 * MIN);
        service.tickAt(t0 + 30 * MIN);
        assertThat(room.agentSeats()).as("사람이 있는 동안은 가상 경기 없음").isEqualTo(3);
        service.leave(me.playerId(), roomId);
        service.tickAt(t0 + 31 * MIN);
        service.tickAt(t0 + 40 * MIN);
        assertThat(room.agentSeats()).as("사람이 나간 뒤 9분").isEqualTo(3);
        verify(store, never()).simulatedSnapshot(any(), anyString());
        service.tickAt(t0 + 41 * MIN);
        verify(store, timeout(3_000)).simulatedSnapshot(any(), anyString());
    }

    @Test
    void 에이전트가_한_명뿐이면_가상_경기를_하지_않는다() {
        seat(1);
        long t0 = System.currentTimeMillis();
        service.tickAt(t0);
        service.tickAt(t0 + 60 * MIN);
        verify(store, never()).simulatedSnapshot(any(), anyString());
    }

    @Test
    void 가상_경기_결과는_숙련도를_따르고_순위_처치_생존이_말이_된다() {
        Random random = new Random(7);
        int strongWins = 0;
        for (int round = 0; round < 200; round++) {
            List<BattleMatch.Fighter> agents = new ArrayList<>();
            for (int i = 0; i < 4; i++) {
                var f = new BattleMatch.Fighter(UUID.randomUUID(), "에이" + i, null, null, 0);
                f.skill = Map.of("level", i == 0 ? 1.0 : 0.0);
                agents.add(f);
            }
            BattleStore.Result r = BattleSimulation.simulate(UUID.randomUUID(), agents, random);
            assertThat(new HashSet<>(r.rows().stream().map(BattleStore.Row::placement).toList())).containsExactlyInAnyOrder(1, 2, 3, 4);
            assertThat(r.rows().stream().mapToInt(BattleStore.Row::kills).sum()).isEqualTo(3);
            var winner = r.rows().stream().filter(x -> x.placement() == 1).findFirst().orElseThrow();
            assertThat(winner.survived()).isEqualTo(r.elapsedSeconds());
            assertThat(r.rows()).allSatisfy(x -> assertThat(x.engaged() && !x.left() && x.survived() > BattleXp.MIN_ACTIVE_SECONDS).isTrue());
            if (winner.playerId().equals(agents.get(0).id)) strongWins++;
        }
        assertThat(strongWins).as("잘하는 에이전트가 훨씬 자주 이김").isGreaterThan(120);
    }

    @Test
    void 가상_경기_보상은_경험치_냥_모두_절반이고_시즌_점수가_없다() {
        var row = new BattleStore.Row(UUID.randomUUID(), 1, 3, 300, 400, false, true);
        var normal = BattleXp.award(UUID.randomUUID(), row, 4);
        var sim = BattleXp.simulated(UUID.randomUUID(), row, 4);
        assertThat(sim.xp()).isEqualTo(normal.xp() / 2).isPositive();
        assertThat(sim.sourceType()).isEqualTo(BattleXp.SIMULATED);
        assertThat(sim.score()).isNull();
        assertThat(BattleRewards.payout(row, 4, true)).isEqualTo(BattleRewards.coins(row, 4) / 2).isPositive();
        assertThat(BattleRewards.payout(row, 4, false)).isEqualTo(BattleRewards.coins(row, 4));
    }
}
