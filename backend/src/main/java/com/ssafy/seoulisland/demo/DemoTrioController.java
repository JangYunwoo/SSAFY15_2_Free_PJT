package com.ssafy.seoulisland.demo;

import java.util.Map;
import org.springframework.web.bind.annotation.*;
import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.agent.ScriptedCompanionPolicy;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;

/** 시연 NPC 종빈 · 현민 더블클릭 (따라오기 ↔ 보내기). 시연 진행자(시연 계정 · 관리자)만. */
@RestController
@RequestMapping("/api/v1/demo-trio")
public class DemoTrioController {
    private final DemoTrio trio;
    private final AdminGuard admins;
    public DemoTrioController(DemoTrio trio, AdminGuard admins) { this.trio = trio; this.admins = admins; }

    boolean presenter(PlayerPrincipal me) { return ScriptedCompanionPolicy.isPresenter(me.nickname()) || me.playerId() != null && admins.isActiveAdminPlayer(me.playerId()); }

    @PostMapping("/{code}/toggle")
    public Map<String, Object> toggle(@CurrentPlayer PlayerPrincipal me, @PathVariable String code) {
        boolean presenter = ScriptedCompanionPolicy.isPresenter(me.nickname()) || me.playerId() != null && admins.isActiveAdminPlayer(me.playerId());
        if (!presenter) throw new ApiProblem(403, "SCRIPTED_COMPANION_FORBIDDEN", "이 동행은 시연 계정에서만 시작할 수 있어요.");
        var def = trio.def(code);
        if (def == null) throw new ApiProblem(404, "NPC_NOT_FOUND", "그 주민을 찾지 못했어요.");
        var r = trio.toggle(me.playerId(), def.code(), System.currentTimeMillis());
        return Map.of("code", r.code(), "id", def.id(), "name", r.name(), "following", r.following());
    }

    public record RideAnswer(Boolean ok) {}
    /** 동승 카드 대답 (진행자 화면). 수락이면 진행자 차에 탄다 */
    @PostMapping("/{code}/ride")
    public Map<String, Object> ride(@CurrentPlayer PlayerPrincipal me, @PathVariable String code, @RequestBody(required = false) RideAnswer answer) {
        var def = trio.def(code);
        if (def == null) throw new ApiProblem(404, "NPC_NOT_FOUND", "그 주민을 찾지 못했어요.");
        return Map.of("riding", trio.ride(me.playerId(), def.code(), answer != null && Boolean.TRUE.equals(answer.ok())));
    }
}
