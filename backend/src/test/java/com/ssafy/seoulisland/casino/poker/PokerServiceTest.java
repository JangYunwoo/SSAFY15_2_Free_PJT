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
    @Test void unsupportedCurrencyIsRejectedWithoutChangingRoom(){
        var host=player();when(island.atPokerCasino(host.accountId())).thenReturn(true);
        assertThatThrownBy(()->service.create(host,"방",false,3,200,"GEMS")).isInstanceOf(IllegalArgumentException.class);
        assertThat(service.rooms).isEmpty();
        var table=create(host);
        assertThatThrownBy(()->service.settings(host,table.id,"방",3,200,"GEMS")).isInstanceOf(IllegalArgumentException.class);
        assertThat(table.currency).isEqualTo("COIN");assertThat(table.nextSettings).isNull();
    }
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
    @Test void retiredSoloModeCannotCreateARoomOrMembership(){
        var a=player();when(island.atPokerCasino(a.accountId())).thenReturn(true);
        assertThatThrownBy(()->service.create(a,"",true)).isInstanceOf(IllegalArgumentException.class).hasMessageContaining("바로 시작 모드는 종료");
        assertThat(service.rooms).isEmpty();assertThat(service.membership).isEmpty();
    }
    @Test void abandonedWaitingRoomIsClosed(){
        var a=player();var table=create(a);table.lastActivity=0;service.seen.put(a.playerId(),0L);service.tick();
        assertThat(service.rooms).isEmpty();assertThat(service.membership).isEmpty();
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
