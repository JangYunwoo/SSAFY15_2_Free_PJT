package com.ssafy.seoulisland.identity.auth;

import java.time.Duration;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.LongSupplier;
import java.util.function.Predicate;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionalEventListener;

/**
 * "이 계정은 탈퇴하지 않았다"를 잠깐 기억한다 (메모리). {@link AccountStatusFilter} 가 요청마다 DB 에 묻던 것을 줄인다.
 *
 * <p>부하 측정(performance/reports)에서 요청 1건이 DB 연결을 4번 넘게 빌렸고 그중 1번이 이 확인이었다.
 * 연결 풀 대기가 첫 병목이라 빌리는 횟수를 줄인다.
 *
 * <ul>
 *   <li>기억하는 것은 "탈퇴 아님"뿐이다. 탈퇴로 확인된 계정은 기억하지 않고 매번 DB 를 본다 (항상 401).</li>
 *   <li>이 서버에서 탈퇴가 커밋되면 그 계정 기억을 바로 지운다. 탈퇴 때 세션도 함께 지워지므로
 *       ({@link AccountWithdrawalEnforcer}) 이 필터는 "탈퇴와 동시에 만들어진 세션"을 잡는 안전망이다.</li>
 *   <li>다른 서버에서 탈퇴한 경우 이 서버의 기억은 길어야 ttl(기본 5초) 뒤에 끝난다 —
 *       그 서버들이 세션을 치우는 주기(5초)와 같은 크기다.</li>
 *   <li>ttl 을 0 으로 두면 기억하지 않고 예전처럼 요청마다 DB 를 본다 (ACCOUNT_STATUS_CACHE_TTL=0s, 되돌리기 스위치).</li>
 * </ul>
 */
@Component
class AccountStatusCache {
    private static final String DELETED_SQL = "SELECT EXISTS(SELECT 1 FROM accounts WHERE id=? AND status='DELETED')";

    private final Predicate<UUID> deletedInDb;
    private final long ttlNanos;
    private final LongSupplier nanoClock;
    /** 계정 → "탈퇴 아님"을 믿어도 되는 마지막 시각 (nanoTime) */
    private final ConcurrentHashMap<UUID, Long> activeUntil = new ConcurrentHashMap<>();

    @Autowired
    AccountStatusCache(JdbcClient db, @Value("${app.auth.account-status-cache-ttl:5s}") Duration ttl) {
        this(account -> db.sql(DELETED_SQL).param(account).query(Boolean.class).single(), ttl, System::nanoTime);
    }

    AccountStatusCache(Predicate<UUID> deletedInDb, Duration ttl, LongSupplier nanoClock) {
        this.deletedInDb = deletedInDb;
        this.ttlNanos = ttl == null || ttl.isNegative() ? 0 : ttl.toNanos();
        this.nanoClock = nanoClock;
    }

    /** 탈퇴한 계정인가. 최근에 "아님"을 확인했으면 DB 를 보지 않는다. */
    boolean deleted(UUID accountId) {
        if (ttlNanos > 0) {
            Long until = activeUntil.get(accountId);
            if (until != null && until - nanoClock.getAsLong() > 0) return false;
        }
        // 확인을 시작한 시각부터 센다 — DB 가 느려도 기억이 ttl 보다 오래 가지 않는다
        long asked = nanoClock.getAsLong();
        boolean deleted = deletedInDb.test(accountId);
        if (deleted || ttlNanos == 0) activeUntil.remove(accountId);
        else activeUntil.put(accountId, asked + ttlNanos);
        return deleted;
    }

    void evict(UUID accountId) {
        if (accountId != null) activeUntil.remove(accountId);
    }

    /** 이 서버에서 탈퇴가 커밋된 직후: 다음 요청은 DB 를 다시 본다. */
    @TransactionalEventListener
    void withdrawn(AccountWithdrawalService.Withdrawn e) {
        evict(e.accountId());
    }

    /** 끝난 기억을 치운다 (한 번 다녀간 계정이 메모리에 계속 남지 않게). */
    @Scheduled(fixedDelay = 60000, initialDelay = 60000)
    void sweep() {
        long now = nanoClock.getAsLong();
        activeUntil.values().removeIf(until -> until - now <= 0);
    }

    int size() {
        return activeUntil.size();
    }
}
