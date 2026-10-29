package com.ssafy.seoulisland.story;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.story.StoryProfileService.ReunionRequest;
import com.ssafy.seoulisland.support.FakeIslandPositions;
import com.ssafy.seoulisland.support.PostgresInitializer;

import tools.jackson.databind.ObjectMapper;

/** S3 재회 대화(REUNION_TALK) · player_profiles.story (main-story-v2.md 0-9 S3 · 14-5, 대본 1-2) */
// Value: protects=chapter one inserts the fixed reunion talk between meeting and the plaza tour, stores only whitelisted player input, and never moves legacy players; fails_when=the step is skipped or doubled, skip stores a memory, a repeat call overwrites the profile, personal info is saved, or a past-start player is pulled back; why_new=S3 adds REUNION_TALK and the story jsonb column; seam=none; no_claim=frontend dialog copy (frontend/tests/storyReunion.test.js)
@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
@org.springframework.context.annotation.Import(FakeIslandPositions.Config.class)
class StoryReunionPostgresTest {
    @Autowired JdbcTemplate jdbc;
    @Autowired MainStoryService story;
    @Autowired StoryProgressionService progression;
    @Autowired StoryProfileService profiles;
    @Autowired ObjectMapper json;
    private UUID playerId;
    private String name;

    @BeforeEach
    void createPlayer() {
        UUID accountId = UUID.randomUUID();
        playerId = UUID.randomUUID();
        name = "re" + playerId.toString().substring(0, 6);
        jdbc.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')", accountId);
        jdbc.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,0)", playerId, accountId, name);
        story.enrollNewAccount(playerId);
    }

    @Test
    void reunionSitsBetweenMeetingAndTourAndSavesNicknameAndMemory() {
        progression.talkedToKimssafy(playerId);
        assertThat(story.get(playerId).currentStep()).isEqualTo("REUNION_TALK");
        assertThat(completed()).contains("MEET_KIMSSAFY").doesNotContain("REUNION_TALK");
        // 재회 대화 중 김싸피에게 다시 말을 걸어도 건너뛰지 않는다
        progression.talkedToKimssafy(playerId);
        assertThat(story.get(playerId).currentStep()).isEqualTo("REUNION_TALK");

        var profile = profiles.reunion(playerId, new ReunionRequest("  쭈니 ", "TTEOKBOKKI_STAMPS", null, false));

        assertThat(profile).containsEntry("nickname", "쭈니").containsEntry("memory", "TTEOKBOKKI_STAMPS").containsEntry("reunionDone", true);
        assertThat(story.get(playerId).currentStep()).isEqualTo("TOUR_GWANGHWAMUN");
        assertThat(completed()).contains("REUNION_TALK");
        assertThat(coins()).isZero(); // 재회 대화는 냥 보상이 없다
    }

    @Test
    void skipUsesTheCharacterNameAndLeavesMemoryEmpty() {
        progression.talkedToKimssafy(playerId);

        var profile = profiles.reunion(playerId, new ReunionRequest("무시됨", "SECRET_BASE", "무시됨", true));

        assertThat(profile).containsEntry("nickname", name).containsEntry("reunionDone", true).doesNotContainKey("memory");
        assertThat(story.get(playerId).currentStep()).isEqualTo("TOUR_GWANGHWAMUN");
        assertThat(jdbc.queryForObject("""
                SELECT evidence_json->>'skipped' FROM main_story_step_completions WHERE player_id=? AND step_code='REUNION_TALK'
                """, String.class, playerId)).isEqualTo("true");
    }

    @Test
    void repeatedReunionIsIdempotentAndKeepsTheFirstAnswers() {
        progression.talkedToKimssafy(playerId);
        profiles.reunion(playerId, new ReunionRequest(null, null, "뒷산에서 연 날리기", false));
        assertTouring(); // 다음 단계로 넘어간 뒤

        var again = profiles.reunion(playerId, new ReunionRequest("다른별명", "SECRET_BASE", null, false));

        assertThat(again).containsEntry("nickname", name).containsEntry("memory", "뒷산에서 연 날리기");
        assertThat(story.get(playerId).currentStep()).isEqualTo("TOUR_GWANGHWAMUN");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM main_story_step_completions WHERE player_id=? AND step_code='REUNION_TALK'", Integer.class, playerId)).isOne();
        assertThat(coins()).isZero();
    }

    @Test
    void legacyPlayerPastChapterOneStartIsNotForcedIntoReunion() {
        progression.talkedToKimssafy(playerId);
        jdbc.update("UPDATE main_story_progress SET current_step='OPEN_MAP' WHERE player_id=?", playerId);
        assertThat(story.get(playerId).currentStep()).isEqualTo("OPEN_MAP");
        assertThat(profiles.get(playerId)).containsEntry("reunionDone", false);

        // 옛 계정의 한 번짜리 재회 모달: 같은 경로로 저장만 하고 단계는 그대로
        var profile = profiles.reunion(playerId, new ReunionRequest(null, "NONE", null, false));

        assertThat(profile).containsEntry("reunionDone", true).containsEntry("nickname", name).doesNotContainKey("memory");
        assertThat(story.get(playerId).currentStep()).isEqualTo("OPEN_MAP");
        assertThat(completed()).doesNotContain("REUNION_TALK");
    }

    @Test
    void playerWhoAlreadyDidTheReunionSkipsItWhenMeetingKimssafy() {
        profiles.reunion(playerId, new ReunionRequest("미리", null, null, false));
        assertThat(story.get(playerId).currentStep()).isEqualTo("ARRIVE_GWANGHWAMUN");

        progression.talkedToKimssafy(playerId);

        assertThat(story.get(playerId).currentStep()).isEqualTo("TOUR_GWANGHWAMUN");
        assertThat(completed()).contains("MEET_KIMSSAFY", "REUNION_TALK");
    }

    @Test
    void personalInfoIsRejectedAndNothingIsSaved() {
        progression.talkedToKimssafy(playerId);

        assertThatThrownBy(() -> profiles.reunion(playerId, new ReunionRequest(null, null, "010-1234-5678 로 연락해", false)))
                .isInstanceOf(ApiV1Exception.class).hasMessageContaining("개인정보");
        assertThatThrownBy(() -> profiles.reunion(playerId, new ReunionRequest("아홉글자별명이다요", null, null, false)))
                .isInstanceOf(ApiV1Exception.class).hasMessageContaining("8자");
        assertThatThrownBy(() -> profiles.reunion(playerId, new ReunionRequest(null, "MADE_UP", null, false)))
                .isInstanceOf(ApiV1Exception.class);

        assertThat(profiles.get(playerId)).containsEntry("reunionDone", false).doesNotContainKeys("nickname", "memory");
        assertThat(story.get(playerId).currentStep()).isEqualTo("REUNION_TALK");
    }

    @Test
    void settingsUpdateAndDeleteOnlyTouchWhitelistedFields() {
        jdbc.update("INSERT INTO player_profiles(player_id,settings) VALUES (?,CAST('{\"sound\":false}' AS jsonb))", playerId);

        var updated = profiles.update(playerId, json.readTree("""
                {"hobby":"LOUNGING","mbti":"enfp","dreamMood":"SEARCHING","dream":" 가수 "}
                """));
        assertThat(updated).containsEntry("hobby", "LOUNGING").containsEntry("mbti", "ENFP").containsEntry("dream", "가수");

        var deleted = profiles.delete(playerId, "hobby");
        assertThat(deleted).doesNotContainKey("hobby").containsEntry("mbti", "ENFP");
        var cleared = profiles.update(playerId, json.readTree("{\"dream\":null}"));
        assertThat(cleared).doesNotContainKey("dream").containsEntry("dreamMood", "SEARCHING");

        assertThatThrownBy(() -> profiles.update(playerId, json.readTree("{\"reunionDone\":true}"))).isInstanceOf(ApiV1Exception.class);
        assertThatThrownBy(() -> profiles.update(playerId, json.readTree("{\"realName\":\"홍길동\"}"))).isInstanceOf(ApiV1Exception.class);
        assertThatThrownBy(() -> profiles.update(playerId, json.readTree("{\"mbti\":\"ABCD\"}"))).isInstanceOf(ApiV1Exception.class);
        assertThatThrownBy(() -> profiles.delete(playerId, "reunionDone")).isInstanceOf(ApiV1Exception.class);
        assertThat(profiles.get(playerId)).containsEntry("reunionDone", false);
        // 다른 저장 칸(settings)은 그대로
        assertThat(jdbc.queryForObject("SELECT settings->>'sound' FROM player_profiles WHERE player_id=?", String.class, playerId)).isEqualTo("false");
    }

    private void assertTouring() { assertThat(story.get(playerId).currentStep()).isEqualTo("TOUR_GWANGHWAMUN"); }

    private java.util.List<String> completed() {
        return jdbc.queryForList("SELECT step_code FROM main_story_step_completions WHERE player_id=?", String.class, playerId);
    }

    private long coins() {
        return jdbc.queryForObject("SELECT COALESCE(sum(amount),0) FROM coin_transactions WHERE player_id=?", Long.class, playerId);
    }
}
