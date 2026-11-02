package com.ssafy.seoulisland.admin.ops;

import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.admin.AdminIdempotency;
import com.ssafy.seoulisland.admin.AdminWrite;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;

/**
 * 기능 스위치 (관리자, 9번 2-d).
 *
 * <pre>
 * GET    /api/v1/admin/feature-switches          전체 목록 (행 없음 = 기본값)
 * PUT    /api/v1/admin/feature-switches/{code}   {enabled, expiresAt?, message?, reason, expectedVersion} (Idempotency-Key 필수)
 *                                                 version 다르면 409 VERSION_CONFLICT · expiresAt 은 미래 7일 이내
 * DELETE /api/v1/admin/feature-switches/{code}   {reason} 기본값으로 되돌리기 (이미 기본값이면 200 changed:false)
 * </pre>
 */
@RestController
public class FeatureSwitchController {

    private final AdminGuard admins;
    private final FeatureSwitchService service;
    private final AdminIdempotency once;

    public FeatureSwitchController(AdminGuard admins, FeatureSwitchService service, AdminIdempotency once) {
        this.admins = admins;
        this.service = service;
        this.once = once;
    }

    @GetMapping("/api/v1/admin/feature-switches")
    public Map<String, Object> list(@CurrentPlayer PlayerPrincipal me) {
        admins.require(me.accountId());
        return Map.of("switches", service.list());
    }

    @AdminWrite("FEATURE_SWITCH_SET")
    @PutMapping("/api/v1/admin/feature-switches/{code}")
    public ResponseEntity<?> set(@CurrentPlayer PlayerPrincipal me, @PathVariable String code,
                                 @RequestBody(required = false) JsonNode body,
                                 @RequestHeader(value = "Idempotency-Key", required = false) String key) {
        admins.require(me.accountId());
        return once.once(me.playerId(), "ADMIN_FEATURE_SWITCH", key, AdminIdempotency.request(code, body), 200,
                () -> service.set(me.playerId(), code, body));
    }

    @AdminWrite("FEATURE_SWITCH_RESET")
    @DeleteMapping("/api/v1/admin/feature-switches/{code}")
    public Map<String, Object> reset(@CurrentPlayer PlayerPrincipal me, @PathVariable String code,
                                     @RequestBody(required = false) NoticeService.Reason body) {
        admins.require(me.accountId());
        return service.reset(me.playerId(), code, body == null ? null : body.reason());
    }
}
