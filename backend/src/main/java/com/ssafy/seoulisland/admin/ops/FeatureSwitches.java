package com.ssafy.seoulisland.admin.ops;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import java.time.Clock;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * 기능 스위치 읽기 (9번 2-d). {@link MaintenanceGate} 처럼 1초마다 {@code feature_switches} 전체(10행 안팎)를 읽어
 * volatile 맵에 둔다. 서버마다(main · arena · racing) 각자 읽어 1초 안에 모두 반영된다.
 *
 * <p>{@link #isOn} · {@link #require} 는 메모리만 본다 — 요청 스레드 · 게임 tick 스레드 어디서 불러도 DB 를 건드리지 않는다.
 * DB 읽기가 실패하면 마지막 값을 그대로 쓴다.
 */
@Component
public class FeatureSwitches {

    private static final Logger log = LoggerFactory.getLogger(FeatureSwitches.class);

    /** DB 한 행 (만료는 볼 때 계산) */
    record Row(boolean enabled, Instant expiresAt, String message) {}

    private final JdbcClient db;
    private Clock clock = Clock.systemUTC();
    private volatile Map<FeatureSwitch, Row> rows = Map.of();

    @Autowired
    public FeatureSwitches(JdbcClient db) {
        this.db = db;
    }

    /** 테스트: 시계 바꾸기 */
    void clock(Clock clock) {
        this.clock = clock;
    }

    @Scheduled(fixedDelay = 1_000)
    public void refresh() {
        try {
            Map<FeatureSwitch, Row> next = new HashMap<>();
            db.sql("SELECT code, enabled, expires_at, message FROM feature_switches").query(rs -> {
                var s = FeatureSwitch.parse(rs.getString("code"));
                if (s.isPresent()) {
                    var at = rs.getTimestamp("expires_at");
                    next.put(s.get(), new Row(rs.getBoolean("enabled"), at == null ? null : at.toInstant(), rs.getString("message")));
                }
            });
            rows = Map.copyOf(next);
        } catch (RuntimeException e) {
            // 마지막 값 유지 (DB 가 잠깐 흔들려도 스위치가 풀리거나 걸리지 않게)
            log.warn("event=feature_switch_refresh_failed error={}", e.getClass().getSimpleName());
        }
    }

    /** 행 없음 → 기본값, 만료 지남 → 기본값, 아니면 저장된 값 */
    public boolean isOn(FeatureSwitch s) {
        Row r = rows.get(s);
        if (r == null || (r.expiresAt() != null && !r.expiresAt().isAfter(clock.instant()))) {
            return s.defaultOn();
        }
        return r.enabled();
    }

    /** 꺼져 있으면 503 {@code FEATURE_DISABLED} (details {code, message}) */
    public void require(FeatureSwitch s) {
        if (!isOn(s)) {
            throw disabled(s);
        }
    }

    public ApiV1Exception disabled(FeatureSwitch s) {
        String message = message(s);
        return ApiV1Exception.detailed(ErrorCode.FEATURE_DISABLED, message, "code", s.name(), "message", message);
    }

    /** 꺼졌을 때 유저 안내 (관리자가 적은 것 → 없으면 기본 문구) */
    public String message(FeatureSwitch s) {
        Row r = rows.get(s);
        return r != null && r.message() != null && !r.message().isBlank() ? r.message() : s.defaultMessage();
    }
}
