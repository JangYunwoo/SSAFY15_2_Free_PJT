package com.ssafy.seoulisland.admin.progression;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Instant;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.support.PostgresInitializer;

/** 기존 사용자 이전: 서버 결과만 · 한 번만 · 원래 시각으로 · dryRun 은 세기만. */
@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class ProgressionBackfillPostgresTest {
    @Autowired JdbcClient db;
    @Autowired ProgressionBackfill backfill;

    UUID player() {
        UUID account = UUID.randomUUID(), id = UUID.randomUUID();
        db.sql("INSERT INTO accounts(id, role, status) VALUES (?, 'USER', 'ACTIVE')").param(account).update();
        db.sql("INSERT INTO players(id, account_id, nickname, coin_balance) VALUES (?, ?, ?, 0)")
                .params(id, account, "b" + id.toString().substring(0, 7)).update();
        return id;
    }

    int grants(UUID player) {
        return db.sql("SELECT count(*) FROM game_xp_grants WHERE player_id=? AND game_id='battleroyale'").param(player).query(Integer.class).single();
    }

    @Test
    void 끝난_배틀로얄만_한_번_원래_시각으로_소급() {
        UUID a = player(), b = player(), operator = player();
        UUID done = UUID.randomUUID(), aborted = UUID.randomUUID();
        Instant at = Instant.now().minus(400, ChronoUnit.DAYS).truncatedTo(ChronoUnit.SECONDS);
        db.sql("INSERT INTO battle_matches(id, rule_version, server_run_id, status, finished_at) VALUES (?, 'v', ?, 'finished', ?)")
                .params(done, UUID.randomUUID(), at.atOffset(ZoneOffset.UTC)).update();
        db.sql("INSERT INTO battle_matches(id, rule_version, server_run_id, status) VALUES (?, 'v', ?, 'aborted')").params(aborted, UUID.randomUUID()).update();
        db.sql("INSERT INTO battle_results(match_id, player_id, placement, kills, damage, survived) VALUES (?, ?, 1, 3, 400, 300), (?, ?, 2, 0, 50, 200)")
                .params(done, a, done, b).update();
        db.sql("INSERT INTO battle_results(match_id, player_id, placement, kills, damage, survived) VALUES (?, ?, 1, 9, 900, 300)")
                .params(aborted, a).update();

        var dry = backfill.run(operator, "BATTLE", true, "미리 보기");
        assertThat((Integer) dry.get("pending")).isGreaterThanOrEqualTo(2);
        assertThat(grants(a)).isZero();

        backfill.run(operator, "BATTLE", false, "배틀로얄 소급");
        assertThat(grants(a)).isEqualTo(1); // 중단된 경기는 소급 안 함
        assertThat(grants(b)).isEqualTo(1);
        assertThat(db.sql("SELECT created_at FROM game_xp_grants WHERE player_id=? AND source_id=?").params(a, done.toString())
                .query(java.time.OffsetDateTime.class).single().toInstant()).isEqualTo(at);
        int xp = db.sql("SELECT xp FROM player_game_xp WHERE player_id=? AND game_id='battleroyale'").param(a).query(Integer.class).single();

        backfill.run(operator, "BATTLE", false, "다시 눌러도");
        assertThat(grants(a)).isEqualTo(1);
        assertThat(db.sql("SELECT xp FROM player_game_xp WHERE player_id=? AND game_id='battleroyale'").param(a).query(Integer.class).single())
                .isEqualTo(xp);
        assertThat(db.sql("SELECT count(*) FROM admin_actions WHERE admin_player_id=? AND action='GAME_XP_BACKFILL'").param(operator)
                .query(Integer.class).single()).isEqualTo(2);
        assertThatThrownBy(() -> backfill.run(operator, "F1", false, "x")).isInstanceOf(ApiProblem.class);
    }
}
