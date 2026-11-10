package com.ssafy.seoulisland.fishing;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.when;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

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
import com.ssafy.seoulisland.fishing.FishingPaceGuard.Metrics;
import com.ssafy.seoulisland.fishing.FishingPaceGuard.Settings;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.support.PostgresInitializer;

/** 낚시 매크로 방어: 1회용 challenge · 서버 시간 검증 · 속도 경고 · 일시적 쉬어가기 · 자동 해제 */
@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class FishingPaceGuardTest {
    @Autowired FishingMarketService fishing;
    @Autowired FishingPaceGuard guard;
    @Autowired FishingAdminService admin;
    @Autowired FishingFlags flags;
    @Autowired FishCollectionService collection;
    @Autowired JdbcTemplate db;
    @MockitoBean Island island;

    Settings original;

    @BeforeEach
    void requireChallenge() {
        original = guard.settings();
        guard.settings(with(original, true));
        flags.set(FishingFlags.FISHING_V2, true, null);
    }

    @AfterEach
    void restore() {
        guard.settings(original);
    }

    static Settings with(Settings s, boolean requireChallenge) {
        return new Settings(s.enabled(), requireChallenge, s.max10m(), s.max60m(), s.max6h(), s.warn60m(), s.sessionGapMinutes(),
                s.continuousWarnMinutes(), s.continuousMaxMinutes(), s.successSample(), s.successWarnRate(), s.timingSample(),
                s.timingWarnStddevMs(), s.warningMemoryMinutes(), s.cooldownBaseMinutes(), s.cooldownMaxMinutes());
    }

    static Settings defaults() {
        return new Settings(true, true, 60, 320, 900, 160, 10, 120, 240, 40, 0.98, 20, 60, 30, 10, 120);
    }

    private PlayerPrincipal player() {
        UUID account = UUID.randomUUID();
        UUID player = UUID.randomUUID();
        db.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')", account);
        db.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,0)",
                player, account, "g" + player.toString().substring(0, 8));
        when(island.atFishingWorld(account)).thenReturn(true);
        when(island.atNoryangjinMarket(account)).thenReturn(true);
        return new PlayerPrincipal(account, player, "낚시꾼");
    }

    record Cast(UUID id, String challenge, int presses) {}

    private Cast cast(PlayerPrincipal me) {
        var body = fishing.cast(me, "c-" + UUID.randomUUID(), null).body();
        return new Cast(UUID.fromString(body.path("castId").asString()), body.path("challenge").asString(), body.path("hook").path("presses").asInt());
    }

    /** 서버 입질이 4초 전에 왔다고 맞춘다 (연타 · 릴 최소 시간 지남) */
    private void bitten(Cast c) {
        db.update("UPDATE sea_fish_catches SET bite_at=now() - interval '4 seconds', cast_at=now() - interval '12 seconds' WHERE id=?", c.id());
    }

    /** 지난 기록 모두 서버가 잰 반응 간격이 같게 (박자 일정 · bitten() 의 4초와 같음) */
    private void regularTiming(PlayerPrincipal me) {
        db.update("UPDATE sea_fish_catches SET claim_delay_ms=4000 WHERE player_id=?", me.playerId());
    }

    private HookResult mash(Cast c) {
        return new HookResult(c.presses(), (int) Math.round((c.presses() - 1) * 1000 / 10.0) + 1, c.challenge());
    }

    /** 지난 기록 n 마리: i 번째는 (i+1)*stepSeconds 초 전에 낚음 (던지기는 그 10초 전) */
    private void history(PlayerPrincipal me, int n, int stepSeconds) {
        String code = db.queryForObject("SELECT code FROM fish_species ORDER BY rank_order LIMIT 1", String.class);
        for (int i = 0; i < n; i++) {
            int ago = (i + 1) * stepSeconds;
            db.update("""
                    INSERT INTO sea_fish_catches(player_id,species_code,length_cm,status,cast_at,caught_at)
                    VALUES (?,?,10,'OWNED',now() - make_interval(secs => ?),now() - make_interval(secs => ?))
                    """, me.playerId(), code, ago + 10, ago);
        }
    }

    // ------------------------------------------------------------------ challenge · 서버 시간

    @Test
    void normal_pace_catch_succeeds_with_the_server_challenge_and_records_the_timing() {
        PlayerPrincipal me = player();
        Cast c = cast(me);
        assertThat(c.challenge()).hasSizeGreaterThan(20);
        byte[] stored = db.queryForObject("SELECT challenge_hash FROM sea_fish_catches WHERE id=?", byte[].class, c.id());
        assertThat(stored).hasSize(32).isNotEqualTo(c.challenge().getBytes());
        bitten(c);
        var claimed = fishing.claim(me, c.id(), "ok-" + c.id(), mash(c));
        assertThat(claimed.body().path("name").asString()).isNotBlank();
        assertThat(claimed.body().has("pace")).as("정상 속도는 경고 없음").isFalse();
        var row = db.queryForMap("SELECT hook_presses,hook_ms,claim_delay_ms FROM sea_fish_catches WHERE id=?", c.id());
        assertThat(((Number) row.get("hook_presses")).intValue()).isEqualTo(c.presses());
        assertThat(((Number) row.get("claim_delay_ms")).intValue()).isBetween(3500, 10000);
    }

    @Test
    void missing_or_wrong_challenge_does_not_block_the_catch() {
        // 2026-11-10: 낚시는 무조건 잡힌다 — challenge 가 없거나 달라도 거절하지 않는다
        PlayerPrincipal me = player();
        Cast c = cast(me);
        bitten(c);
        assertThat(fishing.claim(me, c.id(), "none-" + c.id(), new HookResult(c.presses(), 2000)).status()).isEqualTo(201);
        Cast wrong = cast(me);
        bitten(wrong);
        assertThat(fishing.claim(me, wrong.id(), "wrong-" + wrong.id(), new HookResult(wrong.presses(), 2000, "guess")).status()).isEqualTo(201);
        Cast old = cast(me);
        db.update("UPDATE sea_fish_catches SET challenge_hash=NULL WHERE id=?", old.id());
        bitten(old);
        assertThat(fishing.claim(me, old.id(), "old-" + old.id()).status()).isEqualTo(201);
    }

    @Test
    void challenge_cannot_be_reused_and_idempotent_retry_returns_the_same_catch() {
        PlayerPrincipal me = player();
        Cast c = cast(me);
        bitten(c);
        String key = "same-" + c.id();
        var first = fishing.claim(me, c.id(), key, mash(c));
        var retry = fishing.claim(me, c.id(), key, mash(c));
        assertThat(retry.body().path("id").asString()).isEqualTo(first.body().path("id").asString());
        assertThat(retry.body().path("lengthCm").asInt()).isEqualTo(first.body().path("lengthCm").asInt());
        assertThat(db.queryForObject("SELECT count(*) FROM sea_fish_catches WHERE player_id=? AND status='OWNED'", Long.class, me.playerId()))
                .isEqualTo(1L);
        // 같은 challenge 로 새 키 → 이미 끌어올린 cast
        assertThatThrownBy(() -> fishing.claim(me, c.id(), "again-" + c.id(), mash(c)))
                .isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "FISH_CAST_INVALID");
    }

    @Test
    void another_players_cast_and_challenge_cannot_be_claimed() {
        PlayerPrincipal owner = player();
        PlayerPrincipal thief = player();
        Cast c = cast(owner);
        bitten(c);
        assertThatThrownBy(() -> fishing.claim(thief, c.id(), "steal-" + c.id(), mash(c)))
                .isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "FISH_CAST_INVALID");
        assertThat(db.queryForObject("SELECT status FROM sea_fish_catches WHERE id=?", String.class, c.id())).isEqualTo("CASTING");
        assertThat(fishing.claim(owner, c.id(), "mine-" + c.id(), mash(c)).status()).isEqualTo(201);
    }

    @Test
    void early_and_late_claims_are_still_landed() {
        // 2026-11-10: 낚시는 무조건 잡힌다 — 서버 시각으로 이르거나 늦어도 거절하지 않는다
        PlayerPrincipal me = player();
        Cast early = cast(me);
        assertThat(fishing.claim(me, early.id(), "early-" + early.id(), mash(early)).status()).isEqualTo(201);
        db.update("UPDATE sea_fish_catches SET cast_at=now() - interval '1 minute' WHERE player_id=?", me.playerId()); // 다시 던지기 3초 제한
        Cast late = cast(me);
        db.update("UPDATE sea_fish_catches SET bite_at=now() - interval '40 seconds', cast_at=now() - interval '50 seconds' WHERE id=?", late.id());
        assertThat(fishing.claim(me, late.id(), "late-" + late.id(), mash(late)).status()).isEqualTo(201);
    }

    @Test
    void concurrent_claims_of_one_cast_give_exactly_one_fish() throws Exception {
        PlayerPrincipal me = player();
        Cast c = cast(me);
        bitten(c);
        int n = 6;
        ExecutorService pool = Executors.newFixedThreadPool(n);
        CountDownLatch start = new CountDownLatch(1);
        try {
            List<Future<Integer>> results = new ArrayList<>();
            for (int i = 0; i < n; i++) {
                String key = "race-" + i + "-" + c.id();
                Callable<Integer> task = () -> {
                    start.await();
                    try {
                        return fishing.claim(me, c.id(), key, mash(c)).status();
                    } catch (ApiProblem e) {
                        return e.status();
                    }
                };
                results.add(pool.submit(task));
            }
            start.countDown();
            int ok = 0;
            for (Future<Integer> f : results) if (f.get() == 201) ok++;
            assertThat(ok).isEqualTo(1);
        } finally {
            pool.shutdownNow();
        }
        assertThat(db.queryForObject("SELECT count(*) FROM sea_fish_catches WHERE player_id=? AND status='OWNED'", Long.class, me.playerId()))
                .isEqualTo(1L);
    }

    // ------------------------------------------------------------------ 속도 제한

    @Test
    void too_fast_repetition_gets_a_cooldown_with_reason_and_release_time_then_recovers_automatically() {
        PlayerPrincipal me = player();
        history(me, 60, 9); // 최근 9분 동안 60마리
        Cast c = cast(me);
        bitten(c);
        var claimed = fishing.claim(me, c.id(), "fast-" + c.id(), mash(c));
        // 이번 물고기는 그대로 준다
        assertThat(claimed.body().path("name").asString()).isNotBlank();
        assertThat(claimed.body().path("pace").path("stage").asString()).isEqualTo("COOLDOWN");
        assertThat(claimed.body().path("pace").path("reasons").toString()).contains("RATE_10M");
        assertThat(claimed.body().path("pace").path("cooldownUntil").asString()).isNotBlank();

        ApiProblem blocked = null;
        try {
            cast(me);
        } catch (ApiProblem e) {
            blocked = e;
        }
        assertThat(blocked).as("쉬는 중에는 던지기 거절").isNotNull();
        assertThat(blocked.status()).isEqualTo(429);
        assertThat(blocked.code()).isEqualTo(FishingPaceGuard.COOLDOWN_CODE);
        assertThat(blocked.getMessage()).contains("10분 동안 너무 많이 낚았어요").contains("부터 다시 던질 수 있어요");
        assertThat(blocked.details()).containsKeys("retryAt", "retryAfterSeconds", "reasons");
        assertThat(((Number) blocked.details().get("retryAfterSeconds")).longValue()).isBetween(500L, 600L);
        assertThat(db.queryForObject("SELECT count(*) FROM fishing_pace_events WHERE player_id=? AND kind='COOLDOWN'", Long.class, me.playerId()))
                .isEqualTo(1L);
        // 가방 · 판매 · 도감은 그대로
        assertThat((List<?>) fishing.inventory(me).get("items")).isNotEmpty();
        assertThat(collection.mine(me.playerId()).get("obtained")).isNotNull();

        // 시간이 지나면 저절로 풀린다 (기록도 정상 속도로 되돌림)
        db.update("UPDATE fishing_pace_state SET cooldown_until=now() - interval '1 second' WHERE player_id=?", me.playerId());
        db.update("UPDATE sea_fish_catches SET caught_at=caught_at - interval '1 hour', cast_at=cast_at - interval '1 hour' WHERE player_id=?", me.playerId());
        Cast next = cast(me);
        bitten(next);
        var after = fishing.claim(me, next.id(), "after-" + next.id(), mash(next));
        assertThat(after.status()).isEqualTo(201);
        assertThat(after.body().path("pace").path("stage").asString("")).isNotEqualTo("COOLDOWN");
    }

    @Test
    void repeated_cooldowns_within_a_day_double_up_to_the_maximum() {
        PlayerPrincipal me = player();
        history(me, 60, 9);
        long[] minutes = new long[3];
        for (int round = 0; round < 3; round++) {
            db.update("UPDATE fishing_pace_state SET cooldown_until=now() - interval '1 second' WHERE player_id=?", me.playerId());
            db.update("UPDATE sea_fish_catches SET cast_at=cast_at - interval '20 seconds' WHERE player_id=? AND cast_at > now() - interval '15 seconds'",
                    me.playerId());
            Cast c = cast(me);
            bitten(c);
            fishing.claim(me, c.id(), "r" + round + "-" + c.id(), mash(c));
            minutes[round] = Math.round(db.queryForObject(
                    "SELECT EXTRACT(EPOCH FROM cooldown_until - now()) / 60 FROM fishing_pace_state WHERE player_id=?", Double.class, me.playerId()));
        }
        assertThat(minutes).containsExactly(10, 20, 40);
        assertThat(db.queryForObject("SELECT cooldown_count FROM fishing_pace_state WHERE player_id=?", Integer.class, me.playerId())).isEqualTo(3);
    }

    @Test
    void suspicious_signals_only_warn_even_if_they_continue() {
        PlayerPrincipal me = player();
        history(me, 170, 20); // 1시간 170마리 (10분 30마리 = 확정 한도 아래), 최근 40번 모두 성공
        regularTiming(me); // 서버가 잰 반응 간격이 매번 같음
        Cast c = cast(me);
        bitten(c);
        var first = fishing.claim(me, c.id(), "w1-" + c.id(), mash(c));
        // 경고는 관리자 기록에만 — 플레이어 화면에는 "쉬어 가세요" 안내를 보내지 않는다 (2026-11-10)
        assertThat(first.body().has("pace")).as("경고는 화면에 안 보냄").isFalse();
        assertThat(db.queryForObject("SELECT reasons FROM fishing_pace_events WHERE player_id=? AND kind='WARN'", String.class, me.playerId()))
                .contains("RATE_60M_HIGH").contains("SUCCESS_HIGH").contains("REGULAR_TIMING");
        // 경고만으로는 던지기를 막지 않는다
        db.update("UPDATE sea_fish_catches SET cast_at=cast_at - interval '20 seconds' WHERE id=?", c.id());
        Cast again = cast(me);
        bitten(again);
        var second = fishing.claim(me, again.id(), "w2-" + again.id(), mash(again));
        assertThat(second.body().has("pace")).isFalse();
        assertThat(db.queryForList("SELECT kind FROM fishing_pace_events WHERE player_id=? ORDER BY id", String.class, me.playerId()))
                .containsExactly("WARN");
        assertThat(cast(me).challenge()).isNotBlank();
    }

    @Test
    void a_legacy_soft_only_cooldown_is_cleared_before_the_first_cast_but_a_hard_cooldown_is_kept() {
        PlayerPrincipal soft = player();
        db.update("""
                INSERT INTO fishing_pace_state(player_id,warned_at,warn_reasons,cooldown_until,cooldown_reasons,
                                               cooldown_count,last_cooldown_at)
                VALUES (?,now(),'SUCCESS_HIGH,REGULAR_TIMING',now() + interval '2 hours',
                        'SUCCESS_HIGH,REGULAR_TIMING',4,now())
                """, soft.playerId());
        assertThat(cast(soft).challenge()).isNotBlank();
        assertThat(db.queryForObject("SELECT cooldown_until IS NULL FROM fishing_pace_state WHERE player_id=?",
                Boolean.class, soft.playerId())).isTrue();
        assertThat(db.queryForObject("SELECT cooldown_count FROM fishing_pace_state WHERE player_id=?",
                Integer.class, soft.playerId())).isZero();

        PlayerPrincipal hard = player();
        db.update("""
                INSERT INTO fishing_pace_state(player_id,cooldown_until,cooldown_reasons,cooldown_count,last_cooldown_at)
                VALUES (?,now() + interval '10 minutes','RATE_10M,SUCCESS_HIGH',1,now())
                """, hard.playerId());
        assertThatThrownBy(() -> cast(hard))
                .isInstanceOf(ApiProblem.class)
                .extracting(e -> ((ApiProblem) e).code())
                .isEqualTo(FishingPaceGuard.COOLDOWN_CODE);
    }

    @Test
    void a_skilled_player_at_a_normal_pace_is_only_warned_never_cooled_down() {
        // 2026-11-10 오탐: 1시간 60마리 · 놓친 적 없음 · 박자 일정 → 쉬어가기였음. 이제 양(많이 · 오래) 신호 없이는 경고까지만
        PlayerPrincipal me = player();
        history(me, 60, 50);
        regularTiming(me);
        for (int round = 0; round < 3; round++) {
            Cast c = cast(me);
            bitten(c);
            var body = fishing.claim(me, c.id(), "skill" + round + "-" + c.id(), mash(c)).body();
            assertThat(body.has("pace")).as("잘하는 사람에게 경고 문구 안 보임").isFalse();
            db.update("UPDATE sea_fish_catches SET cast_at=cast_at - interval '30 seconds' WHERE id=?", c.id());
        }
        assertThat(db.queryForList("SELECT kind FROM fishing_pace_events WHERE player_id=?", String.class, me.playerId()))
                .contains("WARN").doesNotContain("COOLDOWN");
        assertThat(db.queryForObject("SELECT reasons FROM fishing_pace_events WHERE player_id=? AND kind='WARN' ORDER BY id LIMIT 1", String.class, me.playerId()))
                .contains("SUCCESS_HIGH").contains("REGULAR_TIMING");
        Cast next = cast(me); // 던지기도 막히지 않음
        assertThat(next.challenge()).isNotBlank();
    }

    @Test
    void admin_release_lifts_the_cooldown_and_forgets_the_repeat_count() {
        PlayerPrincipal me = player();
        history(me, 60, 9);
        Cast c = cast(me);
        bitten(c);
        assertThat(fishing.claim(me, c.id(), "rel-" + c.id(), mash(c)).body().path("pace").path("stage").asString()).isEqualTo("COOLDOWN");
        assertThat(admin.releasePace(me.playerId(), me.playerId(), "오탐 구제")).containsEntry("changed", true);
        assertThat(db.queryForObject("SELECT cooldown_count FROM fishing_pace_state WHERE player_id=?", Integer.class, me.playerId())).isZero();
        db.update("DELETE FROM sea_fish_catches WHERE player_id=?", me.playerId());
        assertThat(cast(me).challenge()).isNotBlank();
        // 쉬는 중이 아니면 바뀌는 것 없음
        assertThat(admin.releasePace(me.playerId(), me.playerId(), "오탐 구제")).containsEntry("changed", false);
    }

    @Test
    void admin_overview_shows_active_cooldowns_reasons_and_counts_without_tokens() {
        PlayerPrincipal me = player();
        history(me, 60, 9);
        Cast c = cast(me);
        bitten(c);
        fishing.claim(me, c.id(), "adm-" + c.id(), mash(c));
        Map<String, Object> view = guard.overview(500);
        assertThat(view).containsKeys("settings", "active", "events", "last24h", "blockedCastsSinceStart");
        @SuppressWarnings("unchecked")
        var active = (List<Map<String, Object>>) view.get("active");
        var mine = active.stream().filter(a -> me.playerId().equals(a.get("playerId"))).findFirst().orElseThrow();
        assertThat(mine.get("reasonText").toString()).contains("10분 동안 너무 많이 낚았어요");
        assertThat(view.toString()).doesNotContain(c.challenge());
    }

    @Test
    void guard_can_be_switched_off_by_settings() {
        Settings s = guard.settings();
        guard.settings(new Settings(false, false, s.max10m(), s.max60m(), s.max6h(), s.warn60m(), s.sessionGapMinutes(),
                s.continuousWarnMinutes(), s.continuousMaxMinutes(), s.successSample(), s.successWarnRate(), s.timingSample(),
                s.timingWarnStddevMs(), s.warningMemoryMinutes(), s.cooldownBaseMinutes(), s.cooldownMaxMinutes()));
        PlayerPrincipal me = player();
        history(me, 80, 5);
        Cast c = cast(me);
        bitten(c);
        assertThat(fishing.claim(me, c.id(), "off-" + c.id(), new HookResult(c.presses(), mash(c).hookMs())).body().has("pace")).isFalse();
    }

    // ------------------------------------------------------------------ 판정 규칙 (정상 사용자 오탐 · 실제 사례)

    @Test
    void ordinary_players_raise_no_signal() {
        Settings s = defaults();
        // 한 시간 꾸준히 (분당 2마리 = 120마리), 가끔 놓침, 박자 들쭉날쭉
        Metrics casual = new Metrics(20, 120, 400, 70, 40, 35, 20, 380, 20, 420);
        assertThat(FishingPaceGuard.hardReasons(s, casual)).isEmpty();
        assertThat(FishingPaceGuard.softReasons(s, casual)).isEmpty();
        // 아주 빠른 사람이 짧게 몰아서 (10분 55마리), 다 성공 → 의심 신호 1개뿐 = 경고까지만
        Metrics burst = new Metrics(55, 150, 300, 40, 40, 40, 20, 250, 20, 300);
        assertThat(FishingPaceGuard.hardReasons(s, burst)).isEmpty();
        assertThat(FishingPaceGuard.softReasons(s, burst)).containsExactly("SUCCESS_HIGH");
        // 잘하는 사람: 보통 속도 · 다 성공 · 연타 간격이 고름(화면 hookMs 편차 0) · 반응도 꽤 고름 → 쉬어가기 판단에 안 걸림
        Metrics skilled = new Metrics(12, 70, 200, 60, 40, 40, 20, 45, 20, 0);
        assertThat(FishingPaceGuard.softReasons(s, skilled)).containsExactly("SUCCESS_HIGH", "REGULAR_TIMING");
        // 화면 hookMs 만 고른 건 박자 신호가 아님
        Metrics evenMash = new Metrics(12, 70, 200, 60, 40, 30, 20, 300, 20, 0);
        assertThat(FishingPaceGuard.softReasons(s, evenMash)).isEmpty();
    }

    @Test
    void the_reported_macro_pattern_is_caught() {
        Settings s = defaults();
        // 실제 사례: 5시간 785마리, 최고 시간당 194마리, 같은 박자
        Metrics macro = new Metrics(33, 194, 785, 300, 40, 40, 20, 18, 20, 4);
        assertThat(FishingPaceGuard.hardReasons(s, macro)).containsExactly("CONTINUOUS_MAX");
        assertThat(FishingPaceGuard.softReasons(s, macro)).containsExactly("RATE_60M_HIGH", "CONTINUOUS_LONG", "SUCCESS_HIGH", "REGULAR_TIMING");
        // 1시간째: 아직 연속 한도 전이지만 의심 신호 3개 → 경고 뒤 쉬어가기
        Metrics firstHour = new Metrics(33, 194, 194, 60, 40, 40, 20, 18, 20, 4);
        assertThat(FishingPaceGuard.hardReasons(s, firstHour)).isEmpty();
        assertThat(FishingPaceGuard.softReasons(s, firstHour)).hasSizeGreaterThanOrEqualTo(2);
        // API 고속 반복 (UI 없이 8초마다) → 10분 · 60분 확정 한도
        Metrics api = new Metrics(75, 450, 450, 60, 40, 40, 20, 10, 20, 0);
        assertThat(FishingPaceGuard.hardReasons(s, api)).contains("RATE_10M", "RATE_60M");
    }
}
