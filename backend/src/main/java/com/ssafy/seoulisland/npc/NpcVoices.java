package com.ssafy.seoulisland.npc;

import java.io.IOException;
import java.io.InputStream;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.json.JsonMapper;

/**
 * 6인방 목소리 프로필 (4번 작업 2단계, {@code resources/npc/voices.json}). 서버 MeloTTS 값(speed · pitch)과
 * 브라우저 speechSynthesis 값(이름으로 고르기 · pitch · rate · 섬 시각별 변화)을 한 곳에 둔다.
 * 값은 첫 값이라 사용자가 듣고 이 파일만 고친다. 화면은 {@code GET /api/v1/npcs/voices} 로 그대로 받는다.
 */
final class NpcVoices {

    /** 브라우저 목소리: prefer 이름 일부 (앞에서부터) · 못 찾으면 첫 한국어 목소리를 pitchIfNoMatch 로 */
    record Browser(List<String> prefer, double pitch, double rate, double pitchIfNoMatch) {
    }

    /** 섬 시각 구간 (HH:mm, from 이 to 보다 늦으면 자정을 넘음) 동안 브라우저 rate · pitch 덮어쓰기 */
    record Mood(String from, String to, double rate, double pitch) {
    }

    record Profile(String sample, NpcPersonas.Voice server, Browser browser, List<Mood> moods) {
    }

    record File(Map<String, Profile> voices) {
    }

    private static final JsonMapper JSON = JsonMapper.builder().enable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES).build();
    /** voices.json 그대로 (화면에 보냄) */
    static final Map<String, Object> RAW = read();
    static final Map<String, Profile> ALL = Map.copyOf(JSON.convertValue(RAW, File.class).voices());

    private NpcVoices() {
    }

    private static Map<String, Object> read() {
        try (InputStream in = NpcVoices.class.getResourceAsStream("/npc/voices.json")) {
            if (in == null) {
                throw new IllegalStateException("npc/voices.json 이 없음");
            }
            Map<String, Object> raw = JSON.readValue(in, new TypeReference<Map<String, Object>>() { });
            raw.remove("_about");
            return java.util.Collections.unmodifiableMap(raw);
        } catch (IOException e) {
            throw new IllegalStateException("npc/voices.json 을 읽지 못함", e);
        }
    }

    static Optional<Profile> find(String code) {
        return Optional.ofNullable(code == null ? null : ALL.get(code));
    }

    /** 서버 목소리 (MeloTTS speed · pitch). 프로필이 없으면 empty */
    static Optional<NpcPersonas.Voice> server(String code) {
        return find(code).map(Profile::server);
    }
}
