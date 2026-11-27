package com.ssafy.seoulisland.identity.auth;

import static org.assertj.core.api.Assertions.assertThat;
import java.time.Duration;
import java.util.HashSet;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.Test;

class AccountStatusCacheTest {
    final Set<UUID> deleted=new HashSet<>();
    final AtomicInteger lookups=new AtomicInteger();
    final AtomicLong now=new AtomicLong(1_000);
    AccountStatusCache cache(Duration ttl) {
        return new AccountStatusCache(id -> { lookups.incrementAndGet(); return deleted.contains(id); },ttl,now::get);
    }
    void advance(Duration d) { now.addAndGet(d.toNanos()); }

    @Test void active_account_is_looked_up_once_within_ttl_and_again_after_it() {
        var cache=cache(Duration.ofSeconds(5)); UUID account=UUID.randomUUID();
        assertThat(cache.deleted(account)).isFalse();
        advance(Duration.ofSeconds(4));
        assertThat(cache.deleted(account)).isFalse();
        assertThat(lookups).hasValue(1);
        advance(Duration.ofSeconds(1));
        assertThat(cache.deleted(account)).isFalse();
        assertThat(lookups).hasValue(2);
    }

    @Test void withdrawal_on_another_server_is_seen_when_ttl_ends() {
        var cache=cache(Duration.ofSeconds(5)); UUID account=UUID.randomUUID();
        assertThat(cache.deleted(account)).isFalse();
        deleted.add(account);
        advance(Duration.ofSeconds(5));
        assertThat(cache.deleted(account)).isTrue();
    }

    @Test void deleted_account_is_never_remembered() {
        var cache=cache(Duration.ofSeconds(5)); UUID account=UUID.randomUUID(); deleted.add(account);
        assertThat(cache.deleted(account)).isTrue();
        assertThat(cache.deleted(account)).isTrue();
        assertThat(lookups).hasValue(2);
        assertThat(cache.size()).isZero();
    }

    @Test void withdrawal_on_this_server_forgets_the_account_at_once() {
        var cache=cache(Duration.ofSeconds(5)); UUID account=UUID.randomUUID(),other=UUID.randomUUID();
        assertThat(cache.deleted(account)).isFalse();
        assertThat(cache.deleted(other)).isFalse();
        deleted.add(account);
        cache.withdrawn(new AccountWithdrawalService.Withdrawn(UUID.randomUUID(),account));
        assertThat(cache.deleted(account)).isTrue();
        assertThat(cache.deleted(other)).isFalse();
        assertThat(lookups).as("the other account stays remembered").hasValue(3);
    }

    @Test void event_without_account_id_is_ignored() {
        var cache=cache(Duration.ofSeconds(5)); UUID account=UUID.randomUUID();
        assertThat(cache.deleted(account)).isFalse();
        cache.withdrawn(new AccountWithdrawalService.Withdrawn(UUID.randomUUID()));
        assertThat(cache.deleted(account)).isFalse();
        assertThat(lookups).hasValue(1);
    }

    @Test void zero_ttl_looks_up_every_time() {
        var cache=cache(Duration.ZERO); UUID account=UUID.randomUUID();
        assertThat(cache.deleted(account)).isFalse();
        assertThat(cache.deleted(account)).isFalse();
        assertThat(lookups).hasValue(2);
        assertThat(cache.size()).isZero();
    }

    @Test void slow_lookup_does_not_extend_the_memory_past_ttl() {
        UUID account=UUID.randomUUID();
        var cache=new AccountStatusCache(id -> { lookups.incrementAndGet(); advance(Duration.ofSeconds(3)); return false; },Duration.ofSeconds(5),now::get);
        assertThat(cache.deleted(account)).isFalse();
        advance(Duration.ofSeconds(2));
        assertThat(cache.deleted(account)).isFalse();
        assertThat(lookups).as("5s after the lookup started").hasValue(2);
    }

    @Test void sweep_drops_only_ended_entries() {
        var cache=cache(Duration.ofSeconds(5)); UUID old=UUID.randomUUID(),fresh=UUID.randomUUID();
        cache.deleted(old);
        advance(Duration.ofSeconds(4));
        cache.deleted(fresh);
        advance(Duration.ofSeconds(1));
        cache.sweep();
        assertThat(cache.size()).isEqualTo(1);
    }
}
