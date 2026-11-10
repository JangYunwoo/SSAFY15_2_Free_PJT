package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

class NpcVoiceRestTest {
    @Test void customizedVoiceDoesNotUseStalePrebakedFile() {
        var chat = mock(NpcChatService.class);
        var voice = mock(NpcVoiceService.class);
        var files = mock(NpcVoiceFiles.class);
        var me = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "test");
        var reply = new NpcChatService.ChatReply("seohyun", "hello", "", "", "", List.of(), false, null).rest("seohyun/hello.wav");
        when(chat.chat(me, "seohyun", null)).thenReturn(reply);
        when(chat.stats()).thenReturn(mock(NpcStats.class));
        when(voice.customized("seohyun")).thenReturn(true, false);
        when(files.url("seohyun/hello.wav")).thenReturn("/prebaked.wav");
        var controller = new NpcController(chat, voice, files);
        assertThat(controller.chat(me, "seohyun", null).getBody().voice()).isNull();
        verifyNoInteractions(files);
        assertThat(controller.chat(me, "seohyun", null).getBody().voice()).isEqualTo("/prebaked.wav");
    }
}
