package com.ssafy.seoulisland.game.xp;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.game.season.GameSeasonStandings;
import com.ssafy.seoulisland.game.xp.GameXpService.Outcome;
import com.ssafy.seoulisland.support.PostgresInitializer;

/** F1 서버 인정 결과 → 공통 숙련 경험치 (판 id 멱등, 미완주 0, 굳은 판만, 자동 소급 없음) · F1 시즌은 카트와 따로. */
@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class F1RaceXpPostgresTest {
    @Autowired JdbcClient db;
    @Autowired F1RaceXp f1;
    @Autowired GameSeasonStandings standings;

    UUID player() {
        UUID account = UUID.randomUUID(), id = UUID.randomUUID();
        db.sql("INSERT INTO accounts(id, role, status) VALUES (?, 'USER', 'ACTIVE')").param(account).update();
        db.sql("INSERT INTO players(id, account_id, nickname, coin_balance) VALUES (?, ?, ?, 0)")
                .params(id, account, "f" + id.toString().substring(0, 7)).update();
        return id;
    }

    UUID race(UUID host, Instant start, Instant end) {
        UUID id = UUID.randomUUID();
        db.sql("INSERT INTO f1_races(id, host_player_id, track_id, created_at, laps, ended_at, fixed_entries) VALUES (?, ?, 'monza', ?, 3, ?, true)")
                .params(id, host, utc(start), utc(end)).update();
        return id;
    }

    void result(UUID race, UUID player, boolean finished, Integer position, int finishers, Instant end) {
        db.sql("""
                INSERT INTO f1_race_results(race_id, player_id, peer_id, track_id, finished, verified_laps, total_time, position, finishers, points, created_at)
                VALUES (?, ?, ?, 'monza', ?, ?, ?, ?, ?, 0, ?)
                """).params(race, player, "p" + player.toString().substring(0, 6), finished, finished ? 3 : 1,
                finished ? new BigDecimal("280.000") : null, position, finishers, utc(end)).update();
    }

    Integer xp(UUID race, UUID player) {
        return db.sql("SELECT xp FROM game_xp_grants WHERE source_type='F1_RACE' AND source_id=? AND player_id=?").params(race.toString(), player)
                .query(Integer.class).optional().orElse(null);
    }

    @Test
    void 서버_인정_결과만_순위대로_한_번_지급하고_미완주는_0() {
        Instant now = Instant.now();
        Instant start = now.minus(6, ChronoUnit.MINUTES), end = now.minusSeconds(60);
        UUID a = player(), b = player(), c = player();
        UUID r = race(a, start, end);
        result(r, a, true, 1, 2, end);
        result(r, b, true, 2, 2, end);
        result(r, c, false, null, 2, end);

        f1.grantSettled(now);
        assertThat(xp(r, a)).isEqualTo(GameMastery.placementXp(1));
        assertThat(xp(r, b)).isEqualTo(GameMastery.placementXp(2));
        assertThat(xp(r, c)).isZero();
        assertThat(db.sql("SELECT reason FROM game_xp_grants WHERE source_type='F1_RACE' AND source_id=? AND player_id=?").params(r.toString(), c)
                .query(String.class).single()).isEqualTo("dnf");
        assertThat(db.sql("SELECT outcome FROM game_xp_grants WHERE source_type='F1_RACE' AND source_id=? AND player_id=?").params(r.toString(), a)
                .query(String.class).single()).isEqualTo("WIN");

        // 다시 돌아도 같은 판은 한 번
        f1.grantSettled(now.plusSeconds(30));
        assertThat(db.sql("SELECT count(*) FROM game_xp_grants WHERE source_type='F1_RACE' AND source_id=?").param(r.toString()).query(Integer.class)
                .single()).isEqualTo(3);
        assertThat(db.sql("SELECT xp FROM player_game_xp WHERE player_id=? AND game_id='f1'").param(a).query(Integer.class).single())
                .isEqualTo(GameMastery.placementXp(1));

        // F1 시즌은 카트(레이싱)와 섞이지 않는 누적형 시즌 id f1 (다른 테스트가 옮겨 둔 시즌 창을 지금으로)
        db.sql("UPDATE game_seasons SET starts_at=?, ends_at=? WHERE status='ACTIVE'")
                .params(utc(now.minus(1, ChronoUnit.DAYS)), utc(now.plus(1, ChronoUnit.DAYS))).update();
        var mine = standings.mine(standings.current(), a);
        assertThat(mine.get("f1").score()).isEqualTo(GameMastery.placementXp(1));
        assertThat(mine).doesNotContainKey("kart");
        assertThat(standings.mine(standings.current(), c)).doesNotContainKey("f1");
    }

    @Test
    void 아직_굳지_않은_판과_오래전_판은_건너뛴다() {
        Instant now = Instant.now();
        UUID p = player();
        Instant justEnded = now.minusSeconds(3);
        UUID fresh = race(p, now.minus(5, ChronoUnit.MINUTES), justEnded);
        result(fresh, p, true, 1, 1, justEnded);
        Instant longAgo = now.minus(2, ChronoUnit.DAYS);
        UUID old = race(p, longAgo.minus(5, ChronoUnit.MINUTES), longAgo);
        result(old, p, true, 1, 1, longAgo);

        f1.grantSettled(now);
        assertThat(xp(fresh, p)).isNull();
        assertThat(xp(old, p)).isNull();
        f1.grantSettled(now.plus(F1RaceXp.SETTLE_DELAY).plusSeconds(1));
        assertThat(xp(fresh, p)).isEqualTo(GameMastery.placementXp(1) / 2); // 혼자 완주 = 절반
        assertThat(xp(old, p)).isNull();
    }

    @Test
    void 경험치_규칙() {
        UUID race = UUID.randomUUID(), me = UUID.randomUUID();
        assertThat(F1RaceXp.award(race, me, true, 1, 3, 300.0).outcome()).isEqualTo(Outcome.WIN);
        assertThat(F1RaceXp.award(race, me, true, 1, 1, 300.0).outcome()).isEqualTo(Outcome.COMPLETE);
        assertThat(F1RaceXp.award(race, me, true, 3, 3, 300.0).xp()).isEqualTo(GameMastery.placementXp(3));
        assertThat(F1RaceXp.award(race, me, false, null, 3, 300.0).xp()).isZero();
        assertThat(F1RaceXp.award(race, me, false, null, 3, 300.0).gameId()).isEqualTo("f1");
        assertThat(F1RaceXp.award(race, me, true, 2, 3, 300.0).sourceId()).isEqualTo(race.toString());
    }

    static OffsetDateTime utc(Instant t) {
        return t.truncatedTo(ChronoUnit.MICROS).atOffset(ZoneOffset.UTC);
    }
}
