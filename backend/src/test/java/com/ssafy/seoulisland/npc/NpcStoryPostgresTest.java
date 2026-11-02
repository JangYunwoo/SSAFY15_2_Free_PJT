package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.story.MainStoryService;
import com.ssafy.seoulisland.support.PostgresInitializer;

@Tag("postgres")
@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class NpcStoryPostgresTest {
    @Autowired JdbcTemplate jdbc;
    @Autowired MainStoryService mainStory;
    @Autowired NpcStory npcStory;

    private UUID playerId;

    @BeforeEach
    void createActiveStoryPlayer() {
        UUID accountId = UUID.randomUUID();
        playerId = UUID.randomUUID();
        jdbc.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')", accountId);
        jdbc.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,0)",
                playerId, accountId, "prompt" + playerId.toString().substring(0, 6));
        mainStory.enrollNewAccount(playerId);
        jdbc.update("""
                INSERT INTO player_profiles(player_id,story)
                VALUES (?,CAST(? AS jsonb))
                ON CONFLICT(player_id) DO UPDATE SET story=excluded.story
                """, playerId, "{\"nickname\":\"지민이\",\"hobby\":\"등산\",\"food\":\"국밥\",\"mbti\":\"ISFJ\"}");
        jdbc.update("UPDATE main_story_progress SET current_chapter=1,current_step='TALK_TO_LOCAL' WHERE player_id=?",
                playerId);
    }

    @Test
    void activeStoryLoadsOnlyFieldsKnownByTheResident() {
        NpcStory.Augment out = npcStory.forChat(playerId, "karaoke");

        assertThat(out.system()).contains("이야기 속 규칙", "스토리 속 너");
        assertThat(out.user()).contains("호칭 지민이", "취미 등산", "긴 말을 부담스러워해", "1장 레미 만나기");
        assertThat(out.user()).doesNotContain("국밥", "음식");

        NpcStory.Augment repeated = npcStory.forChat(playerId, "karaoke");
        assertThat(repeated.user()).contains("호칭 지민이", "1장 레미 만나기").doesNotContain("취미 등산");

        jdbc.update("UPDATE npc_story_profile_recalls SET last_recalled_at=now()-interval '3 days 1 minute' WHERE player_id=?",
                playerId);
        assertThat(npcStory.forChat(playerId, "karaoke").user()).contains("취미 등산");
    }

    @Test
    void completedStoryDoesNotChangeTheExistingPrompt() {
        jdbc.update("UPDATE main_story_progress SET status='COMPLETED',completed_at=now() WHERE player_id=?", playerId);

        assertThat(npcStory.forChat(playerId, "karaoke").present()).isFalse();
    }
}
