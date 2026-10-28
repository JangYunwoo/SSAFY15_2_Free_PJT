package com.ssafy.seoulisland.island;

import java.util.Map;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.actuate.endpoint.annotation.Endpoint;
import org.springframework.boot.actuate.endpoint.annotation.ReadOperation;
import org.springframework.boot.actuate.endpoint.annotation.WriteOperation;
import org.springframework.lang.Nullable;
import org.springframework.stereotype.Component;

/**
 * 섬 tick 일꾼 수 · 정원을 재시작 없이 보고 바꾸기 (부하 실험용, docs/perf/EC2-이벤트부하-실험설계.md).
 *
 * <pre>
 * GET  /actuator/islandtuning                         { workers, maxPlayers, joined, ticks, p50Ms, p95Ms, p99Ms, maxMs, over100 }
 * POST /actuator/islandtuning {workers?, maxPlayers?}  바꾸고 tick 기록을 비움 → 같은 모양
 * </pre>
 *
 * <p>actuator 는 운영 nginx 가 밖으로 넘기지 않는다 (서버 안 · SSH 터널로만). 그래도 nginx 를 거친 요청은
 * {@link IslandTuningGuard} 가 막는다. 바꾼 값은 다음 배포(재시작)에서 설정값으로 돌아간다.
 */
@Component
@Endpoint(id = "islandtuning")
public class IslandTuningEndpoint {

    private static final Logger log = LoggerFactory.getLogger(IslandTuningEndpoint.class);

    private final ObjectProvider<Island> island;

    public IslandTuningEndpoint(ObjectProvider<Island> island) {
        this.island = island;
    }

    @ReadOperation
    public Map<String, Object> stats() {
        Island live = island.getIfAvailable();
        return live == null ? Map.of() : live.tickStats();
    }

    @WriteOperation
    public Map<String, Object> tune(@Nullable Integer workers, @Nullable Integer maxPlayers) {
        Island live = island.getIfAvailable();
        if (live == null) {
            return Map.of();
        }
        log.info("Island tuning workers={} maxPlayers={}", workers, maxPlayers);
        return live.tune(workers, maxPlayers);
    }
}
