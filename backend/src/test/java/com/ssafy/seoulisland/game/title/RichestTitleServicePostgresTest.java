package com.ssafy.seoulisland.game.title;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.UUID;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.racing.league.RacingRewardService;
import com.ssafy.seoulisland.support.PostgresInitializer;

/** 동글서울 1등부자: 실제 유저 보유 냥 1등만 · 시험 계정 제외 · 역전되면 옮김 · 관리자 칭호보다 먼저 보임. */
@Tag("postgres")
@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class RichestTitleServicePostgresTest {
    /** 같은 DB 를 쓰는 다른 테스트 주민보다 확실히 많게 */
    static final long RICH = 4_000_000_000_000_000L;

    @Autowired JdbcClient db;
    @Autowired RichestTitleService richest;
    @Autowired RacingRewardService racing;

    UUID player(String type, long coins) {
        UUID account = UUID.randomUUID();
        UUID id = UUID.randomUUID();
        db.sql("INSERT INTO accounts(id, role, status) VALUES (?, 'USER', 'ACTIVE')").param(account).update();
        db.sql("UPDATE accounts SET account_type = ? WHERE id = ?").params(type, account).update();
        db.sql("INSERT INTO players(id, account_id, nickname, coin_balance) VALUES (?, ?, ?, ?)")
                .params(id, account, "r" + id.toString().substring(0, 7), coins).update();
        return id;
    }

    void coins(UUID id, long coins) {
        db.sql("UPDATE players SET coin_balance = ? WHERE id = ?").params(coins, id).update();
    }

    @AfterEach
    void cleanup() {
        db.sql("UPDATE players SET coin_balance = 0 WHERE coin_balance >= ?").param(RICH).update();
        db.sql("UPDATE richest_title SET player_id = NULL").update();
    }

    @Test
    void 시험_계정을_빼고_실제_유저_1등에게_준다() {
        player("TEST_ACCOUNT", RICH + 900);
        player("GUEST_BOT", RICH + 800);
        player("ADMIN", RICH + 700);
        UUID real = player("REAL_USER", RICH + 100);
        player("REAL_USER", RICH);

        assertThat(richest.refresh()).isTrue();
        assertThat(richest.holder()).isEqualTo(real);
        assertThat(richest.refresh()).isFalse(); // 그대로면 바꾸지 않는다
    }

    @Test
    void 역전되면_칭호가_옮겨가고_동점이면_지금_주인이_지킨다() {
        UUID a = player("REAL_USER", RICH + 100);
        UUID b = player("REAL_USER", RICH);
        richest.refresh();
        assertThat(richest.holder()).isEqualTo(a);

        coins(b, RICH + 200);
        assertThat(richest.refresh()).isTrue();
        assertThat(richest.holder()).isEqualTo(b);

        coins(a, RICH + 200); // 동점
        assertThat(richest.refresh()).isFalse();
        assertThat(richest.holder()).isEqualTo(b);
    }

    @Test
    void 정지된_계정은_빠진다() {
        UUID a = player("REAL_USER", RICH + 100);
        UUID b = player("REAL_USER", RICH);
        db.sql("UPDATE accounts SET status = 'SUSPENDED' WHERE id = (SELECT account_id FROM players WHERE id = ?)").param(a).update();
        richest.refresh();
        assertThat(richest.holder()).isEqualTo(b);
    }

    @Test
    void 이름표에는_관리자_칭호보다_1등부자가_먼저_하나만_보인다() {
        UUID a = player("REAL_USER", RICH);
        db.sql("""
                INSERT INTO player_custom_titles(player_id, title_text, color, color_target, effect) VALUES (?, '관리자칭호', '#123456', 'TITLE', 'NONE')
                """).param(a).update();
        richest.refresh();

        var mine = racing.titles(Instant.now()).stream().filter(t -> t.playerId().equals(a)).toList();
        assertThat(mine).singleElement().satisfies(t -> assertThat(t.title()).isEqualTo("동글서울 1등부자"));
        db.sql("DELETE FROM player_custom_titles WHERE player_id = ?").param(a).update();
    }
}
