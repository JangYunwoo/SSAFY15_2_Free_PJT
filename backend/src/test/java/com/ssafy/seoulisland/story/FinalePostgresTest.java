package com.ssafy.seoulisland.story;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.business.BusinessService;
import com.ssafy.seoulisland.economy.NetWorthService;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;
import com.ssafy.seoulisland.support.PostgresInitializer;

/**
 * 2번작업 8단계 최종 자격 · 피날레: 조건별 성공 · 실패, 5막 → FINALE 즉시 갱신, 완료 보상 1회 · 멱등,
 * 기록 스냅샷(기록 없는 값 생략), 엔딩 확인 상태(건너뛰기 · 대체 화면 · 다시 보기), 활동일 원장 소급.
 * 장기 목표 · 여권 판정 자체는 각자의 테스트가 보므로 여기서는 결과만 바꿔 끼운다.
 */
@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class FinalePostgresTest {
    @Autowired JdbcTemplate jdbc;
    @Autowired FinaleService finale;
    @Autowired TransactionTemplate tx;
    @MockitoBean LongGoalService longGoals;
    @MockitoBean ContentPassportService passport;

    private boolean apartment, racing, games, businessGoal, passportDone, battle;
    private long businessProfit, worth;

    @BeforeEach
    void allMet() {
        apartment = racing = games = businessGoal = passportDone = battle = true;
        // 순자산 · 사업 순이익은 금액 조건이 아니다 — 적자 · 마이너스여도 다른 조건을 채우면 자격이 된다
        businessProfit = -500;
        worth = -1_000;
        when(longGoals.of(any())).thenAnswer(inv -> goals());
        when(passport.get(any())).thenAnswer(inv -> new ContentPassportService.Passport("ACT5", "5막", false,
                passportDone ? 17 : 16, 17, passportDone, List.of(), List.of(), null));
    }

    @Test
    void everyConditionIsCheckedAndReportsItsBlocker() {
        UUID p = player(1_000);
        campaign(p, "ACT5");
        days(p, 13);
        var q = tx.execute(s -> finale.evaluate(p));
        assertThat(q.qualified()).isFalse();
        assertThat(blockers(q)).containsExactly("ACTIVE_DAYS");
        assertThat(q.conditions()).hasSize(7);

        days(p, 14);
        assertThat(q.conditions()).extracting(FinaleService.Condition::code).doesNotContain("NET_WORTH");
        for (String code : List.of("PREMIUM_APARTMENT", "RACING_MASTERY", "GAME_MASTERY", "BUSINESS", "PASSPORT", "BATTLE_ROYALE")) {
            allMet();
            switch (code) {
                case "PREMIUM_APARTMENT" -> apartment = false;
                case "RACING_MASTERY" -> racing = false;
                case "GAME_MASTERY" -> games = false;
                case "BUSINESS" -> businessGoal = false; // 정산 3회 · 흑자 2회 미달
                case "PASSPORT" -> passportDone = false;
                case "BATTLE_ROYALE" -> battle = false;
                default -> { }
            }
            var failed = tx.execute(s -> finale.evaluate(p));
            assertThat(failed.qualified()).as(code).isFalse();
            assertThat(blockers(failed)).as(code).containsExactly(code);
            assertThat(failed.conditions().stream().filter(c -> c.code().equals(code)).findFirst().orElseThrow().blocker()).isNotBlank();
        }
        assertThat(act(p)).isEqualTo("ACT5");
    }

    @Test
    void qualificationNeedsAct5AndMovesToFinaleImmediately() {
        UUID early = player(0);
        campaign(early, "ACT4");
        days(early, 20);
        var q = tx.execute(s -> finale.evaluate(early));
        assertThat(q.eligibleAct()).isFalse();
        assertThat(q.qualified()).isFalse();
        assertThatThrownBy(() -> complete(early, "k")).isInstanceOf(ApiProblem.class).hasMessageContaining("최종 조건");

        UUID p = player(0);
        campaign(p, "ACT5");
        days(p, 14);
        assertThat(tx.execute(s -> finale.evaluate(p)).qualified()).isTrue();
        assertThat(act(p)).isEqualTo("FINALE");
    }

    @Test
    void completionGrantsRewardOnceAndFreezesSnapshot() {
        UUID p = player(1_000);
        campaign(p, "ACT5");
        days(p, 14);
        jdbc.update("INSERT INTO income_events(player_id,content_key,base_amount,paid_amount,created_at) VALUES (?,?,?,?,now())",
                p, "FISHING", 300, 300);

        var first = complete(p, "done");
        assertThat(first.body().get("newlyCompleted").asBoolean()).isTrue();
        assertThat(balance(p)).isEqualTo(6_000);
        assertThat(act(p)).isEqualTo("FREE_PLAY");
        // 같은 키 재전송 · 다른 키 재요청 모두 보상은 한 번
        complete(p, "done");
        var again = complete(p, "done-2");
        assertThat(again.body().get("newlyCompleted").asBoolean()).isFalse();
        assertThat(balance(p)).isEqualTo(6_000);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM main_story_reward_claims WHERE player_id=? AND reward_code='FINALE_ENDING'",
                Integer.class, p)).isOne();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='MAIN_STORY_REWARD'",
                Integer.class, p)).isOne();

        Map<String, Object> snapshot = tx.execute(s -> finale.view(p)).ending().snapshot();
        assertThat(snapshot).containsEntry("fishSold", 1).containsEntry("totalEarned", 300).containsEntry("activeDays", 15) // 시드 14일 + 오늘 낚시 판매
                .containsEntry("businessName", "수산 유통").containsEntry("racingLevel", 50).containsEntry("premiumApartment", true);
        // 기록이 없는 값은 넣지 않는다 (가짜 0 · 빈 값 없음)
        assertThat(snapshot).doesNotContainKeys("cropsSold", "deliveries", "firstCar", "bestRaceRank", "f1Driven");

        // 완료 뒤 조건이 깨져도 (예: 아파트를 팔아도) 완료 · 스냅샷은 그대로
        apartment = false;
        assertThat(tx.execute(s -> finale.view(p)).completed()).isTrue();
    }

    @Test
    void endingSkipFallbackAndRewatchNeverTouchCompletion() {
        UUID p = player(0);
        campaign(p, "ACT5");
        days(p, 14);
        assertThatThrownBy(() -> tx.execute(s -> finale.recordView(p, "WATCHED"))).isInstanceOf(ApiProblem.class);
        complete(p, "c");
        long balance = balance(p);

        assertThat(tx.execute(s -> finale.recordView(p, "SKIPPED")).endingStatus()).isEqualTo("SKIPPED");
        assertThat(tx.execute(s -> finale.recordView(p, "FALLBACK")).endingStatus()).isEqualTo("FALLBACK");
        assertThat(tx.execute(s -> finale.recordView(p, "WATCHED")).endingStatus()).isEqualTo("WATCHED");
        var rewatch = tx.execute(s -> finale.recordView(p, "SKIPPED"));
        assertThat(rewatch.endingStatus()).isEqualTo("WATCHED"); // 다 본 기록은 덮지 않는다
        assertThat(rewatch.viewCount()).isEqualTo(4);
        assertThat(balance(p)).isEqualTo(balance);
        assertThatThrownBy(() -> tx.execute(s -> finale.recordView(p, "HACKED"))).isInstanceOf(ApiProblem.class);
    }

    @Test
    void recapCountsLiveRecordsForTheFinaleAnimationWithoutCompleting() {
        UUID p = player(0);
        campaign(p, "ACT3");
        jdbc.update("INSERT INTO main_story_progress(player_id,enrollment_type,status,current_chapter,current_step,completed_at) VALUES (?,'NEW_ACCOUNT','COMPLETED',6,'COMPLETED',now())", p);
        jdbc.update("INSERT INTO player_place_discoveries(player_id,place_code,discovery_source) VALUES (?,'GWANGHWAMUN','VISIT'),(?,'HONGDAE','VISIT')", p, p);
        jdbc.update("""
                INSERT INTO fish_collection(player_id,species_code,first_caught_at,first_catch_id,catch_count,best_cm,last_caught_at)
                VALUES (?,'MINNOW',now(),gen_random_uuid(),3,7,now()),(?,'ANCHOVY',now(),gen_random_uuid(),2,9,now())
                """, p, p);
        income(p, "2026-11-01T10:00:00Z");

        Map<String, Object> recap = tx.execute(s -> finale.recap(p));
        // 지금 센 값은 JSON 을 거치지 않아 Integer · Long 이 섞인다 → 숫자로 비교
        Map<String, Long> counted = new java.util.LinkedHashMap<>();
        for (String key : List.of("chaptersCleared", "placesVisited", "fishCaught", "fishSpecies", "deliveries", "totalEarned"))
            counted.put(key, recap.get(key) instanceof Number n ? n.longValue() : null);
        assertThat(counted).isEqualTo(Map.of("chaptersCleared", 6L, "placesVisited", 2L, "fishCaught", 5L,
                "fishSpecies", 2L, "deliveries", 1L, "totalEarned", 100L));
        assertThat(recap).doesNotContainKeys("drawnRides", "racesFinished", "cropsSold");
        // 기록만 읽는다: 본편 완료 · 보상 · 막은 그대로
        assertThat(tx.execute(s -> finale.view(p)).completed()).isFalse();
        assertThat(act(p)).isEqualTo("ACT3");
        assertThat(balance(p)).isZero();
    }

    @Test
    void activityDaysBackfillFromServerLedgersByKstDate() {
        UUID p = player(0);
        // 같은 한국시간 날짜(11-01)의 두 기록 = 1일, 다음 날 레이스 = 1일, 미완주 레이스는 세지 않는다
        income(p, "2026-10-31T16:30:00Z");
        income(p, "2026-11-01T10:00:00Z");
        jdbc.update("""
                INSERT INTO racing_results(id,player_id,race_id,idempotency_key,request_hash,tier,car_id,car_key,stats,map_id,laps,ai_count,dnf,
                  finish_rank,finish_time,lap_times,response_json,created_at)
                VALUES (gen_random_uuid(),?,gen_random_uuid(),?,'h','ROOKIE','c','k','{}','m',1,1,false,1,60,'[]','{}',?)
                """, p, "r1-" + p, Timestamp.from(Instant.parse("2026-11-02T03:00:00Z")));
        jdbc.update("""
                INSERT INTO racing_results(id,player_id,race_id,idempotency_key,request_hash,tier,car_id,car_key,stats,map_id,laps,ai_count,dnf,
                  lap_times,response_json,created_at)
                VALUES (gen_random_uuid(),?,gen_random_uuid(),?,'h','ROOKIE','c','k','{}','m',1,1,true,'[]','{}',?)
                """, p, "r2-" + p, Timestamp.from(Instant.parse("2026-11-05T03:00:00Z")));
        tx.executeWithoutResult(s -> finale.syncActivityDays(p));
        tx.executeWithoutResult(s -> finale.syncActivityDays(p));
        assertThat(jdbc.queryForList("SELECT activity_day::text FROM player_activity_days WHERE player_id=? ORDER BY 1", String.class, p))
                .containsExactly("2026-11-01", "2026-11-02");
    }

    // ---------------------------------------------------------------- helpers

    private LongGoalService.LongGoals goals() {
        return new LongGoalService.LongGoals(
                new LongGoalService.PremiumApartment(apartment, true, apartment, apartment, apartment),
                new LongGoalService.RacingMastery(racing ? 50 : 30, 50, 0, null, 0, racing),
                new NetWorthService.NetWorth(worth, 0, 0, Map.of(), 0, worth),
                new LongGoalService.BattleRoyale(battle ? 5 : 3, 5, battle ? 2 : 6, battle, battle),
                new BusinessService.Summary("FISHERY", businessGoal ? 3 : 2, 2, businessProfit, businessGoal),
                new LongGoalService.GameMasteries(games ? 2 : 1, 2, 50, List.of(
                        new LongGoalService.GameLevel("fruit", "과일 받기", 50, 6_860, 6_860, true),
                        new LongGoalService.GameLevel("stairs", "63빌딩 무한의 계단", games ? 50 : 49, 0, 6_860, games)), games));
    }

    private static List<String> blockers(FinaleService.Qualification q) {
        return q.conditions().stream().filter(c -> !c.met()).map(FinaleService.Condition::code).toList();
    }

    private BusinessOperations.Result complete(UUID p, String key) {
        return tx.execute(s -> finale.complete(p, key + "-" + p.toString().substring(0, 8)));
    }

    private UUID player(long coins) {
        UUID account = UUID.randomUUID(), id = UUID.randomUUID();
        jdbc.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')", account);
        jdbc.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,?)", id, account, "s8" + id.toString().substring(0, 8), coins);
        return id;
    }

    private void campaign(UUID p, String act) {
        jdbc.update("INSERT INTO main_story_campaign(player_id,act) VALUES (?,?)", p, act);
    }

    private void days(UUID p, int n) {
        LocalDate start = LocalDate.of(2026, 10, 1);
        for (int i = 0; i < n; i++)
            jdbc.update("INSERT INTO player_activity_days(player_id,activity_day,first_source) VALUES (?,?,'TEST') ON CONFLICT DO NOTHING",
                    p, java.sql.Date.valueOf(start.plusDays(i)));
    }

    private void income(UUID p, String at) {
        jdbc.update("INSERT INTO income_events(player_id,content_key,base_amount,paid_amount,created_at) VALUES (?,?,?,?,?)",
                p, "DELIVERY", 100, 100, Timestamp.from(Instant.parse(at)));
    }

    private String act(UUID p) {
        return jdbc.queryForObject("SELECT act FROM main_story_campaign WHERE player_id=?", String.class, p);
    }

    private long balance(UUID p) {
        return jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, p);
    }
}
