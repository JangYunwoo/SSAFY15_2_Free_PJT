package com.ssafy.seoulisland.island;

import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * 두 회원이 친구(ACCEPTED)인지 — 같이 타기 요청에서 씀.
 *
 * <p>SocialService 가 이미 Island 를 쓰므로, 섬은 SocialService 대신 이 작은 조회만 쓴다 (순환 의존 피하기).
 * 같은 두 사람 결과는 60초 기억한다. 친구를 끊으면 {@link Island#friendRemoved} 가 바로 지운다.
 */
@Component
class FriendCheck {

    static final long TTL_MS = 60_000;

    private final JdbcClient db;
    private final Map<String, Cached> cache = new ConcurrentHashMap<>();

    private record Cached(boolean friends, long until) {}

    FriendCheck(JdbcClient db) {
        this.db = db;
    }

    boolean friends(UUID a, UUID b) {
        if (a.equals(b)) {
            return false;
        }
        long now = System.currentTimeMillis();
        Cached c = cache.get(key(a, b));
        if (c != null && c.until() > now) {
            return c.friends();
        }
        boolean yes = db.sql("""
                SELECT count(*) FROM friendships
                WHERE LEAST(requester_id, addressee_id) = LEAST(:a, :b) AND GREATEST(requester_id, addressee_id) = GREATEST(:a, :b)
                  AND status = 'ACCEPTED'
                """).param("a", a).param("b", b).query(Integer.class).single() > 0;
        cache.put(key(a, b), new Cached(yes, now + TTL_MS));
        return yes;
    }

    /** 캐시만 봄 (DB 안 감): 친구면 true · 아니면 false · 모르면(없거나 지남) null — 섬 잠금 안에서 씀 */
    Boolean cached(UUID a, UUID b) {
        if (a.equals(b)) {
            return false;
        }
        Cached c = cache.get(key(a, b));
        return c != null && c.until() > System.currentTimeMillis() ? c.friends() : null;
    }

    void forget(UUID a, UUID b) {
        cache.remove(key(a, b));
    }

    private static String key(UUID a, UUID b) {
        return a.compareTo(b) < 0 ? a + ":" + b : b + ":" + a;
    }
}
