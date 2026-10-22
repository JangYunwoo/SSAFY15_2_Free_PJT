package com.ssafy.seoulisland.npc;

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

    private final NpcChatService chat;
    private final NpcVoice voice;
    private final NpcSpeeches speeches;

    public NpcVoiceService(NpcChatService chat, NpcVoice voice, NpcSpeeches speeches) {
        this.chat = chat;
        this.voice = voice;
        this.speeches = speeches;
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

    /** 대사 id → wav. 모르는 id 는 404, 목소리 서비스에 TTS 가 없으면 503 (브라우저 목소리로 대신) */
    public byte[] speak(PlayerPrincipal me, String speechId) {
        String text = speeches.get(me.playerId(), speechId);
        if (text == null) {
            throw new ApiProblem(404, "SPEECH_NOT_FOUND", "그 대사는 없거나 오래됐어요.");
        }
        try {
            byte[] wav = voice.speak(text);
            if (wav == null) {
                throw unavailable();
            }
            return wav;
        } catch (NpcVoiceException e) {
            log.warn("NPC 말하기 실패: {}", e.getMessage());
            throw unavailable();
        }
    }

    /** 대답에 목소리 id 를 붙인다 */
    public String remember(PlayerPrincipal me, String speech) {
        return speeches.put(me.playerId(), speech);
    }

    private static ApiProblem unavailable() {
        return new ApiProblem(503, "NPC_VOICE_UNAVAILABLE", "목소리 서비스가 꺼져 있어요.");
    }
}
