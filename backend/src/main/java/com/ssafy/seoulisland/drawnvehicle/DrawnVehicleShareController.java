package com.ssafy.seoulisland.drawnvehicle;

import java.util.Map;
import java.util.UUID;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

/**
 * 다른 주민의 그린 탈것 몸통 (섬에서 그 주민 차를 그릴 때). 손님도 섬에서 같이 보므로 로그인 없이 읽는다.
 * <ul>
 *   <li>{@code GET /api/v1/drawn-vehicles/{id}/shared} — { id, revision, mesh, look }. 주인이 소환 중일 때만, 아니면 404</li>
 * </ul>
 */
@RestController
public class DrawnVehicleShareController {
    private final DrawnVehicleService service;

    public DrawnVehicleShareController(DrawnVehicleService service) { this.service = service; }

    @GetMapping("/api/v1/drawn-vehicles/{id}/shared")
    Map<String, Object> shared(@PathVariable UUID id) { return service.sharedBody(id); }
}
