package com.ssafy.seoulisland.kart;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.math.BigDecimal;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;

import org.springframework.core.io.ClassPathResource;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 카트 트랙 규칙 (shared/kart-tracks.json — 프런트 kartTracks.js 와 같은 파일).
 *
 * <p>서버는 중심선 기하는 쓰지 않고 기록 검증에 필요한 값만 읽는다: 바퀴 수 · 바퀴당 체크포인트 수 ·
 * 제한 시간 · 최소 랩 시간(트랙 길이 / 최고 속도보다 짧은 랩은 물리적으로 불가능 → 거절).
 */
public final class KartTracks {

    /** 예전 요청(trackId 없음)은 이 트랙 기록이다. */
    public static final String DEFAULT_TRACK = "rookie";

    public record Track(String id, String name, String tier, int laps, int checkpoints, int duration,
            BigDecimal minLapSeconds) {
        public int totalCheckpoints() {
            return laps * checkpoints;
        }
    }

    private static final Map<String, Track> TRACKS = load();

    private KartTracks() {
    }

    private static Map<String, Track> load() {
        try (InputStream in = new ClassPathResource("kart-tracks.json").getInputStream()) {
            JsonNode root = JsonMapper.builder().build().readTree(in);
            Map<String, Track> out = new LinkedHashMap<>();
            for (JsonNode t : root.path("tracks")) {
                Track track = new Track(t.path("id").asString(), t.path("name").asString(), t.path("tier").asString(),
                        t.path("laps").asInt(), t.path("checkpoints").asInt(), t.path("duration").asInt(),
                        t.path("minLapSeconds").decimalValue());
                if (track.laps() < 1 || track.checkpoints() < 1 || track.minLapSeconds().signum() <= 0)
                    throw new IllegalStateException("kart-tracks.json: invalid track " + track.id());
                out.put(track.id(), track);
            }
            if (!out.containsKey(DEFAULT_TRACK)) throw new IllegalStateException("kart-tracks.json: no " + DEFAULT_TRACK);
            return Collections.unmodifiableMap(out);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    /** 없는 트랙이면 null. */
    public static Track get(String id) {
        return id == null ? null : TRACKS.get(id);
    }

    public static Map<String, Track> all() {
        return TRACKS;
    }
}
