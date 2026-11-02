package com.ssafy.seoulisland.survival;

import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.ops.RealtimeMeters;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import io.micrometer.core.instrument.distribution.ValueAtPercentile;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;

/**
 * 배틀 관리자 내부 API (5번 추가할 일 A-1). arena 노드의 방 메모리를 main 의 관리자 API 가 묻는다.
 * {@code /api/internal/v1/**} 라 {@code WorkerAuthFilter} (X-Worker-Id · X-Worker-Secret) 로만 열린다 — 브라우저는 못 부른다.
 *
 * <pre>
 * GET  /api/internal/v1/battle/matches            {node:{color}, tick:{lagP99Ms, timeP99Ms, errors}, items:[요약…]}
 * GET  /api/internal/v1/battle/matches/{id}       상세 (없으면 404 BATTLE_ROOM_NOT_FOUND)
 * POST /api/internal/v1/battle/matches/{id}/end   {adminPlayerId, reason, requestIp, requestId} → {ended, alreadyEnded, phaseBefore, auditId, auditSaved}
 * </pre>
 * 관리자 id 는 main 이 세션에서 채운 값이다 (main 이 AdminGuard 로 확인한 뒤에만 부른다).
 */
@com.ssafy.seoulisland.ops.role.ConditionalOnAppRole(com.ssafy.seoulisland.ops.role.AppRole.ARENA)
@RestController
@RequestMapping("/api/internal/v1/battle")
public class BattleAdminInternalController {

    private final BattleService service;
    private final ObjectProvider<MeterRegistry> meters;

    public BattleAdminInternalController(BattleService service, ObjectProvider<MeterRegistry> meters) {
        this.service = service;
        this.meters = meters;
    }

    @GetMapping("/matches")
    public Map<String, Object> list() {
        long now = System.currentTimeMillis();
        List<Map<String, Object>> items = service.adminList(now);
        Map<String, Object> node = new LinkedHashMap<>();
        node.put("color", service.adminNode());
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("node", node);
        out.put("tick", tick());
        out.put("items", items);
        return out;
    }

    @GetMapping("/matches/{id}")
    public Map<String, Object> detail(@PathVariable UUID id) {
        return service.adminDetail(id, System.currentTimeMillis());
    }

    @PostMapping("/matches/{id}/end")
    public Map<String, Object> end(@PathVariable UUID id, @RequestBody JsonNode body) {
        UUID admin;
        try {
            admin = UUID.fromString(body.path("adminPlayerId").asText(""));
        } catch (IllegalArgumentException e) {
            throw new ApiProblem(400, "INVALID_REQUEST", "관리자 정보가 없어요");
        }
        String ip = body.path("requestIp").isString() ? body.path("requestIp").stringValue() : null;
        String requestId = body.path("requestId").isString() ? body.path("requestId").stringValue() : null;
        String reason = body.path("reason").isString() ? body.path("reason").stringValue() : null;
        return service.adminEnd(id, admin, reason, ip, requestId, System.currentTimeMillis()).view();
    }

    /** 이 노드 배틀 tick 지표 (Micrometer 창의 p99). 지표가 없으면 null */
    Map<String, Object> tick() {
        Map<String, Object> out = new LinkedHashMap<>();
        MeterRegistry registry = meters.getIfAvailable();
        out.put("lagP99Ms", registry == null ? null : p99(registry.find(RealtimeMeters.TICK_LAG).tag("game", "battle").timer()));
        out.put("timeP99Ms", registry == null ? null : p99(registry.find(RealtimeMeters.TICK_TIME).tag("game", "battle").timer()));
        var errors = registry == null ? null : registry.find(RealtimeMeters.ROOM_TICK_ERRORS).tag("game", "battle").counter();
        out.put("errors", errors == null ? null : errors.count());
        return out;
    }

    private static Double p99(Timer timer) {
        if (timer == null) return null;
        for (ValueAtPercentile v : timer.takeSnapshot().percentileValues()) {
            if (Math.abs(v.percentile() - 0.99) < 1e-9) {
                double ms = v.value(TimeUnit.MILLISECONDS);
                return Double.isNaN(ms) ? null : ms;
            }
        }
        return null;
    }

    @ExceptionHandler(ApiProblem.class)
    ResponseEntity<?> business(ApiProblem ex) {
        return ResponseEntity.status(ex.status()).body(Map.of("code", ex.code(), "message", ex.getMessage()));
    }
}
