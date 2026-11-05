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
 * 섬에는 잠긴 콘텐츠가 없다 (2026-11-05): 새 계정도 가입하자마자 모든 콘텐츠 코드 · 콘텐츠 등급 잠금 없음,
 * 생활 정착 지원금 520냥은 가입하자마자 서울시청 민원실 알림(메일).
 */
@SpringBootTest(properties = "app.story.features.content-tier-gates=true")
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class StoryAccessGatePostgresTest {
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
                        StoryAccessGate.GARAGE, StoryAccessGate.AUTO_MOVE);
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
    void theFarmStarterFundIsWaitingAtCityHallRightAfterSignUp() {
        story.get(playerId);
        story.get(playerId); // 두 번 불러도 한 통
        Integer mails = jdbc.queryForObject("SELECT count(*) FROM player_mail WHERE player_id=? AND dedupe_key=?",
                Integer.class, playerId, MailService.STARTER_FUND_KEY);
        assertThat(mails).isEqualTo(1);
        Long coins = jdbc.queryForObject("SELECT attachment_coins FROM player_mail WHERE player_id=? AND dedupe_key=?",
                Long.class, playerId, MailService.STARTER_FUND_KEY);
        assertThat(coins).isEqualTo(520L);
    }
}
