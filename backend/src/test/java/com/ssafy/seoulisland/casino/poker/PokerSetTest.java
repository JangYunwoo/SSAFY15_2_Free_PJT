package com.ssafy.seoulisland.casino.poker;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;

class PokerSetTest {
    PokerTable table(int rounds,int stack){var t=new PokerTable("친구",new Random(7),1000,false,rounds,stack);t.join(UUID.randomUUID(),"방장",1000);t.join(UUID.randomUUID(),"친구",1000);return t;}
    void finish(PokerTable t){int attempts=0;while(t.phase.equals("playing")&&attempts++<30)t.act(t.seats.get(t.turn).id,t.revision,"fold",null,1001);assertThat(t.phase).isEqualTo("showdown");}

    @Test void acceptsOnlyPublishedRoomSettings(){
        for(int rounds:List.of(1,3,5))for(int stack:List.of(100,200,500,1000))assertThat(table(rounds,stack).seats).allMatch(p->p.chips==stack);
        assertThatThrownBy(()->table(2,100)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(()->table(3,101)).isInstanceOf(IllegalArgumentException.class);
    }
    @Test void carriesStacksBetweenHandsAndSettlesOnlyAtTheSetBoundary(){
        var t=table(3,200);
        for(int round=1;round<=3;round++){
            int before=t.seats.getFirst().chips;t.start(t.host,t.revision,1000);finish(t);
            assertThat(t.roundInSet).isEqualTo(round);assertThat(t.seats.stream().mapToInt(p->p.chips).sum()).isEqualTo(400);
            assertThat(t.setComplete).isEqualTo(round==3);assertThat(t.seats.getFirst().chips).isNotEqualTo(before);
        }
        assertThat(t.settlements).hasSize(2);
        assertThatThrownBy(()->t.start(t.host,t.revision,1000)).hasMessageContaining("세트 정산");
        t.resetSet(Set.of(t.seats.getFirst().id,t.seats.getLast().id),1000);
        assertThat(t.roundInSet).isZero();assertThat(t.setNumber).isEqualTo(2);assertThat(t.seats).allMatch(p->p.chips==200);
    }
    @Test void sessionReceiptChargesTheNetSetProfitAndBustedPlayersDoNotRefill(){
        var t=table(5,200);t.roundInSet=2;t.seats.getFirst().chips=400;t.seats.getLast().chips=0;
        t.completeSet();var result=t.settlements.getFirst();assertThat(result.get("fee")).isEqualTo(20L);assertThat(result.get("payout")).isEqualTo(380L);
        assertThat(t.seats.getLast().chips).isZero();
        t.resetSet(Set.of(t.seats.getFirst().id),1000);assertThat(t.seats.getLast().chips).isZero();
        assertThatThrownBy(()->t.start(t.host,t.revision,1000)).hasMessageContaining("두 명");
    }
    @Test void cannotJoinAnOngoingSetBetweenHandsAndEarlyDepartureEndsAHeadToHeadSet(){
        var t=table(3,200);t.start(t.host,t.revision,1000);finish(t);
        assertThatThrownBy(()->t.join(UUID.randomUUID(),"늦은 친구",1000)).hasMessageContaining("세트");
        t.leave(t.seats.getLast().id,1000);assertThat(t.setComplete).isTrue();
        t.join(UUID.randomUUID(),"다음 친구",1000);assertThat(t.seats.getLast().chips).isZero();
    }
    @Test void chatIsRoomScopedBoundedAndRejectsOutsidersAndSpam(){
        var island=mock(Island.class);when(island.atPokerCasino(any())).thenReturn(true);var service=new PokerService(island);
        var host=new PlayerPrincipal(UUID.randomUUID(),UUID.randomUUID(),"나");var outsider=new PlayerPrincipal(UUID.randomUUID(),UUID.randomUUID(),"남");
        service.create(host,"친구",false,3,200);var t=service.rooms.values().iterator().next();
        assertThatThrownBy(()->service.chat(outsider,t.id,"몰래")).isInstanceOf(IllegalArgumentException.class);
        var response=service.chat(host,t.id,"안녕");assertThat((List<?>)response.get("chat")).hasSize(1);
        assertThatThrownBy(()->service.chat(host,t.id," ")).isInstanceOf(ApiProblem.class);
        assertThatThrownBy(()->service.chat(host,t.id,"가".repeat(81))).isInstanceOf(ApiProblem.class);
        assertThatThrownBy(()->service.chat(host,t.id,"안녕")).isInstanceOf(IllegalArgumentException.class);
        var policy=new PokerChat();var spam=new com.ssafy.seoulisland.island.ChatSpamGuard.State();
        assertThat(policy.prepare(" 반가워요 ",spam,1000)).isEqualTo("반가워요");
        policy.prepare("반가워요",spam,1100);
        assertThatThrownBy(()->policy.prepare("반가워요",spam,1200)).isInstanceOf(ApiProblem.class);
        assertThatThrownBy(()->policy.prepare("줄\n바꿈",spam,1000)).isInstanceOf(ApiProblem.class);
        var other=(Map<?,?>)service.create(outsider,"다른 방");assertThat((List<?>)other.get("chat")).isEmpty();
    }
    @Test void failedSettlementRetriesAndCannotDebitANewSetUntilThePriorOneIsStored(){
        var island=mock(Island.class);when(island.atPokerCasino(any())).thenReturn(true);
        var service=new PokerService(island);var escrow=mock(com.ssafy.seoulisland.casino.CasinoEscrow.class);
        service.escrow(escrow,0);service.lounge(mock(com.ssafy.seoulisland.casino.lounge.LoungeService.class));
        when(escrow.openLounge(anyString(),any(),any(),any(),anyInt())).thenAnswer(call->com.ssafy.seoulisland.casino.CasinoEscrow.key(call.getArgument(1),call.getArgument(2),call.getArgument(3)));
        when(escrow.loungeBalance(any())).thenReturn(400L);
        var host=new PlayerPrincipal(UUID.randomUUID(),UUID.randomUUID(),"방장");var guest=new PlayerPrincipal(UUID.randomUUID(),UUID.randomUUID(),"친구");
        service.create(host,"친구",false,1,200);var t=service.rooms.values().iterator().next();service.join(guest,t.id);
        service.action(host,t.id,t.revision,"start",null);
        when(escrow.settle(anyString(),anyInt())).thenThrow(new IllegalStateException("DB unavailable")).thenReturn(200L);
        var actor=t.seats.get(t.turn).id.equals(host.playerId())?host:guest;
        assertThatThrownBy(()->service.action(actor,t.id,t.revision,"fold",null)).hasMessageContaining("DB unavailable");
        assertThat(t.setComplete).isTrue();assertThat(t.seats).anyMatch(p->p.escrow!=null);
        service.state(host,t.id);assertThat(t.seats).allMatch(p->p.escrow==null&&!p.settling);
        doThrow(new IllegalStateException("reserve failed")).when(escrow).reserveSet(anyList());
        assertThatThrownBy(()->service.action(host,t.id,t.revision,"start",null)).hasMessageContaining("reserve failed");
        assertThat(t.setNumber).isEqualTo(1);assertThat(t.setComplete).isTrue();
        doNothing().when(escrow).reserveSet(anyList());
        when(escrow.loungeBalance(guest.playerId())).thenReturn(0L);
        assertThatThrownBy(()->service.action(host,t.id,t.revision,"start",null)).hasMessageContaining("두 명");
        when(escrow.loungeBalance(guest.playerId())).thenReturn(400L);
        long revision=t.revision;service.action(host,t.id,revision,"start",null);
        assertThat(t.setNumber).isEqualTo(2);assertThat(t.roundInSet).isEqualTo(1);
        assertThatThrownBy(()->service.action(host,t.id,revision,"start",null)).isInstanceOf(IllegalArgumentException.class);
    }
}
