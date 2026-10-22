package com.ssafy.seoulisland.npc;

import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.npc.NpcChatService.ChatReply;
import com.ssafy.seoulisland.npc.NpcChatService.ChatRequest;

/**
 * LLM NPC 대화. {@code POST /api/v1/npcs/{code}/chat { message, history[] }} → {@code 200 { npcCode, speech, emotion }}
 *
 * <p>로그인 필요 ({@code /api/v1/**}). Ollama 가 꺼져 있으면 {@code 503 NPC_UNAVAILABLE}, 프런트는 고정 대사를 보여 준다.
 */
@RestController
@RequestMapping("/api/v1/npcs")
public class NpcController {

    private final NpcChatService chat;

    public NpcController(NpcChatService chat) {
        this.chat = chat;
    }

    @PostMapping("/{code}/chat")
    public ResponseEntity<ChatReply> chat(@CurrentPlayer PlayerPrincipal me, @PathVariable String code,
            @RequestBody ChatRequest req) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(chat.chat(me, code, req));
    }
}
