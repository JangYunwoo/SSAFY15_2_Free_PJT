package com.ssafy.seoulisland.admin;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.BusinessOperations.Result;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 관리자 유저 조회 · 코인 조정 · 감사 로그 (ADMIN · ACTIVE 만, 쓰기는 CSRF).
 *
 * <pre>
 * GET  /api/v1/admin/players?q=                     닉네임 일부 · 로그인 id · 플레이어 id 로 찾기
 * GET  /api/v1/admin/players/{id}                   상세 (잔액 · 최근 원장 · 최근 접속, 로그인 id 는 가림)
 * POST /api/v1/admin/players/{id}/identity          가린 로그인 id 보기 (감사 로그에 남음)
 * POST /api/v1/admin/players/{id}/coin-adjustments  코인 지급 · 회수 (Idempotency-Key 필수)
 * GET  /api/v1/admin/audit?targetType&targetId&adminId&limit
 * </pre>
 */
@RestController
public class AdminPlayerController {

    private final AdminGuard admins;
    private final AdminPlayerService players;

    public AdminPlayerController(AdminGuard admins, AdminPlayerService players) {
        this.admins = admins;
        this.players = players;
    }

    @GetMapping("/api/v1/admin/players")
    public Map<String, Object> search(@CurrentPlayer PlayerPrincipal me, @RequestParam(required = false) String q) {
        admins.require(me.accountId());
        return Map.of("players", players.search(q));
    }

    @GetMapping("/api/v1/admin/players/{id}")
    public Map<String, Object> detail(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id) {
        admins.require(me.accountId());
        return players.detail(id);
    }

    public record Reveal(String reason) {}

    @PostMapping("/api/v1/admin/players/{id}/identity")
    public Map<String, Object> identity(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
                                        @RequestBody(required = false) Reveal body, HttpServletRequest request) {
        admins.require(me.accountId());
        return players.revealIdentity(me.playerId(), id, body == null ? null : body.reason(), request.getRemoteAddr());
    }

    @PostMapping("/api/v1/admin/players/{id}/coin-adjustments")
    public ResponseEntity<?> adjust(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
                                    @RequestBody AdminPlayerService.Adjust body,
                                    @RequestHeader(value = "Idempotency-Key", required = false) String key,
                                    HttpServletRequest request) {
        admins.require(me.accountId());
        Result r = players.adjust(me.playerId(), id, body, key, request.getRemoteAddr());
        return ResponseEntity.status(r.status()).body(r.body());
    }

    @GetMapping("/api/v1/admin/audit")
    public Map<String, Object> audit(@CurrentPlayer PlayerPrincipal me,
                                     @RequestParam(required = false) String targetType,
                                     @RequestParam(required = false) String targetId,
                                     @RequestParam(required = false) UUID adminId,
                                     @RequestParam(defaultValue = "50") int limit) {
        admins.require(me.accountId());
        List<Map<String, Object>> rows = players.auditLog(targetType, targetId, adminId, limit);
        return Map.of("actions", rows);
    }
}
