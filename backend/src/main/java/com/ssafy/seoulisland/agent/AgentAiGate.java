package com.ssafy.seoulisland.agent;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.HexFormat;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Supplier;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * 대규모 실행용 AI 관문 (로드맵 10단계, docs/designs/agent-scale.md).
 *
 * <ul>
 *   <li>우선순위: HIGH(큰 결정 · 관리자 명령) &gt; NORMAL(계획 · 채팅 답장) &gt; LOW(가벼운 판단 · 에이전트끼리 잡담).
 *       LOW 는 자리가 없으면 기다리지 않고 건너뛴다(규칙으로 처리). 줄이 길면 NORMAL 도 건너뛴다.</li>
 *   <li>동시 실행 상한(GPU 릴레이 보호) · 같은 질문은 짧게 캐시</li>
 *   <li>호출마다 우선순위 · 캐시 · 건너뜀 · 프롬프트 글자 수(대략의 비용) · 지연 · 실패를 {@code agent_ai_calls} 에 남긴다</li>
 * </ul>
 */
@Component
public class AgentAiGate {

    public enum Priority { HIGH, NORMAL, LOW }

    record Entry(String value, Instant expiresAt) {
    }

    static final int MAX_CACHE = 500;

    private final JdbcClient db;
    private final Semaphore permits;
    private final int maxQueue;
    private final AtomicInteger waiting = new AtomicInteger();
    private final Map<String, Entry> cache = new ConcurrentHashMap<>();
    private Clock clock = Clock.systemUTC();

    public AgentAiGate(JdbcClient db, @Value("${app.agents.ai.max-concurrent:2}") int maxConcurrent,
            @Value("${app.agents.ai.max-queue:8}") int maxQueue) {
        this.db = db;
        this.permits = new Semaphore(Math.max(1, maxConcurrent), true);
        this.maxQueue = Math.max(0, maxQueue);
    }

    void clock(Clock clock) {
        this.clock = clock;
    }

    static Duration waitFor(Priority p) {
        return switch (p) {
            case HIGH -> Duration.ofSeconds(20);
            case NORMAL -> Duration.ofSeconds(5);
            case LOW -> Duration.ZERO;
        };
    }

    /** 줄 상태로 미리 건너뛸지: LOW 는 기다리는 사람이 있으면, NORMAL 은 줄이 한도를 넘으면 */
    static boolean shed(Priority p, int waiting, int maxQueue) {
        return switch (p) {
            case HIGH -> false;
            case NORMAL -> waiting >= maxQueue;
            case LOW -> waiting > 0;
        };
    }

    public int waiting() {
        return waiting.get();
    }

    /**
     * @param cacheTtl 0 이면 캐시하지 않는다
     * @return AI 대답. 건너뛰었거나 실패면 empty (호출한 쪽이 규칙으로 처리)
     */
    public Optional<String> think(UUID playerId, String purpose, Priority priority, String system, String user, Duration cacheTtl,
            Supplier<Optional<String>> call) {
        int chars = (system == null ? 0 : system.length()) + (user == null ? 0 : user.length());
        String key = cacheTtl.isZero() ? null : key(playerId, purpose, system, user);
        Instant now = clock.instant();
        if (key != null) {
            Entry hit = cache.get(key);
            if (hit != null && hit.expiresAt().isAfter(now)) {
                record(playerId, purpose, priority, true, 0, null, true, false, chars);
                return Optional.of(hit.value());
            }
        }
        if (shed(priority, waiting.get(), maxQueue)) {
            record(playerId, purpose, priority, false, null, "shed", false, true, chars);
            return Optional.empty();
        }
        boolean acquired;
        waiting.incrementAndGet();
        try {
            Duration wait = waitFor(priority);
            acquired = wait.isZero() ? permits.tryAcquire() : permits.tryAcquire(wait.toMillis(), TimeUnit.MILLISECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            acquired = false;
        } finally {
            waiting.decrementAndGet();
        }
        if (!acquired) {
            record(playerId, purpose, priority, false, null, "busy", false, true, chars);
            return Optional.empty();
        }
        Instant t0 = clock.instant();
        Optional<String> out;
        try {
            out = call.get();
        } catch (RuntimeException e) {
            record(playerId, purpose, priority, false, millis(t0), "exception", false, false, chars);
            return Optional.empty();
        } finally {
            permits.release();
        }
        record(playerId, purpose, priority, out.isPresent(), millis(t0), out.isPresent() ? null : "no_answer", false, false, chars);
        if (key != null && out.isPresent()) {
            if (cache.size() >= MAX_CACHE) cache.entrySet().removeIf(e -> !e.getValue().expiresAt().isAfter(clock.instant()));
            if (cache.size() < MAX_CACHE) cache.put(key, new Entry(out.get(), clock.instant().plus(cacheTtl)));
        }
        return out;
    }

    private int millis(Instant t0) {
        return (int) Math.min(Integer.MAX_VALUE, Duration.between(t0, clock.instant()).toMillis());
    }

    static String key(UUID playerId, String purpose, String system, String user) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            md.update((playerId + "|" + purpose + "|" + system + "|" + user).getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(md.digest());
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    private void record(UUID playerId, String purpose, Priority priority, boolean ok, Integer latencyMs, String failure, boolean cached,
            boolean skipped, int chars) {
        try {
            db.sql("""
                    INSERT INTO agent_ai_calls(player_id,purpose,ok,latency_ms,failure,priority,cached,skipped,prompt_chars)
                    VALUES (?,?,?,?,?,?,?,?,?)
                    """).params(playerId, AgentMind.clip(purpose, 24), ok, latencyMs, AgentMind.clip(failure, 40), priority.name(), cached,
                    skipped, chars).update();
        } catch (RuntimeException ignored) {
            // 지표 기록 실패가 판단을 막으면 안 된다
        }
    }
}
