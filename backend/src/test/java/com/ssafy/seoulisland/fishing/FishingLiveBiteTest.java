package com.ssafy.seoulisland.fishing;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

import com.ssafy.seoulisland.fishing.FishingMarketService.HookResult;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.support.PostgresInitializer;

/** 낚시 실시간 입질: 입질 시각 숨김 · 서버 가짜 입질 · 처음 당기기 서버 기록 · 일찍/늦게 당기면 달아남 */
@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class FishingLiveBiteTest {
    @Autowired FishingMarketService fishing;
    @Autowired FishingLiveBite live;
    @Autowired FishingPaceGuard guard;
    @Autowired FishingFlags flags;
    @Autowired JdbcTemplate db;
    @Autowired org.springframework.transaction.support.TransactionTemplate tx;
    @MockitoBean Island island;

    FishingPaceGuard.Settings original;

    @BeforeEach
    void on() {
        live.enabled(true);
        original = guard.settings();
        guard.settings(FishingPaceGuardTest.with(original, true));
        flags.set(FishingFlags.FISHING_V2, true, null);
    }

    @AfterEach
    void off() {
        live.enabled(false);
        guard.settings(original);
    }

    private PlayerPrincipal player() {
        UUID account = UUID.randomUUID();
        UUID player = UUID.randomUUID();
        db.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')", account);
        db.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,0)",
                player, account, "l" + player.toString().substring(0, 8));
        when(island.atFishingWorld(account)).thenReturn(true);
        when(island.atNoryangjinMarket(account)).thenReturn(true);
        return new PlayerPrincipal(account, player, "낚시꾼");
    }

    record Cast(UUID id, String challenge, int presses) {}

    private Cast cast(PlayerPrincipal me) {
        var body = fishing.cast(me, "c-" + UUID.randomUUID(), null).body();
        return new Cast(UUID.fromString(body.path("castId").asString()), body.path("challenge").asString(), body.path("hook").path("presses").asInt());
    }

    private HookResult mash(Cast c) {
        return new HookResult(c.presses(), (int) Math.round((c.presses() - 1) * 1000 / 10.0) + 1, c.challenge());
    }

    private static String code(Runnable r) {
        try {
            r.run();
        } catch (ApiProblem e) {
            return e.code();
        }
        return "OK";
    }

    @Test
    void cast_hides_the_bite_time_and_plans_server_nibbles_before_the_bite() {
        PlayerPrincipal me = player();
        var body = fishing.cast(me, "c-" + UUID.randomUUID(), null).body();
        assertThat(body.has("biteInMs")).as("입질 시각을 미리 알려 주지 않음").isFalse();
        assertThat(body.path("liveBite").asBoolean()).isTrue();
        var row = db.queryForMap("""
                SELECT live_bite, EXTRACT(EPOCH FROM bite_at - cast_at) * 1000 AS bite_ms, array_to_string(nibble_ms, ',') AS nibbles
                FROM sea_fish_catches WHERE id=?::uuid""", body.path("castId").asString());
        assertThat(row.get("live_bite")).isEqualTo(true);
        double biteMs = ((Number) row.get("bite_ms")).doubleValue();
        for (String n : ((String) row.get("nibbles")).split(",")) {
            if (n.isBlank()) continue;
            assertThat(Integer.parseInt(n)).isBetween(500, (int) biteMs - 700);
        }
    }

    @Test
    @SuppressWarnings("unchecked")
    void signals_are_pushed_only_to_that_player_at_the_planned_times() throws Exception {
        UUID player = UUID.randomUUID(), castId = UUID.randomUUID();
        var got = new java.util.concurrent.LinkedBlockingQueue<Object[]>();
        // 다른 테스트에서 이미 예약한 입질 신호가 섞여도 이 던지기의 순서만 검증한다.
        live.sender((to, msg) -> {
            if (player.equals(to)) got.add(new Object[] { to, msg });
        });
        try {
            long start = System.nanoTime();
            live.scheduleSignals(player, castId, List.of(40), 120);
            Object[] first = got.poll(3, java.util.concurrent.TimeUnit.SECONDS);
            Object[] second = got.poll(3, java.util.concurrent.TimeUnit.SECONDS);
            assertThat(first).isNotNull();
            assertThat(second).isNotNull();
            assertThat(first[0]).isEqualTo(player);
            assertThat((java.util.Map<Object, Object>) first[1]).containsEntry("t", "fish-bite").containsEntry("kind", "nibble")
                    .containsEntry("castId", castId.toString());
            assertThat((java.util.Map<Object, Object>) second[1]).containsEntry("kind", "bite");
            assertThat((System.nanoTime() - start) / 1_000_000).as("진짜 입질은 정한 시각 뒤에").isGreaterThanOrEqualTo(110);
        } finally {
            live.sender(null);
        }
    }

    @Test
    void pulling_before_the_real_bite_spooks_the_fish_and_it_cannot_be_claimed() {
        PlayerPrincipal me = player();
        Cast c = cast(me);
        assertThat(code(() -> live.hook(me, c.id()))).isEqualTo("FISH_TOO_EARLY");
        // 달아난 기록은 남는다 (커밋)
        assertThat(db.queryForObject("SELECT spook_reason FROM sea_fish_catches WHERE id=?", String.class, c.id())).isEqualTo("EARLY");
        db.update("UPDATE sea_fish_catches SET bite_at=now() - interval '3 seconds', cast_at=now() - interval '12 seconds' WHERE id=?", c.id());
        assertThat(code(() -> live.hook(me, c.id()))).isEqualTo("FISH_SPOOKED");
        assertThat(code(() -> fishing.claim(me, c.id(), "k-" + c.id(), mash(c)))).isEqualTo("FISH_SPOOKED");
        assertThat(live.signal(me.playerId(), c.id()).get("done")).isEqualTo(true);
    }

    @Test
    void claim_without_a_server_recorded_hook_is_rejected() {
        PlayerPrincipal me = player();
        Cast c = cast(me);
        db.update("UPDATE sea_fish_catches SET bite_at=now() - interval '3 seconds', cast_at=now() - interval '12 seconds' WHERE id=?", c.id());
        // 예전처럼 입질 시각 뒤에 바로 끌어올리기만 보내는 프로그램
        assertThat(code(() -> fishing.claim(me, c.id(), "k-" + c.id(), mash(c)))).isEqualTo("FISH_NOT_HOOKED");
    }

    @Test
    void hook_after_the_real_bite_is_recorded_and_claim_must_follow_it_by_the_mash_time() {
        PlayerPrincipal me = player();
        Cast c = cast(me);
        db.update("UPDATE sea_fish_catches SET bite_at=now() - interval '0.6 seconds', cast_at=now() - interval '9 seconds' WHERE id=?", c.id());
        var hooked = live.hook(me, c.id());
        assertThat(hooked.get("hooked")).isEqualTo(true);
        Integer delay = db.queryForObject("SELECT hook_delay_ms FROM sea_fish_catches WHERE id=?", Integer.class, c.id());
        assertThat(delay).isBetween(500, 3000);
        // 같은 당기기 재전송은 그대로 성공 (기록은 처음 것)
        assertThat(live.hook(me, c.id()).get("hooked")).isEqualTo(true);
        assertThat(db.queryForObject("SELECT hook_delay_ms FROM sea_fish_catches WHERE id=?", Integer.class, c.id())).isEqualTo(delay);
        // 당기자마자 연타를 다 했다고 함 (S+ 22번이면 2.1초) → 서버 시계로 아직 그만큼 안 지남
        HookResult slow = new HookResult(c.presses(), 2100 + 1, c.challenge());
        if (c.presses() >= 7) assertThat(code(() -> fishing.claim(me, c.id(), "fast-" + c.id(), slow))).isEqualTo("FISH_CAST_INVALID");
        db.update("UPDATE sea_fish_catches SET hooked_at=now() - interval '2.5 seconds', bite_at=now() - interval '3 seconds' WHERE id=?", c.id());
        assertThat(fishing.claim(me, c.id(), "ok-" + c.id(), mash(c)).status()).isEqualTo(201);
    }

    @Test
    void reaction_time_before_first_press_is_not_counted_again_after_the_hook() {
        PlayerPrincipal me = player();
        Cast c = cast(me);
        // 화면의 hookMs는 입질부터 마지막 연타까지. 첫 반응 1.3초 + 연타 0.8초도 정상이다.
        db.update("""
                UPDATE sea_fish_catches SET grade='A', cast_at=now()-interval '10 seconds',
                    bite_at=now()-interval '2.4 seconds', hooked_at=now()-interval '1.1 seconds', hook_delay_ms=1300
                WHERE id=?
                """, c.id());
        assertThat(fishing.claim(me, c.id(), "reaction-" + c.id(), new HookResult(12, 2101, c.challenge())).status()).isEqualTo(201);
        assertThat(db.queryForObject("SELECT status FROM sea_fish_catches WHERE id=?", String.class, c.id())).isEqualTo("OWNED");
    }

    @Test
    void an_old_bite_does_not_allow_impossibly_fast_mashing_after_the_first_press() {
        PlayerPrincipal me = player();
        Cast c = cast(me);
        tx.executeWithoutResult(status -> {
            // 같은 트랜잭션의 now()로 서버 시계를 고정해 실행 속도에 의존하지 않는다.
            db.update("""
                    UPDATE sea_fish_catches SET grade='A', cast_at=now()-interval '10 seconds',
                        bite_at=now()-interval '2.4 seconds', hooked_at=now()
                    WHERE id=?
                    """, c.id());
            assertThat(code(() -> fishing.claim(me, c.id(), "instant-" + c.id(), new HookResult(12, 2101, c.challenge()))))
                    .isEqualTo("FISH_CAST_INVALID");
            status.setRollbackOnly();
        });
        assertThat(db.queryForObject("SELECT status FROM sea_fish_catches WHERE id=?", String.class, c.id())).isEqualTo("CASTING");
    }

    @Test
    void pulling_long_after_the_bite_is_too_late() {
        PlayerPrincipal me = player();
        Cast c = cast(me);
        db.update("UPDATE sea_fish_catches SET bite_at=now() - interval '20 seconds', cast_at=now() - interval '30 seconds' WHERE id=?", c.id());
        assertThat(code(() -> live.hook(me, c.id()))).isEqualTo("FISH_TOO_LATE");
        assertThat(db.queryForObject("SELECT spook_reason FROM sea_fish_catches WHERE id=?", String.class, c.id())).isEqualTo("LATE");
    }

    @Test
    void another_players_cast_cannot_be_hooked_or_read() {
        PlayerPrincipal owner = player();
        PlayerPrincipal other = player();
        Cast c = cast(owner);
        assertThat(code(() -> live.hook(other, c.id()))).isEqualTo("FISH_CAST_INVALID");
        assertThat(code(() -> live.signal(other.playerId(), c.id()))).isEqualTo("FISH_CAST_NOT_FOUND");
        assertThat(db.queryForObject("SELECT spooked_at IS NULL FROM sea_fish_catches WHERE id=?", Boolean.class, c.id())).isTrue();
    }

    @Test
    void signal_reveals_only_what_already_happened() {
        PlayerPrincipal me = player();
        Cast c = cast(me);
        db.update("UPDATE sea_fish_catches SET nibble_ms='{500,2000}', cast_at=now() - interval '1 second', bite_at=now() + interval '5 seconds' WHERE id=?",
                c.id());
        var before = live.signal(me.playerId(), c.id());
        assertThat(before.get("bite")).isEqualTo(false);
        assertThat(before.get("nibbles")).isEqualTo(1);
        assertThat(before.get("done")).isEqualTo(false);
        db.update("UPDATE sea_fish_catches SET cast_at=now() - interval '8 seconds', bite_at=now() - interval '0.1 seconds' WHERE id=?", c.id());
        var after = live.signal(me.playerId(), c.id());
        assertThat(after.get("bite")).isEqualTo(true);
        assertThat(after.get("nibbles")).isEqualTo(2);
    }

    @Test
    void turning_live_bite_off_brings_back_the_old_flow() {
        live.enabled(false);
        PlayerPrincipal me = player();
        var body = fishing.cast(me, "c-" + UUID.randomUUID(), null).body();
        assertThat(body.path("biteInMs").asLong()).isBetween(4000L, 10000L);
        UUID id = UUID.fromString(body.path("castId").asString());
        db.update("UPDATE sea_fish_catches SET bite_at=now() - interval '4 seconds', cast_at=now() - interval '12 seconds' WHERE id=?", id);
        Cast c = new Cast(id, body.path("challenge").asString(), body.path("hook").path("presses").asInt());
        assertThat(fishing.claim(me, id, "old-" + id, mash(c)).status()).isEqualTo(201);
    }

    @Test
    void nibble_plan_stays_between_half_a_second_and_just_before_the_bite() {
        for (int seed = 0; seed < 200; seed++) {
            java.util.Random r = new java.util.Random(seed);
            long bite = 3500 + r.nextInt(6500);
            List<Integer> plan = FishingLiveBite.planNibbles(bite, r::nextDouble);
            assertThat(plan.size()).isBetween(1, 3);
            int last = -FishingLiveBite.NIBBLE_MS;
            for (int at : plan) {
                assertThat(at).isBetween(500, (int) bite - 700);
                assertThat(at - last).isGreaterThanOrEqualTo(FishingLiveBite.NIBBLE_MS);
                last = at;
            }
        }
        assertThat(FishingLiveBite.planNibbles(1200, () -> 0.5)).as("자리가 없으면 0번").isEmpty();
    }
}
