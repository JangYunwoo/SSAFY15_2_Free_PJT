package com.ssafy.seoulisland.casino.poker;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import com.ssafy.seoulisland.casino.CasinoEscrow;
import com.ssafy.seoulisland.casino.lounge.LoungeService;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.ops.OffTickWriter;

class PokerPersistenceTest {
    final Island island=mock(Island.class);
    final CasinoEscrow escrow=mock(CasinoEscrow.class);
    final PokerService service=new PokerService(island);
    final PlayerPrincipal host=player("방장"),guest=player("친구");
    PlayerPrincipal player(String name){return new PlayerPrincipal(UUID.randomUUID(),UUID.randomUUID(),name);}
    PokerTable create(){
        when(island.atPokerCasino(any())).thenReturn(true);service.escrow(escrow,0);service.lounge(mock(LoungeService.class));
        when(escrow.openLounge(anyString(),any(),any(),any(),anyInt())).thenAnswer(call->CasinoEscrow.key(call.getArgument(1),call.getArgument(2),call.getArgument(3)));
        when(escrow.loungeBalance(any())).thenReturn(400L);
        service.create(host,"친구",false,1,200);var table=service.rooms.values().iterator().next();service.join(guest,table.id);return table;
    }
    void finishOnTick(PokerTable table) throws Exception {
        service.action(host,table.id,table.revision,"start",null);table.deadline=0;
        var thread=new Thread(service::tick,"game-tick-poker-persistence-test");thread.setDaemon(true);thread.start();thread.join(2000);
        assertThat(thread.isAlive()).isFalse();assertThat(table.phase).isEqualTo("showdown");
    }
    @Test void restAndNewJoinCannotOvertakeAFailedQueuedHandConfirmation() throws Exception {
        var table=create();var originalSeats=List.copyOf(table.seats);var entered=new CountDownLatch(1);var release=new CountDownLatch(1);var calls=new AtomicInteger();
        doAnswer(call->{if(calls.getAndIncrement()==0){entered.countDown();assertThat(release.await(3,TimeUnit.SECONDS)).isTrue();throw new IllegalStateException("confirm unavailable");}return null;}).when(escrow).confirmSet(anyMap());
        try(var writer=OffTickWriter.single("poker-persistence-test")){
            service.offTickWrites(writer);finishOnTick(table);assertThat(entered.await(2,TimeUnit.SECONDS)).isTrue();
            service.state(host,table.id);service.leave(guest,table.id);var newcomer=player("새 친구");
            assertThatThrownBy(()->service.join(newcomer,table.id)).hasMessageContaining("퇴장 정산 중");
            assertThat(table.seats).contains(originalSeats.getLast());assertThat(originalSeats.getLast().escrow).isNotNull();
            verify(escrow,never()).settle(anyString(),anyInt());release.countDown();assertThat(writer.flush(Duration.ofSeconds(3))).isTrue();
            verify(escrow,never()).settle(anyString(),anyInt());assertThat(table.confirmedHand).isZero();
            service.tick();assertThat(writer.flush(Duration.ofSeconds(3))).isTrue();service.state(host,table.id);
            assertThat(table.confirmedHand).isEqualTo(table.hand);
            for(var seat:originalSeats){assertThat(seat.escrow).isNull();assertThat(seat.settling).isFalse();}
            verify(escrow,times(2)).settle(anyString(),anyInt());
            if(!table.closing){service.join(newcomer,table.id);assertThat(table.seats).hasSize(2);}
        }finally{release.countDown();}
    }
    @Test void closingRoomRetainsUnconfirmedDepositsUntilRetrySucceeds() throws Exception {
        var table=create();var entered=new CountDownLatch(1);var release=new CountDownLatch(1);var calls=new AtomicInteger();
        doAnswer(call->{if(calls.getAndIncrement()==0){entered.countDown();assertThat(release.await(3,TimeUnit.SECONDS)).isTrue();throw new IllegalStateException("confirm unavailable");}return null;}).when(escrow).confirmSet(anyMap());
        try(var writer=OffTickWriter.single("poker-close-test")){
            service.offTickWrites(writer);finishOnTick(table);assertThat(entered.await(2,TimeUnit.SECONDS)).isTrue();
            service.leave(host,table.id);service.leave(guest,table.id);assertThat(table.closing).isTrue();assertThat(service.rooms).containsKey(table.id);
            verify(escrow,never()).settle(anyString(),anyInt());release.countDown();assertThat(writer.flush(Duration.ofSeconds(3))).isTrue();
            service.tick();assertThat(writer.flush(Duration.ofSeconds(3))).isTrue();assertThat(service.rooms).isEmpty();assertThat(service.membership).isEmpty();
            verify(escrow,times(2)).settle(anyString(),anyInt());
        }finally{release.countDown();}
    }
    @Test void closeFailureKeepsEveryDepositAndDoesNotClearANewerMembership(){
        var old=create();String first=old.seats.getFirst().escrow,second=old.seats.getLast().escrow;
        when(escrow.settle(anyString(),anyInt())).thenThrow(new IllegalStateException("settlement unavailable")).thenReturn(200L);
        assertThatThrownBy(()->service.endAll("test",null)).hasMessageContaining("settlement unavailable");assertThat(service.rooms).containsKey(old.id);
        service.create(host,"새 방",false,3,200);UUID current=service.membership.get(host.playerId());long seen=service.seen.get(host.playerId());
        service.tick();assertThat(service.rooms).doesNotContainKey(old.id).containsKey(current);assertThat(service.membership.get(host.playerId())).isEqualTo(current);assertThat(service.seen.get(host.playerId())).isEqualTo(seen);
        verify(escrow,times(2)).settle(first,200);verify(escrow).settle(second,200);
    }
}
