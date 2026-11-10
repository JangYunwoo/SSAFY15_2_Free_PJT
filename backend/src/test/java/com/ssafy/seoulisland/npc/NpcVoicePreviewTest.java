package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyDouble;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;

import com.ssafy.seoulisland.admin.AdminAuditLog;
import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;

/** 4번 작업 2단계 목소리 시험: 프로필 speed · pitch 로 읽고, 글이 없으면 sample · 목소리 서비스 실패는 503 */
class NpcVoicePreviewTest {

    final AdminGuard admins = mock(AdminGuard.class);
    final NpcVoice voice = mock(NpcVoice.class);
    final NpcVoiceSettings settings = mock(NpcVoiceSettings.class);
    @SuppressWarnings("unchecked")
    final NpcAdminController controller = new NpcAdminController(admins, mock(NpcChatService.class), mock(ObjectProvider.class),
            mock(AdminAuditLog.class), voice, settings);
    final PlayerPrincipal me = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "관리자");

    @Test
    @DisplayName("글이 없으면 프로필 sample 을 그 주민 speed · pitch 로 → audio/wav")
    void 기본_문장() {
        when(admins.isActiveAdmin(me.accountId())).thenReturn(true);
        NpcVoices.Profile p = NpcVoices.find("woojoo").orElseThrow();
        byte[] wav = { 1, 2, 3 };
        when(voice.speak("woojoo", p.sample(), p.server().speed(), p.server().pitch(), null)).thenReturn(wav);
        var res = controller.voicePreview(me, new NpcAdminController.VoicePreviewRequest("woojoo", " ", null));
        assertThat(res.getBody()).isEqualTo(wav);
        assertThat(String.valueOf(res.getHeaders().getContentType())).isEqualTo("audio/wav");
        verify(voice).speak("woojoo", p.sample(), 0.90, 0.88, null);
    }

    @Test
    @DisplayName("목소리 서비스 연결 실패 · TTS 없음(null) 은 둘 다 503 NPC_VOICE_UNAVAILABLE")
    void 서비스_없음() {
        when(admins.isActiveAdmin(me.accountId())).thenReturn(true);
        when(voice.speak(anyString(), anyString(), anyDouble(), anyDouble(), isNull())).thenThrow(new NpcVoice.NpcVoiceException("연결 실패", null));
        assertThatThrownBy(() -> controller.voicePreview(me, new NpcAdminController.VoicePreviewRequest("seoa", "확인했습니다.", null)))
                .isInstanceOfSatisfying(ApiProblem.class, e -> assertThat(e.code()).isEqualTo("NPC_VOICE_UNAVAILABLE"));
        doReturn(null).when(voice).speak(anyString(), anyString(), anyDouble(), anyDouble(), isNull());
        assertThatThrownBy(() -> controller.voicePreview(me, new NpcAdminController.VoicePreviewRequest("seoa", null, null)))
                .isInstanceOfSatisfying(ApiProblem.class, e -> assertThat(e.code()).isEqualTo("NPC_VOICE_UNAVAILABLE"));
    }
    @Test
    void previewUsesDraftOrSavedSetting() {
        var json = tools.jackson.databind.json.JsonMapper.builder().build();
        var saved = new NpcVoiceSettings.Settings("female", "young_adult", "low", "normal", 0.8, 123L);
        var draft = new NpcVoiceSettings.Settings("female", "young_adult", "high", "whisper", 1.2, 124L);
        when(settings.customized("seohyun")).thenReturn(new NpcVoiceSettings.Voice(saved, null));
        when(voice.speak("seohyun", "hello", 0.8, 1.1, saved)).thenReturn(new byte[]{1});
        when(voice.speak("seohyun", "hello", 1.2, 1.1, draft)).thenReturn(new byte[]{2});
        assertThat(controller.voicePreview(me, new NpcAdminController.VoicePreviewRequest("seohyun", "hello", null)).getBody()).containsExactly((byte) 1);
        assertThat(controller.voicePreview(me, new NpcAdminController.VoicePreviewRequest("seohyun", "hello", json.valueToTree(draft))).getBody()).containsExactly((byte) 2);
        verify(admins, org.mockito.Mockito.times(2)).require(me.accountId());
    }
    @Test
    void settingsEndpointsRequireAdminBeforeAccess() {
        org.mockito.Mockito.doThrow(new IllegalStateException("forbidden")).when(admins).require(me.accountId());
        assertThatThrownBy(() -> controller.voices(me)).hasMessage("forbidden");
        assertThatThrownBy(() -> controller.saveVoice(me, "seohyun", null)).hasMessage("forbidden");
        assertThatThrownBy(() -> controller.voiceCandidate(me, "seohyun", null)).hasMessage("forbidden");
        org.mockito.Mockito.verifyNoInteractions(settings);
    }
    @Test
    void newlySupportedNpcAllowsDefaultAndDesignPreview() {
        var json = tools.jackson.databind.json.JsonMapper.builder().build();
        var design = new NpcVoiceSettings.Settings("female", "young_adult", "high", "normal", 1.0, 101L);
        var profile = NpcVoices.find("catchball").orElseThrow();
        when(voice.speak("catchball", "hello", profile.server().speed(), profile.server().pitch(), null)).thenReturn(new byte[]{3});
        when(voice.speak("catchball", "hello", design.speed(), profile.server().pitch(), design)).thenReturn(new byte[]{4});
        assertThat(controller.voicePreview(me, new NpcAdminController.VoicePreviewRequest("catchball", "hello", null)).getBody()).containsExactly((byte) 3);
        assertThat(controller.voicePreview(me, new NpcAdminController.VoicePreviewRequest("catchball", "hello", json.valueToTree(design))).getBody()).containsExactly((byte) 4);
        verify(voice).speak("catchball", "hello", profile.server().speed(), profile.server().pitch(), null);
        verify(voice).speak("catchball", "hello", design.speed(), profile.server().pitch(), design);
        org.mockito.Mockito.verifyNoMoreInteractions(voice);
    }

}
