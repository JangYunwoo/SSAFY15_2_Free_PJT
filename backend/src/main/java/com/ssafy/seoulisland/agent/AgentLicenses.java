package com.ssafy.seoulisland.agent;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * 에이전트 운전면허 진행 (작업지시 4번 "관리자 페이지에서도 현재 단계, 실패 사유, 재시도 횟수, 완료 여부").
 * 모두 원장에서 읽는다: driving_license_tests (OPEN · PASSED · ABANDONED · REJECTED + 사유) · player_driving_licenses ·
 * 마지막 하트비트 목적지(면허시험장으로 가는 중 = 교육).
 * 단계: DONE 합격 · TESTING 시험 중 · RETRY 재도전 시험 중 · FAILED 불합격(사유) · TRAINING 시험장으로 가는 중 · NONE 아직
 */
@Service
public class AgentLicenses {

    static final Map<String, String> STAGE_LABEL = Map.of("DONE", "합격", "TESTING", "시험 중", "RETRY", "재도전 중", "FAILED", "불합격",
            "TRAINING", "교육 · 이동 중", "NONE", "아직");
    static final Map<String, String> REASON_LABEL = Map.of("expired", "시간 초과", "too_fast", "너무 빨리 끝냄", "away", "시험장 밖", "not_driving",
            "운전 안 함");

    private final JdbcClient db;
    private final AgentAccounts accounts;
    private Clock clock = Clock.systemUTC();

    public AgentLicenses(JdbcClient db, AgentAccounts accounts) {
        this.db = db;
        this.accounts = accounts;
    }

    void clock(Clock clock) {
        this.clock = clock;
    }

    record Attempt(String status, Instant startedAt, String reason) {
    }

    static String stage(boolean licensed, List<Attempt> attempts, boolean headingToYard) {
        if (licensed) return "DONE";
        if (!attempts.isEmpty() && "OPEN".equals(attempts.get(0).status())) return attempts.size() > 1 ? "RETRY" : "TESTING";
        if (!attempts.isEmpty()) return "FAILED";
        return headingToYard ? "TRAINING" : "NONE";
    }

    public Map<String, Object> view() {
        Instant now = clock.instant();
        List<Map<String, Object>> rows = new ArrayList<>();
        Map<String, Long> byStage = new TreeMap<>();
        for (Map<String, Object> a : accounts.players()) {
            UUID id = (UUID) a.get("playerId");
            Instant licensedAt = db.sql("SELECT issued_at FROM player_driving_licenses WHERE player_id=?").param(id).query(Timestamp.class)
                    .optional().map(Timestamp::toInstant).orElse(null);
            List<Attempt> attempts = db.sql("""
                    SELECT status, started_at, reject_reason FROM driving_license_tests WHERE player_id=? ORDER BY started_at DESC LIMIT 50
                    """).param(id).query((rs, i) -> new Attempt(rs.getString(1), rs.getTimestamp(2).toInstant(), rs.getString(3))).list();
            boolean heading = db.sql("""
                    SELECT EXISTS(SELECT 1 FROM agent_heartbeats WHERE player_id=? AND at >= ? AND dest_place LIKE '%license%')
                    """).params(id, Timestamp.from(now.minus(AgentBoard.ONLINE))).query(Boolean.class).single();
            String stage = stage(licensedAt != null, attempts, heading);
            byStage.merge(stage, 1L, Long::sum);
            Attempt failed = attempts.stream().filter(x -> "REJECTED".equals(x.status()) || "ABANDONED".equals(x.status())).findFirst().orElse(null);
            Map<String, Object> r = new LinkedHashMap<>();
            r.put("playerId", id);
            r.put("nickname", a.get("nickname"));
            r.put("stage", stage);
            r.put("stageLabel", STAGE_LABEL.get(stage));
            r.put("attempts", attempts.size());
            r.put("retries", Math.max(0, attempts.size() - 1));
            r.put("failures", attempts.stream().filter(x -> "REJECTED".equals(x.status())).count());
            r.put("lastFailure", failed == null ? null : "ABANDONED".equals(failed.status()) ? "중간에 그만둠"
                    : REASON_LABEL.getOrDefault(String.valueOf(failed.reason()), String.valueOf(failed.reason())));
            r.put("lastAttemptAt", attempts.isEmpty() ? null : attempts.get(0).startedAt());
            r.put("licensedAt", licensedAt);
            rows.add(r);
        }
        rows.sort((x, y) -> order((String) x.get("stage")) - order((String) y.get("stage")));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("at", now);
        out.put("byStage", byStage);
        out.put("agents", rows);
        return out;
    }

    /** 표 순서: 지금 진행 중 → 불합격 → 아직 → 합격 */
    static int order(String stage) {
        return switch (stage) {
            case "TESTING", "RETRY" -> 0;
            case "TRAINING" -> 1;
            case "FAILED" -> 2;
            case "NONE" -> 3;
            default -> 4;
        };
    }
}
