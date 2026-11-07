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

import com.ssafy.seoulisland.mail.MailService;
import com.ssafy.seoulisland.support.PostgresInitializer;

/**
 * 옛 메인 스토리 스냅샷 (GET /me/main-story): 섬에는 잠긴 콘텐츠가 없다 (2026-11-05) — 새 계정도 가입하자마자 모든 콘텐츠 코드 ·
 * 콘텐츠 등급 잠금 없음. 2026-11-06 부터 스냅샷은 읽기만 한다 — 단계를 넘기거나 지원금 · 보상을 주지 않는다.
 */
@SpringBootTest(properties = "app.story.features.content-tier-gates=true")
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class MainStorySnapshotPostgresTest {
    @Autowired JdbcTemplate jdbc;
    @Autowired MainStoryService story;
    @Autowired ContentTierGate tiers;
    private UUID playerId;

    @BeforeEach
    void createPlayer() {
        UUID accountId = UUID.randomUUID();
        playerId = UUID.randomUUID();
        jdbc.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')", accountId);
        jdbc.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,0)",
                playerId, accountId, "gate" + playerId.toString().substring(0, 6));
        story.enrollNewAccount(playerId);
    }

    @Test
    void aBrandNewPlayerCanUseEverythingRightAway() {
        var snapshot = story.get(playerId);
        assertThat(snapshot.currentChapter()).isEqualTo(1);
        assertThat(snapshot.unlockedContent()).containsAll(MainStoryService.ALL_CONTENT)
                .contains("FISHING", "FARMING", "DELIVERY", "MINIGAMES", "PROPERTY", "NPC_INVITES", "RACING", "AI_CREATION",
                        "GARAGE", "AUTO_MOVE");
        assertThat(snapshot.contentTierGates()).isFalse();
    }

    @Test
    void contentTiersNeverLockEvenWhenTheSettingIsOn() {
        for (String code : new String[] {"FARMING", "CASINO", "RACING", "COOP_BUILD", "soccer", "battleroyale"}) {
            assertThat(tiers.freelyPlayable(playerId, code)).as(code).isTrue();
            assertThat(tiers.requirePlayable(playerId, code, true, java.time.Instant.now())).as(code).isEqualTo(ContentTierGate.Access.OPEN);
        }
    }

    @Test
    void noFarmStarterFundIsSentAnymore() {
        story.get(playerId);
        story.get(playerId);
        Integer mails = jdbc.queryForObject("SELECT count(*) FROM player_mail WHERE player_id=? AND dedupe_key=?",
                Integer.class, playerId, MailService.STARTER_FUND_KEY);
        assertThat(mails).as("가입하자마자 주지 않음").isZero();
    }

    // Value: protects=2026-11-06 stage 2 — reading the snapshot no longer advances legacy steps or pays story rewards; fails_when=GET /me/main-story moves a parked account or grants coins; why_new=story progression removed; seam=MainStoryService.get; no_claim=admin move · review mode
    @Test
    void readingTheSnapshotLeavesALegacyStepAndPaysNothing() {
        jdbc.update("UPDATE main_story_progress SET current_chapter=3,max_reached_chapter=3,current_step='TRY_FARMING' WHERE player_id=?", playerId);
        jdbc.update("""
                INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id)
                VALUES (?,?,5000,5000,'QUEST_REWARD',?),(?,?,5000,10000,'GAME_REWARD',?)
                """, UUID.randomUUID(), playerId, UUID.randomUUID(), UUID.randomUUID(), playerId, UUID.randomUUID());
        var snapshot = story.get(playerId);
        story.get(playerId);
        assertThat(snapshot.currentChapter()).isEqualTo(3);
        assertThat(snapshot.currentStep()).isEqualTo("TRY_FARMING");
        assertThat(snapshot.farmingStep()).isNull();
        assertThat(snapshot.stepProgress()).isNull();
        assertThat(jdbc.queryForObject("SELECT current_step FROM main_story_progress WHERE player_id=?", String.class, playerId))
                .isEqualTo("TRY_FARMING");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM main_story_step_completions WHERE player_id=?", Integer.class, playerId)).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM main_story_reward_claims WHERE player_id=?", Integer.class, playerId)).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM player_mail WHERE player_id=?", Integer.class, playerId)).isZero();
    }
}
