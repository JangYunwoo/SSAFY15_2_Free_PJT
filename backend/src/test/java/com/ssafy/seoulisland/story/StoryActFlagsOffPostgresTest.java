package com.ssafy.seoulisland.story;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.support.PostgresInitializer;

/** 막 스위치를 끄면 그 막으로 새로 넘어가는 것만 막고, 기록은 남겨 두었다가 다시 켜면(= 다음 조회) 이어 간다. */
@SpringBootTest(properties = {"app.story.acts.prologue=false", "app.story.acts.act5=false"})
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class StoryActFlagsOffPostgresTest {
    @Autowired JdbcTemplate jdbc;
    @Autowired FinaleService finale;
    @Autowired MainStoryService story;
    @Autowired TransactionTemplate tx;

    @Test
    void act5OffKeepsAClearedAccountInAct3() {
        UUID p = player();
        jdbc.update("""
                INSERT INTO main_story_progress(player_id,enrollment_type,status,current_chapter,max_reached_chapter,current_step,completed_at)
                VALUES (?,'NEW_ACCOUNT','COMPLETED',6,6,'COMPLETED',now())
                """, p);
        tx.executeWithoutResult(s -> finale.evaluate(p));
        assertThat(jdbc.queryForObject("SELECT act FROM main_story_campaign WHERE player_id=?", String.class, p)).isEqualTo("ACT3");
    }

    @Test
    void act5OffPreservesALegacyBusinessAccountsPosition() {
        UUID p = player();
        jdbc.update("INSERT INTO main_story_campaign(player_id,act) VALUES (?,'ACT4')", p);
        assertThat(tx.execute(s -> finale.evaluate(p)).eligibleAct()).isFalse();
        assertThat(jdbc.queryForObject("SELECT act FROM main_story_campaign WHERE player_id=?", String.class, p)).isEqualTo("ACT4");
    }

    @Test
    void prologueOffDoesNotEnrollNewAccounts() {
        UUID p = player();
        tx.executeWithoutResult(s -> story.enrollNewAccount(p));
        assertThat(jdbc.queryForObject("SELECT count(*) FROM main_story_progress WHERE player_id=?", Integer.class, p)).isZero();
    }

    private UUID player() {
        UUID account = UUID.randomUUID(), id = UUID.randomUUID();
        jdbc.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')", account);
        jdbc.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,0)", id, account, "fl" + id.toString().substring(0, 8));
        return id;
    }
}
