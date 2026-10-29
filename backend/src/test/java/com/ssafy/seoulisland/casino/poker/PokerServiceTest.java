package com.ssafy.seoulisland.casino.poker;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;

class PokerServiceTest {
    final Island island=mock(Island.class);
    final PokerService service=new PokerService(island);
    PlayerPrincipal player(){return new PlayerPrincipal(UUID.randomUUID(),UUID.randomUUID(),"주민");}
    PokerTable create(PlayerPrincipal p){when(island.atPokerCasino(p.accountId())).thenReturn(true);service.create(p,"친구 포커");return service.rooms.values().iterator().next();}
    @Test void onlyCasinoResidentsCanCreateOrJoinAndOnlyMembersCanRead(){
        var a=player();assertThatThrownBy(()->service.create(a,"방")).isInstanceOf(ApiProblem.class);
        var t=create(a);var b=player();assertThatThrownBy(()->service.join(b,t.id)).isInstanceOf(ApiProblem.class);
        assertThatThrownBy(()->service.state(b,t.id)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(()->service.action(b,t.id,t.revision,"start",null)).isInstanceOf(IllegalArgumentException.class);
    }
    @Test void createJoinRetryAndLateLeaveDoNotDuplicateMembership(){
        var a=player();var t=create(a);service.create(a,"다시");assertThat(service.rooms).hasSize(1);
        var b=player();when(island.atPokerCasino(b.accountId())).thenReturn(true);service.join(b,t.id);service.join(b,t.id);assertThat(t.seats).hasSize(2);
        service.leave(a,t.id);service.create(a,"새 방");UUID current=service.membership.get(a.playerId());service.leave(a,t.id);assertThat(service.membership.get(a.playerId())).isEqualTo(current);
    }
    @Test void disconnectedPlayersKeepTheirSeatUntilTheHandEndsThenEmptyRoomsClose(){
        var a=player();var t=create(a);var b=player();when(island.atPokerCasino(b.accountId())).thenReturn(true);service.join(b,t.id);
        service.action(a,t.id,t.revision,"start",null);service.seen.put(a.playerId(),0L);service.tick();
        assertThat(service.membership.get(a.playerId())).isEqualTo(t.id);
        t.phase="showdown";service.tick();assertThat(t.host).isEqualTo(b.playerId());
        service.seen.put(b.playerId(),0L);service.tick();assertThat(service.rooms).isEmpty();assertThat(service.membership).isEmpty();
    }
    @Test void soloRoomHasTwoBotsIsPrivateAndCleansUpWhenHumanLeaves(){
        var a=player();var b=player();when(island.atPokerCasino(any())).thenReturn(true);
        service.create(a,"",true);UUID id=service.membership.get(a.playerId());var t=service.rooms.get(id);
        assertThat(t.solo).isTrue();assertThat(t.phase).isEqualTo("playing");assertThat(t.seats).hasSize(3);assertThat(t.seats.stream().filter(p->p.bot).count()).isEqualTo(2);
        assertThat(service.list(b).toString()).doesNotContain(id.toString());
        assertThatThrownBy(()->service.join(b,id)).isInstanceOf(IllegalArgumentException.class).hasMessageContaining("싱글 플레이");
        service.tick();assertThat(t.seats).noneMatch(p->p.left); // bots are not treated as disconnected humans
        service.create(a,"재시도",true);assertThat(service.rooms).hasSize(1);
        service.leave(a,id);assertThat(service.rooms).isEmpty();assertThat(service.membership).isEmpty();assertThat(service.seen).isEmpty();
    }
    @Test void abandonedSoloRoomFinishesBeforeTheOnlyHumanLeaves(){
        var a=player();when(island.atPokerCasino(a.accountId())).thenReturn(true);service.create(a,"",true);service.seen.put(a.playerId(),0L);service.tick();
        assertThat(service.rooms).hasSize(1);
        service.rooms.values().iterator().next().phase="showdown";service.tick();
        assertThat(service.rooms).isEmpty();assertThat(service.membership).isEmpty();assertThat(service.seen).isEmpty();
    }
    @Test void aClosedWindowLeavesAfterTheHandButReopeningKeepsTheSeat(){
        var host=player();var table=create(host);var guest=player();
        when(island.atPokerCasino(guest.accountId())).thenReturn(true);service.join(guest,table.id);
        service.state(host,table.id,"host-window");service.state(guest,table.id,"guest-window");
        service.action(host,table.id,table.revision,"start",null);
        service.closeWindow(host,table.id,"host-window");
        service.tick();
        assertThat(service.membership.get(host.playerId())).isEqualTo(table.id);
        assertThat(table.member(host.playerId()).left).isFalse();

        service.state(host,table.id,"reopened-window");
        service.closeWindow(host,table.id,"host-window"); // stale close must not close the new window
        table.phase="showdown";service.tick();
        assertThat(service.membership.get(host.playerId())).isEqualTo(table.id);

        service.closeWindow(host,table.id,"reopened-window");service.tick();
        assertThat(service.membership).doesNotContainKey(host.playerId());
        assertThat(service.membership.get(guest.playerId())).isEqualTo(table.id);
    }
}
