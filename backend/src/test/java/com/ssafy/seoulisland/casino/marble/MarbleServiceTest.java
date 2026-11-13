package com.ssafy.seoulisland.casino.marble;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;

/** 동글마블 대기실 · 방 규칙 (원장 없이 메모리) */
class MarbleServiceTest {
    @Test void currencyChangesResetReadinessAndStayFixedDuringPlay() {
        var host = player("방장"); var guest = player("손님");
        service.create(host, "칩 방", 2, 5, 1_000, null, MarbleRules.Currency.LOUNGE_CHIP);
        var r = room();
        service.join(guest, r.id, null);
        service.action(guest, r.id, act("ready", r));
        var change = new MarbleService.Action("settings", null, null, null, null, 2, 5, 1_000L, MarbleRules.Currency.COIN);
        assertThatThrownBy(() -> service.action(guest, r.id, change)).hasMessageContaining("방장");
        service.action(host, r.id, change);
        assertThat(r.currency).isEqualTo(MarbleRules.Currency.COIN);
        assertThat(r.seats).noneMatch(s -> s.ready);
        service.action(host, r.id, new MarbleService.Action("settings", null, null, null, null, 2, 5, 1_000L, MarbleRules.Currency.LOUNGE_CHIP));
        service.action(guest, r.id, act("ready", r));
        service.action(host, r.id, act("start", r));
        assertThat(r.game.currency).isEqualTo(MarbleRules.Currency.LOUNGE_CHIP);
        assertThat(service.state(host, r.id, null).get("currency")).isEqualTo(MarbleRules.Currency.LOUNGE_CHIP);
        assertThatThrownBy(() -> service.action(host, r.id, change)).hasMessageContaining("시작한 뒤");
        assertThat(r.currency).isEqualTo(MarbleRules.Currency.LOUNGE_CHIP);
    }
    final Island island = mock(Island.class);
    final MarbleService service = new MarbleService(island);
    { when(island.atPokerCasino(any())).thenReturn(true); }

