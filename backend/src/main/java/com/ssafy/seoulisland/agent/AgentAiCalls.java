package com.ssafy.seoulisland.agent;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Supplier;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * AI 호출 한 번마다 목적 · 성공 · 지연 · 실패 이유를 {@code agent_ai_calls} 에 남긴다 (평가기 1단계 · 대규모 실행 10단계).
 * 프롬프트와 모델 원문은 저장하지 않는다.
 */
@Component
public class AgentAiCalls {

    private final JdbcClient db;
    private Clock clock = Clock.systemUTC();

    public AgentAiCalls(JdbcClient db) {
        this.db = db;
    }

    void clock(Clock clock) {
        this.clock = clock;
    }

    /** 호출을 재고 결과를 남긴다. ok 판정은 호출한 쪽이 결과를 보고 {@link #record} 로 따로 할 수도 있다. */
    public Optional<String> timed(UUID playerId, String purpose, Supplier<Optional<String>> call) {
        Instant t0 = clock.instant();
        Optional<String> out;
        try {
            out = call.get();
        } catch (RuntimeException e) {
            record(playerId, purpose, false, millisSince(t0), "exception");
            throw e;
        }
        record(playerId, purpose, out.isPresent(), millisSince(t0), out.isPresent() ? null : "no_answer");
        return out;
    }

    public void record(UUID playerId, String purpose, boolean ok, Integer latencyMs, String failure) {
        try {
            db.sql("INSERT INTO agent_ai_calls(player_id,purpose,ok,latency_ms,failure) VALUES (?,?,?,?,?)")
                    .params(playerId, AgentMind.clip(purpose, 24), ok, latencyMs, AgentMind.clip(failure, 40)).update();
        } catch (RuntimeException ignored) {
            // 지표 기록 실패가 판단 자체를 막으면 안 된다
        }
    }

    private int millisSince(Instant t0) {
        return (int) Math.min(Integer.MAX_VALUE, Duration.between(t0, clock.instant()).toMillis());
    }
}
