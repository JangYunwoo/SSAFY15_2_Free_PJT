package com.ssafy.seoulisland.casino.poker;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.util.UUID;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import com.ssafy.seoulisland.island.*;
import com.ssafy.seoulisland.admin.report.AutomaticChatReportService;
import com.ssafy.seoulisland.mvp.ApiProblem;

class PokerChatTest {
    @Test void acceptsRapidRepeatedMessagesThroughTheRoomService(){
        var island=mock(Island.class);when(island.atPokerCasino(any())).thenReturn(true);var service=new PokerService(island);
        var me=new com.ssafy.seoulisland.identity.auth.PlayerPrincipal(UUID.randomUUID(),UUID.randomUUID(),"나");service.create(me,"친구");var table=service.rooms.values().iterator().next();
        for(int i=0;i<12;i++)service.chat(me,table.id,"반가워요");
        assertThat(table.chat).hasSize(12).allSatisfy(line->assertThat(line.get("text")).isEqualTo("반가워요"));
    }
    @Test void roomHistoryRetainsOnlyTheLatestThirtyMessages(){
        var island=mock(Island.class);when(island.atPokerCasino(any())).thenReturn(true);var service=new PokerService(island);
        var me=new com.ssafy.seoulisland.identity.auth.PlayerPrincipal(UUID.randomUUID(),UUID.randomUUID(),"나");service.create(me,"친구");var table=service.rooms.values().iterator().next();
        for(int i=0;i<30;i++)table.chat.addLast(java.util.Map.of("id",UUID.randomUUID(),"playerId",me.playerId(),"sequence",++table.chatSequence,"name","나","text","기록"+i,"at",1000));
        var response=service.chat(me,table.id,"새 메시지");assertThat((java.util.List<?>)response.get("chat")).hasSize(30);
        assertThat(table.chat.getFirst().get("text")).isEqualTo("기록1");assertThat(table.chat.getLast().get("text")).isEqualTo("새 메시지");
    }
    @Test void usesTheIslandMuteGateAndNeverLogsRejectedChat(){
        ObjectProvider<IslandChatGate> gates=mock(ObjectProvider.class);var gate=mock(IslandChatGate.class);var log=mock(IslandChatLog.class);var reports=mock(AutomaticChatReportService.class);
        when(gates.orderedStream()).thenAnswer(call->Stream.of(gate));when(gate.chatRefusal(any())).thenReturn("채팅 금지 중이에요");
        var chat=new PokerChat(gates,log,reports);
        assertThatThrownBy(()->chat.moderate(UUID.randomUUID(),"나",UUID.randomUUID(),"안녕",1000)).isInstanceOf(ApiProblem.class).hasMessageContaining("채팅 금지");
        verifyNoInteractions(log,reports);
    }
    @Test void reusesSensitiveMaskingAndRecordsOnlyCensoredTextWithRoomScope(){
        ObjectProvider<IslandChatGate> gates=mock(ObjectProvider.class);when(gates.orderedStream()).thenAnswer(call->Stream.empty());
        var log=mock(IslandChatLog.class);var reports=mock(AutomaticChatReportService.class);var chat=new PokerChat(gates,log,reports);UUID player=UUID.randomUUID(),room=UUID.randomUUID();
        String prepared=chat.prepare("연락 010-1234-5678");assertThat(prepared).doesNotContain("1234");
        String censored=chat.moderate(player,"나",room,"씨발",1000);assertThat(censored).doesNotContain("씨발");
        verify(reports).report(any(),any(),eq(censored));verify(log).record(argThat(line->line.place().equals("poker:"+room)&&line.text().equals(censored)));
        assertThat(chat.moderate(player,"나",room,"반가워요",2000)).isEqualTo("반가워요");
        verify(reports,times(1)).report(any(),any(),anyString());
    }
}
