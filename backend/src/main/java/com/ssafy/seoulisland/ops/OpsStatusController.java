package com.ssafy.seoulisland.ops;

import java.time.Instant;
import java.util.List;

import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.ops.GenerationQueueInspector.QueueSnapshot;
import com.ssafy.seoulisland.ops.GenerationStats.Summary;
import com.ssafy.seoulisland.ops.WorkerPresence.WorkerSeen;

/**
 * 운영자 한눈 점검.
 *
 * <pre>
 * GET /api/v1/admin/ops/status   -> 200 worker 생존 · 대기열 · 멈춘 작업 · 기동 후 생성 성공률·처리 시간 (ADMIN)
 * </pre>
 *
 * <p>health 는 "괜찮은가"만 답한다. 장애 때 운영자가 바로 묻는 것은 "어느 worker 가 언제 마지막으로
 * 보였나", "어떤 작업이 멈췄나", "요즘 얼마나 실패하나"이므로 그것을 한 응답에 모은다.
 *
 * <p>성공률·실패율·처리 시간은 새로 세지 않고 기존 생성 메트릭을 읽는다 ({@link GenerationStats}).
 *
 * <p>관리자 확인은 다른 관리자 API 와 같이 요청마다 DB 의 계정 역할을 본다. 로그인 뒤 역할이
 * 바뀌어도 바로 반영된다.
 */
@RestController
public class OpsStatusController {

    private static final String ADMIN_SQL =
            "SELECT EXISTS(SELECT 1 FROM accounts WHERE id = ? AND role = 'ADMIN' AND status = 'ACTIVE')";

    private final WorkerPresence presence;
    private final GenerationQueueInspector inspector;
    private final GenerationStats stats;
    private final OpsProperties ops;
    private final JdbcTemplate jdbc;

    public OpsStatusController(WorkerPresence presence, GenerationQueueInspector inspector,
            GenerationStats stats, OpsProperties ops, JdbcTemplate jdbc) {
        this.presence = presence;
        this.inspector = inspector;
        this.stats = stats;
        this.ops = ops;
        this.jdbc = jdbc;
    }

    /**
     * @param workerStaleAfterSeconds worker 생존 판정 기준
     * @param generationSinceStart    이 백엔드 프로세스가 뜬 뒤의 생성 결과·처리 시간
     */
    public record OpsStatus(
            Instant checkedAt,
            long workerStaleAfterSeconds,
            long aliveWorkers,
            List<WorkerSeen> workers,
            QueueSnapshot queue,
            Summary generationSinceStart) {
    }

    @GetMapping("/api/v1/admin/ops/status")
    public ResponseEntity<OpsStatus> status(@CurrentPlayer PlayerPrincipal me) {
        requireAdmin(me);
        List<WorkerSeen> workers = presence.list();
        QueueSnapshot queue = inspector.inspect();
        return ResponseEntity.ok(new OpsStatus(
                queue.checkedAt(),
                ops.workerStaleAfter().toSeconds(),
                workers.stream().filter(WorkerSeen::alive).count(),
                workers,
                queue,
                stats.summary()));
    }

    private void requireAdmin(PlayerPrincipal me) {
        Boolean admin = jdbc.queryForObject(ADMIN_SQL, Boolean.class, me.accountId());
        if (!Boolean.TRUE.equals(admin)) {
            throw ApiV1Exception.of(ErrorCode.NOT_OWNER, "관리자만 볼 수 있습니다.");
        }
    }
}
