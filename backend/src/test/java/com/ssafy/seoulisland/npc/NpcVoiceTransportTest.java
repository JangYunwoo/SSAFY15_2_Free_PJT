package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;

import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import tools.jackson.databind.json.JsonMapper;

class NpcVoiceTransportTest {
    private final JsonMapper json = JsonMapper.builder().build();

    @Test
    void directSendsNpcCodeAndHandlesUnavailable() throws Exception {
        AtomicReference<String> body = new AtomicReference<>();
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/tts", exchange -> {
            body.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            exchange.sendResponseHeaders(503, -1);
            exchange.close();
        });
        server.start();
        try {
            @SuppressWarnings("unchecked") ObjectProvider<NpcRelay> provider = mock(ObjectProvider.class);
            NpcVoice voice = new NpcVoice(new NpcVoiceProperties("http://127.0.0.1:" + server.getAddress().getPort(), null, null), json, provider);
            assertThat(voice.speak("catchball", "hello", 1.2, 1.0, null)).isNull();
            assertThat(json.readTree(body.get()).path("npcCode").asString()).isEqualTo("catchball");
        } finally {
            server.stop(0);
        }
    }

    @Test
    void relaySendsNpcCodeAndHandlesUnavailable() {
        @SuppressWarnings("unchecked") ObjectProvider<NpcRelay> provider = mock(ObjectProvider.class);
        NpcRelay relay = mock(NpcRelay.class);
        when(provider.getIfAvailable()).thenReturn(relay);
        Map<String, Object> payload = Map.of("npcCode", "catchball", "text", "hello", "speed", 1.2, "pitch", 1.0);
        when(relay.voice("tts-omnivoice", payload, Duration.ofSeconds(20))).thenReturn(Map.of("unavailable", true));
        NpcVoice voice = new NpcVoice(new NpcVoiceProperties(null, null, null), json, provider);
        assertThat(voice.speak("catchball", "hello", 1.2, 1.0, null)).isNull();
        verify(relay).voice("tts-omnivoice", payload, Duration.ofSeconds(20));
    }
    @Test
    void customizedDirectRequiresAcknowledgement() throws Exception {
        var acknowledged = new java.util.concurrent.atomic.AtomicBoolean(false);
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/tts", exchange -> {
            if (acknowledged.get()) exchange.getResponseHeaders().add("X-NPC-Voice-Design-Applied", "true");
            exchange.sendResponseHeaders(200, 1);
            exchange.getResponseBody().write(7);
            exchange.close();
        });
        server.start();
        try {
            @SuppressWarnings("unchecked") ObjectProvider<NpcRelay> provider = mock(ObjectProvider.class);
            var voice = new NpcVoice(new NpcVoiceProperties("http://127.0.0.1:" + server.getAddress().getPort(), null, null), json, provider);
            var design = new NpcVoiceSettings.Settings("female", "young_adult", "high", "normal", 1.0, 101L);
            assertThat(voice.speak("seohyun", "hello", 1.0, 1.0, design)).isNull();
            acknowledged.set(true);
            assertThat(voice.speak("seohyun", "hello", 1.0, 1.0, design)).containsExactly((byte) 7);
        } finally { server.stop(0); }
    }
    @Test
    void customizedRelayRequiresAcknowledgement() {
        @SuppressWarnings("unchecked") ObjectProvider<NpcRelay> provider = mock(ObjectProvider.class);
        var relay = mock(NpcRelay.class);
        when(provider.getIfAvailable()).thenReturn(relay);
        when(relay.voice(eq("tts-omnivoice"), anyMap(), any())).thenReturn(Map.of("audio", "Bw=="), Map.of("audio", "Bw==", "voiceDesignApplied", true));
        var voice = new NpcVoice(new NpcVoiceProperties(null, null, null), json, provider);
        var design = new NpcVoiceSettings.Settings("female", "young_adult", "high", "normal", 1.0, 101L);
        assertThat(voice.speak("seohyun", "hello", 1.0, 1.0, design)).isNull();
        assertThat(voice.speak("seohyun", "hello", 1.0, 1.0, design)).containsExactly((byte) 7);
    }

    @Test
    void selectedReferenceRequiresItsOwnAcknowledgement() {
        @SuppressWarnings("unchecked") ObjectProvider<NpcRelay> provider = mock(ObjectProvider.class);
        var relay = mock(NpcRelay.class);
        when(provider.getIfAvailable()).thenReturn(relay);
        var wav = NpcVoiceCandidatesTest.wav();
        var reference = new NpcVoiceSettings.Reference(wav, NpcVoiceCandidates.TEXT);
        var payload = Map.<String, Object>of("npcCode", "actor", "text", "새 대사", "speed", 1.0, "pitch", 1.0,
                "voiceReference", Map.of("audio", java.util.Base64.getEncoder().encodeToString(wav), "text", reference.text()));
        when(relay.voice("tts-omnivoice", payload, Duration.ofSeconds(20))).thenReturn(
                Map.of("audio", "Bw==", "voiceDesignApplied", true),
                Map.of("audio", "Bw==", "voiceReferenceApplied", true));
        var voice = new NpcVoice(new NpcVoiceProperties(null, null, null), json, provider);
        assertThat(voice.speakReference("actor", "새 대사", 1.0, 1.0, reference)).isNull();
        assertThat(voice.speakReference("actor", "새 대사", 1.0, 1.0, reference)).containsExactly((byte) 7);
        verify(relay, times(2)).voice("tts-omnivoice", payload, Duration.ofSeconds(20));
    }
}
