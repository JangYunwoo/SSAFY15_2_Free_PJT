package com.ssafy.seoulisland.npc;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 관리자: NPC 를 대답해 주는 GPU PC 들과 대화 자리.
 *
 * <pre>
 * GET /api/v1/admin/npc/relays → { capacity, used, waiting, relays: [{ name, kinds, gpu, vramUsedMb, vramTotalMb, slots, chatMs, voiceMs, healthy }] }
 * GET /api/v1/admin/npc/stats  → { since, now, turns, mode: { talk, rest, talkRatio }, fallback: { rest, fallback, ratio },
 *                                  refusals: { presses, refused, rate, byCondition: [{ note, count, rate }] },
 *                                  conversations: { count, avgTurns }, latency: { llm: { count, avgMs } … }, npcs: { code: 말 수 } }
 * GET /api/v1/admin/npc/reports?limit=100 → { reports: [{ id, nickname, npc, mode, noteId, speech, reason, at }] }
 * </pre>
 * capacity 가 null 이면 제한 없음 (이 서버가 로컬 Ollama 를 직접 부름). stats 는 최근 24시간 서버 메모리 집계 ({@code npc.turn} 로그와 같은 값,
 * 다시 켜면 0 부터, 설계 14-2 11단계) · reports 는 주민 대사 신고 ({@code npc_reports}).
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

    /**
     * 관리자 확인. 이 패키지의 오류는 {@code MvpExceptionHandler} 가 받아서 {@code AdminGuard.require} 의 ApiV1Exception 이 500 이 됐다 →
     * 같은 403 NOT_OWNER 를 ApiProblem 으로 낸다
     */
    private void requireAdmin(PlayerPrincipal me) {
        if (me == null || !admins.isActiveAdmin(me.accountId())) {
            throw new ApiProblem(403, "NOT_OWNER", "관리자 권한이 필요합니다.");
        }
    }

    @GetMapping("/api/v1/admin/npc/relays")
    public Map<String, Object> relays(@CurrentPlayer PlayerPrincipal me) {
        requireAdmin(me);
        Map<String, Object> m = new LinkedHashMap<>(chat.seatStatus());
        NpcRelay r = relay.getIfAvailable();
        m.put("relays", r == null ? List.of() : r.relayList());
        return m;
    }

    @GetMapping("/api/v1/admin/npc/stats")
    public Map<String, Object> stats(@CurrentPlayer PlayerPrincipal me) {
        requireAdmin(me);
        return chat.stats().snapshot();
    }

    @GetMapping("/api/v1/admin/npc/reports")
    public Map<String, Object> reports(@CurrentPlayer PlayerPrincipal me, @RequestParam(defaultValue = "100") int limit) {
        requireAdmin(me);
        List<Map<String, Object>> out = new ArrayList<>();
        for (NpcReportStore.Report r : chat.reports().recent(Math.max(1, Math.min(500, limit)))) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", r.id());
            m.put("nickname", r.nickname());
            m.put("npc", r.npc());
            m.put("name", NpcPeople.find(r.npc()).map(NpcPeople.Person::name).orElse(r.npc()));
            m.put("mode", r.mode());
            m.put("noteId", r.noteId());
            m.put("speech", r.speech());
            m.put("reason", r.reason());
            m.put("at", r.at().toString());
            out.add(m);
        }
        return Map.of("reports", out);
    }
}
