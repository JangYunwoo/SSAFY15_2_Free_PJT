package com.ssafy.seoulisland.game.room;

import java.util.Map;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 배포 스크립트용 drain (S8, 설계 D-2). 내부 API — {@code WorkerAuthFilter} 의 {@code X-Worker-Id · X-Worker-Secret} 로만.
 * 스크립트는 nginx 를 거치지 않고 옛 색 포트(127.0.0.1:8081 · 8082)로 직접 부른다.
 *
 * <pre>
 * POST /api/internal/v1/drain          drain 시작 (여러 번 불러도 같음) → 상태
 * GET  /api/internal/v1/drain/status   { color, draining, rooms, games:{soccer:1,…}, since, deadline, ended }
 * </pre>
 */
@RestController
@RequestMapping({"/internal/v1/drain", "/api/internal/v1/drain"})
public class RoomDrainController {

    private final RoomDrain drain;

    public RoomDrainController(RoomDrain drain) {
        this.drain = drain;
    }

    @PostMapping
    Map<String, Object> begin() {
        return drain.begin();
    }

    @GetMapping("/status")
    Map<String, Object> status() {
        return drain.status();
    }
}
