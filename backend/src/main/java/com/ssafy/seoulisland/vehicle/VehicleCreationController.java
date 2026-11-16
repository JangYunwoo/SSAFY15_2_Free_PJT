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
 * {@code ai.available} 은 이 사용자에게 허용된 모드를 초기화한 protocol-3 worker 의 준비 상태를 본다.
 * worker 이름 · 대기열 같은 운영 상세는 내보내지 않는다.
 */
@RestController
@RequestMapping("/api/v1/vehicle-creation")
public class VehicleCreationController {

    private final VehicleCreationProperties creation;
    private final GenerationProperties generation;
    private final VehicleAiV2Access v2Access;
    private final com.ssafy.seoulisland.generation.worker.VehicleWorkerReadiness readiness;

    public VehicleCreationController(VehicleCreationProperties creation, GenerationProperties generation,
            VehicleAiV2Access v2Access,com.ssafy.seoulisland.generation.worker.VehicleWorkerReadiness readiness) {
        this.creation = creation;
        this.generation = generation;
        this.v2Access = v2Access;
        this.readiness=readiness;
    }

    /** 그림 모드 미리 만든 차 (1116): 서버가 만드니 GPU worker 없이도 그 모드는 준비됨 */
    private com.ssafy.seoulisland.generation.worker.VehiclePresetGeneration presets;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void presets(com.ssafy.seoulisland.generation.worker.VehiclePresetGeneration presets) { this.presets = presets; }

    @GetMapping("/options")
    public ResponseEntity<Map<String, Object>> options(@CurrentPlayer PlayerPrincipal me) {
        Map<String, Object> ai = new LinkedHashMap<>();
        var v2=v2(me);
        var ready=new java.util.HashSet<>(readiness.readyModes());
        var serverMade=new java.util.ArrayList<String>();
        for(var mode:com.ssafy.seoulisland.generation.GenerationMode.values())
            if(presets!=null && presets.applies(mode)) { ready.add(mode); serverMade.add(mode.name()); }
        ai.put("available",ready.contains(com.ssafy.seoulisland.generation.GenerationMode.LEGACY)
            || (Boolean.TRUE.equals(v2.get("enabled")) && VehicleAiV2Access.V2_MODES.stream().anyMatch(ready::contains)));
        ai.put("costCoins", generation.costCoins());
        ai.put("estimatedSeconds", creation.estimatedTime().toSeconds());
        ai.put("v2", v2);
        var available=new LinkedHashMap<String,Boolean>();
        for(var mode:com.ssafy.seoulisland.generation.GenerationMode.values()) available.put(mode.name(),ready.contains(mode));
        ai.put("modeAvailability",available);
        ai.put("presetModes",serverMade);
        ai.put("unavailableReason","지원하는 생성 서버가 준비되지 않았습니다. 생성 비용은 접수 가능한 경우에만 받습니다.");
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

}
