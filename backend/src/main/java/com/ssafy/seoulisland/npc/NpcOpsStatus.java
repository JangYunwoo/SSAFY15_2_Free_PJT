package com.ssafy.seoulisland.npc;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Component;

/**
 * NPC 대화 지금 상태: 운영 모드 · 차단기 · 자리 · 릴레이 · 줄 · 모델. {@code GET /admin/npc/ops} 의 {@code status} 와
 * 운영 개요(9번 2-e) 가 같이 쓴다. 서버 메모리 값만 읽는다.
 */
@Component
public class NpcOpsStatus {

    private final NpcChatService chat;
    private final ObjectProvider<NpcRelay> relay;
    private String mode = "relay";

    @org.springframework.beans.factory.annotation.Value("${app.npc.mode:direct}")
    void mode(String value) { mode = value; }

    public NpcOpsStatus(NpcChatService chat, ObjectProvider<NpcRelay> relay) {
        this.chat = chat;
        this.relay = relay;
    }

    public Map<String, Object> status() {
        Map<String, Object> s = new LinkedHashMap<>(chat.seatStatus());
        s.put("breakerDetail", chat.breakerStatus());
        s.put("model", chat.model());
        NpcRelay r = relay.getIfAvailable();
        s.put("relayMode", r != null && "relay".equals(mode));
        if (r != null && "relay".equals(mode)) {
            List<Map<String, Object>> list = r.relayList();
            s.put("relayCount", list.size());
            s.put("queue", r.pendingCount());
            s.put("queueMax", NpcRelay.QUEUE_MAX);
        }
        return s;
    }
}
