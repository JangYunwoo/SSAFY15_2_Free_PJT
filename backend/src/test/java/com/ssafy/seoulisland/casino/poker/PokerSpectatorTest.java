package com.ssafy.seoulisland.casino.poker;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import com.ssafy.seoulisland.casino.CasinoEscrow;
import com.ssafy.seoulisland.casino.lounge.LoungeService;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.Island;

class PokerSpectatorTest {
    private static PlayerPrincipal player(String name){return new PlayerPrincipal(UUID.randomUUID(),UUID.randomUUID(),name);}
    @Test void full_room_spectator_can_chat_without_seat_or_private_cards_and_buy_in_after_the_hand(){
        var island=mock(Island.class);when(island.atPokerCasino(any())).thenReturn(true);
        var escrow=mock(CasinoEscrow.class);when(escrow.loungeBalance(any())).thenReturn(1000L);
        when(escrow.openLounge(anyString(),any(),any(),any(),anyInt())).thenAnswer(call->"escrow-"+call.getArgument(2));
        var service=new PokerService(island);service.escrow(escrow,0);service.lounge(mock(LoungeService.class));
        var players=new ArrayList<PlayerPrincipal>();for(int i=0;i<6;i++)players.add(player("친구"+i));
        service.create(players.getFirst(),"관전 테스트",false,3,200);var table=service.rooms.values().iterator().next();
        for(int i=1;i<6;i++)service.join(players.get(i),table.id);
        service.action(players.getFirst(),table.id,table.revision,"start",null);
        var viewer=player("관전자");var view=(Map<?,?>)service.spectate(viewer,table.id);
        assertThat(view.get("spectating")).isEqualTo(true);assertThat(view.get("count")).isEqualTo(6L);
        assertThat(view.get("myHand")).isNull();assertThat(view.get("actions")).isNull();
        for(Object row:(List<?>)view.get("players"))assertThat((List<?>)((Map<?,?>)row).get("cards")).isEmpty();
        verify(escrow,never()).openLounge(eq("poker"),eq(table.id),eq(viewer.playerId()),any(),anyInt());
        assertThatThrownBy(()->service.action(viewer,table.id,table.revision,"fold",null)).isInstanceOf(IllegalArgumentException.class);
        assertThat(((List<?>)((Map<?,?>)service.chat(viewer,table.id,"안녕하세요")).get("chat"))).hasSize(1);
        assertThatThrownBy(()->service.join(viewer,table.id)).isInstanceOf(IllegalArgumentException.class);
        service.leave(players.getLast(),table.id);table.finish(false);service.state(viewer,table.id);
        doThrow(new IllegalStateException("칩 부족")).doReturn("viewer-escrow").when(escrow).openLounge(eq("poker"),eq(table.id),eq(viewer.playerId()),any(),eq(200));
        assertThatThrownBy(()->service.join(viewer,table.id)).hasMessageContaining("칩 부족");
        assertThat(service.state(viewer,table.id).get("spectating")).isEqualTo(true);
        assertThat(service.state(viewer,table.id).get("count")).isEqualTo(5L);
        var joined=(Map<?,?>)service.join(viewer,table.id);
        assertThat(joined.get("spectating")).isEqualTo(false);assertThat(joined.get("count")).isEqualTo(6L);
        assertThat((List<?>)joined.get("chat")).hasSize(1);
        verify(escrow,times(2)).openLounge(eq("poker"),eq(table.id),eq(viewer.playerId()),any(),eq(200));
    }
    @Test void a_former_player_cannot_bypass_the_same_set_reentry_rule_by_watching(){
        var table=new PokerTable("친구",new Random(1),1000,false,3,200);var id=UUID.randomUUID();
        table.spectators.put(id,new PokerTable.Spectator(id,"나",0));table.roundInSet=1;table.setEntrants.add(id);
        assertThatThrownBy(()->table.join(id,"나",1001,true)).hasMessageContaining("다시 참가");
        table.setComplete=true;table.join(id,"나",1002,true);assertThat(table.member(id).chips).isZero();
    }
}
