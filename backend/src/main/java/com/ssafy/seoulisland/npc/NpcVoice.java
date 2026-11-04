package com.ssafy.seoulisland.npc;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Base64;
import java.util.Map;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.stereotype.Component;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 음성 서버 호출: 녹음 → 글 (faster-whisper), AI 주민 대사 → wav (OmniVoice). 녹음과 글은 로그에 남기지 않는다.
 * relay 모드(EC2)면 직접 부르지 않고 GPU PC 의 릴레이에게 맡긴다 ({@link NpcRelay}).
 */
@Component
@EnableConfigurationProperties(NpcVoiceProperties.class)
class NpcVoice {

    static final class NpcVoiceException extends RuntimeException {
        NpcVoiceException(String message, Throwable cause) {
            super(message, cause);
        }
    }

    private final NpcVoiceProperties props;
    private final JsonMapper json;
    private final ObjectProvider<NpcRelay> relay;
    // HTTP/1.1 고정: 기본값(HTTP/2 업그레이드 시도)을 uvicorn 이 본문 있는 요청에서 400 으로 거절한다
    private final HttpClient http = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).connectTimeout(Duration.ofSeconds(2)).build();

    NpcVoice(NpcVoiceProperties props, JsonMapper json, ObjectProvider<NpcRelay> relay) {
        this.props = props;
        this.json = json;
        this.relay = relay;
    }

    /** relay 모드면 릴레이에게 맡긴다. 릴레이가 없거나 실패하면 NpcVoiceException */
    private Map<String, Object> viaRelay(NpcRelay r, String kind, Map<String, Object> body) {
        try {
            return r.voice(kind, body, props.timeout());
        } catch (NpcLlm.NpcLlmException e) {
            throw new NpcVoiceException(e.getMessage(), e);
        }
    }

    /** 녹음 파일 그대로 → 알아들은 글 (못 알아들으면 빈 문자열) */
    String transcribe(byte[] audio, String contentType) {
        NpcRelay r = relay.getIfAvailable();
        if (r != null) {
            Object text = viaRelay(r, "stt", Map.of("audio", Base64.getEncoder().encodeToString(audio),
                    "contentType", contentType == null ? "application/octet-stream" : contentType)).get("text");
            return text instanceof String s ? s : "";
        }
        HttpResponse<String> res = send(HttpRequest.newBuilder(URI.create(props.url() + "/stt"))
                .header("Content-Type", contentType == null ? "application/octet-stream" : contentType)
                .POST(HttpRequest.BodyPublishers.ofByteArray(audio)), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        if (res.statusCode() != 200) {
            throw new NpcVoiceException("목소리 서비스가 아직 듣기 준비 중", null);
        }
        JsonNode text = json.readTree(res.body()).path("text");
        return text.isString() ? text.asString() : "";
    }

    /** 대사 → wav (speed 빠르기 · pitch 높이). 목소리 서비스에 TTS 가 없으면(503) null → 브라우저 목소리로 대신 */
    byte[] speak(String npcCode, String text, double speed, double pitch, NpcVoiceSettings.Settings voiceDesign) {
        return synthesize(npcCode, text, speed, pitch, voiceDesign, null);
    }

    byte[] speakReference(String npcCode, String text, double speed, double pitch, NpcVoiceSettings.Reference reference) {
        return synthesize(npcCode, text, speed, pitch, null, reference);
    }

    private byte[] synthesize(String npcCode, String text, double speed, double pitch,
            NpcVoiceSettings.Settings voiceDesign, NpcVoiceSettings.Reference reference) {
        if (!NpcVoiceSettings.routesToOmniVoice(npcCode)) return null;
        Map<String, Object> body = new java.util.LinkedHashMap<>(Map.of("npcCode", npcCode, "text", text, "speed", speed, "pitch", pitch));
        if (voiceDesign != null) body.put("voiceDesign", voiceDesign);
        if (reference != null) body.put("voiceReference", Map.of(
                "audio", Base64.getEncoder().encodeToString(reference.wav()), "text", reference.text()));
        NpcRelay r = relay.getIfAvailable();
        if (r != null) {
            Map<String, Object> res = viaRelay(r, NpcRelay.OMNIVOICE_KIND, body);
            if (voiceDesign != null && !Boolean.TRUE.equals(res.get("voiceDesignApplied"))) return null;
            if (reference != null && !Boolean.TRUE.equals(res.get("voiceReferenceApplied"))) return null;
            return res.get("audio") instanceof String b64 ? Base64.getDecoder().decode(b64) : null;
        }
        HttpResponse<byte[]> res = send(HttpRequest.newBuilder(URI.create(props.url() + "/tts"))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body),
                        StandardCharsets.UTF_8)),
                HttpResponse.BodyHandlers.ofByteArray());
        if (res.statusCode() == 503) return null;
        if (voiceDesign != null && !applied(res, "X-NPC-Voice-Design-Applied")) return null;
        if (reference != null && !applied(res, "X-NPC-Voice-Reference-Applied")) return null;
        return res.body();
    }

    private static boolean applied(HttpResponse<?> response, String header) {
        return "true".equalsIgnoreCase(response.headers().firstValue(header).orElse(""));
    }

    /** 200 · 503(준비 안 됨) 은 돌려주고, 나머지 · 연결 실패는 NpcVoiceException */
    private <T> HttpResponse<T> send(HttpRequest.Builder req, HttpResponse.BodyHandler<T> handler) {
        try {
            HttpResponse<T> res = http.send(req.timeout(props.timeout()).build(), handler);
            if (res.statusCode() != 200 && res.statusCode() != 503) {
                throw new NpcVoiceException("목소리 서비스 응답 코드 " + res.statusCode(), null);
            }
            return res;
        } catch (IOException e) {
            throw new NpcVoiceException("목소리 서비스 연결 실패: " + e.getClass().getSimpleName(), e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new NpcVoiceException("목소리 요청이 중단됨", e);
        }
    }
}
