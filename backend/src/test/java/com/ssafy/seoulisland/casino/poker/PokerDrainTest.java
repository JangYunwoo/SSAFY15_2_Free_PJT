package com.ssafy.seoulisland.casino.poker;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.time.Duration;
import java.util.UUID;

import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.game.room.RoomDrain;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;

/** 포커 drain (S8, 설계 D-3): 새 테이블 · 참가 · 새 판 거절, 진행 중인 판은 끝까지, 판이 끝나면 테이블을 닫는다 */
class PokerDrainTest {
    final Island island = mock(Island.class);
    final PokerService service = new PokerService(island);
    final RoomDrain drain = new RoomDrain("", Duration.ofMinutes(10), Duration.ZERO);

    {
        when(island.atPokerCasino(any())).thenReturn(true);
        service.drain(drain);
    }

    PlayerPrincipal player() {
        return new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "주민");
    }

    @Test
    void drain_중엔_새_판을_시작하지_않고_진행_중인_판만_끝낸다() {
        var a = player();
        var b = player();
        service.create(a, "친구 포커");
        PokerTable t = service.rooms.values().iterator().next();
        service.join(b, t.id);
        service.action(a, t.id, t.revision, "start", null);
        assertThat(t.phase).isEqualTo("playing");

        drain.begin();
        assertThat(drain.status()).containsEntry("rooms", 1);
        assertThatThrownBy(() -> service.create(player(), "새 방")).isInstanceOf(ApiProblem.class).hasMessageContaining("점검 준비");
        assertThatThrownBy(() -> service.join(player(), t.id)).isInstanceOf(ApiProblem.class);

        service.tick(); // 판 도중엔 테이블을 닫지 않음
        assertThat(service.rooms).containsKey(t.id);
        // 지금 차례인 사람이 폴드 → 판 끝
        UUID turn = t.seats.get(t.turn).id;
        service.action(turn.equals(a.playerId()) ? a : b, t.id, t.revision, "fold", null);
        assertThat(t.phase).isEqualTo("showdown");
        assertThatThrownBy(() -> service.action(a, t.id, t.revision, "start", null)).isInstanceOf(ApiProblem.class);

        service.tick(); // 판이 끝난 테이블은 닫힘
        assertThat(service.rooms).isEmpty();
        assertThat(service.membership).isEmpty();
        assertThat(drain.rooms()).isZero();
    }

    @Test
    void 시간이_다_되면_남은_테이블을_닫는다() {
        var a = player();
        service.create(a, "방", false);
        assertThat(service.activeRooms()).isEqualTo(1);
        drain.endAll();
        assertThat(service.rooms).isEmpty();
        assertThat(service.membership).isEmpty();
    }
}
