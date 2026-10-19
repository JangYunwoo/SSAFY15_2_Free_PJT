package com.ssafy.seoulisland.world;

import java.util.List;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.generation.save.SaveDtos.WorldListResponse;
import com.ssafy.seoulisland.generation.save.SaveDtos.WorldSummary;

/**
 * 월드 목록.
 *
 * <pre>
 * GET /api/v1/worlds -> 200 지금 들어갈 수 있는 월드들
 * </pre>
 *
 * <p>활성 차량 API 가 {@code /me/worlds/{worldId}/...} 로 월드 id 를 요구하는데,
 * 클라이언트가 그 id 를 알아낼 길이 없었다. 코드를 하드코딩하게 두면 월드가 하나일 때는
 * 돌아가지만 두 번째 월드가 생기는 순간 클라이언트를 고쳐야 한다.
 *
 * <p>{@code ACTIVE} 인 것만 내보낸다. 준비 중이거나 닫힌 월드를 목록에 띄우면
 * 들어갈 수 없는 곳이 선택지로 보인다.
 */
@RestController
@RequestMapping("/api/v1/worlds")
public class WorldController {

    private final WorldRepository worlds;

    public WorldController(WorldRepository worlds) {
        this.worlds = worlds;
    }

    @GetMapping
    public ResponseEntity<WorldListResponse> list() {
        List<WorldSummary> items = worlds.findAll().stream()
                .filter(World::isActive)
                .map(world -> new WorldSummary(world.getId(), world.getCode(), world.getName()))
                .toList();
        return ResponseEntity.ok(new WorldListResponse(items));
    }
}
