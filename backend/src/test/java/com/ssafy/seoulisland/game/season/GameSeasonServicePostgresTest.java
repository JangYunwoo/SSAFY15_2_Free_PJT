package com.ssafy.seoulisland.game.season;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.game.title.PlayerTitleService;
import com.ssafy.seoulisland.minigame.MinigameService;
import com.ssafy.seoulisland.support.PostgresInitializer;

/** 게임 시즌: 서버 인정 기록만 순위 · 상위 10% / 1위 칭호 · 참가 하한 · 정산 한 번만 · 시즌 랭킹. */
@Tag("postgres")
@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class GameSeasonServicePostgresTest {
    @Autowired JdbcClient db;
    @Autowired GameSeasonService seasons;
    @Autowired GameSeasonStandings standings;
    @Autowired PlayerTitleService titles;
    @Autowired MinigameService minigames;

    Instant start;
    int season;

    /** 지금 시즌을 다른 테스트 기록과 겹치지 않는 지난 4주 창으로 옮긴다. */
    @BeforeEach
    void pastSeason() {
        start = Instant.parse("1990-01-01T00:00:00Z").plus(ThreadLocalRandom.current().nextInt(0, 10_000), ChronoUnit.DAYS);
        db.sql("UPDATE game_seasons SET starts_at=?, ends_at=? WHERE status='ACTIVE'")
                .params(utc(start), utc(start.plus(GameSeasonService.LENGTH))).update();
        season = standings.current().id();
    }

    UUID player() {
        UUID account = UUID.randomUUID(), id = UUID.randomUUID();
        db.sql("INSERT INTO accounts(id, role, status) VALUES (?, 'USER', 'ACTIVE')").param(account).update();
        db.sql("INSERT INTO players(id, account_id, nickname, coin_balance) VALUES (?, ?, ?, 0)")
                .params(id, account, "s" + id.toString().substring(0, 7)).update();
        return id;
    }

    void run(UUID player, String game, int score, String status, Instant at) {
        db.sql("""
                INSERT INTO minigame_runs(id, player_id, game_id, seed, started_at, status, submitted_at, score)
                VALUES (?, ?, ?, 1, ?, ?, ?, ?)
                """).params(UUID.randomUUID(), player, game, utc(at.minusSeconds(60)), status, utc(at), score).update();
    }

    List<String> codes(UUID player) {
        return db.sql("SELECT code FROM player_titles WHERE player_id=? AND kind='SEASON'").param(player).query(String.class).list();
    }

    int results(String game) {
        return db.sql("SELECT count(*) FROM game_season_results WHERE season=? AND game_id=?").params(season, game).query(Integer.class).single();
    }

    @Test
    void 상위_10퍼센트는_시즌_칭호_1위는_금색_챔피언_칭호() {
        Instant mid = start.plus(3, ChronoUnit.DAYS);
        List<UUID> fish = new ArrayList<>();
        for (int i = 0; i < 12; i++) {
            UUID p = player();
            fish.add(p);
            run(p, "fish", 1000 - i * 10, "ACCEPTED", mid);
            run(p, "fish", 5, "ACCEPTED", mid.plusSeconds(10)); // 주민마다 최고 기록 하나
            run(p, "fish", 6, "ACCEPTED", mid.plusSeconds(20)); // 최소 참가 3판
        }
        UUID cheater = player();
        run(cheater, "fish", 99_999, "REJECTED", mid); // 거절된 판 · 옛 기록 · 시즌 밖 기록은 세지 않는다
        run(cheater, "fish", 99_999, "LEGACY", mid);
        run(cheater, "fish", 99_999, "ACCEPTED", start.minusSeconds(1));
        run(cheater, "fish", 99_999, "ACCEPTED", start.plus(GameSeasonService.LENGTH));

        assertThat(seasons.rollover(Instant.now())).isEqualTo(1);

        assertThat(results("fish")).isEqualTo(12);
        // 12명 → 상위 10% = 2명: 1위 챔피언(금색), 2위 시즌 한정 칭호, 3위 없음
        assertThat(titles.mine(fish.get(0)).items()).singleElement().satisfies(t -> {
            assertThat(t.code()).isEqualTo("season:fish:" + season + ":champion");
            assertThat(t.label()).isEqualTo("S" + season + " 이번 시즌 월척왕");
            assertThat(t.color()).isEqualTo(GameSeasonService.CHAMPION_COLOR);
            assertThat(t.kind()).isEqualTo("SEASON");
            assertThat(t.season()).isEqualTo(season);
        });
        assertThat(titles.mine(fish.get(1)).items()).singleElement().satisfies(t -> {
            assertThat(t.code()).isEqualTo("season:fish:" + season + ":top10");
            assertThat(t.label()).isEqualTo("S" + season + " 낚시 상위 10%");
            assertThat(t.color()).isNull();
        });
        assertThat(codes(fish.get(2))).isEmpty();
        assertThat(codes(cheater)).isEmpty();
    }

    @Test
    void 시즌도_상한_초과_기록을_제외하고_정상_기록과_참가_횟수만_집계한다() {
        Instant mid = start.plus(2, ChronoUnit.DAYS);
        UUID mixed = player(), invalidOnly = player(), champion = player();
        run(mixed, "homerun", 650, "ACCEPTED", mid);
        run(mixed, "homerun", 10_000, "ACCEPTED", mid.plusSeconds(1));
        run(mixed, "homerun", 751, "ACCEPTED", mid.plusSeconds(2));
        run(invalidOnly, "homerun", 10_000, "ACCEPTED", mid);
        run(invalidOnly, "removed_game", 100, "ACCEPTED", mid);
        run(champion, "homerun", 750, "ACCEPTED", mid);
        var top = standings.top(standings.current(), "homerun", 50);
        assertThat(top).extracting(GameSeasonStandings.Standing::playerId).containsExactly(champion, mixed);
        assertThat(top).extracting(GameSeasonStandings.Standing::score).containsExactly(750,650);
        assertThat(top).allSatisfy(row -> { assertThat(row.plays()).isEqualTo(1); assertThat(row.total()).isEqualTo(2); });
        assertThat(standings.mine(standings.current(), invalidOnly)).isEmpty();
        assertThat(minigames.ranking("homerun", 50, mixed, "season").me().score()).isEqualTo(650);
    }

    @Test
    void 참가_주민이_하한보다_적은_게임은_칭호를_주지_않는다() {
        Instant mid = start.plus(1, ChronoUnit.DAYS);
        List<UUID> few = new ArrayList<>();
        for (int i = 0; i < GameSeasonService.MIN_PARTICIPANTS - 1; i++) {
            UUID p = player();
            few.add(p);
            run(p, "homerun", 500 - i, "ACCEPTED", mid);
        }
        assertThat(seasons.rollover(Instant.now())).isEqualTo(1);
        assertThat(results("homerun")).isEqualTo(GameSeasonService.MIN_PARTICIPANTS - 1);
        for (UUID p : few) assertThat(codes(p)).isEmpty();
    }

    @Test
    void 정산은_한_번만_하고_다음_시즌은_지금을_담는다() {
        Instant mid = start.plus(2, ChronoUnit.DAYS);
        List<UUID> players = new ArrayList<>();
        for (int i = 0; i < GameSeasonService.MIN_PARTICIPANTS; i++) {
            UUID p = player();
            players.add(p);
            run(p, "bug", 300 - i, "ACCEPTED", mid);
            run(p, "bug", 1, "ACCEPTED", mid.plusSeconds(5));
            run(p, "bug", 1, "ACCEPTED", mid.plusSeconds(9));
        }
        Instant now = Instant.now();
        assertThat(seasons.rollover(now)).isEqualTo(1);
        assertThat(seasons.rollover(now)).isZero();
        assertThat(seasons.rollover(now.plusSeconds(60))).isZero();
        // 5명 → 1위만 (챔피언), 두 번 불러도 하나
        assertThat(codes(players.get(0))).containsExactly("season:bug:" + season + ":champion");
        assertThat(codes(players.get(1))).isEmpty();
        assertThat(results("bug")).isEqualTo(5);

        assertThat(db.sql("SELECT status FROM game_seasons WHERE id=?").param(season).query(String.class).single()).isEqualTo("ENDED");
        var next = standings.current();
        assertThat(next.id()).isEqualTo(season + 1);
        assertThat(next.startsAt()).isBeforeOrEqualTo(now);
        assertThat(next.endsAt()).isAfter(now);
        assertThat(Duration.between(next.startsAt(), next.endsAt())).isEqualTo(GameSeasonService.LENGTH);
    }

    @Test
    void 시즌_랭킹은_이번_시즌_인정_기록만_보인다() {
        Instant now = Instant.now();
        db.sql("UPDATE game_seasons SET starts_at=?, ends_at=? WHERE status='ACTIVE'")
                .params(utc(now.minus(1, ChronoUnit.DAYS)), utc(now.plus(1, ChronoUnit.DAYS))).update();
        UUID me = player();
        run(me, "garden", 77, "ACCEPTED", now.minusSeconds(30));
        run(me, "garden", 1900, "ACCEPTED", now.minus(3, ChronoUnit.DAYS)); // 지난 시즌 기록

        var ranking = minigames.ranking("garden", 10, me, "season");
        assertThat(ranking.period()).isEqualTo("season");
        assertThat(ranking.season()).isEqualTo(season);
        assertThat(ranking.me()).isNotNull();
        assertThat(ranking.me().score()).isEqualTo(77);
        assertThat(minigames.ranking("garden", 10, me).me().score()).isEqualTo(1900);
        assertThat(standings.mine(standings.current(), me).get("garden").rank()).isEqualTo(ranking.me().rank());
    }

    long coins(UUID player) {
        return db.sql("SELECT coin_balance FROM players WHERE id=?").param(player).query(Long.class).single();
    }

    @Test
    void 최소_참가를_못_채우면_상위여도_보상이_없고_참가_보상은_한_번() {
        Instant mid = start.plus(4, ChronoUnit.DAYS);
        UUID lucky = player(); // 한 판 최고 점수지만 1판뿐
        run(lucky, "catchball", 1800, "ACCEPTED", mid);
        List<UUID> regulars = new ArrayList<>();
        for (int i = 0; i < GameSeasonService.MIN_PARTICIPANTS; i++) {
            UUID p = player();
            regulars.add(p);
            for (int k = 0; k < GameSeasonService.MIN_PLAYS; k++) run(p, "catchball", 100 - i, "ACCEPTED", mid.plusSeconds(k));
        }
        assertThat(seasons.rollover(Instant.now())).isEqualTo(1);
        // 참가 조건 채운 사람 중 1위가 챔피언, 1판짜리는 순위표에는 있어도 보상 없음
        assertThat(codes(lucky)).isEmpty();
        assertThat(coins(lucky)).isZero();
        assertThat(codes(regulars.getFirst())).containsExactly("season:catchball:" + season + ":champion");
        for (UUID p : regulars) assertThat(coins(p)).isEqualTo(GameSeasonService.PARTICIPATION_COINS);
        assertThat(db.sql("SELECT plays FROM game_season_results WHERE season=? AND player_id=?").params(season, lucky).query(Integer.class).single())
                .isEqualTo(1);

        // 이미 준 줄이 (상태만) PENDING 으로 되돌아가도 냥은 두 번 나가지 않는다 (13번 10장 #3: 멱등 행 game-season:{줄 id})
        UUID second = regulars.get(1);
        db.sql("UPDATE game_season_rewards SET status='PENDING' WHERE season=? AND player_id=? AND kind='PARTICIPATION'").params(season, second).update();
        assertThat(seasons.payPending()).isEqualTo(1);
        assertThat(coins(second)).isEqualTo(GameSeasonService.PARTICIPATION_COINS);
        assertThat(db.sql("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='SEASON_REWARD'").param(second).query(Integer.class).single())
                .as("시즌 참가 냥은 SEASON_REWARD 한 줄").isEqualTo(1);
        assertThat(db.sql("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='GAME_REWARD'").param(second).query(Integer.class).single())
                .as("게임 보상 하루 한도를 잡아먹지 않음").isZero();
        assertThat(db.sql("SELECT count(*) FROM income_events WHERE player_id=? AND content_key='MINIGAME' AND fatigue_bps=10000").param(second).query(Integer.class).single())
                .as("수입 원장 한 건 (반복 감소 없음)").isEqualTo(1);
        assertThat(db.sql("SELECT count(*) FROM player_activity_days WHERE player_id=?").param(second).query(Integer.class).single())
                .as("예약 작업 지급은 활동일이 아니다").isZero();
        assertThat(coins(regulars.getFirst())).isEqualTo(GameSeasonService.PARTICIPATION_COINS);
        assertThat(seasons.payPending()).isZero();
        assertThat(db.sql("SELECT rewards_done_at IS NOT NULL FROM game_seasons WHERE id=?").param(season).query(Boolean.class).single()).isTrue();
        // 영구 숙련은 시즌 정산이 건드리지 않는다
        assertThat(db.sql("SELECT count(*) FROM player_game_xp WHERE player_id=?").param(regulars.getFirst()).query(Integer.class).single()).isZero();
    }

    void grant(UUID player, String game, int xp, String source, Instant at) {
        db.sql("""
                INSERT INTO game_xp_grants(id, source_type, source_id, player_id, game_id, xp, outcome, created_at)
                VALUES (?, 'TEST', ?, ?, ?, ?, 'COMPLETE', ?)
                """).params(UUID.randomUUID(), source, player, game, xp, utc(at)).update();
    }

    @Test
    void 누적형_게임은_시즌_인정_경험치_합_동점은_먼저_달성한_순() {
        UUID a = player(), b = player(), c = player();
        Instant t = start.plus(1, ChronoUnit.DAYS);
        grant(a, "battleroyale", 20, "m1", t);
        grant(a, "battleroyale", 10, "m2", t.plusSeconds(60));
        grant(b, "battleroyale", 30, "m3", t.plusSeconds(30)); // 같은 30점, 먼저 달성
        grant(c, "battleroyale", 0, "m4", t); // 이탈 · 잠수 0 은 시즌에 안 들어감
        grant(c, "battleroyale", 99, "old", start.minus(1, ChronoUnit.DAYS)); // 지난 시즌
        var top = standings.top(standings.current(), "battleroyale", 10);
        assertThat(top).extracting(GameSeasonStandings.Standing::playerId).containsExactly(b, a);
        assertThat(top).extracting(GameSeasonStandings.Standing::score).containsExactly(30, 30);
        assertThat(top.get(1).plays()).isEqualTo(2);
        assertThat(top.getFirst().total()).isEqualTo(2);
        // 기록형은 그대로 최고 점수, 판 수는 인정 판 전부
        run(a, "garden", 50, "ACCEPTED", t);
        run(a, "garden", 80, "ACCEPTED", t.plusSeconds(10));
        var garden = standings.mine(standings.current(), a).get("garden");
        assertThat(garden.score()).isEqualTo(80);
        assertThat(garden.plays()).isEqualTo(2);
    }

    void match(UUID player, UUID matchId, String result, int seasonScore, Instant at) {
        db.sql("""
                INSERT INTO soccer_match_results(match_id, player_id, team, result, goals, tackles, team_score, other_score, humans, season_score, created_at)
                VALUES (?, ?, 'B', ?, 0, 0, 1, 0, 6, ?, ?)
                """).params(matchId, player, result, seasonScore, utc(at)).update();
    }

    @Test
    void 축구_방_경기는_미니게임과_다른_시즌_id_로_정상_참가_점수만_누적되고_칭호를_받는다() {
        Instant t = start.plus(2, ChronoUnit.DAYS);
        List<UUID> team = new ArrayList<>();
        for (int i = 0; i < 10; i++) {
            UUID p = player();
            team.add(p);
            for (int k = 0; k < GameSeasonService.MIN_PLAYS; k++) match(p, UUID.randomUUID(), "WIN", 100 - i, t.plusSeconds(k));
        }
        UUID leaver = player(); // 이탈 · 잠수는 season_score 0 → 시즌에 안 들어감 (판 수에도)
        match(leaver, UUID.randomUUID(), "LEFT", 0, t);
        match(leaver, UUID.randomUUID(), "INACTIVE", 0, t);
        match(leaver, UUID.randomUUID(), "LOSS", 5, start.minusSeconds(1)); // 지난 시즌
        run(team.getFirst(), "soccer", 777, "ACCEPTED", t); // 축구 미니게임 기록형은 따로

        var me = standings.mine(standings.current(), team.getFirst());
        assertThat(me.get(GameSeasonStandings.SOCCER_MATCH).score()).isEqualTo(300);
        assertThat(me.get(GameSeasonStandings.SOCCER_MATCH).plays()).isEqualTo(3);
        assertThat(me.get("soccer").score()).isEqualTo(777);
        assertThat(standings.top(standings.current(), GameSeasonStandings.SOCCER_MATCH, 20)).hasSize(10);
        assertThat(standings.mine(standings.current(), leaver)).isEmpty();

        assertThat(seasons.rollover(Instant.now())).isEqualTo(1);
        assertThat(results(GameSeasonStandings.SOCCER_MATCH)).isEqualTo(10);
        // 10명 → 상위 10% = 1명 (챔피언), 참가 보상은 모두
        assertThat(titles.mine(team.getFirst()).items()).filteredOn(x -> x.code().startsWith("season:soccer_match:")).singleElement()
                .satisfies(x -> {
                    assertThat(x.code()).isEqualTo("season:soccer_match:" + season + ":champion");
                    assertThat(x.label()).isEqualTo("S" + season + " 시즌 3:3 축구 챔피언");
                });
        assertThat(codes(team.get(1))).isEmpty();
        for (UUID p : team) assertThat(coins(p)).isGreaterThanOrEqualTo(GameSeasonService.PARTICIPATION_COINS);
        assertThat(codes(leaver)).isEmpty();
        assertThat(coins(leaver)).isZero();
    }

    static OffsetDateTime utc(Instant t) {
        return t.truncatedTo(ChronoUnit.MICROS).atOffset(ZoneOffset.UTC);
    }
}
