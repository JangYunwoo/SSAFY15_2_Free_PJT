package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

class NpcVoiceAdmissionTest {
    @ParameterizedTest
    @ValueSource(strings = {"seohyun", "yujin", "dohyun", "woojoo", "seoa", "jinuk", "actor", "catchball", "chicken", "claw", "fish", "fruit", "garden", "gunner", "locks", "parade", "rangi"})
    void fastLegacyWorkerCannotMaskSlowOmnivoice(String code) throws Exception {
        var relay = NpcRelayTest.relay(Duration.ofSeconds(5));
        claim(relay, "legacy", "tts", 2, 1000);
        claim(relay, "omni", NpcRelay.OMNIVOICE_KIND, 1, 5000);
        var chat = NpcChatServiceTest.service(relay, true, 20);

        assertThat(relay.voiceCapacity()).isEqualTo(3);
        assertThat(relay.voiceSlow()).isFalse();
        assertThat(relay.voiceCapacity("tts")).isEqualTo(2);
        assertThat(relay.voiceCapacity(NpcRelay.OMNIVOICE_KIND)).isEqualTo(1);
        assertThat(chat.seatStatus()).containsEntry("voiceCapacity", 3);
        assertThat(chat.voiceOk(code)).as("slow Omnivoice must use browser voice").isFalse();
    }

    @ParameterizedTest
    @ValueSource(strings = {"seohyun", "catchball", "actor", "parade", "rangi"})
    void missingOmnivoiceCannotBorrowLegacyWorker(String code) throws Exception {
        var relay = NpcRelayTest.relay(Duration.ofSeconds(5));
        claim(relay, "legacy", "tts", 2, 1000);
        var chat = NpcChatServiceTest.service(relay, true, 20);

        assertThat(relay.voiceCapacity(NpcRelay.OMNIVOICE_KIND)).isZero();
        assertThat(relay.voiceSlow(NpcRelay.OMNIVOICE_KIND)).isTrue();
        assertThat(chat.voiceOk(code)).as("missing Omnivoice must use browser voice").isFalse();
    }

    @Test void everyAiNpcSharesOnlyTheOmnivoicePool() throws Exception {
        var relay = spy(NpcRelayTest.relay(Duration.ofSeconds(5)));
        doReturn(NpcChatServiceTest.reply("happy", "none", "", "응.")).when(relay).complete(anyList());
        claim(relay, "legacy", "tts", 2, 1000);
        claim(relay, "omni", NpcRelay.OMNIVOICE_KIND, 1, 1000);
        relay.claim("chat", List.of("chat"), Duration.ZERO, Duration.ZERO, health(0, 1000));
        var chat = NpcChatServiceTest.service(relay, true, 20);

        occupySeat(chat);
        assertThat(chat.voiceOk("seohyun")).isTrue();
        assertThat(chat.voiceOk("rangi")).isTrue();
        occupySeat(chat);
        assertThat(chat.seatStatus()).containsEntry("used", 2).containsEntry("voiceCapacity", 3);
        assertThat(chat.voiceOk("seohyun")).isFalse();
        assertThat(chat.voiceOk("catchball")).isFalse();
        assertThat(chat.voiceOk("rangi")).as("full OmniVoice pool uses browser voice").isFalse();
    }

    @Test void expiredVoiceCapabilityDoesNotStayOnlineThroughAnotherQueue() throws Exception {
        var now = new AtomicReference<>(Instant.parse("2026-11-03T03:00:00Z"));
        var clock = mock(Clock.class);
        when(clock.instant()).thenAnswer(invocation -> now.get());
        var relay = new NpcRelay(new NpcProperties(true, null, null, Duration.ofSeconds(5), 20, null, null, false), clock);
        claim(relay, "expired-omni", NpcRelay.OMNIVOICE_KIND, 4, 1000);
        claim(relay, "slow-omni", NpcRelay.OMNIVOICE_KIND, 1, 5000);
        assertThat(relay.voiceSlow(NpcRelay.OMNIVOICE_KIND)).isFalse();

        now.set(now.get().plus(NpcRelay.ONLINE));
        claim(relay, "legacy", "tts", 2, 1000);
        claim(relay, "expired-omni", "chat", 4, 1000);
        claim(relay, "slow-omni", NpcRelay.OMNIVOICE_KIND, 1, 5000);
        assertThat(relay.voiceCapacity(NpcRelay.OMNIVOICE_KIND)).isEqualTo(1);
        assertThat(relay.voiceSlow(NpcRelay.OMNIVOICE_KIND)).isTrue();
        assertThat(relay.voiceCapacity("tts")).isEqualTo(2);
        assertThat(relay.voiceSlow("tts")).isFalse();

        now.set(now.get().plus(NpcRelay.ONLINE));
        claim(relay, "legacy", "tts", 2, 1000);
        assertThat(relay.voiceCapacity(NpcRelay.OMNIVOICE_KIND)).isZero();
        assertThat(relay.voiceSlow(NpcRelay.OMNIVOICE_KIND)).isTrue();
    }

    @Test void latencyThresholdAndUnknownHealthKeepExistingSemantics() throws Exception {
        var relay = NpcRelayTest.relay(Duration.ofSeconds(5));
        relay.claim("omni", List.of(NpcRelay.OMNIVOICE_KIND), Duration.ZERO, Duration.ZERO);
        assertThat(relay.voiceCapacity(NpcRelay.OMNIVOICE_KIND)).isEqualTo(NpcRelay.DEFAULT_VOICE_SLOTS);
        assertThat(relay.voiceSlow(NpcRelay.OMNIVOICE_KIND)).isFalse();
        claim(relay, "omni", NpcRelay.OMNIVOICE_KIND, 1, NpcRelay.SLOW_VOICE_MS);
        assertThat(relay.voiceSlow(NpcRelay.OMNIVOICE_KIND)).isFalse();
        claim(relay, "omni", NpcRelay.OMNIVOICE_KIND, 1, NpcRelay.SLOW_VOICE_MS + 1);
        assertThat(relay.voiceSlow(NpcRelay.OMNIVOICE_KIND)).isTrue();
    }

    @Test void directLlmDefaultsAndExistingOverridesApplyToBothKinds() {
        NpcLlm direct = messages -> "{}";
        NpcLlm limited = new NpcChatServiceTest.FakeLlm(messages -> "{}") {
            @Override public int voiceCapacity() { return 2; }
            @Override public boolean voiceSlow() { return true; }
        };
        for (String kind : List.of("tts", NpcRelay.OMNIVOICE_KIND)) {
            assertThat(direct.voiceCapacity(kind)).isEqualTo(Integer.MAX_VALUE);
            assertThat(direct.voiceSlow(kind)).isFalse();
            assertThat(limited.voiceCapacity(kind)).isEqualTo(2);
            assertThat(limited.voiceSlow(kind)).isTrue();
        }
    }

    private static void occupySeat(NpcChatService chat) {
        var player = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "주민");
        assertThat(chat.chat(player, "rangi", NpcChatServiceTest.say("안녕")).mode()).isEqualTo("talk");
    }

    private static void claim(NpcRelay relay, String worker, String kind, int slots, int ms) throws InterruptedException {
        relay.claim(worker, List.of(kind), Duration.ZERO, Duration.ZERO, health(slots, ms));
    }

    private static NpcRelay.Health health(int slots, int ms) {
        return new NpcRelay.Health(null, null, null, 8, slots, null, ms, false);
    }
}
