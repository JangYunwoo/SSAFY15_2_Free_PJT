package com.ssafy.seoulisland.vehicle;

import java.util.LinkedHashMap;
import java.util.Map;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.config.GenerationProperties;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.ops.WorkerPresence;
import com.ssafy.seoulisland.ops.WorkerPresence.WorkerSeen;

/**
 * 내 자동차 만들기 진입 화면이 처음에 묻는 값.
 *
 * <pre>
 * GET /api/v1/vehicle-creation/options
 *   -> 200 { "flowEnabled": true, "ai": { "available": true, "costCoins": 100, "estimatedSeconds": 60 } }
 * </pre>
 *
 * <p>읽기 전용이고 돈이 움직이지 않는다. 금액은 생성 접수와 같은 {@code app.generation.cost-coins} 에서 온다.
 * {@code ai.available} 은 최근에 활동한 worker 가 있는지(health {@code aiWorker} 와 같은 기준)만 본다.
 * worker 이름 · 대기열 같은 운영 상세는 내보내지 않는다.
 */
@RestController
@RequestMapping("/api/v1/vehicle-creation")
public class VehicleCreationController {

    private final VehicleCreationProperties creation;
    private final GenerationProperties generation;
    private final WorkerPresence presence;

    public VehicleCreationController(VehicleCreationProperties creation, GenerationProperties generation,
            WorkerPresence presence) {
        this.creation = creation;
        this.generation = generation;
        this.presence = presence;
    }

    @GetMapping("/options")
    public ResponseEntity<Map<String, Object>> options(@CurrentPlayer PlayerPrincipal me) {
        Map<String, Object> ai = new LinkedHashMap<>();
        ai.put("available", aiAvailable());
        ai.put("costCoins", generation.costCoins());
        ai.put("estimatedSeconds", creation.estimatedTime().toSeconds());
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("flowEnabled", creation.flowEnabled());
        out.put("ai", ai);
        return ResponseEntity.ok(out);
    }

    /** worker 기록을 못 읽으면 "쓸 수 없음"으로 본다. 꾸미기는 이 값과 무관하게 열린다. */
    private boolean aiAvailable() {
        try {
            return presence.list().stream().anyMatch(WorkerSeen::alive);
        } catch (RuntimeException e) {
            return false;
        }
    }
}
