package com.ssafy.seoulisland.admin.battle;

import com.ssafy.seoulisland.admin.AdminAuditLog;
import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.admin.AdminWrite;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.survival.BattleService;
import java.util.Map;
import java.util.UUID;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;

/**
 * 관리자: 진행 중 배틀 · 상세 · 강제 종료 (5번 추가할 일 1장).
 *
 * <pre>
 * GET  /api/v1/admin/battle/matches            {nodes:[{url, ok, color, battle, error?}], items:[…], tick:{노드: {…}}}
 * GET  /api/v1/admin/battle/matches/{id}       상세 (참가자 포함) · 없으면 404 BATTLE_ROOM_NOT_FOUND
 * POST /api/v1/admin/battle/matches/{id}/end   {reason} → {ended, alreadyEnded, phaseBefore, auditId, auditSaved}
 * GET  /api/v1/admin/battle/durations?days=14  한 판 길이 분포 (2장 B-3, days 1~90 정수 · 아니면 400 INVALID_REQUEST)
 * </pre>
 *
 * <p>body 에서 읽는 값은 {@code reason} 하나. {@code adminPlayerId} · {@code matchId} · {@code phase} 같은 다른 칸은 무시하고,
 * 관리자 id 는 세션({@code me.playerId()}), 방 상태 · 결과 처리는 arena 메모리가 정한다.
 *
 * <p>감사 로그: 강제 종료 행({@code BATTLE_FORCE_END})은 arena 의 저장 스레드가 판 정리와 같은 트랜잭션에서 이 요청의 요청 id · IP 로 쓴다
 * (main 이 따로 쓰면 판 정리와 기록이 갈라진다). 그래서 이 핸들러는 저장 확인(auditSaved)이면 {@link AdminAuditLog#recordedElsewhere()},
 * 이미 끝낸 판 재요청이면 {@link AdminAuditLog#noChange()} 로 누락 검사에 알린다. 3초 안에 저장을 확인하지 못하면 표시하지 않아
 * {@code admin_audit_missing} 경보가 남는다 (arena 는 같은 auditId 로 계속 재시도).
 */
@RestController
public class AdminBattleController {

    private final AdminGuard admins;
    private final AdminBattleService service;
    private final AdminBattleStats stats;

    public AdminBattleController(AdminGuard admins, AdminBattleService service, AdminBattleStats stats) {
        this.admins = admins;
        this.service = service;
        this.stats = stats;
    }

    /** 한 판 길이 분포 (2장 B-3). {@code days} 가 정수가 아니면 바인딩에서 400 INVALID_REQUEST, 1~90 밖이면 {@link AdminBattleStats#requireDays} 가 400 */
    @GetMapping("/api/v1/admin/battle/durations")
    public Map<String, Object> durations(@CurrentPlayer PlayerPrincipal me, @RequestParam(defaultValue = "14") int days) {
        admins.require(me.accountId());
        return stats.durations(days);
    }

    @GetMapping("/api/v1/admin/battle/matches")
    public Map<String, Object> list(@CurrentPlayer PlayerPrincipal me) {
        admins.require(me.accountId());
        return service.list();
    }

    @GetMapping("/api/v1/admin/battle/matches/{id}")
    public Map<String, Object> detail(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id) {
        admins.require(me.accountId());
        return service.detail(id);
    }

    @AdminWrite("BATTLE_FORCE_END")
    @PostMapping("/api/v1/admin/battle/matches/{id}/end")
    public Map<String, Object> end(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
                                   @RequestBody(required = false) JsonNode body) {
        admins.require(me.accountId());
        JsonNode raw = body == null ? null : body.get("reason");
        String reason = BattleService.requireAdminReason(raw != null && raw.isString() ? raw.stringValue() : null);
        Map<String, Object> result = service.end(id, me.playerId(), reason, AdminAuditLog.currentIp(), AdminAuditLog.currentRequestId());
        if (Boolean.TRUE.equals(result.get("alreadyEnded"))) {
            AdminAuditLog.noChange();
        } else if (Boolean.TRUE.equals(result.get("auditSaved"))) {
            AdminAuditLog.recordedElsewhere();
        }
        return result;
    }
}
