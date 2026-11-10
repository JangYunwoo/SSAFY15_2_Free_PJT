package com.ssafy.seoulisland.agent;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.HexFormat;
import java.util.EnumMap;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.Supplier;

import org.springframework.beans.factory.annotation.Autowired;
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
 *   <li>장애 차단(docs/agents/core-contract.md "AI 장애"): 연달아 {@value #TRIP_FAILURES} 번 실패하면 규칙 모드(RULE)로 바꿔
 *       AI 를 부르지 않는다. 쉬는 시간이 지나면 한 번만 시험 호출하고, 성공하면 재시작 없이 AI 모드로 돌아온다.</li>
 *   <li>비용 상한: 에이전트별 · 전체 분당 호출 수. 넘으면 건너뛴다(규칙). 돈 · 소유권이 바뀌면 그 에이전트의 캐시를 지운다.</li>
 * </ul>
 */
@Component
public class AgentAiGate {

    public enum Priority { HIGH, NORMAL, LOW }

    /** AI = 정상, RULE = 장애 차단 중(규칙으로), PROBE = 쉬는 시간이 끝나 시험 호출 하나가 나가 있는 중 */
    public enum Mode { AI, RULE, PROBE }

    static final int TRIP_FAILURES = 5;
    static final Duration OPEN_MIN = Duration.ofSeconds(60);
    static final Duration OPEN_MAX = Duration.ofMinutes(5);

    record Entry(String value, Instant expiresAt) {
    }

    static final int MAX_CACHE = 500;

    private final JdbcClient db;
    private final PriorityLimiter limiter;
    private final int maxQueue;
    private final int maxAttempts;
    private final Duration retryBackoff;
    private final AtomicLong retries = new AtomicLong();
    private final AtomicLong recoveredByRetry = new AtomicLong();
    private final AtomicLong fallbacks = new AtomicLong();
    private final Map<String, Entry> cache = new ConcurrentHashMap<>();
    private Clock clock = Clock.systemUTC();
    private final int perAgentPerMinute;
    private final int globalPerMinute;
    private final Map<UUID, Window> agentWindows = new ConcurrentHashMap<>();
    private final Window globalWindow = new Window();

    // 장애 차단 상태 (synchronized 로만 바꾼다)
    private Mode mode = Mode.AI;
    private int consecutiveFailures;
    private Duration openFor = OPEN_MIN;
    private Instant openUntil;
    private Instant modeSince;
    private String modeReason = "ok";
    private boolean probing;

    /** 1분 고정 창 호출 수 */
    static final class Window {
        long minute = -1;
        int count;

        synchronized boolean take(long nowMinute, int limit) {
            if (nowMinute != minute) {
                minute = nowMinute;
                count = 0;
            }
            if (limit > 0 && count >= limit) return false;
            count++;
            return true;
        }
    }

    /** 먼저 기다린 NORMAL 보다 나중에 온 HIGH 를 다음 빈자리에 먼저 넣는 동기식 우선순위 큐. */
    static final class PriorityLimiter {
        private final int maxConcurrent;
        private final EnumMap<Priority, Integer> waiting = new EnumMap<>(Priority.class);
        private int active;

        PriorityLimiter(int maxConcurrent) {
            this.maxConcurrent = Math.max(1, maxConcurrent);
            for (Priority priority : Priority.values()) waiting.put(priority, 0);
        }

        synchronized boolean acquire(Priority priority, Duration timeout) throws InterruptedException {
            long deadline = System.nanoTime() + Math.max(0, timeout.toNanos());
            waiting.compute(priority, (key, value) -> value + 1);
            try {
                while (active >= maxConcurrent || higherWaiting(priority)) {
                    long left = deadline - System.nanoTime();
                    if (left <= 0) return false;
                    long millis = left / 1_000_000;
                    int nanos = (int) (left % 1_000_000);
                    wait(millis, nanos);
                }
                active++;
                return true;
            } finally {
                waiting.compute(priority, (key, value) -> Math.max(0, value - 1));
            }
        }

        private boolean higherWaiting(Priority priority) {
            for (Priority candidate : Priority.values()) {
                if (candidate.ordinal() >= priority.ordinal()) break;
                if (waiting.get(candidate) > 0) return true;
            }
            return false;
        }

        synchronized void release() {
            if (active > 0) active--;
            notifyAll();
        }

        synchronized int waiting() {
            return waiting.values().stream().mapToInt(Integer::intValue).sum();
        }

        synchronized int active() {
            return active;
        }

        synchronized Map<String, Integer> waitingByPriority() {
            Map<String, Integer> out = new LinkedHashMap<>();
            for (Priority priority : Priority.values()) out.put(priority.name(), waiting.get(priority));
            return out;
        }
    }

    public AgentAiGate(JdbcClient db, int maxConcurrent, int maxQueue) {
        this(db, maxConcurrent, maxQueue, 0, 0, 2, Duration.ZERO);
    }

    public AgentAiGate(JdbcClient db, @Value("${app.agents.ai.max-concurrent:2}") int maxConcurrent,
            @Value("${app.agents.ai.max-queue:8}") int maxQueue,
            @Value("${app.agents.ai.per-agent-per-minute:6}") int perAgentPerMinute,
            @Value("${app.agents.ai.global-per-minute:120}") int globalPerMinute) {
        this(db, maxConcurrent, maxQueue, perAgentPerMinute, globalPerMinute, 2, Duration.ZERO);
    }

    @Autowired
    public AgentAiGate(JdbcClient db, @Value("${app.agents.ai.max-concurrent:2}") int maxConcurrent,
            @Value("${app.agents.ai.max-queue:8}") int maxQueue,
            @Value("${app.agents.ai.per-agent-per-minute:6}") int perAgentPerMinute,
            @Value("${app.agents.ai.global-per-minute:120}") int globalPerMinute,
            @Value("${app.agents.ai.max-attempts:2}") int maxAttempts,
            @Value("${app.agents.ai.retry-backoff-ms:200}") long retryBackoffMs) {
        this(db, maxConcurrent, maxQueue, perAgentPerMinute, globalPerMinute, maxAttempts,
                Duration.ofMillis(Math.max(0, retryBackoffMs)));
    }

    AgentAiGate(JdbcClient db, int maxConcurrent, int maxQueue, int perAgentPerMinute, int globalPerMinute, int maxAttempts,
            Duration retryBackoff) {
        this.db = db;
        this.limiter = new PriorityLimiter(maxConcurrent);
        this.maxQueue = Math.max(0, maxQueue);
        this.perAgentPerMinute = Math.max(0, perAgentPerMinute);
        this.globalPerMinute = Math.max(0, globalPerMinute);
        this.maxAttempts = Math.max(1, maxAttempts);
        this.retryBackoff = retryBackoff == null || retryBackoff.isNegative() ? Duration.ZERO : retryBackoff;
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
        return limiter.waiting();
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
        if (shed(priority, limiter.waiting(), maxQueue)) {
            record(playerId, purpose, priority, false, null, "shed", false, true, chars);
            return Optional.empty();
        }
        if (!admit()) {
            record(playerId, purpose, priority, false, null, "circuit_open", false, true, chars);
            return Optional.empty();
        }
        long minute = now.getEpochSecond() / 60;
        if ((playerId != null && !agentWindows.computeIfAbsent(playerId, k -> new Window()).take(minute, perAgentPerMinute))
                || !globalWindow.take(minute, globalPerMinute)) {
            releaseProbe();
            record(playerId, purpose, priority, false, null, "budget", false, true, chars);
            return Optional.empty();
        }
        boolean acquired;
        try {
            acquired = limiter.acquire(priority, waitFor(priority));
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            acquired = false;
        }
        if (!acquired) {
            releaseProbe();
            record(playerId, purpose, priority, false, null, "busy", false, true, chars);
            return Optional.empty();
        }
        Instant t0 = clock.instant();
        Optional<String> out = Optional.empty();
        String failure = "no_answer";
        int attempts = priority == Priority.LOW ? 1 : maxAttempts;
        int used = 0;
        try {
            for (int attempt = 1; attempt <= attempts; attempt++) {
                used = attempt;
                try {
                    Optional<String> candidate = call.get();
                    out = candidate == null ? Optional.empty() : candidate;
                    failure = "no_answer";
                } catch (RuntimeException e) {
                    out = Optional.empty();
                    failure = "exception";
                }
                if (out.isPresent() || attempt == attempts) break;
                retries.incrementAndGet();
                if (!pauseBeforeRetry(attempt)) break;
            }
        } finally {
            limiter.release();
        }
        if (used > 1 && out.isPresent()) recoveredByRetry.incrementAndGet();
        if (out.isEmpty()) fallbacks.incrementAndGet();
        outcome(out.isPresent(), failure);
        record(playerId, purpose, priority, out.isPresent(), millis(t0), out.isPresent() ? null : failure, false, false, chars);
        if (key != null && out.isPresent()) {
            if (cache.size() >= MAX_CACHE) cache.entrySet().removeIf(e -> !e.getValue().expiresAt().isAfter(clock.instant()));
            if (cache.size() < MAX_CACHE) cache.put(key, new Entry(out.get(), clock.instant().plus(cacheTtl)));
        }
        return out;
    }

    private boolean pauseBeforeRetry(int attempt) {
        if (retryBackoff.isZero()) return true;
        try {
            Thread.sleep(Math.min(5_000, retryBackoff.toMillis() * attempt));
            return true;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return false;
        }
    }

    // ---------- 장애 차단 ----------

    /** 지금 AI 를 불러도 되나. RULE 이고 쉬는 시간이 끝났으면 시험 호출 하나만 들여보낸다 */
    synchronized boolean admit() {
        Instant now = clock.instant();
        if (mode == Mode.AI) return true;
        if (mode == Mode.RULE && openUntil != null && !now.isBefore(openUntil)) {
            probing = true;
            setMode(Mode.PROBE, "probe", now);
            return true;
        }
        return false;
    }

    /** 시험 호출이 AI 까지 가지 못하고 줄 · 상한에서 멈췄다: 다시 RULE (다음 호출이 또 시험한다) */
    private synchronized void releaseProbe() {
        if (probing) {
            probing = false;
            setMode(Mode.RULE, "probe_skipped", clock.instant());
        }
    }

    /** 실제 호출 결과로 상태를 바꾼다: 성공이면 AI 로 복귀, 연속 실패가 한도를 넘으면 RULE */
    synchronized void outcome(boolean ok, String failure) {
        Instant now = clock.instant();
        if (ok) {
            consecutiveFailures = 0;
            openFor = OPEN_MIN;
            openUntil = null;
            probing = false;
            if (mode != Mode.AI) setMode(Mode.AI, "recovered", now);
            return;
        }
        consecutiveFailures++;
        if (probing) {
            probing = false;
            Duration doubled = openFor.multipliedBy(2);
            openFor = doubled.compareTo(OPEN_MAX) > 0 ? OPEN_MAX : doubled;
            openUntil = now.plus(openFor);
            setMode(Mode.RULE, failure, now);
        } else if (mode == Mode.AI && consecutiveFailures >= TRIP_FAILURES) {
            openUntil = now.plus(openFor);
            setMode(Mode.RULE, failure, now);
        }
    }

    private void setMode(Mode next, String reason, Instant now) {
        if (next != mode) modeSince = now;
        mode = next;
        modeReason = reason;
    }

    public synchronized Mode mode() {
        return mode;
    }

    /** 관측용: 모드 · 이유 · 연속 실패 · 다시 시험할 시각 · 줄 길이 · 분당 상한 */
    public synchronized Map<String, Object> status() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("mode", mode.name());
        m.put("reason", modeReason);
        m.put("since", modeSince);
        m.put("consecutiveFailures", consecutiveFailures);
        m.put("retryAt", openUntil);
        m.put("waiting", limiter.waiting());
        m.put("waitingByPriority", limiter.waitingByPriority());
        m.put("active", limiter.active());
        m.put("maxConcurrent", limiter.maxConcurrent);
        m.put("maxQueue", maxQueue);
        m.put("maxAttempts", maxAttempts);
        m.put("retries", retries.get());
        m.put("recoveredByRetry", recoveredByRetry.get());
        m.put("fallbacks", fallbacks.get());
        m.put("perAgentPerMinute", perAgentPerMinute);
        m.put("globalPerMinute", globalPerMinute);
        return m;
    }

    /** 돈 · 소유권이 바뀌면 그 에이전트의 판단 캐시를 버린다 (옛 상태로 고른 답을 다시 쓰지 않게) */
    public void invalidate(UUID playerId) {
        if (playerId == null) return;
        String prefix = playerId + ":";
        cache.keySet().removeIf(k -> k.startsWith(prefix));
    }

    private int millis(Instant t0) {
        return (int) Math.min(Integer.MAX_VALUE, Duration.between(t0, clock.instant()).toMillis());
    }

    static String key(UUID playerId, String purpose, String system, String user) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            md.update((playerId + "|" + purpose + "|" + system + "|" + user).getBytes(StandardCharsets.UTF_8));
            return playerId + ":" + HexFormat.of().formatHex(md.digest());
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
