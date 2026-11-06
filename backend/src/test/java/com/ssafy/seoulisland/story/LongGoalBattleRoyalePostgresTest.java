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
 * 5막 배틀로얄 장기 목표 (LongGoalService.battleRoyale · 실제 PostgreSQL). 정상 경기 기준(잠수 · 이탈 · 쉬움 연습 제외)은
 * 예전 콘텐츠 스탬프 전투 칸과 같았다 — 스탬프는 2026-11-06 에 없앴고 기준은 LongGoalService.NORMAL_BATTLES_SQL 로 옮겼다.
 */
@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class LongGoalBattleRoyalePostgresTest {
    @Autowired JdbcTemplate jdbc;
    @Autowired MainStoryService story;
    @Autowired LongGoalService longGoals;
    private UUID playerId;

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
    void idleLeftAndEasyPracticeBattlesAreNotNormalMatchesButEngagedPracticeIs() {
        battle(1, 8, false, false, 400); // 잠수: 오래 살아도 총을 안 주움
        battle(2, 8, true, true, 300);   // 경기 중 나감
        practice("easy", 1, true);
        practice("normal", 4, false);
        assertThat(longGoals.battleRoyale(playerId).matches()).isZero();

        practice("normal", 6, true);
        assertThat(longGoals.battleRoyale(playerId).matches()).isEqualTo(1);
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
}
