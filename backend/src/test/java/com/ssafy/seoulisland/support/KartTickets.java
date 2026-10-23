package com.ssafy.seoulisland.support;

import java.math.BigDecimal;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;

/**
 * 테스트용 출발 티켓: 결과 저장은 서버가 출발을 기록한 판만 받으므로 미리 넣어 둔다.
 * 출발 시각은 "완주 시간 + 카운트다운 + 1초" 전 — 서버가 보는 지난 시간과 완주 시간이 맞는 정직한 판처럼 (완주 시간이 없으면 1분 전).
 */
public final class KartTickets {
    private KartTickets() {
    }

    private static BigDecimal agoSeconds(Object finishTime) {
        BigDecimal t = finishTime instanceof BigDecimal b ? b : finishTime instanceof Number n ? new BigDecimal(n.toString())
                : finishTime instanceof String s ? new BigDecimal(s) : null;
        return t == null ? new BigDecimal("60") : t.add(new BigDecimal("4"));
    }

    public static void issue(JdbcClient db, UUID player, UUID raceId, String track, String mode, Object finishTime) {
        db.sql("""
                INSERT INTO kart_race_tickets(race_id, player_id, track_id, mode, started_at)
                VALUES (?, ?, ?, ?, now() - make_interval(secs => ?)) ON CONFLICT (race_id) DO NOTHING
                """).params(raceId, player, track == null ? "rookie" : track, mode == null ? "GRAND_PRIX" : mode, agoSeconds(finishTime)).update();
    }

    /** 도로 레이스 출발 티켓 (기록 시간 = 복귀 벌점이 없는 실제 달린 시간이라고 보고 같은 식으로) */
    public static void issueRoad(JdbcClient db, UUID player, UUID raceId, String course, Object finishTime) {
        db.sql("""
                INSERT INTO road_race_tickets(race_id, player_id, course_id, started_at)
                VALUES (?, ?, ?, now() - make_interval(secs => ?)) ON CONFLICT (race_id) DO NOTHING
                """).params(raceId, player, course, agoSeconds(finishTime)).update();
    }
}
