package com.ssafy.seoulisland.support;

import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;

/** 테스트용 카트 출발 티켓: 결과 저장은 서버가 출발을 기록한 판만 받으므로, 20분 전에 출발한 것으로 넣어 둔다. */
public final class KartTickets {
    private KartTickets() {
    }

    public static void issue(JdbcClient db, UUID player, UUID raceId, String track, String mode) {
        db.sql("""
                INSERT INTO kart_race_tickets(race_id, player_id, track_id, mode, started_at)
                VALUES (?, ?, ?, ?, now() - interval '20 minutes') ON CONFLICT (race_id) DO NOTHING
                """).params(raceId, player, track == null ? "rookie" : track, mode == null ? "GRAND_PRIX" : mode).update();
    }
}
