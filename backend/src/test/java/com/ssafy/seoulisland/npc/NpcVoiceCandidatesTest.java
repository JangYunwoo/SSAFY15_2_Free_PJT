package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.UUID;
import java.util.stream.IntStream;

import org.junit.jupiter.api.Test;

class NpcVoiceCandidatesTest {
    @Test
    void everyCharacterGetsThreeDistinctPitchOptions() {
        for (String code : NpcVoiceSettings.supportedCodes()) {
            var options = IntStream.range(0, 3).mapToObj(i -> NpcVoiceCandidates.design(code, i)).toList();
            assertThat(options).extracting(NpcVoiceSettings.Settings::tone).doesNotHaveDuplicates();
            assertThat(options).allSatisfy(settings -> {
                settings.validate();
                assertThat(settings.gender()).isEqualTo(NpcVoiceSettings.defaults(code, 1).gender());
            });
        }
    }

    @Test
    void tokenKeepsTheExactPreviewAndIsScopedAndTemporary() {
        var clock = new NpcVoiceServiceTest.TestClock();
        var candidates = new NpcVoiceCandidates(clock);
        var admin = UUID.randomUUID();
        var design = NpcVoiceCandidates.design("seohyun", 0);
        byte[] wav = wav();
        var id = candidates.put(admin, "seohyun", design, wav);
        var candidate = candidates.get(admin, "seohyun", id);
        assertThat(candidate.reference().wav()).isEqualTo(wav);
        assertThat(candidate.reference().text()).isEqualTo(NpcVoiceCandidates.TEXT);
        assertThat(candidate.settings()).isEqualTo(design);
        assertThatThrownBy(() -> candidates.get(UUID.randomUUID(), "seohyun", id)).extracting("code").isEqualTo("VOICE_CANDIDATE_EXPIRED");
        assertThatThrownBy(() -> candidates.get(admin, "yujin", id)).extracting("code").isEqualTo("VOICE_CANDIDATE_EXPIRED");
        clock.now = clock.now.plus(NpcVoiceCandidates.TTL);
        assertThatThrownBy(() -> candidates.get(admin, "seohyun", id)).extracting("code").isEqualTo("VOICE_CANDIDATE_EXPIRED");
        assertThatThrownBy(() -> candidates.put(admin, "seohyun", design, new byte[46]))
                .extracting("code").isEqualTo("NPC_VOICE_UNAVAILABLE");
    }

    static byte[] wav() {
        return ByteBuffer.allocate(46).order(ByteOrder.LITTLE_ENDIAN)
                .putInt(0x46464952).putInt(38).putInt(0x45564157)
                .putInt(0x20746d66).putInt(16).putShort((short) 1).putShort((short) 1)
                .putInt(24000).putInt(48000).putShort((short) 2).putShort((short) 16)
                .putInt(0x61746164).putInt(2).putShort((short) 500).array();
    }
}
