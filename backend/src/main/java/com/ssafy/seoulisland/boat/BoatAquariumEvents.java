package com.ssafy.seoulisland.boat;

import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * 보트 · 수족관 실패와 중복 요청 기록 (관리자 화면 "보트 · 수족관"). 컨트롤러가 요청이 끝난 뒤(바깥 트랜잭션 없이) 부른다.
 * 기록이 실패해도 사용자 요청에는 영향을 주지 않는다.
 */
@Component
public class BoatAquariumEvents {
    private static final Logger log = LoggerFactory.getLogger(BoatAquariumEvents.class);
    private final JdbcClient db;

    public BoatAquariumEvents(JdbcClient db) { this.db = db; }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void failed(UUID account, String action, String code) { write(account, action, "FAILED", code); }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void duplicate(UUID account, String action) { write(account, action, "DUPLICATE", null); }

    private void write(UUID account, String action, String outcome, String code) {
        try {
            db.sql("INSERT INTO boat_aquarium_events(player_id, action, outcome, code) VALUES ((SELECT id FROM players WHERE account_id = ?), ?, ?, ?)")
                    .params(account, action, outcome, code == null ? null : code.substring(0, Math.min(48, code.length()))).update();
        } catch (RuntimeException e) {
            log.warn("event=boat_aquarium_event_write_failed action={} outcome={} error={}", action, outcome, e.getClass().getSimpleName());
        }
    }
}
