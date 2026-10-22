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
    @Test void disconnectedPlayersAreFoldedAndEmptyRoomsRemoved(){
        var a=player();var t=create(a);var b=player();when(island.atPokerCasino(b.accountId())).thenReturn(true);service.join(b,t.id);
        service.action(a,t.id,t.revision,"start",null);service.seen.put(a.playerId(),0L);service.tick();assertThat(t.host).isEqualTo(b.playerId());assertThat(t.phase).isEqualTo("showdown");
        service.seen.put(b.playerId(),0L);service.tick();assertThat(service.rooms).isEmpty();assertThat(service.membership).isEmpty();
    }
}
