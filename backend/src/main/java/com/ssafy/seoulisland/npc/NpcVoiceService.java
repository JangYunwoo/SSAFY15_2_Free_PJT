package com.ssafy.seoulisland.npc;

import java.util.ArrayList;
import java.util.List;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.npc.NpcVoice.NpcVoiceException;

/**
 * NPC 와 말로 대화하기 (5단계). 듣기는 녹음 → 글만 돌려주고, 대답은 기존 대화 API 가 만든다.
 * 말하기는 그 회원이 방금 받은 대사(id)만 목소리로 만든다.
 */
@Service
public class NpcVoiceService {

    private static final Logger log = LoggerFactory.getLogger(NpcVoiceService.class);

    /** 10초 남짓 opus 녹음은 100KB 안팎 */
    static final int MAX_AUDIO_BYTES = 1024 * 1024;
    /** 이보다 짧은 문장 조각은 다음 문장과 합친다 */
    static final int MIN_SENTENCE = 8;

    private final NpcChatService chat;
    private final NpcVoice voice;
    private final NpcSpeeches speeches;
    private final NpcVoiceSettings settings;

    public NpcVoiceService(NpcChatService chat, NpcVoice voice, NpcSpeeches speeches, NpcVoiceSettings settings) {
        this.chat = chat;
        this.voice = voice;
        this.speeches = speeches;
        this.settings = settings;
    }

    public record Heard(String text) {
    }

    /** 녹음 → 글. 말 수 제한은 글 대화와 같이 센다 */
    public Heard listen(PlayerPrincipal me, String npcCode, byte[] audio, String contentType) {
        if (NpcPersonas.find(npcCode).isEmpty()) {
            throw new ApiProblem(404, "NPC_NOT_FOUND", "그런 NPC 는 없어요.");
        }
        if (audio == null || audio.length == 0 || audio.length > MAX_AUDIO_BYTES) {
            throw new ApiProblem(400, "INVALID_AUDIO", "녹음이 비었거나 너무 길어요. 10초 안으로 말해 주세요.");
        }
        long retryAfter = chat.acquire(me.playerId());
        if (retryAfter > 0) {
            throw new ApiProblem(429, "RATE_LIMITED", "말을 너무 빨리 걸고 있어요. 잠시 뒤에 다시 해 주세요.");
        }
        try {
            String text = voice.transcribe(audio, contentType).strip();
            return new Heard(text.length() > NpcChatService.MAX_MESSAGE ? text.substring(0, NpcChatService.MAX_MESSAGE) : text);
        } catch (NpcVoiceException e) {
            log.warn("NPC 듣기 실패 npc={}: {}", npcCode, e.getMessage());
            throw unavailable();
        }
    }

    /**
     * 대사 id → wav. part 를 주면 그 문장만 (0 부터, 첫 문장을 먼저 틀고 그동안 다음 문장을 만들게). 없으면 대사 전체.
     * 모르는 id · 없는 문장은 404 (브라우저는 404 가 나오면 다 읽은 것으로 안다), TTS 가 없으면 503 (브라우저 목소리로 대신)
     */
    public byte[] speak(PlayerPrincipal me, String speechId, Integer part) {
        NpcSpeeches.Speech speech = speeches.get(me.playerId(), speechId);
        if (speech == null) {
            throw new ApiProblem(404, "SPEECH_NOT_FOUND", "그 대사는 없거나 오래됐어요.");
        }
        String text = speech.text();
        if (part != null) {
            List<String> parts = sentences(text);
            if (part < 0 || part >= parts.size()) {
                throw new ApiProblem(404, "SPEECH_PART_NOT_FOUND", "그 문장은 없어요.");
            }
            text = parts.get(part);
        }
        NpcPersonas.Voice v = NpcPersonas.find(speech.npcCode()).map(NpcPersonas.Persona::voice).orElse(new NpcPersonas.Voice(1.2, 1.0));
        try {
            long started = System.nanoTime();
            var selected = speech.voice();
            byte[] wav = selected != null && selected.reference() != null
                    ? voice.speakReference(speech.npcCode(), text, selected.settings().speed(), v.pitch(), selected.reference())
                    : voice.speak(speech.npcCode(), text, selected == null ? v.speed() : selected.settings().speed(),
                            v.pitch(), selected == null ? null : selected.settings());
            if (wav == null) {
                throw unavailable();
            }
            // 목소리 기다림 (첫 문장이 나올 때까지의 대기 = part 0). 운영 기록 npc.turn 과 같이 본다
            log.info("npc.voice npc={} part={} chars={} ms={}", speech.npcCode(), part == null ? "all" : part, text.length(),
                    (System.nanoTime() - started) / 1_000_000);
            return wav;
        } catch (NpcVoiceException e) {
            log.warn("NPC 말하기 실패: {}", e.getMessage());
            throw unavailable();
        }
    }

    boolean customized(String npcCode) { return settings.customized(npcCode) != null; }

    /** 대답에 목소리 id 를 붙인다 */
    public String remember(PlayerPrincipal me, String npcCode, String speech) {
        return speeches.put(me.playerId(), npcCode, speech, settings.customized(npcCode));
    }

    /** 대사를 문장으로 나눈다. 너무 짧은 조각(감탄사 등)은 다음 문장에 붙여 목소리 만들기 횟수를 줄인다 (MeloTTS 는 부를 때마다 고정 비용이 큼) */
    static List<String> sentences(String text) {
        List<String> out = new ArrayList<>();
        StringBuilder cur = new StringBuilder();
        for (String piece : text.strip().split("(?<=[.?!…~])\\s+")) {
            if (piece.isBlank()) {
                continue;
            }
            cur.append(cur.isEmpty() ? "" : " ").append(piece.strip());
            if (cur.length() >= MIN_SENTENCE) {
                out.add(cur.toString());
                cur.setLength(0);
            }
        }
        if (!cur.isEmpty()) {
            if (out.isEmpty()) {
                out.add(cur.toString());
            } else {
                out.set(out.size() - 1, out.getLast() + " " + cur);
            }
        }
        return out;
    }

    private static ApiProblem unavailable() {
        return new ApiProblem(503, "NPC_VOICE_UNAVAILABLE", "목소리 서비스가 꺼져 있어요.");
    }
}
