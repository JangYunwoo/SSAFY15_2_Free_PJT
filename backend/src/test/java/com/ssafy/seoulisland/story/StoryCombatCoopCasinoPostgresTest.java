package com.ssafy.seoulisland.story;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.support.FakeIslandPositions;
import com.ssafy.seoulisland.support.PostgresInitializer;

/** 2번작업 6단계: 전투 · 협동 · 카지노 여권 판정과 혼자 들어온 경로, 5막 배틀로얄 경기 수 (실제 PostgreSQL) */
@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
@org.springframework.context.annotation.Import(FakeIslandPositions.Config.class)
class StoryCombatCoopCasinoPostgresTest {
    @Autowired JdbcTemplate jdbc;
    @Autowired MainStoryService story;
    @Autowired ContentPassportService passport;
    @Autowired StoryProgressionService progression;
    @Autowired LongGoalService longGoals;
    private UUID playerId;

    @Test
    void subwayPassportCountsTravelBetweenStationsAfterStoryCompletion() {
        jdbc.update("UPDATE main_story_progress SET status='COMPLETED', completed_at=now() WHERE player_id=?", playerId);
        progression.completedSubwayRide(playerId, "cityhall", "cityhall");
        progression.completedSubwayRide(playerId, "cityhall", "unknown");
        progression.completedSubwayRide(playerId, null, "jamsil");
        progression.completedSubwayRide(playerId, "gangnam", null);
        assertThat(done()).doesNotContainKey("MOVE_SUBWAY");

        progression.completedSubwayRide(playerId, "gangnam", "jamsil");
        progression.completedSubwayRide(playerId, "gangnam", "jamsil");
        assertThat(done()).containsEntry("MOVE_SUBWAY", "SUBWAY_RIDE");
    }

    @Test
    void subwayPassportPreservesTheSecondChapterArrival() {
        jdbc.update("UPDATE main_story_progress SET current_chapter=2,current_step='RIDE_TO_BORI' WHERE player_id=?", playerId);
        progression.completedSubwayRide(playerId, "gangnam", "jamsil");
        assertThat(story.get(playerId).currentStep()).isEqualTo("RIDE_TO_BORI");
        assertThat(done()).containsEntry("MOVE_SUBWAY", "SUBWAY_RIDE");
        progression.completedSubwayRide(playerId, "jamsil", "wangsimni");
        assertThat(story.get(playerId).currentStep()).isEqualTo("TRY_DELIVERY");
    }

