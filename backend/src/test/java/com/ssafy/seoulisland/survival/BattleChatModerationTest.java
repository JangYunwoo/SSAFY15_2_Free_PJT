package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.util.UUID;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import com.ssafy.seoulisland.admin.report.AutomaticChatReportService;
import com.ssafy.seoulisland.island.IslandChatGate;
import com.ssafy.seoulisland.island.IslandChatLog;

class BattleChatModerationTest {
    @Test void muteRefusalStopsBattleChatBeforeLoggingOrReporting(){
        @SuppressWarnings("unchecked") ObjectProvider<IslandChatGate> gates=mock(ObjectProvider.class);var gate=mock(IslandChatGate.class);var log=mock(IslandChatLog.class);var reports=mock(AutomaticChatReportService.class);var player=UUID.randomUUID();
        when(gates.orderedStream()).thenReturn(Stream.of(gate));when(gate.chatRefusal(player)).thenReturn("채팅 제한 중");
        var result=new BattleChatModeration(gates,log,reports).moderate(player,"public","노비","battle:room","안녕",1);
        assertThat(result.refusal()).isEqualTo("채팅 제한 중");verifyNoInteractions(log,reports);
    }

    @Test void profanityIsCensoredReportedAndRecordedAsBattleEvidence(){
        @SuppressWarnings("unchecked") ObjectProvider<IslandChatGate> gates=mock(ObjectProvider.class);var log=mock(IslandChatLog.class);var reports=mock(AutomaticChatReportService.class);var player=UUID.randomUUID();
        when(gates.orderedStream()).thenReturn(Stream.empty());
        var result=new BattleChatModeration(gates,log,reports).moderate(player,"public","노비","battle:room","fuck",2);
        assertThat(result.refusal()).isNull();assertThat(result.text()).doesNotContain("fuck");verify(reports).report(any(),argThat(line->line.playerId().equals(player)&&line.text().equals("fuck")),eq(result.text()));verify(log).record(argThat(line->line.place().equals("battle:room")&&line.text().equals(result.text())));
    }
}
