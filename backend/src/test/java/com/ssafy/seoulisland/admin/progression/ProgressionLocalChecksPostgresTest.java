package com.ssafy.seoulisland.admin.progression;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.game.season.GameSeasonService;
import com.ssafy.seoulisland.game.GameCatalog;
import com.ssafy.seoulisland.minigame.MinigameScoreRules;
import com.ssafy.seoulisland.game.season.GameSeasonStandings;
import com.ssafy.seoulisland.game.title.GameTitles;
import com.ssafy.seoulisland.game.title.PlayerTitleService;
import com.ssafy.seoulisland.game.xp.GameMastery;
import com.ssafy.seoulisland.game.xp.GameXpService;
import com.ssafy.seoulisland.game.xp.GameXpService.Award;
import com.ssafy.seoulisland.game.xp.GameXpService.Outcome;
import com.ssafy.seoulisland.support.PostgresInitializer;

/**
 * 3번작업-추가할일 1장 표 중 로컬(테스트 DB)에서 확인 가능한 줄 (#3 칭호 · #4 시즌 강제 종료 · #5 정산 중 재시작 · #6 시즌 보상 ·
 * #7 관리자 화면 API · #10 GAME_XP_ENABLED / GAME_XP_DISABLED_GAMES 환경 변수).
 */
