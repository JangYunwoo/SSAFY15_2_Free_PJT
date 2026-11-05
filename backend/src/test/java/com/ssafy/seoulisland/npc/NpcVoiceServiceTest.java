package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.npc.NpcVoice.NpcVoiceException;

import tools.jackson.databind.json.JsonMapper;

/** 말로 대화: 녹음 → 글 · 방금 받은 대사만 목소리로 · 목소리 서비스가 꺼지면 503 */
class NpcVoiceServiceTest {

    static final JsonMapper JSON = JsonMapper.builder().build();
    static final PlayerPrincipal ME = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "주민하나");
    static final PlayerPrincipal OTHER = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "주민둘");

    /** 목소리 서비스 흉내: heard 를 돌려주고, tts 가 false 면 TTS 없음(null), down 이면 연결 실패 */
    static final class FakeVoice extends NpcVoice {
        String heard = "같이 경복궁 가자";
        boolean tts = true, down = false;
        final List<String> spoken = new ArrayList<>();
        final List<String> voices = new ArrayList<>();
        final List<String> codes = new ArrayList<>();
        final List<NpcVoiceSettings.Reference> references = new ArrayList<>();

        FakeVoice() {
            super(new NpcVoiceProperties(null, null, null), JSON, null);
        }

        @Override
        String transcribe(byte[] audio, String contentType) {
            if (down) {
                throw new NpcVoiceException("연결 실패", null);
            }
            return heard;
        }

        @Override
        byte[] speak(String npcCode, String text, double speed, double pitch, NpcVoiceSettings.Settings settings) {
            if (down) {
                throw new NpcVoiceException("연결 실패", null);
            }
            spoken.add(text);
            codes.add(npcCode);
            voices.add(speed + "/" + pitch);
            return tts ? new byte[] {'R', 'I', 'F', 'F'} : null;
        }

        @Override
        byte[] speakReference(String npcCode, String text, double speed, double pitch, NpcVoiceSettings.Reference reference) {
            references.add(reference);
            return speak(npcCode, text, speed, pitch, null);
        }
    }

    static final class TestClock extends Clock {
        Instant now = Instant.parse("2026-10-22T03:00:00Z");

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    }

    final FakeVoice voice = new FakeVoice();
    final TestClock clock = new TestClock();
    final NpcVoiceSettings settings = org.mockito.Mockito.mock(NpcVoiceSettings.class);
    final NpcVoiceService service = new NpcVoiceService(
            NpcChatServiceTest.service(new NpcChatServiceTest.FakeLlm(m -> "{}"), true, 3), voice, new NpcSpeeches(clock), settings);

    @Test
    void settingsAreSnapshottedWhenSpeechIsRemembered() {
        var first = new NpcVoiceSettings.Settings("female", "young_adult", "high", "normal", 1.3, 101L);
        var next = new NpcVoiceSettings.Settings("female", "young_adult", "low", "normal", 0.8, 102L);
        org.mockito.Mockito.when(settings.customized("seohyun")).thenReturn(
                new NpcVoiceSettings.Voice(first, null), new NpcVoiceSettings.Voice(next, null));
        String id = service.remember(ME, "seohyun", "첫 문장입니다. 두 번째 문장입니다.");
        service.remember(ME, "seohyun", "다른 대사입니다.");
        service.speak(ME, id, 0);
        service.speak(ME, id, 1);
        assertThat(voice.voices).containsExactly("1.3/1.1", "1.3/1.1");
    }

    @Test
    void changingReferenceKeepsTheVoiceOfAlreadyIssuedSpeech() {
        var design = NpcVoiceSettings.defaults("seohyun", 1.0);
        var first = new NpcVoiceSettings.Reference(NpcVoiceCandidatesTest.wav(), "첫 기준 음성");
        var next = new NpcVoiceSettings.Reference(NpcVoiceCandidatesTest.wav(), "새 기준 음성");
        org.mockito.Mockito.when(settings.customized("seohyun")).thenReturn(
                new NpcVoiceSettings.Voice(design, first), new NpcVoiceSettings.Voice(design, next));
        String firstId = service.remember(ME, "seohyun", "첫 문장입니다. 두 번째 문장입니다.");
        String nextId = service.remember(ME, "seohyun", "다른 대사입니다.");
        service.speak(ME, firstId, 0);
        service.speak(ME, nextId, 0);
        service.speak(ME, firstId, 1);
        assertThat(voice.references).containsExactly(first, next, first);
    }

    @Test
    @DisplayName("듣기: 녹음 → 글, 모르는 NPC 404 · 빈 녹음이나 너무 큰 녹음 400 · 말 수 제한은 글 대화와 같이")
    void listen() {
        assertThat(service.listen(ME, "rangi", new byte[] {1, 2, 3}, "audio/webm").text()).isEqualTo("같이 경복궁 가자");
        voice.heard = "가".repeat(200);
        assertThat(service.listen(ME, "rangi", new byte[] {1}, "audio/webm").text()).hasSize(NpcChatService.MAX_MESSAGE);

        assertThatThrownBy(() -> service.listen(ME, "nobody", new byte[] {1}, "audio/webm")).extracting("code").isEqualTo("NPC_NOT_FOUND");
        assertThatThrownBy(() -> service.listen(ME, "rangi", new byte[0], "audio/webm")).extracting("code").isEqualTo("INVALID_AUDIO");
        assertThatThrownBy(() -> service.listen(ME, "rangi", new byte[NpcVoiceService.MAX_AUDIO_BYTES + 1], "audio/webm"))
                .extracting("code").isEqualTo("INVALID_AUDIO");
        service.listen(ME, "rangi", new byte[] {1}, "audio/webm"); // 3번째
        assertThatThrownBy(() -> service.listen(ME, "rangi", new byte[] {1}, "audio/webm")).extracting("code").isEqualTo("RATE_LIMITED");

        voice.down = true;
        assertThatThrownBy(() -> service.listen(OTHER, "rangi", new byte[] {1}, "audio/webm")).extracting("code")
                .isEqualTo("NPC_VOICE_UNAVAILABLE");
    }

    @Test
    @DisplayName("말하기: 그 회원이 받은 대사 id 만 · 10분 지나면 404 · TTS 가 없거나 꺼지면 503")
    void speakOnlyOwnRecentLines() {
        String id = service.remember(ME, "rangi", "좋아, 경복궁 가자!");
        assertThat(service.speak(ME, id, null)).startsWith((byte) 'R');
        assertThat(voice.codes).containsExactly("rangi");
        assertThat(voice.spoken).containsExactly("좋아, 경복궁 가자!");

        assertThatThrownBy(() -> service.speak(OTHER, id, null)).extracting("code").isEqualTo("SPEECH_NOT_FOUND");
        assertThatThrownBy(() -> service.speak(ME, UUID.randomUUID().toString(), null)).extracting("code").isEqualTo("SPEECH_NOT_FOUND");

        voice.tts = false;
        assertThatThrownBy(() -> service.speak(ME, id, null)).extracting("code").isEqualTo("NPC_VOICE_UNAVAILABLE");
        voice.tts = true;
        voice.down = true;
        assertThatThrownBy(() -> service.speak(ME, id, null)).extracting("code").isEqualTo("NPC_VOICE_UNAVAILABLE");

        voice.down = false;
        clock.now = clock.now.plus(Duration.ofMinutes(11));
        assertThatThrownBy(() -> service.speak(ME, id, null)).extracting("code").isEqualTo("SPEECH_NOT_FOUND");
    }

    @Test
    @DisplayName("문장마다 나눠 목소리를 만들고(짧은 조각은 합침), NPC 마다 목소리 높이가 다르다")
    void sentencesAndVoices() {
        assertThat(NpcVoiceService.sentences("어? 처음 보는 얼굴이네. 나는 랑이, 이 광장 지킴이야. 너는 어디서 왔어?"))
                .containsExactly("어? 처음 보는 얼굴이네.", "나는 랑이, 이 광장 지킴이야.", "너는 어디서 왔어?");
        assertThat(NpcVoiceService.sentences("응.")).containsExactly("응.");
        assertThat(NpcVoiceService.sentences("좋아, 가자! 응.")).containsExactly("좋아, 가자! 응.");

        String id = service.remember(ME, "rangi", "어? 처음 보는 얼굴이네. 너는 어디서 왔어?");
        service.speak(ME, id, 0);
        service.speak(ME, id, 1);
        assertThatThrownBy(() -> service.speak(ME, id, 2)).extracting("code").isEqualTo("SPEECH_PART_NOT_FOUND");
        assertThat(voice.spoken).containsExactly("어? 처음 보는 얼굴이네.", "너는 어디서 왔어?");

        String m = service.remember(ME, "mongsil", "어서 오세요, 손님.");
        service.speak(ME, m, 0);
        assertThat(voice.voices).containsExactly("1.05/0.95", "1.05/0.95", "1.0/1.03");
    }

    @Test
    @DisplayName("회원마다 최근 대사 5개만 둔다")
    void keepsOnlyRecentLines() {
        List<String> ids = new ArrayList<>();
        for (int i = 0; i < 7; i++) {
            ids.add(service.remember(ME, "rangi", "대사" + i));
        }
        assertThatThrownBy(() -> service.speak(ME, ids.get(0), null)).extracting("code").isEqualTo("SPEECH_NOT_FOUND");
        service.speak(ME, ids.get(6), null);
        assertThat(voice.spoken).containsExactly("대사6");
    }
}
