package com.ssafy.seoulisland.story;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.support.PostgresInitializer;

/**
 * 3단계 첫 생활비 관문: 단계 시작 뒤 서로 다른 수입 원장 2종 + 순수입 1,500냥 (낚시 · 농사가 빠져 3종 → 2종).
 * 1막 시작 전 기록 · 지원금 · 카지노 · 관리자 지급은 세지 않고, 농사 비용은 뺀다. 1차 체험 보상은 한 번만.
 */
@SpringBootTest(properties = "app.story.act1-net-income=1500")
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class StoryAct1IncomePostgresTest {
    @Autowired JdbcTemplate jdbc;
    @Autowired MainStoryService story;
    private UUID playerId;

    @BeforeEach
    void parkOnIncomeStep() {
        UUID account = UUID.randomUUID();
        playerId = UUID.randomUUID();
        jdbc.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')", account);
        jdbc.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,0)", playerId, account, "act1" + playerId.toString().substring(0, 6));
        story.enrollNewAccount(playerId);
        jdbc.update("UPDATE main_story_progress SET current_chapter=3,current_step='EARN_ACT1_INCOME',started_at=now()-interval '3 hours' WHERE player_id=?", playerId);
        // 생활 단계 시작 = 2장 첫 자동차 완료 시각 (1시간 전)
        jdbc.update("""
                INSERT INTO main_story_step_completions(player_id,story_version,chapter,step_code,completed_at)
                SELECT player_id,story_version,2,'CREATE_STARTER_VEHICLE',now()-interval '1 hour' FROM main_story_progress WHERE player_id=?
                ON CONFLICT DO NOTHING
                """, playerId);
        jdbc.update("UPDATE main_story_step_completions SET completed_at=now()-interval '1 hour' WHERE player_id=? AND chapter=2", playerId);
    }

    @Test
    void needsTwoIncomeLedgersAndNetTargetAfterActStart() {
        coins("QUEST_REWARD", 5_000, "2 hours");      // 1막 시작 전 → 안 셈
        coins("QUEST_REWARD", 500, "0 seconds");
        assertThat(story.get(playerId).currentStep()).isEqualTo("EARN_ACT1_INCOME"); // 1종
        coins("GAME_REWARD", 500, "0 seconds");
        assertThat(story.get(playerId).currentStep()).isEqualTo("EARN_ACT1_INCOME"); // 2종이지만 순수입 1,000

        coins("CASINO_PRIZE", 5_000, "0 seconds");     // 카지노 · 지원금 · 관리자 지급은 수입이 아니다
        coins("MAIN_STORY_REWARD", 5_000, "0 seconds");
        coins("ADMIN_ADJUSTMENT", 5_000, "0 seconds");
        coins("FISH_SALE", 600, "0 seconds");
        coins("FARM_SEED_BUY", -200, "0 seconds");     // 농사 비용은 뺀다 → 순수입 1,400
        var waiting = story.get(playerId);
        assertThat(waiting.currentChapter()).isEqualTo(3);
        assertThat(waiting.currentStep()).isEqualTo("EARN_ACT1_INCOME");

        coins("FARM_CROP_SELL", 100, "0 seconds");     // 순수입 1,500
        var done = story.get(playerId);
        assertThat(done.currentChapter()).isEqualTo(4);
        assertThat(done.currentStep()).isEqualTo("CONSULT_REALTOR");
        story.get(playerId);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM main_story_reward_claims WHERE player_id=? AND reward_code='ACT1_C_EXPERIENCE'",
                Integer.class, playerId)).isOne();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM main_story_step_completions WHERE player_id=? AND step_code='EARN_ACT1_INCOME'",
                Integer.class, playerId)).isOne();
    }

    @Test
    void oneBigIncomeFromASingleSourceDoesNotSkip() {
        coins("FISH_SALE", 50_000, "0 seconds");
        assertThat(story.get(playerId).currentStep()).isEqualTo("EARN_ACT1_INCOME");
    }

    private void coins(String reason, long amount, String age) {
        long balance = jdbc.queryForObject("UPDATE players SET coin_balance=GREATEST(0,coin_balance+?) WHERE id=? RETURNING coin_balance",
                Long.class, amount, playerId);
        jdbc.update("""
                INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,created_at)
                VALUES (?,?,?,?,?,now()-(?::interval))
                """, UUID.randomUUID(), playerId, amount, balance, reason, age);
    }
}