@SpringBootTest(properties = { "GAME_XP_ENABLED=true", "GAME_XP_DISABLED_GAMES=kpop, stairs" })
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class ProgressionLocalChecksPostgresTest {
    @Autowired JdbcClient db;
    @Autowired AdminProgressionService admin;
    @Autowired GameSeasonService seasons;
    @Autowired GameSeasonStandings standings;
    @Autowired PlayerTitleService titles;
    @Autowired GameXpService xp;
    @Autowired PlatformTransactionManager manager;

    UUID player() {
        UUID account = UUID.randomUUID(), id = UUID.randomUUID();
        db.sql("INSERT INTO accounts(id, role, status) VALUES (?, 'USER', 'ACTIVE')").param(account).update();
        db.sql("INSERT INTO players(id, account_id, nickname, coin_balance) VALUES (?, ?, ?, 0)")
                .params(id, account, "l" + id.toString().substring(0, 7)).update();
        return id;
    }

    void run(UUID player, String game, int score, Instant at) {
        assertThat(MinigameScoreRules.valid(GameCatalog.all().get(game), score))
                .as("시즌 보상 픽스처도 게임별 유효 점수여야 한다").isTrue();
        db.sql("""
                INSERT INTO minigame_runs(id, player_id, game_id, seed, started_at, status, submitted_at, score)
                VALUES (?, ?, ?, 1, ?, 'ACCEPTED', ?, ?)
                """).params(UUID.randomUUID(), player, game, utc(at.minusSeconds(60)), utc(at), score).update();
    }

    long coins(UUID player) {
        return db.sql("SELECT coin_balance FROM players WHERE id=?").param(player).query(Long.class).single();
    }

    List<String> seasonCodes(UUID player, int season) {
        return db.sql("SELECT code FROM player_titles WHERE player_id=? AND kind='SEASON' AND season=?").params(player, season).query(String.class).list();
    }

    /** 지금 시즌을 1시간 전에 시작한 것으로 두고, 게임 하나에 주민 n 명이 3판씩 (높은 점수부터) 기록한다. */
    List<UUID> seasonWithPlayers(String game, int n, Instant now) {
        db.sql("UPDATE game_seasons SET starts_at=?, ends_at=? WHERE status='ACTIVE'")
                .params(utc(now.minus(1, ChronoUnit.HOURS)), utc(now.plus(1, ChronoUnit.DAYS))).update();
        List<UUID> out = new ArrayList<>();
        for (int i = 0; i < n; i++) {
            UUID p = player();
            out.add(p);
            for (int k = 0; k < GameSeasonService.MIN_PLAYS; k++)
                run(p, game, GameCatalog.all().get(game).scoreCap() - 1 - i, now.minusSeconds(600 - k));
        }
        return out;
    }

    // #3 칭호: 관리자 adjust 로 Lv 10 · 25 · 50 → 숙련 칭호 3개, 대표 칭호로 고를 수 있다
    @Test
    void 관리자_조정으로_레벨_10_25_50_칭호를_받고_대표_칭호로_고른다() {
        UUID me = player(), operator = player();
        int step = 0;
        for (int level : GameMastery.MILESTONES) {
            int need = GameMastery.xpForLevel(level) - step;
            var change = admin.adjust(operator, me, "factory", need, "칭호 확인 Lv " + level);
            assertThat(change.get("after")).isEqualTo(Map.of("xp", GameMastery.xpForLevel(level), "level", level));
            step = GameMastery.xpForLevel(level);
            String code = GameTitles.code("factory", level);
            assertThat(titles.mine(me).items()).anySatisfy(t -> assertThat(t.code()).isEqualTo(code));
        }
        var mine = titles.mine(me);
        assertThat(mine.items()).filteredOn(t -> t.code().startsWith("game:factory:")).extracting(PlayerTitleService.TitleItem::label)
                .containsExactlyInAnyOrder("공장 견습생", "라인 반장", "로봇 공장장");
        assertThat(titles.choose(me, GameTitles.code("factory", 50)).representative()).isEqualTo("game:factory:50");
        // 관리자 조정분은 시즌 점수에 들어가지 않는다
        assertThat(standings.mine(standings.current(), me)).doesNotContainKey("factory");
    }

    // #4 시즌 강제 종료 → 정산 → 새 시즌 · #6 상위 10% · 챔피언 · 참가 보상(3판 이상)
    @Test
    void 강제_종료하면_정산하고_새_시즌이_열리며_보상이_정확하다() {
        Instant now = Instant.now();
        List<UUID> ps = seasonWithPlayers("parade", 11, now);
        UUID once = player(); // 1판뿐 → 순위표에는 있지만 보상 없음
        run(once, "parade", GameCatalog.all().get("parade").scoreCap(), now.minusSeconds(30));
        UUID operator = player();
        int season = standings.current().id();

        Map<String, Object> ended = admin.forceEnd(operator, season, "로컬 확인: 시즌 강제 종료");
        assertThat(ended.get("season")).isEqualTo(season);
        assertThat(admin.rolloverNow()).isEqualTo(1);
        // 같은 화면에서 다시 누름 (9번 2-c): 이미 끝난 시즌 id 라 새 시즌을 끝내지 않고 409 STALE_VERSION
        assertThatThrownBy(() -> admin.forceEnd(operator, season, "로컬 확인: 두 번 누름"))
                .isInstanceOf(com.ssafy.seoulisland.global.error.ApiV1Exception.class).hasMessageContaining("이미 끝났");
        assertThatThrownBy(() -> admin.forceEnd(operator, null, "로컬 확인: 시즌 번호 없음"))
                .isInstanceOf(com.ssafy.seoulisland.global.error.ApiV1Exception.class);

        assertThat(db.sql("SELECT status FROM game_seasons WHERE id=?").param(season).query(String.class).single()).isEqualTo("ENDED");
        var next = standings.current();
        assertThat(next.id()).isEqualTo(season + 1);
        assertThat(next.endsAt()).isAfter(Instant.now());
        assertThat(db.sql("SELECT count(*) FROM admin_actions WHERE admin_player_id=? AND action='SEASON_FORCE_END'").param(operator)
                .query(Integer.class).single()).isEqualTo(1);

        // 참가 조건 채운 11명 → 상위 10% = 2명 (1위 챔피언 금색 · 2위 상위 10%), 모두 참가 냥
        assertThat(seasonCodes(ps.get(0), season)).containsExactly(GameTitles.seasonCode("parade", season, true));
        assertThat(seasonCodes(ps.get(1), season)).containsExactly(GameTitles.seasonCode("parade", season, false));
        for (int i = 2; i < ps.size(); i++) assertThat(seasonCodes(ps.get(i), season)).isEmpty();
        for (UUID p : ps) assertThat(coins(p)).isEqualTo(GameSeasonService.PARTICIPATION_COINS);
        assertThat(seasonCodes(once, season)).isEmpty();
        assertThat(coins(once)).isZero();
        // 새 시즌에는 지난 기록이 없다
        assertThat(standings.mine(next, ps.get(0))).doesNotContainKey("parade");
    }

    // #5 정산 중 재시작: 일부 줄만 지급된 상태에서 서버 두 대가 동시에 남은 PENDING 을 처리해도 한 번씩만
    @Test
    void 정산_도중_재시작해도_남은_PENDING_만_한_번씩_지급한다() throws Exception {
        Instant now = Instant.now();
        List<UUID> ps = seasonWithPlayers("fashion", 6, now);
        int season = standings.current().id();
        admin.forceEnd(player(), season, "로컬 확인: 정산 중 재시작");
        assertThat(admin.rolloverNow()).isEqualTo(1);
        // 지급 도중 꺼진 것처럼: 뒤의 세 명 줄은 아직 PENDING (각 줄은 자기 트랜잭션이라 냥 · 칭호도 아직 없음)
        List<UUID> unpaid = ps.subList(3, 6);
        for (UUID p : unpaid) {
            db.sql("UPDATE players SET coin_balance=0 WHERE id=?").param(p).update();
            db.sql("DELETE FROM coin_transactions WHERE player_id=?").param(p).update();
            db.sql("DELETE FROM business_operations WHERE actor_player_id=? AND operation_type='GAME_SEASON_REWARD'").param(p).update(); // 같은 트랜잭션이라 멱등 행도 없음
            db.sql("DELETE FROM income_events WHERE player_id=?").param(p).update();
            db.sql("UPDATE game_season_rewards SET status='PENDING', granted_at=NULL WHERE season=? AND player_id=?").params(season, p).update();
        }
        int granted = db.sql("SELECT count(*) FROM game_season_rewards WHERE season=? AND status='GRANTED'").param(season).query(Integer.class).single();

        // 재시작한 서버 두 대가 동시에 정기 작업
        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            Callable<Integer> job = seasons::payPending;
            Future<Integer> a = pool.submit(job), b = pool.submit(job);
            assertThat(a.get() + b.get()).isEqualTo(unpaid.size());
        } finally {
            pool.shutdownNow();
        }
        assertThat(seasons.payPending()).isZero();
        for (UUID p : ps) {
            assertThat(coins(p)).isEqualTo(GameSeasonService.PARTICIPATION_COINS);
            assertThat(db.sql("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='SEASON_REWARD'").param(p).query(Integer.class)
                    .single()).isEqualTo(1);
        }
        assertThat(db.sql("SELECT count(*) FROM game_season_rewards WHERE season=? AND status='GRANTED'").param(season).query(Integer.class).single())
                .isEqualTo(granted + unpaid.size());
        assertThat(seasonCodes(ps.get(0), season)).hasSize(1); // 챔피언 칭호도 한 번
    }

    // #7 관리자 화면 API: 지급 원장 · 시즌 정산 상태 · 실패 보상 재지급
    @Test
    void 관리자는_실패한_보상을_보고_다시_지급한다() {
        Instant now = Instant.now();
        List<UUID> ps = seasonWithPlayers("claw", 5, now);
        int season = standings.current().id();
        UUID operator = player();
        admin.forceEnd(operator, season, "로컬 확인: 관리자 화면");
        admin.rolloverNow();
        UUID victim = ps.get(4);
        db.sql("UPDATE players SET coin_balance=0 WHERE id=?").param(victim).update();
        db.sql("DELETE FROM coin_transactions WHERE player_id=?").param(victim).update();
        db.sql("DELETE FROM business_operations WHERE actor_player_id=? AND operation_type='GAME_SEASON_REWARD'").param(victim).update(); // 실패한 줄은 멱등 행도 되돌아감
        db.sql("""
                UPDATE game_season_rewards SET status='FAILED', attempts=5, last_error='테스트 실패', granted_at=NULL WHERE season=? AND player_id=?
                """).params(season, victim).update();
        db.sql("UPDATE game_seasons SET rewards_done_at=NULL WHERE id=?").param(season).update();

        assertThat(settlement(season)).isEqualTo("FAILED");
        assertThat(admin.failedRewards()).anySatisfy(r -> {
            assertThat(r.get("playerId")).isEqualTo(victim);
            assertThat(r.get("lastError")).isEqualTo("테스트 실패");
        });
        Map<String, Object> retried = admin.retryFailed(operator, "로컬 확인: 재지급");
        assertThat((Integer) retried.get("paid")).isGreaterThanOrEqualTo(1);
        assertThat(coins(victim)).isEqualTo(GameSeasonService.PARTICIPATION_COINS);
        assertThat(settlement(season)).isEqualTo("DONE");
        assertThat(admin.failedRewards()).noneSatisfy(r -> assertThat(r.get("playerId")).isEqualTo(victim));
        assertThat(db.sql("SELECT count(*) FROM admin_actions WHERE admin_player_id=? AND action='SEASON_REWARD_RETRY'").param(operator)
                .query(Integer.class).single()).isEqualTo(1);

        // 지급 원장
        new TransactionTemplate(manager).execute(s -> xp.grant(new Award("TEST", UUID.randomUUID().toString(), victim, "claw", Outcome.COMPLETE, 8,
                null, 10, 60.0)));
        @SuppressWarnings("unchecked")
        var ledger = (List<Map<String, Object>>) admin.ledger(victim, 10).get("ledger");
        assertThat(ledger).anySatisfy(r -> {
            assertThat(r.get("gameId")).isEqualTo("claw");
            assertThat(r.get("xp")).isEqualTo(8);
        });
    }

    @SuppressWarnings("unchecked")
    String settlement(int season) {
        var rows = (List<Map<String, Object>>) admin.seasons().get("seasons");
        return rows.stream().filter(r -> r.get("season").equals(season)).findFirst().map(r -> (String) r.get("settlement")).orElseThrow();
    }

    // #10 환경 변수 GAME_XP_DISABLED_GAMES · GAME_XP_ENABLED 가 실제 설정으로 들어간다
    @Test
    void 환경_변수로_끈_게임만_새_경험치가_멈춘다() {
        UUID me = player();
        var tx = new TransactionTemplate(manager);
        var off = tx.execute(s -> xp.grant(new Award("TEST", UUID.randomUUID().toString(), me, "kpop", Outcome.COMPLETE, 9, null, 10, 120.0)));
        assertThat(off.gained()).isZero();
        assertThat(off.reason()).isEqualTo("disabled");
        var off2 = tx.execute(s -> xp.grant(new Award("TEST", UUID.randomUUID().toString(), me, "stairs", Outcome.COMPLETE, 9, null, 10, 120.0)));
        assertThat(off2.reason()).isEqualTo("disabled");
        var on = tx.execute(s -> xp.grant(new Award("TEST", UUID.randomUUID().toString(), me, "garden", Outcome.COMPLETE, 9, null, 10, 120.0)));
        assertThat(on.gained()).isEqualTo(9);
    }

    static OffsetDateTime utc(Instant t) {
        return t.truncatedTo(ChronoUnit.MICROS).atOffset(ZoneOffset.UTC);
    }
}
