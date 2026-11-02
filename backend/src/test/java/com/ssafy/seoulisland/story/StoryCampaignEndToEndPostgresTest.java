package com.ssafy.seoulisland.story;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.business.BusinessService;
import com.ssafy.seoulisland.economy.UpkeepService;
import com.ssafy.seoulisland.game.GameCatalog;
import com.ssafy.seoulisland.game.xp.GameMastery;
import com.ssafy.seoulisland.support.PostgresInitializer;

/**
 * 2번작업 9단계: 6장을 끝낸 계정이 3막 → 4막 → 5막 → 피날레 → 자유 플레이까지 가는 길을 가짜 판정 없이 실제 서비스로 확인한다.
 * 장기 목표 · 여권 · 사업 · 최종 자격 서비스는 바꿔 끼우지 않고, 그 서비스들이 읽는 원장(수입 · 정산 · 유지비 · 배틀 · 숙련)만 심는다.
 * 여권 칸은 칸마다 원장이 달라 증빙 행을 직접 넣는다 (칸별 원장 판정은 ContentPassportPostgresTest 가 본다).
 */
@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class StoryCampaignEndToEndPostgresTest {
    /** 지난 월요일들 (한국시간 정오) — 서로 다른 세 주. */
    private static final Instant WEEK1 = Instant.parse("2026-10-05T03:00:00Z");

    @Autowired JdbcTemplate jdbc;
    @Autowired ContentPassportService passport;
    @Autowired BusinessService business;
    @Autowired UpkeepService upkeep;
    @Autowired FinaleService finale;
    @Autowired TransactionTemplate tx;

    @Test
    void clearedAccountReachesFreePlayThroughRealLedgers() {
        UUID p = player(40_000);
        clearedChapterSix(p);

        // 3막: 여권 필수 칸을 다 채우면 다음 조회에서 4막
        tx.executeWithoutResult(s -> passport.get(p));
        assertThat(act(p)).isEqualTo("ACT3");
        fillPassport(p);
        assertThat(tx.execute(s -> passport.get(p)).complete()).isTrue();
        assertThat(act(p)).isEqualTo("ACT4");

        // 4막: 수산 유통 3주 정산 (모두 흑자) → 5막. 판매는 주마다 5일에 나눠 활동일도 함께 쌓인다.
        tx.executeWithoutResult(s -> business.register(p, "FISHERY", "reg-" + p, WEEK1));
        for (int week = 0; week < 3; week++) {
            Instant start = WEEK1.plus(Duration.ofDays(7L * week));
            for (int i = 0; i < 12; i++) sale(p, 500, start.plus(Duration.ofDays(i % 5)).plusSeconds(i));
            int w = week;
            tx.executeWithoutResult(s -> business.settle(p, "settle-" + w + "-" + p, start.plus(Duration.ofDays(6))));
        }
        assertThat(business.summary(p).storyGoalMet()).isTrue();
        assertThat(act(p)).isEqualTo("ACT5");

        // 5막: 아직 아파트 · 숙련 · 배틀이 없다
        var partial = tx.execute(s -> finale.evaluate(p));
        assertThat(partial.qualified()).isFalse();
        assertThat(blockers(partial)).containsExactlyInAnyOrder("PREMIUM_APARTMENT", "RACING_MASTERY", "GAME_MASTERY", "BATTLE_ROYALE");
        assertThat(partial.masteries()).hasSize(GameCatalog.all().size() - 2).noneMatch(g -> g.gameId().equals("kart") || g.gameId().equals("f1"));

        ownPremiumApartment(p);
        tx.executeWithoutResult(s -> upkeep.settle(p, "upkeep-" + p, Instant.now()));
        jdbc.update("INSERT INTO player_game_xp(player_id,game_id,xp,plays) VALUES (?,'kart',?,600)",
                p, GameMastery.xpForLevel(GameMastery.MAX_LEVEL));
        // 모든 게임 목표 숙련 (기본 Lv 15): 한 게임만 Lv 14 면 막힌다
        for (String game : GameCatalog.all().keySet())
            if (!game.equals("kart"))
                jdbc.update("INSERT INTO player_game_xp(player_id,game_id,xp,plays) VALUES (?,?,?,450)", p, game,
                        GameMastery.xpForLevel(game.equals("stairs") ? 14 : GameMastery.MAX_LEVEL));
        assertThat(tx.execute(s -> finale.evaluate(p)).conditions().stream().filter(c -> c.code().equals("GAME_MASTERY")).findFirst()
                .orElseThrow().blocker()).contains("63빌딩");
        jdbc.update("UPDATE player_game_xp SET xp=? WHERE player_id=? AND game_id='stairs'", GameMastery.xpForLevel(GameMastery.MAX_LEVEL), p);
        for (int i = 0; i < 4; i++) practiceBattle(p, 6);
        var almost = tx.execute(s -> finale.evaluate(p));
        assertThat(blockers(almost)).containsExactly("BATTLE_ROYALE"); // 5판 중 4판, 상위권 없음
        practiceBattle(p, 3);

        var q = tx.execute(s -> finale.evaluate(p));
        assertThat(blockers(q)).isEmpty();
        assertThat(q.qualified()).isTrue();
        assertThat(act(p)).isEqualTo("FINALE");

        long before = balance(p);
        tx.executeWithoutResult(s -> finale.complete(p, "finale-" + p));
        tx.executeWithoutResult(s -> finale.complete(p, "finale-again-" + p));
        assertThat(act(p)).isEqualTo("FREE_PLAY");
        assertThat(balance(p)).isEqualTo(before + 5_000);
        var view = tx.execute(s -> finale.view(p));
        assertThat(view.completed()).isTrue();
        assertThat(view.ending().snapshot()).containsEntry("businessName", "수산 유통").containsEntry("racingLevel", 50)
                .containsEntry("premiumApartment", true);
    }

    private static List<String> blockers(FinaleService.Qualification q) {
        return q.conditions().stream().filter(c -> !c.met()).map(FinaleService.Condition::code).toList();
    }

    private UUID player(long coins) {
        UUID account = UUID.randomUUID(), id = UUID.randomUUID();
        jdbc.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')", account);
        jdbc.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,?)", id, account,
                "e2e" + id.toString().substring(0, 8), coins);
        return id;
    }

    private void clearedChapterSix(UUID p) {
        jdbc.update("""
                INSERT INTO main_story_progress(player_id,enrollment_type,status,current_chapter,max_reached_chapter,current_step,completed_at)
                VALUES (?,'NEW_ACCOUNT','COMPLETED',6,6,'COMPLETED',now()-interval '30 days')
                """, p);
    }

    private void fillPassport(UUID p) {
        jdbc.update("""
                INSERT INTO player_passport_entries(player_id,item_code,evidence_type,evidence_id)
                SELECT ?,code,'E2E',code FROM content_passport_items WHERE required
                ON CONFLICT DO NOTHING
                """, p);
    }

    private void sale(UUID p, long amount, Instant at) {
        jdbc.update("INSERT INTO income_events(player_id,content_key,base_amount,paid_amount,created_at) VALUES (?,?,?,?,?)",
                p, "FISHING", amount, amount, Timestamp.from(at));
    }

    private void ownPremiumApartment(UUID p) {
        // 펜트하우스 매물은 몇 채뿐이고 같은 DB 를 쓰는 다른 테스트가 차지할 수 있어, 이 테스트 전용 매물을 하나 복제해 쓴다
        UUID parcel = UUID.randomUUID();
        tx.executeWithoutResult(s -> {
            jdbc.execute("CREATE TEMP TABLE e2e_parcel ON COMMIT DROP AS SELECT * FROM property_parcels "
                    + "WHERE property_class='APARTMENT' AND property_type='PENTHOUSE' LIMIT 1");
            jdbc.update("UPDATE e2e_parcel SET id=?,parcel_code=?,unit_label=?", parcel, "E2E-" + parcel.toString().substring(0, 8),
                    "E2E-" + parcel.toString().substring(0, 8));
            jdbc.update("INSERT INTO property_parcels SELECT * FROM e2e_parcel");
        });
        UUID asset = UUID.randomUUID();
        jdbc.update("INSERT INTO owned_assets(id,asset_type,owner_player_id,lifecycle_status) VALUES (?,'PROPERTY',?,'ACTIVE')", asset, p);
        jdbc.update("INSERT INTO property_instances(owned_asset_id,parcel_id,property_type,purchase_price,income_calculated_at) VALUES (?,?,?,1000,now())",
                asset, parcel, "PENTHOUSE");
    }

    private void practiceBattle(UUID p, int placement) {
        jdbc.update("""
                INSERT INTO battle_practice_results(match_id,player_id,difficulty,placement,participants,kills,damage,survived,engaged,left_match)
                VALUES (?,?,'normal',?,8,1,120,200,true,false)
                """, UUID.randomUUID(), p, placement);
    }

    private String act(UUID p) {
        return jdbc.queryForObject("SELECT act FROM main_story_campaign WHERE player_id=?", String.class, p);
    }

    private long balance(UUID p) {
        return jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, p);
    }
}