    @BeforeEach
    void createPlayer() {
        UUID accountId = UUID.randomUUID();
        playerId = UUID.randomUUID();
        jdbc.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')", accountId);
        jdbc.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,0)",
                playerId, accountId, "cc" + playerId.toString().substring(0, 8));
        story.enrollNewAccount(playerId);
    }

    @Test
    void idleLeftAndEasyPracticeBattlesAreNotCreditedButEngagedPracticeIs() {
        battle(1, 8, false, false, 400); // 잠수: 오래 살아도 총을 안 주움
        battle(2, 8, true, true, 300);   // 경기 중 나감
        practice("easy", 1, true);
        practice("normal", 4, false);
        assertThat(done()).doesNotContainKey("COMBAT_BATTLE");

        UUID solo = practice("normal", 6, true);
        assertThat(done()).containsEntry("COMBAT_BATTLE", "BATTLE_MATCH");
        assertThat(evidence("COMBAT_BATTLE")).isEqualTo("practice:" + solo);
    }

    @Test
    void battleRoyaleLongGoalNeedsFiveNormalMatchesAndATopHalfFinishWithoutAWin() {
        for (int i = 0; i < 4; i++) battle(6, 8, true, false, 200);
        battle(1, 8, false, false, 500); // 잠수 1위는 세지 않는다
        var goal = longGoals.battleRoyale(playerId);
        assertThat(goal.matches()).isEqualTo(4);
        assertThat(goal.topPlacement()).isFalse();
        assertThat(goal.met()).isFalse();

        practice("hard", 7, true);
        goal = longGoals.battleRoyale(playerId);
        assertThat(goal.matches()).isEqualTo(5);
        assertThat(goal.met()).isFalse(); // 8명 중 6·7위는 상위 절반이 아니다

        battle(4, 8, true, false, 260);
        goal = longGoals.battleRoyale(playerId);
        assertThat(goal.bestPlacement()).isEqualTo(4);
        assertThat(goal.topPlacement()).isTrue();
        assertThat(goal.met()).isTrue();
        assertThat(longGoals.of(playerId).battleRoyale().met()).isTrue();
    }

    @Test
    void coopNeedsAPersonalContributionWithoutVoluntaryLeaveAndSoloSessionsCount() {
        coop(0, "NONE");
        coop(5, "VOLUNTARY");
        assertThat(done()).doesNotContainKey("COOP_ONE");

        UUID solo = coop(2, "NONE");
        assertThat(done()).containsEntry("COOP_ONE", "COOP");
        assertThat(evidence("COOP_ONE")).isEqualTo("coop:" + solo);
    }

    @Test
    void legacyCoopRewardWithoutALedgerRowStillCreditsRetroactively() {
        operation("COOP_REWARD", "coop:" + UUID.randomUUID());
        assertThat(done()).containsEntry("COOP_ONE", "COOP");
    }

    @Test
    void pokerCountsOnlyAfterAPlayedHandAndLosingStillCounts() {
        poker(1000, 1000); // 앉았다 바로 일어남 = 판을 안 함
        assertThat(done()).doesNotContainKey("CASINO_TRY");
        UUID lost = poker(1000, 640); // 잃어도 체험
        assertThat(done()).containsEntry("CASINO_TRY", "CASINO_ROUND");
        assertThat(evidence("CASINO_TRY")).isEqualTo("poker:" + lost);
    }

    @Test
    void nextGoalPointsToTheFirstMissingStampWithASoloPath() {
        var start = passport.get(playerId);
        assertThat(start.nextGoal().code()).isEqualTo("MOVE_SUBWAY");

        jdbc.update("""
                INSERT INTO player_passport_entries(player_id,item_code,evidence_type,evidence_id)
                SELECT ?,code,'TEST','test' FROM content_passport_items WHERE code<>'COMBAT_BATTLE'
                """, playerId);
        var next = passport.get(playerId).nextGoal();
        assertThat(next.code()).isEqualTo("COMBAT_BATTLE");
        assertThat(next.guide()).isEqualTo("game:battleroyale");
        assertThat(next.soloHint()).contains("봇 연습");

        practice("normal", 3, true);
        var full = passport.get(playerId);
        assertThat(full.complete()).isTrue();
        assertThat(full.nextGoal()).isNull();
    }

    private Map<String, String> done() {
        return passport.get(playerId).items().stream().filter(ContentPassportService.Item::done)
                .collect(Collectors.toMap(ContentPassportService.Item::code, ContentPassportService.Item::evidenceType));
    }

    private String evidence(String code) {
        return jdbc.queryForObject("SELECT evidence_id FROM player_passport_entries WHERE player_id=? AND item_code=?",
                String.class, playerId, code);
    }

    /** 사람 경기: 나머지 자리는 다른 계정이 채운다 (참가자 수 = participants) */
    private void battle(int placement, int participants, boolean engaged, boolean left, double survived) {
        UUID match = UUID.randomUUID();
        jdbc.update("INSERT INTO battle_matches(id,rule_version,server_run_id,status,finished_at) VALUES (?,'v1',?,'finished',now())",
                match, UUID.randomUUID());
        jdbc.update("INSERT INTO battle_results(match_id,player_id,placement,kills,damage,survived,left_match,engaged) VALUES (?,?,?,0,0,?,?,?)",
                match, playerId, placement, survived, left, engaged);
        for (int i = 1; i < participants; i++) {
            UUID account = UUID.randomUUID(), other = UUID.randomUUID();
            jdbc.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')", account);
            jdbc.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,0)", other, account, "o" + other.toString().substring(0, 8));
            jdbc.update("INSERT INTO battle_results(match_id,player_id,placement,kills,damage,survived) VALUES (?,?,?,0,0,60)",
                    match, other, Math.min(8, i + 1));
        }
    }

    private UUID practice(String difficulty, int placement, boolean engaged) {
        UUID match = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO battle_practice_results(match_id,player_id,difficulty,placement,participants,kills,damage,survived,engaged,left_match)
                VALUES (?,?,?,?,8,0,0,90,?,false)
                """, match, playerId, difficulty, placement, engaged);
        return match;
    }

    private UUID coop(int score, String left) {
        UUID session = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO coop_session_results(session_id,player_id,site_id,outcome,score,left_reason,amount,played_seconds)
                VALUES (?,?,'gwanghwa-site','SUCCESS',?,?,0,120)
                """, session, playerId, score, left);
        return session;
    }

    private UUID poker(int buyInChips, int finalChips) {
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO casino_escrows(id,idempotency_key,game,table_id,player_id,session_id,instance,buy_in,buy_in_chips,confirmed_chips,
                  status,final_chips,payout,settled_at)
                VALUES (?,?,'poker',?,?,?,'default',0,?,?,'SETTLED',?,0,now())
                """, id, "casino:" + id, UUID.randomUUID(), playerId, UUID.randomUUID(), buyInChips, finalChips, finalChips);
        return id;
    }

    private void operation(String type, String key) {
        jdbc.update("INSERT INTO business_operations(id,actor_player_id,operation_type,idempotency_key,request_hash,status) VALUES (?,?,?,?,repeat('0',64),'COMMITTED')",
                UUID.randomUUID(), playerId, type, key);
    }
}
