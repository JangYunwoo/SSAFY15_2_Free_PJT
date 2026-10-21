package com.ssafy.seoulisland.voice;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 회원별 보이스 토큰 발급 횟수 제한 (고정 창).
 *
 * <p>전역 {@link com.ssafy.seoulisland.global.ratelimit.RateLimitFilter}(분당 쓰기 60회)보다 좁게
 * 보이스 토큰만 따로 센다. 정상 클라이언트는 켤 때 · 재접속할 때만 받으므로 분당 10회면 넉넉하다.
 * 계수기는 프로세스 메모리에 있다 (백엔드 한 대 전제, RateLimitFilter 와 같음).
 */
final class VoiceRateLimiter {

    private final Map<UUID, Window> windows = new ConcurrentHashMap<>();
    private final int limit;
    private final Duration window;
    private final Clock clock;

    VoiceRateLimiter(int limit, Duration window, Clock clock) {
        this.limit = limit;
        this.window = window;
        this.clock = clock;
    }

    /** 허용하면 0, 막으면 다시 시도할 수 있을 때까지 남은 초 (1 이상) */
    long acquire(UUID playerId) {
        Instant now = clock.instant();
        Window w = windows.compute(playerId, (k, old) ->
                old == null || !now.isBefore(old.startedAt.plus(window)) ? new Window(now) : old);
        synchronized (w) {
            if (w.count >= limit) {
                return Math.max(1, Duration.between(now, w.startedAt.plus(window)).toSeconds());
            }
            w.count++;
            return 0;
        }
    }

    /** 끝난 창 정리 (회원마다 항목이 쌓여 메모리가 새지 않게) */
    void sweep() {
        Instant cutoff = clock.instant().minus(window);
        windows.entrySet().removeIf(e -> e.getValue().startedAt.isBefore(cutoff));
    }

    int size() {
        return windows.size();
    }

    private static final class Window {
        private final Instant startedAt;
        private int count;

        private Window(Instant startedAt) {
            this.startedAt = startedAt;
        }
    }
}
