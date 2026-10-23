package com.ssafy.seoulisland.npc;

import java.io.IOException;

import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.npc.NpcChatService.ChatReply;
import com.ssafy.seoulisland.npc.NpcChatService.ChatRequest;

/**
 * LLM NPC 대화. 로그인 필요 ({@code /api/v1/**}).
 * <ul>
 *   <li>{@code POST /api/v1/npcs/{code}/chat { message, history[] }} → {@code 200 { speech, emotion, action, ..., speechId }}.
 *       Ollama 가 꺼져 있으면 {@code 503 NPC_UNAVAILABLE}, 프런트는 고정 대사를 보여 준다</li>
 *   <li>{@code POST /api/v1/npcs/{code}/listen} (multipart {@code audio}) → {@code 200 { text }}: 말로 걸기</li>
 *   <li>{@code GET /api/v1/npcs/{code}/speech/{speechId}?part=0} → {@code audio/wav}: 방금 받은 대사의 목소리 (part 번째 문장, 없으면 404).
 *       목소리 서비스에 TTS 가 없으면 {@code 503 NPC_VOICE_UNAVAILABLE}, 프런트는 브라우저 목소리로 읽는다</li>
 * </ul>
 */
@RestController
@RequestMapping("/api/v1/npcs")
public class NpcController {

    private final NpcChatService chat;
    private final NpcVoiceService voice;

    public NpcController(NpcChatService chat, NpcVoiceService voice) {
        this.chat = chat;
        this.voice = voice;
    }

    @PostMapping("/{code}/chat")
    public ResponseEntity<ChatReply> chat(@CurrentPlayer PlayerPrincipal me, @PathVariable String code,
            @RequestBody ChatRequest req) {
        ChatReply reply = chat.chat(me, code, req);
        // 붐비거나 목소리가 밀리면 서버 목소리를 안 붙인다 → 화면은 브라우저 목소리로 읽는다
        String speechId = chat.voiceOk() ? voice.remember(me, code, reply.speech()) : null;
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(reply.withSpeechId(speechId));
    }

    /** 대화창을 닫음 → 대화 자리를 다음 사람에게 (안 불러도 1분 지나면 비워짐) */
    @org.springframework.web.bind.annotation.DeleteMapping("/{code}/seat")
    public ResponseEntity<Void> leave(@CurrentPlayer PlayerPrincipal me, @PathVariable String code) {
        chat.leave(me);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/{code}/listen")
    public ResponseEntity<NpcVoiceService.Heard> listen(@CurrentPlayer PlayerPrincipal me, @PathVariable String code,
            @RequestPart("audio") MultipartFile audio) throws IOException {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(voice.listen(me, code, audio.getBytes(), audio.getContentType()));
    }

    @GetMapping("/{code}/speech/{speechId}")
    public ResponseEntity<byte[]> speech(@CurrentPlayer PlayerPrincipal me, @PathVariable String code,
            @PathVariable String speechId, @RequestParam(required = false) Integer part) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).contentType(MediaType.parseMediaType("audio/wav"))
                .body(voice.speak(me, speechId, part));
    }
}
