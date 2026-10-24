package com.ssafy.seoulisland.npc;

import java.io.IOException;
import java.util.Map;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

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
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.npc.NpcChatService.ChatReply;
import com.ssafy.seoulisland.npc.NpcChatService.ChatRequest;

/**
 * LLM NPC 대화. 로그인 필요 ({@code /api/v1/**}).
 * <ul>
 *   <li>{@code POST /api/v1/npcs/{code}/chat { message, history[], clock }} → {@code 200 { speech, emotion, intent, place, buttons[], end, speechId }}.
 *       말로는 주민이 움직이지 않는다 — 의도에 맞는 제안 버튼만 돌려준다 (D5).
 *       Ollama 가 꺼져 있으면 {@code 503 NPC_UNAVAILABLE}, 프런트는 고정 대사를 보여 준다</li>
 *   <li>{@code POST /api/v1/npcs/{code}/act { action, place?, game?, clock? }} → {@code 200 { ok, action, walk, place, followId, seq, speech, emotion, buttons[], end, speechId }}:
 *       대화창 버튼 행동. 못 하면 ok=false + 주민다운 거절 대사 (GPU 가 꺼져 있으면 같이 하기는 거절, D9). 모르는 행동 {@code 400 INVALID_ACTION}</li>
 *   <li>{@code POST /api/v1/npcs/{code}/listen} (multipart {@code audio}) → {@code 200 { text }}: 말로 걸기</li>
 *   <li>{@code GET /api/v1/npcs/{code}/speech/{speechId}?part=0} → {@code audio/wav}: 방금 받은 대사의 목소리 (part 번째 문장, 없으면 404).
 *       목소리 서비스에 TTS 가 없으면 {@code 503 NPC_VOICE_UNAVAILABLE}, 프런트는 브라우저 목소리로 읽는다</li>
 * </ul>
 */
@RestController
@RequestMapping("/api/v1/npcs")
public class NpcController {

    /**
     * 운영 기록: 말 한 번에 한 줄 (설계 13장 '비용'). 모드 · 지연 · 글 자리 · 목소리 자리를 key=value 로 남겨 grep 으로 센다.
     * <pre>npc.turn npc=rangi mode=llm ms=1830 seat=2/3 wait=0 voice=server voiceSeat=2/2 action=none</pre>
     * mode: llm(대화 모드) · resting(GPU 없음) · busy(줄) · limited(말 수 제한) · error(그 밖 실패) — 2단계에서 notes(쉬는 모드)가 생긴다.
     * 말이면 action 칸은 의도(go_with · bye · chat …), 버튼이면 mode=act(실행) · refused(주민이 거절)와 버튼 행동
     */
    private static final Logger turnLog = LoggerFactory.getLogger("npc.turn");

    private final NpcChatService chat;
    private final NpcVoiceService voice;

    public NpcController(NpcChatService chat, NpcVoiceService voice) {
        this.chat = chat;
        this.voice = voice;
    }

    @PostMapping("/{code}/chat")
    public ResponseEntity<ChatReply> chat(@CurrentPlayer PlayerPrincipal me, @PathVariable String code,
            @RequestBody ChatRequest req) {
        long started = System.nanoTime();
        ChatReply reply;
        try {
            reply = chat.chat(me, code, req);
        } catch (ApiProblem e) {
            logTurn(code, mode(e.code()), started, null, "none");
            throw e;
        } catch (RuntimeException e) {
            logTurn(code, "error", started, null, "none");
            throw e;
        }
        // 붐비거나 목소리가 밀리면 서버 목소리를 안 붙인다 → 화면은 브라우저 목소리로 읽는다
        boolean serverVoice = chat.voiceOk();
        String speechId = serverVoice ? voice.remember(me, code, reply.speech()) : null;
        logTurn(code, "llm", started, serverVoice, reply.intent());
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(reply.withSpeechId(speechId));
    }

    private static String mode(String problem) {
        return switch (problem == null ? "" : problem) {
            case "NPC_RESTING" -> "resting";
            case "NPC_BUSY" -> "busy";
            case "RATE_LIMITED" -> "limited";
            default -> "error";
        };
    }

    /**
     * 버튼 행동. 운영 기록 한 줄: {@code npc.turn npc=rangi mode=act ms=3 ... action=go_walk ok=true}
     * (같이 하기 버튼을 몇 번 눌렀고 GPU 가 꺼져서 몇 번 거절됐는지 센다)
     */
    @PostMapping("/{code}/act")
    public ResponseEntity<NpcChatService.ActReply> act(@CurrentPlayer PlayerPrincipal me, @PathVariable String code,
            @RequestBody NpcChatService.ActRequest req) {
        long started = System.nanoTime();
        NpcChatService.ActReply reply;
        try {
            reply = chat.act(me, code, req);
        } catch (ApiProblem e) {
            logTurn(code, mode(e.code()), started, null, req == null ? "none" : String.valueOf(req.action()));
            throw e;
        }
        boolean serverVoice = chat.voiceOk();
        String speechId = serverVoice ? voice.remember(me, code, reply.speech()) : null;
        logTurn(code, reply.ok() ? "act" : "refused", started, serverVoice, reply.action());
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(reply.withSpeechId(speechId));
    }

    /** serverVoice: 서버 목소리를 붙였나 (null 이면 대답 없음) */
    private void logTurn(String code, String mode, long started, Boolean serverVoice, String action) {
        long ms = (System.nanoTime() - started) / 1_000_000;
        Map<String, Object> seats = chat.seatStatus();
        turnLog.info("npc.turn npc={} mode={} ms={} seat={}/{} wait={} voice={} voiceSeat={}/{} action={}", code, mode, ms,
                seats.get("used"), cap(seats.get("capacity")), seats.get("waiting"),
                serverVoice == null ? "-" : serverVoice ? "server" : "browser", seats.get("used"), cap(seats.get("voiceCapacity")), action);
    }

    private static Object cap(Object capacity) {
        return capacity == null ? "inf" : capacity; // 로컬 Ollama 는 제한 없음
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
