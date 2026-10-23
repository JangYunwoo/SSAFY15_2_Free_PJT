package com.ssafy.seoulisland.npc;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/**
 * 관리자: NPC 를 대답해 주는 GPU PC 들과 대화 자리.
 *
 * <pre>
 * GET /api/v1/admin/npc/relays → { capacity, used, waiting, relays: [{ name, kinds, gpu, vramUsedMb, vramTotalMb, slots, chatMs, voiceMs, healthy }] }
 * </pre>
 * capacity 가 null 이면 제한 없음 (이 서버가 로컬 Ollama 를 직접 부름).
 */
@RestController
public class NpcAdminController {

    private final AdminGuard admins;
    private final NpcChatService chat;
    private final ObjectProvider<NpcRelay> relay;

    public NpcAdminController(AdminGuard admins, NpcChatService chat, ObjectProvider<NpcRelay> relay) {
        this.admins = admins;
        this.chat = chat;
        this.relay = relay;
    }

    @GetMapping("/api/v1/admin/npc/relays")
    public Map<String, Object> relays(@CurrentPlayer PlayerPrincipal me) {
        admins.require(me.accountId());
        Map<String, Object> m = new LinkedHashMap<>(chat.seatStatus());
        NpcRelay r = relay.getIfAvailable();
        m.put("relays", r == null ? List.of() : r.relayList());
        return m;
    }
}