    PlayerPrincipal player(String name) { return new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), name); }
    MarbleService.Room room() { return service.rooms.values().iterator().next(); }
    MarbleService.Action act(String kind, MarbleService.Room r) { return new MarbleService.Action(kind, r.settingsVersion, null, null, true, null, null, null, null); }
    MarbleService.Action settings(int capacity, int rounds, long stake) { return new MarbleService.Action("settings", null, null, null, null, capacity, rounds, stake, null); }

    @Test void onlyCasinoVisitorsAndOnlyMembers() {
        var a = player("가"); var outsider = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "밖");
        when(island.atPokerCasino(outsider.accountId())).thenReturn(false);
        assertThatThrownBy(() -> service.create(outsider, "방", 4, 15, 5_000, null)).isInstanceOf(ApiProblem.class);
        service.create(a, "방", 4, 15, 5_000, null);
        assertThatThrownBy(() -> service.join(outsider, room().id, null)).isInstanceOf(ApiProblem.class);
        assertThatThrownBy(() -> service.state(outsider, room().id, null)).isInstanceOf(IllegalArgumentException.class);
    }

    @Test void capacityReadyAndStartRules() {
        var host = player("방장"); var b = player("나"); var c = player("다"); var d = player("라"); var e = player("마");
        service.create(host, "", 4, 15, 5_000, null);
        var r = room();
        assertThat(r.name).isEqualTo("방장의 동글마블");
        assertThatThrownBy(() -> service.action(host, r.id, act("start", r))).hasMessageContaining("두 명 이상"); // 1인 시작 불가
        service.join(b, r.id, null); service.join(b, r.id, null); // 재시도해도 자리 하나
        assertThat(r.seats).hasSize(2);
        assertThatThrownBy(() -> service.action(host, r.id, act("start", r))).hasMessageContaining("준비");
        assertThatThrownBy(() -> service.action(b, r.id, act("start", r))).hasMessageContaining("방장");
        service.join(c, r.id, null); service.join(d, r.id, null);
        assertThatThrownBy(() -> service.join(e, r.id, null)).hasMessageContaining("가득"); // 5번째 참가 불가
        for (var p : List.of(b, c, d)) service.action(p, r.id, act("ready", r));
        // 설정이 바뀌면 준비가 풀리고, 예전 설정 버전으로는 준비 · 시작할 수 없다
        var stale = act("ready", r); var staleStart = act("start", r);
        service.action(host, r.id, settings(4, 10, 3_000));
        assertThat(r.seats).noneMatch(s -> s.ready);
        assertThat(r.rounds).isEqualTo(10); assertThat(r.stake).isEqualTo(3_000);
        assertThatThrownBy(() -> service.action(b, r.id, stale)).hasMessageContaining("설정이 바뀌었어요");
        assertThatThrownBy(() -> service.action(host, r.id, staleStart)).hasMessageContaining("설정이 바뀌었어요");
        assertThatThrownBy(() -> service.action(b, r.id, settings(4, 10, 3_000))).hasMessageContaining("방장");
        assertThatThrownBy(() -> service.action(host, r.id, settings(4, 31, 3_000))).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> service.action(host, r.id, settings(4, 10, 2_500))).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> service.action(host, r.id, settings(3, 10, 3_000))).hasMessageContaining("정원");
        for (var p : List.of(b, c, d)) service.action(p, r.id, act("ready", r));
        service.action(host, r.id, act("start", r));
        assertThat(r.playing()).isTrue();
        assertThat(r.game.players).hasSize(4);
        assertThat(r.game.stake).isEqualTo(3_000);
        // 시작 뒤: 다시 시작 · 설정 변경 · 참가 · 나가기 불가
        assertThatThrownBy(() -> service.action(host, r.id, act("start", r))).hasMessageContaining("이미 시작");
        assertThatThrownBy(() -> service.action(host, r.id, settings(4, 5, 1_000))).hasMessageContaining("시작한 뒤");
        assertThatThrownBy(() -> service.join(e, r.id, null)).hasMessageContaining("이미 시작");
        assertThatThrownBy(() -> service.leave(b, r.id)).hasMessageContaining("끝난 뒤");
    }

    @Test void twoOfFourSeatsCanStartAndTheGameRunsToAResultThatSumsToTheStakes() {
        var host = player("방장"); var b = player("나");
        service.create(host, "둘이서", 4, 5, 1_000, Map.of("type", "human"));
        var r = room();
        service.join(b, r.id, null);
        service.action(b, r.id, act("ready", r));
        service.action(host, r.id, act("start", r));
        int guard = 0;
        while (r.playing()) {
            assertThat(guard++).isLessThan(200);
            r.game.deadline = 0;
            service.tick();
            service.state(host, r.id, null); service.state(b, r.id, null); // 폴링 = 자리에 있음
        }
        @SuppressWarnings("unchecked") var game = (Map<String, Object>) service.state(host, r.id, null).get("game");
        @SuppressWarnings("unchecked") var players = (List<Map<String, Object>>) game.get("players");
        assertThat(players.stream().mapToLong(p -> (long) p.get("payout")).sum()).isEqualTo(2_000);
        assertThat(players.stream().mapToLong(p -> (long) p.get("net")).sum()).isZero();
        assertThat(players).anyMatch(p -> (long) p.get("rank") == 1);
        assertThat(r.seats).noneMatch(s -> s.ready); // 다시 하려면 다시 준비해야 한다
        service.leave(host, r.id); // 끝난 뒤에는 나갈 수 있고 방장이 넘어간다
        assertThat(r.host).isEqualTo(b.playerId());
        service.leave(b, r.id);
        assertThat(service.rooms).isEmpty();
        assertThat(service.membership).isEmpty();
    }

    @Test void absentPlayersKeepTheirSeatDuringAGameAndLeaveTheLobbyOtherwise() {
        var host = player("방장"); var b = player("나");
        service.create(host, "방", 2, 5, 1_000, null);
        var r = room();
        service.join(b, r.id, null);
        service.seen.put(b.playerId(), 0L); service.tick(); // 대기실: 자리를 비우면 빠진다
        assertThat(r.seats).hasSize(1);
        service.join(b, r.id, null);
        service.action(b, r.id, act("ready", r));
        service.action(host, r.id, act("start", r));
        service.seen.put(b.playerId(), 0L); service.tick(); // 경기 중: 자리 · 자산 유지
        assertThat(service.membership.get(b.playerId())).isEqualTo(r.id);
        assertThat(r.game.players).hasSize(2);
        assertThat(service.me(b, "w1")).isNotNull(); // 재접속하면 같은 경기로 돌아온다
    }
}
