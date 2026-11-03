package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.JdbcTemplate;
import com.ssafy.seoulisland.admin.AdminAuditLog;
import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;
import tools.jackson.databind.json.JsonMapper;

class NpcOmnivoiceRoutingTest {
    static final Duration WAIT = Duration.ofSeconds(5);
    static final List<String> OMNI = List.of("tts-omnivoice");
    static final NpcVoiceSettings.Settings DESIGN = new NpcVoiceSettings.Settings("female", "young_adult", "high", "normal", 1.0, 101L);

    @Test void settingsListContainsOnlySixSupportedDesigns() {
        var settings = new NpcVoiceSettings(mock(JdbcTemplate.class));
        @SuppressWarnings("unchecked") ObjectProvider<NpcRelay> provider = mock(ObjectProvider.class);
        var controller = new NpcAdminController(mock(AdminGuard.class), mock(NpcChatService.class), provider,
            mock(AdminAuditLog.class), mock(NpcVoice.class), settings);
        var me = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "admin");
        assertThat(NpcVoices.ALL).hasSize(16);
        assertThat((Map<?, ?>) controller.voices(me).get("voices")).hasSize(6);
    }

    @ParameterizedTest
    @ValueSource(strings = {"catchball", "parade", "claw", "locks", "garden", "chicken", "fish", "fruit", "gunner", "actor"})
    void unsupportedDesignLeavesLegacyVoiceAvailable(String code) throws Exception {
        var jdbc = mock(JdbcTemplate.class);
        var settings = new NpcVoiceSettings(jdbc);
        assertThat(settings.customized(code)).isNull();
        assertThatThrownBy(() -> settings.get(code)).isInstanceOfSatisfying(ApiProblem.class,
            e -> assertThat(e.code()).isEqualTo("NPC_NOT_FOUND"));
        assertThatThrownBy(() -> settings.save(code, DESIGN, 0L)).isInstanceOf(ApiProblem.class);
        verifyNoInteractions(jdbc);
        var relay = NpcRelayTest.relay(WAIT);
        relay.claim("legacy", List.of("tts"), Duration.ZERO, Duration.ZERO);
        relay.claim("omni", OMNI, Duration.ZERO, Duration.ZERO);
        var voice = voice(relay);
        var spoken = NpcRelayTest.async(() -> voice.speak(code, "hello", 1.0, 1.0, null));
        awaitPending(relay);
        assertThat(relay.claim("omni", OMNI, Duration.ZERO, Duration.ZERO)).isEmpty();
        var job = relay.claim("legacy", List.of("tts"), Duration.ZERO, WAIT).orElseThrow();
        assertThat(job.kind()).isEqualTo("tts");
        relay.finish(job.id(), Map.of("audio", "Bw=="));
        assertThat(spoken.get(5, TimeUnit.SECONDS)).containsExactly((byte) 7);
    }

    @ParameterizedTest
    @ValueSource(strings = {"seohyun", "yujin", "dohyun", "woojoo", "seoa", "jinuk"})
    void defaultAndCustomizedSupportedVoicesRequireOmniCapability(String code) throws Exception {
        for (boolean customized : List.of(false, true)) {
            var relay = NpcRelayTest.relay(WAIT);
            relay.claim("legacy", List.of("tts"), Duration.ZERO, Duration.ZERO);
            relay.claim("omni", OMNI, Duration.ZERO, Duration.ZERO);
            var voice = voice(relay);
            var spoken = NpcRelayTest.async(() -> voice.speak(code, "hello", 1.0, 1.0, customized ? DESIGN : null));
            awaitPending(relay);
            assertThat(relay.claim("legacy", List.of("tts"), Duration.ZERO, Duration.ZERO)).isEmpty();
            assertThat(relay.claim(Duration.ZERO)).isEmpty();
            assertThat(relay.claim("implicit", null, Duration.ZERO, Duration.ZERO)).isEmpty();
            assertThat(relay.claim("empty", List.of(), Duration.ZERO, Duration.ZERO)).isEmpty();
            var job = relay.claim("omni", OMNI, Duration.ZERO, WAIT).orElseThrow();
            assertThat(job.kind()).isEqualTo("tts-omnivoice");
            assertThat(job.body()).containsEntry("npcCode", code);
            if (customized) assertThat(job.body()).containsEntry("voiceDesign", DESIGN);
            else assertThat(job.body()).doesNotContainKey("voiceDesign");
            relay.finish(job.id(), Map.of("audio", "Bw==", "voiceDesignApplied", true));
            assertThat(spoken.get(5, TimeUnit.SECONDS)).containsExactly((byte) 7);
        }
    }

    @Test void omniCapacityLatencyAndAdminStatusCountOneWorkerOnce() throws Exception {
        var relay = NpcRelayTest.relay(WAIT);
        assertThat(relay.voiceCapacity()).isZero();
        assertThat(relay.voiceSlow()).isTrue();
        var fast = new NpcRelay.Health(null, null, null, 0, 2, null, 1000, false);
        relay.claim("omni", OMNI, Duration.ZERO, Duration.ZERO, fast);
        assertThat(relay.online()).isTrue();
        assertThat(relay.voiceCapacity()).isEqualTo(2);
        assertThat(relay.voiceSlow()).isFalse();
        assertThat(relay.relayList()).singleElement().satisfies(row -> assertThat(row).containsEntry("voiceSlots", 2));
        relay.claim("omni", List.of("tts"), Duration.ZERO, Duration.ZERO, fast);
        assertThat(relay.voiceCapacity()).isEqualTo(2);
        relay.claim("omni", OMNI, Duration.ZERO, Duration.ZERO, new NpcRelay.Health(null, null, null, 0, 2, null, 5000, false));
        assertThat(relay.voiceSlow()).isTrue();
    }

    private static NpcVoice voice(NpcRelay relay) {
        @SuppressWarnings("unchecked") ObjectProvider<NpcRelay> provider = mock(ObjectProvider.class);
        when(provider.getIfAvailable()).thenReturn(relay);
        return new NpcVoice(new NpcVoiceProperties(null, WAIT, null), JsonMapper.builder().build(), provider);
    }

    private static void awaitPending(NpcRelay relay) throws InterruptedException {
        long until = System.nanoTime() + WAIT.toNanos();
        while (relay.pendingCount() == 0 && System.nanoTime() < until) Thread.sleep(5);
        assertThat(relay.pendingCount()).isEqualTo(1);
    }
}
