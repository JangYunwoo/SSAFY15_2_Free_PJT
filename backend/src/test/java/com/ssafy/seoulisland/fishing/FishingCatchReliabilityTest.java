package com.ssafy.seoulisland.fishing;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;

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

import tools.jackson.databind.json.JsonMapper;

import com.ssafy.seoulisland.fishing.FishingMarketService.HookResult;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.support.PostgresInitializer;

/**
 * 2026-11-10 핫픽스: 정상 포획이 FISH_CAST_INVALID 로 거절되던 문제 · 매크로 의심처럼 들리던 문구.
 * 정상 포획 · 지연 뒤 같은 요청 재전송 · 중복 지급 방지 · 잘못된 castId · challenge 누락 · 실제 쉬어가기.
 */
@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class FishingCatchReliabilityTest {
    @Autowired FishingMarketService fishing;
    @Autowired FishingLiveBite live;
    @Autowired FishingPaceGuard guard;
    @Autowired FishingFlags flags;
    @Autowired JdbcTemplate db;
    @Autowired tools.jackson.databind.json.JsonMapper json;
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
                player, account, "r" + player.toString().substring(0, 8));
        when(island.atFishingWorld(account)).thenReturn(true);
        when(island.atNoryangjinMarket(account)).thenReturn(true);
        return new PlayerPrincipal(account, player, "낚시꾼");
    }

    record Cast(UUID id, String challenge, int presses) {}

    private Cast cast(PlayerPrincipal me) {
        var body = fishing.cast(me, "c-" + UUID.randomUUID(), null).body();
        return new Cast(UUID.fromString(body.path("castId").asString()), body.path("challenge").asString(), body.path("hook").path("presses").asInt());
    }

    /** 모든 등급 표가 받는 연타 결과: 2.15초 (S+ 22번도 가능 · 가장 짧은 제한 2.2초 + 여유 안) */
    private static HookResult mash(Cast c) {
        return new HookResult(c.presses(), 2150, c.challenge());
    }

    /**
     * 사람의 손: 화면에 "!" 가 뜬 뒤 reactionMs 뒤에 첫 누름이 서버에 닿고(hooked_at), "!" 로부터 2.15초에 연타를 끝냄.
     * claim 은 지금 도착 → 입질은 2.15초 + 조금 전, 첫 누름은 그보다 reactionMs 뒤.
     */
    private void humanTiming(Cast c, int reactionMs) {
        db.update("""
                UPDATE sea_fish_catches SET cast_at=now() - interval '10 seconds', bite_at=now() - interval '2.2 seconds',
                       hooked_at=now() - interval '2.2 seconds' + make_interval(secs => ? / 1000.0), hook_delay_ms=?
                WHERE id=?""", reactionMs, reactionMs, c.id());
    }

    private static ApiProblem problem(Runnable r) {
        try {
            r.run();
        } catch (ApiProblem e) {
            return e;
        }
        throw new AssertionError("expected ApiProblem");
    }

    // 금지 문구는 조각으로 적는다 (저장소 전체 검색에서 이 테스트도 0건이 되게)
    private static final String[] BANNED = { "기록을 " + "확인할 수 없어요", "기록을 " + "찾을 수 없어요", "비정상적인 " + "낚시",
            "매크로가 " + "의심", "유효하지 않은 " + "기록", "검증에 " + "실패" };

    private static void friendly(ApiProblem e) {
        assertThat(e.getMessage()).isEqualTo(FishingLiveBite.LOST_MESSAGE);
        for (String banned : BANNED) assertThat(e.getMessage()).doesNotContain(banned);
    }

    private int owned(PlayerPrincipal me) {
        return db.queryForObject("SELECT count(*) FROM sea_fish_catches WHERE player_id=? AND status='OWNED'", Integer.class, me.playerId());
    }

    @Test
    void a_normal_catch_with_a_slow_first_press_is_landed() {
        PlayerPrincipal me = player();
        Cast c = cast(me);
        // 반응 0.8초: 예전에는 정상 사용자가 FISH_CAST_INVALID 로 거절됐다
        humanTiming(c, 800);
        var claimed = fishing.claim(me, c.id(), "fish-claim:" + c.id(), mash(c));
        assertThat(claimed.status()).isEqualTo(201);
        assertThat(claimed.body().path("name").asString()).isNotBlank();
        assertThat(owned(me)).isEqualTo(1);
    }

    @Test
    void any_timing_challenge_or_mash_value_still_lands_the_fish() {
        // 2026-11-10: 낚시는 무조건 잡힌다 (매크로는 다른 방식으로 막음)
        PlayerPrincipal me = player();
        Cast early = cast(me); // 입질 전 바로
        assertThat(fishing.claim(me, early.id(), "k1-" + early.id(), mash(early)).status()).isEqualTo(201);
        db.update("UPDATE sea_fish_catches SET cast_at=now() - interval '1 minute' WHERE player_id=?", me.playerId()); // 다시 던지기 3초 제한
        Cast noChallenge = cast(me);
        assertThat(fishing.claim(me, noChallenge.id(), "k2-" + noChallenge.id(), new HookResult(1, 50)).status()).isEqualTo(201);
        db.update("UPDATE sea_fish_catches SET cast_at=now() - interval '1 minute' WHERE player_id=?", me.playerId()); // 다시 던지기 3초 제한
        Cast old = cast(me);
        db.update("UPDATE sea_fish_catches SET cast_at=now() - interval '6 minutes', bite_at=now() - interval '5 minutes' WHERE id=?", old.id());
        assertThat(fishing.claim(me, old.id(), "k3-" + old.id(), null).status()).isEqualTo(201);
        assertThat(owned(me)).isEqualTo(3);
    }

    @Test
    void the_same_request_resent_after_a_delay_or_refresh_lands_only_once() {
        PlayerPrincipal me = player();
        Cast c = cast(me);
        String key = "fish-claim:" + c.id();
        humanTiming(c, 300);
        var first = fishing.claim(me, c.id(), key, mash(c));
        assertThat(first.status()).isEqualTo(201);
        // 응답을 못 받아(또는 새로고침 뒤) 같은 요청을 또 보냄 → 같은 물고기, 한 마리만
        var again = fishing.claim(me, c.id(), key, mash(c));
        assertThat(again.status()).isEqualTo(first.status());
        // 최초 valueToTree의 LongNode와 jsonb에서 읽은 IntNode 같은 내부 타입 대신 실제 응답 JSON을 비교한다.
        assertThat(json.readTree(again.body().toString())).isEqualTo(json.readTree(first.body().toString()));
        assertThat(owned(me)).isEqualTo(1);
        // 다른 키로 같은 castId 를 또 끌어올려도 두 번 생기지 않는다
        ApiProblem twice = problem(() -> fishing.claim(me, c.id(), "other-" + c.id(), mash(c)));
        assertThat(twice.code()).isEqualTo("FISH_CAST_INVALID");
        friendly(twice);
        assertThat(owned(me)).isEqualTo(1);
    }

    @Test
    void unknown_cast_ids_get_the_connection_message_not_a_suspicion() {
        PlayerPrincipal me = player();
        ApiProblem unknown = problem(() -> fishing.claim(me, UUID.randomUUID(), "k-" + UUID.randomUUID(), new HookResult(4, 2150, "x")));
        assertThat(unknown.code()).isEqualTo("FISH_CAST_INVALID");
        friendly(unknown);
        ApiProblem hookUnknown = problem(() -> live.hook(me, UUID.randomUUID()));
        assertThat(hookUnknown.code()).isEqualTo("FISH_CAST_INVALID");
        friendly(hookUnknown);
        ApiProblem signalUnknown = problem(() -> live.signal(me.playerId(), UUID.randomUUID()));
        assertThat(signalUnknown.code()).isEqualTo("FISH_CAST_NOT_FOUND");
        friendly(signalUnknown);
        // 다른 사람의 castId 는 낚을 수 없다
        PlayerPrincipal other = player();
        db.update("UPDATE sea_fish_catches SET cast_at=now() - interval '1 minute' WHERE player_id=?", me.playerId()); // 다시 던지기 3초 제한
        Cast mine = cast(me);
        assertThat(problem(() -> fishing.claim(other, mine.id(), "steal-" + mine.id(), mash(mine))).code()).isEqualTo("FISH_CAST_INVALID");
    }

    @Test
    void only_a_real_cooldown_says_to_rest_and_when_to_come_back() {
        PlayerPrincipal me = player();
        db.update("""
                INSERT INTO fishing_pace_state(player_id,cooldown_until,cooldown_reasons) VALUES (?, now() + interval '10 minutes', 'RATE_10M')
                ON CONFLICT (player_id) DO UPDATE SET cooldown_until=EXCLUDED.cooldown_until, cooldown_reasons=EXCLUDED.cooldown_reasons""",
                me.playerId());
        ApiProblem rest = problem(() -> cast(me));
        assertThat(rest.code()).isEqualTo(FishingPaceGuard.COOLDOWN_CODE);
        assertThat(rest.getMessage()).contains("쉬어").contains("다시 던질 수 있어요");
        assertThat(rest.details()).isNotNull();
    }
}
