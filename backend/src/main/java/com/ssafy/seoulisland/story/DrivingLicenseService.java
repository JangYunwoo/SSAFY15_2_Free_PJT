package com.ssafy.seoulisland.story;

import java.sql.Timestamp;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.island.IslandPositions;

/**
 * 운전면허 장내기능시험 (POST /me/main-story/license/test · /license). 메인 스토리 진행과 상관없이 누구나 볼 수 있다.
 * 합격 판(driving_license_tests PASSED)은 주민 편지 '박문기 면허'(quest/LetterService LICENSE_PASSED)가 읽는다.
 */
@Service
public class DrivingLicenseService {
    /** 운전면허 장내기능시험 마당 (frontend licenseYard.js YARD 에 출발 안내판 · 입구까지 여유를 둠) */
    static final double LICENSE_YARD_X0 = 27, LICENSE_YARD_X1 = 55.5, LICENSE_YARD_Z0 = -129.5, LICENSE_YARD_Z1 = -89;
    /** 정지 · 신호 · 주차를 지키며 한 바퀴 도는 데 걸리는 최소 시간 (터보로 달려도 이보다 빠를 수 없음) · 판 유효 시간 */
    static final int LICENSE_TEST_MIN_SECONDS = 15, LICENSE_TEST_TTL_SECONDS = 600;

    private final JdbcClient db;
    private final IslandPositions positions;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.ssafy.seoulisland.agent.AgentAccounts agents;

    public DrivingLicenseService(JdbcClient db, IslandPositions positions) {
        this.db = db;
        this.positions = positions;
    }

    public record LicenseTest(UUID attemptId, String startedAt) {}

    /** 장내기능시험 시작: 시험장 마당 안에서만 · 아직 안 끝낸 판은 ABANDONED 로 닫고 새 판(서버 시각)을 연다. */
    @Transactional
    public LicenseTest startLicenseTest(UUID playerId) {
        requirePlayerExam(playerId);
        requireInLicenseYard(playerId, "운전면허시험장 출발선 앞에서 시험을 시작해 주세요.");
        db.sql("UPDATE driving_license_tests SET status='ABANDONED',finished_at=now() WHERE player_id=? AND status='OPEN'").param(playerId).update();
        UUID id = UUID.randomUUID();
        Timestamp at = db.sql("INSERT INTO driving_license_tests(id,player_id,started_at) VALUES (?,?,clock_timestamp()) RETURNING started_at")
                .params(id, playerId).query(Timestamp.class).single();
        return new LicenseTest(id, at.toInstant().toString());
    }

    /**
     * 장내기능시험 합격 신고 → 면허 발급.
     * 서버 확인: 내 판 · OPEN · 최소 시간 · 유효 시간 · 지금 시험장 마당 안 · 직접 운전 중. 걸린 판은 REJECTED 로 남기고 오류로 답한다.
     * 이미 합격한 판을 다시 보내면 (응답을 못 받은 재전송) 아무것도 바꾸지 않는다.
     * 이 프로세스가 지금 위치를 모르면(섬 소켓이 다른 프로세스 · 다시 붙는 중) 판은 OPEN 으로 두고 details.retry=island_position 으로 답한다.
     */
    @Transactional(noRollbackFor = ApiV1Exception.class)
    public void passLicenseTest(UUID playerId, UUID attemptId) {
        requirePlayerExam(playerId);
        if (attemptId == null) throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, "운전면허시험장 코스를 완주해야 면허를 받을 수 있어요.");
        record Attempt(UUID player, String status, double elapsed) {}
        Attempt a = db.sql("SELECT player_id,status,EXTRACT(EPOCH FROM clock_timestamp()-started_at) FROM driving_license_tests WHERE id=? FOR UPDATE")
                .param(attemptId).query((rs, n) -> new Attempt(rs.getObject(1, UUID.class), rs.getString(2), rs.getDouble(3))).optional().orElse(null);
        if (a == null || !a.player().equals(playerId))
            throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, "시험 기록을 찾지 못했어요. 출발선에서 다시 시작해 주세요.");
        if ("PASSED".equals(a.status())) return; // 응답을 못 받고 다시 보낸 합격 신고
        if (!"OPEN".equals(a.status())) throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, "이미 끝난 시험이에요. 출발선에서 다시 시작해 주세요.");
        double[] at = positions.outdoorPositionOf(playerId);
        // 이 프로세스가 지금 위치를 모름 (배포 전환 직후: REST 는 새 색, 섬 소켓은 아직 옛 색 · 잠깐 끊겨 다시 붙는 중).
        // "코스 밖" 이 아니라 "모름" 이다 → 판은 OPEN 그대로 두고, 화면이 섬에 다시 붙은 뒤 같은 판으로 다시 신고한다.
        if (at == null && a.elapsed() <= LICENSE_TEST_TTL_SECONDS)
            throw ApiV1Exception.detailed(ErrorCode.INVALID_STATE_TRANSITION, "섬 연결을 확인하고 있어요. 잠시 뒤 다시 채점할게요.", "retry", "island_position");
        String reason = a.elapsed() > LICENSE_TEST_TTL_SECONDS ? "expired"
                : a.elapsed() < LICENSE_TEST_MIN_SECONDS ? "too_fast"
                : !inLicenseYard(at) ? "away"
                : !positions.drivingOf(playerId) ? "not_driving"
                : null;
        if (reason != null) {
            db.sql("UPDATE driving_license_tests SET status='REJECTED',finished_at=now(),reject_reason=? WHERE id=?").params(reason, attemptId).update();
            throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, switch (reason) {
                case "expired" -> "시험을 시작한 지 너무 오래됐어요. 출발선에서 다시 시작해 주세요.";
                case "too_fast" -> "코스를 확인하지 못했어요. 처음부터 다시 달려 주세요.";
                case "away" -> "운전면허시험장 코스 안에서 시험을 마쳐야 해요.";
                default -> "차를 직접 운전해서 코스를 완주해야 해요.";
            });
        }
        db.sql("UPDATE driving_license_tests SET status='PASSED',finished_at=now() WHERE id=?").param(attemptId).update();
        db.sql("INSERT INTO player_driving_licenses(player_id) VALUES (?) ON CONFLICT(player_id) DO NOTHING")
                .param(playerId).update();
    }

    private void requirePlayerExam(UUID playerId) {
        if (agents != null && agents.isAgent(playerId))
            throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, "에이전트는 실제 주행 시험을 완료해야 해요.");
    }

    private static boolean inLicenseYard(double[] at) {
        return at != null && at[0] >= LICENSE_YARD_X0 && at[0] <= LICENSE_YARD_X1 && at[1] >= LICENSE_YARD_Z0 && at[1] <= LICENSE_YARD_Z1;
    }

    private void requireInLicenseYard(UUID id, String message) {
        if (!inLicenseYard(positions.outdoorPositionOf(id))) throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, message);
    }
}
