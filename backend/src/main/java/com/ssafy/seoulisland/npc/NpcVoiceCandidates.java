package com.ssafy.seoulisland.npc;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;

import com.ssafy.seoulisland.mvp.ApiProblem;

final class NpcVoiceCandidates {
    static final String TEXT = "안녕, 오늘은 날씨가 참 좋네. 시간 괜찮으면 나랑 섬을 한 바퀴 걸을래?";
    static final int MAX_WAV = 480044;
    static final Duration TTL = Duration.ofMinutes(15);
    private static final int CAPACITY = 32;
    private static final List<String> TONES = List.of("very_low", "low", "moderate", "high", "very_high");

    record Candidate(UUID account, String code, NpcVoiceSettings.Settings settings,
            NpcVoiceSettings.Reference reference, Instant expiresAt) { }

    private final LinkedHashMap<UUID, Candidate> candidates = new LinkedHashMap<>();
    private final Clock clock;

    NpcVoiceCandidates(Clock clock) {
        this.clock = clock;
    }

    static NpcVoiceSettings.Settings design(String code, int variant) {
        if (variant < 0 || variant > 2) throw new ApiProblem(400, "INVALID_VOICE_CANDIDATE", "목소리 후보 번호가 올바르지 않아요.");
        var base = NpcVoiceSettings.defaults(code, 1);
        int start = Math.clamp(TONES.indexOf(base.tone()) - 1, 0, TONES.size() - 3);
        return new NpcVoiceSettings.Settings(base.gender(), base.age(), TONES.get(start + variant), "normal",
                base.speed(), ThreadLocalRandom.current().nextLong(0, 2147483648L));
    }

    synchronized UUID put(UUID account, String code, NpcVoiceSettings.Settings settings, byte[] wav) {
        if (!validWav(wav)) throw new ApiProblem(503, "NPC_VOICE_UNAVAILABLE", "기준 음성으로 저장할 수 있는 WAV를 받지 못했어요.");
        Instant now = clock.instant();
        candidates.values().removeIf(candidate -> !candidate.expiresAt().isAfter(now));
        if (candidates.size() >= CAPACITY) candidates.pollFirstEntry();
        UUID id = UUID.randomUUID();
        candidates.put(id, new Candidate(account, code, settings, new NpcVoiceSettings.Reference(wav, TEXT), now.plus(TTL)));
        return id;
    }

    synchronized Candidate get(UUID account, String code, UUID id) {
        var candidate = candidates.get(id);
        if (candidate == null || !candidate.expiresAt().isAfter(clock.instant())
                || !candidate.account().equals(account) || !candidate.code().equals(code)) {
            throw new ApiProblem(410, "VOICE_CANDIDATE_EXPIRED", "이 목소리 후보를 저장할 수 없어요. 후보를 다시 만들어 주세요.");
        }
        return candidate;
    }

    private static boolean validWav(byte[] wav) {
        if (wav == null || wav.length < 46 || wav.length > MAX_WAV || wav.length % 2 != 0) return false;
        var header = ByteBuffer.wrap(wav).order(ByteOrder.LITTLE_ENDIAN);
        return header.getInt() == 0x46464952 && header.getInt() == wav.length - 8
                && header.getInt() == 0x45564157 && header.getInt() == 0x20746d66 && header.getInt() == 16
                && header.getShort() == 1 && header.getShort() == 1
                && header.getInt() == 24000 && header.getInt() == 48000
                && header.getShort() == 2 && header.getShort() == 16
                && header.getInt() == 0x61746164 && header.getInt() == wav.length - 44;
    }
}
