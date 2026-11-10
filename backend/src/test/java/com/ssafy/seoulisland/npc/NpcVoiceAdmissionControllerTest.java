package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;

import java.util.List;
import java.util.UUID;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

class NpcVoiceAdmissionControllerTest {
    @ParameterizedTest
    @CsvSource({"chat,seohyun", "chat,catchball", "request,seohyun", "request,catchball", "act,seohyun", "act,catchball"})
    void eachReplyUsesRequestedNpcAdmission(String route, String code) {
        var chat = mock(NpcChatService.class);
        var voice = mock(NpcVoiceService.class);
        var me = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "test");
        var controller = new NpcController(chat, voice, mock(NpcVoiceFiles.class));
        when(chat.stats()).thenReturn(mock(NpcStats.class));
        when(chat.chat(me, code, null)).thenReturn(new NpcChatService.ChatReply(code, "hello", "", "", "", List.of(), false, null));
        when(chat.request(me, code)).thenReturn(new NpcChatService.RequestReply(code, "none", "hello", "", "", 0, null, null, null, null, null));
        when(chat.act(me, code, null)).thenReturn(new NpcChatService.ActReply(code, true, "talk", "none", "", null, 0, "hello", "", List.of(), false, null));
        when(chat.voiceOk(code)).thenReturn(false, true);
        when(voice.remember(me, code, "hello")).thenReturn("speech-id");

        assertThat(speechId(controller, me, route, code)).isNull();
        verifyNoInteractions(voice);
        assertThat(speechId(controller, me, route, code)).isEqualTo("speech-id");
        verify(chat, times(2)).voiceOk(code);
        verify(voice).remember(me, code, "hello");
    }

    private static String speechId(NpcController controller, PlayerPrincipal me, String route, String code) {
        return switch (route) {
            case "chat" -> controller.chat(me, code, null).getBody().speechId();
            case "request" -> controller.request(me, code).getBody().speechId();
            case "act" -> controller.act(me, code, null).getBody().speechId();
            default -> throw new IllegalArgumentException(route);
        };
    }
}
