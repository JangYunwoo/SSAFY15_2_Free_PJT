package com.ssafy.seoulisland.vehicle;

import java.util.LinkedHashMap;
import java.util.List;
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
 *   -> 200 { "flowEnabled": true, "ai": { "available": true, "costCoins": 100, "estimatedSeconds": 60,
 *            "v2": { "enabled": false, "modes": [] } } }
 * </pre>
 *
 * <p>{@code ai.v2} 는 AI 자동차 2단계 베타("게임 디자인" · "실사 자동차")다. 베타 대상이 아니면 꺼짐 · 빈 목록이다.
 * 화면 표시용일 뿐이고, 실제 허용은 생성 접수가 같은 {@link VehicleAiV2Access} 로 다시 확인한다.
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
    private final VehicleAiV2Access v2Access;

    public VehicleCreationController(VehicleCreationProperties creation, GenerationProperties generation,
            WorkerPresence presence, VehicleAiV2Access v2Access) {
        this.creation = creation;
        this.generation = generation;
        this.presence = presence;
        this.v2Access = v2Access;
    }

    @GetMapping("/options")
    public ResponseEntity<Map<String, Object>> options(@CurrentPlayer PlayerPrincipal me) {
        Map<String, Object> ai = new LinkedHashMap<>();
        ai.put("available", aiAvailable());
        ai.put("costCoins", generation.costCoins());
        ai.put("estimatedSeconds", creation.estimatedTime().toSeconds());
        ai.put("v2", v2(me));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("flowEnabled", creation.flowEnabled());
        out.put("ai", ai);
        return ResponseEntity.ok(out);
    }

    /** 베타 판단이 실패해도 진입 화면은 열려야 한다: 그때는 꺼진 것으로 (예전 화면이 안전한 쪽) */
    private Map<String, Object> v2(PlayerPrincipal me) {
        boolean on;
        try {
            on = v2Access.allows(me.playerId());
        } catch (RuntimeException e) {
            on = false;
        }
        Map<String, Object> v2 = new LinkedHashMap<>();
        v2.put("enabled", on);
        v2.put("modes", on ? VehicleAiV2Access.V2_MODES.stream().map(Enum::name).toList() : List.of());
        return v2;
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
