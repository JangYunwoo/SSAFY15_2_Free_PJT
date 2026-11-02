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

@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
@org.springframework.context.annotation.Import(FakeIslandPositions.Config.class)
class ContentPassportPostgresTest {
    @Autowired JdbcTemplate jdbc;
    @Autowired MainStoryService story;
    @Autowired ContentPassportService passport;
    private UUID playerId;

    @BeforeEach
    void createPlayer() {
        UUID accountId = UUID.randomUUID();
        playerId = UUID.randomUUID();
        jdbc.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')", accountId);
        jdbc.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,0)",
                playerId, accountId, "pass" + playerId.toString().substring(0, 6));
        story.enrollNewAccount(playerId);
    }

    @Test
    void newAccountStartsInThePrologueWithAnEmptyPassport() {
        var view = passport.get(playerId);
        assertThat(view.act()).isEqualTo("PROLOGUE");
        assertThat(view.requiredDone()).isZero();
        assertThat(view.requiredTotal()).isEqualTo(20);
        assertThat(view.complete()).isFalse();
        assertThat(view.acts()).extracting(ContentPassportService.ActView::status)
                .containsExactly("ACTIVE", "LOCKED", "LOCKED", "LOCKED", "LOCKED", "LOCKED", "LOCKED");
        assertThat(view.items()).extracting(ContentPassportService.Item::area).contains("CASINO", "COMBAT", "COOP", "STYLE");
        assertThat(view.items()).filteredOn(i -> i.area().equals("STYLE")).extracting(ContentPassportService.Item::areaTitle).containsOnly("꾸미기");
    }

    @Test
    void existingLedgersAreCreditedRetroactivelyOnceWithTheFirstEvidence() {
        UUID fishSale = coin("FISH_SALE", 30);
        UUID race = racingResult(false);
        UUID casinoOp = operation("CASINO_SPIN", "pass-casino");
        jdbc.update("INSERT INTO casino_spins(id,player_id,business_operation_id,reel_a,reel_b,reel_c,wager,payout) VALUES (?,?,?,1,2,3,100,0)",
                UUID.randomUUID(), playerId, casinoOp);

        var first = done(passport.get(playerId));
        assertThat(first).containsKeys("LIFE_FISH_SALE", "DRIVE_RACE", "CASINO_TRY");
        assertThat(jdbc.queryForObject("SELECT evidence_id FROM player_passport_entries WHERE player_id=? AND item_code='LIFE_FISH_SALE'",
                String.class, playerId)).isEqualTo(fishSale.toString());
        assertThat(jdbc.queryForObject("SELECT evidence_id FROM player_passport_entries WHERE player_id=? AND item_code='DRIVE_RACE'",
                String.class, playerId)).isEqualTo(jdbc.queryForObject("SELECT id::text FROM racing_results WHERE race_id=?", String.class, race));

        coin("FISH_SALE", 40); // 다음 판매는 증빙을 바꾸지 않는다
        passport.get(playerId);
        passport.reconcile(playerId);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM player_passport_entries WHERE player_id=?", Integer.class, playerId)).isEqualTo(3);
        assertThat(jdbc.queryForObject("SELECT evidence_id FROM player_passport_entries WHERE player_id=? AND item_code='LIFE_FISH_SALE'",
                String.class, playerId)).isEqualTo(fishSale.toString());
        // 여권은 보상이 없다: 냥은 원장에 넣은 판매금 그대로
        assertThat(jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, playerId)).isEqualTo(70);
    }

    @Test
    void abandonedOrIdleRunsDoNotCount() {
        racingResult(true);
        UUID match = UUID.randomUUID();
        jdbc.update("INSERT INTO soccer_match_results(match_id,player_id,team,result,humans) VALUES (?,?,'B','LEFT',2)", match, playerId);
        UUID battle = UUID.randomUUID();
        jdbc.update("INSERT INTO battle_matches(id,rule_version,server_run_id,status,finished_at) VALUES (?,'v1',?,'finished',now())", battle, UUID.randomUUID());
        jdbc.update("INSERT INTO battle_results(match_id,player_id,placement,kills,damage,survived) VALUES (?,?,8,0,0,5)", battle, playerId);
        UUID aborted = UUID.randomUUID();
        jdbc.update("INSERT INTO battle_matches(id,rule_version,server_run_id,status) VALUES (?,'v1',?,'aborted')", aborted, UUID.randomUUID());
        jdbc.update("INSERT INTO battle_results(match_id,player_id,placement,kills,damage,survived) VALUES (?,?,1,3,300,300)", aborted, playerId);

        assertThat(done(passport.get(playerId))).doesNotContainKeys("DRIVE_RACE", "SOCIAL_MATCH", "COMBAT_BATTLE");

        UUID real = UUID.randomUUID();
        jdbc.update("INSERT INTO battle_matches(id,rule_version,server_run_id,status,finished_at) VALUES (?,'v1',?,'finished',now())", real, UUID.randomUUID());
        jdbc.update("INSERT INTO battle_results(match_id,player_id,placement,kills,damage,survived) VALUES (?,?,6,0,0,120)", real, playerId);
        assertThat(done(passport.get(playerId))).containsEntry("COMBAT_BATTLE", "BATTLE_MATCH");
    }

    @Test
    void chapterSixCompletersBecomeEpilogueChallengersAndMoveToActFourWhenThePassportIsFull() throws Exception {
        jdbc.update("UPDATE main_story_progress SET status='COMPLETED',current_chapter=6,current_step='COMPLETED',completed_at=now() WHERE player_id=?", playerId);
        String sql = new String(new org.springframework.core.io.ClassPathResource(
                "db/migration/V20261031032905__story_acts_content_passport.sql").getInputStream().readAllBytes(),
                java.nio.charset.StandardCharsets.UTF_8);
        int from = sql.indexOf("INSERT INTO main_story_campaign");
        jdbc.execute(sql.substring(from, sql.indexOf(';', from)));

        var epilogue = passport.get(playerId);
        assertThat(epilogue.act()).isEqualTo("ACT3");
        assertThat(epilogue.epilogueChallenge()).isTrue();
        assertThat(story.get(playerId).status()).isEqualTo("COMPLETED"); // 완료 기록은 그대로

        jdbc.update("""
                INSERT INTO player_passport_entries(player_id,item_code,evidence_type,evidence_id)
                SELECT ?,code,'TEST','test' FROM content_passport_items
                """, playerId);
        var full = passport.get(playerId);
        assertThat(full.complete()).isTrue();
        assertThat(full.act()).isEqualTo("ACT4");
        assertThat(full.acts()).filteredOn(a -> a.code().equals("ACT3")).singleElement()
                .extracting(ContentPassportService.ActView::status).isEqualTo("COMPLETED");
    }

    // Value: protects=꾸미기 칸 (미용실 · 옷가게 · 집 꾸미기) 이 서버 원장으로만 채워지고, 동물 캐릭터는 성형외과로 미용실 칸을 채울 수 있다; fails_when=공짜 · 보상 아이템이 인정되거나 사람이 성형외과로 미용실 칸을 채우거나 홈데코 원장이 빠짐; why_new=1102 꾸미기 칩 추가; seam=ContentPassportService.evidence; no_claim=가게 화면
    @Test
    void styleStampsNeedABoughtLookOrADecoratedHome() {
        jdbc.update("INSERT INTO player_customization(player_id,base_look) VALUES (?,'{\"type\":\"human\"}'::jsonb) ON CONFLICT (player_id) DO UPDATE SET base_look=EXCLUDED.base_look", playerId);
        jdbc.update("INSERT INTO customization_stock(player_id,item_code,quantity) VALUES (?,'eyes_round',1)", playerId);
        assertThat(done(passport.get(playerId))).doesNotContainKeys("STYLE_HAIR", "STYLE_OUTFIT", "STYLE_HOME");

        jdbc.update("UPDATE player_customization SET base_look='{\"type\":\"cat\"}'::jsonb WHERE player_id=?", playerId);
        jdbc.update("INSERT INTO customization_stock(player_id,item_code,quantity) VALUES (?,'hoodie_yellow',1)", playerId);
        operation("HOME_WALLPAPER", "pass-wallpaper");
        var style = done(passport.get(playerId));
        assertThat(style).containsEntry("STYLE_HAIR", "CUSTOMIZATION_STOCK").containsEntry("STYLE_OUTFIT", "CUSTOMIZATION_STOCK")
                .containsEntry("STYLE_HOME", "HOME_DECOR");
        assertThat(jdbc.queryForObject("SELECT evidence_id FROM player_passport_entries WHERE player_id=? AND item_code='STYLE_OUTFIT'",
                String.class, playerId)).isEqualTo("hoodie_yellow");
    }

    @Test
    void storyCompletersWithoutABackfillGetACampaignRowLazily() {
        jdbc.update("UPDATE main_story_progress SET status='COMPLETED',current_chapter=6,current_step='COMPLETED',completed_at=now() WHERE player_id=?", playerId);
        var view = passport.get(playerId);
        assertThat(view.act()).isEqualTo("ACT3");
        assertThat(view.epilogueChallenge()).isFalse();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM main_story_campaign WHERE player_id=?", Integer.class, playerId)).isOne();
    }

    private static Map<String, String> done(ContentPassportService.Passport view) {
        return view.items().stream().filter(ContentPassportService.Item::done)
                .collect(Collectors.toMap(ContentPassportService.Item::code, ContentPassportService.Item::evidenceType));
    }

    private UUID coin(String reason, long amount) {
        UUID op = operation(reason, "pass-" + UUID.randomUUID());
        UUID id = UUID.randomUUID();
        long balance = jdbc.queryForObject("UPDATE players SET coin_balance=coin_balance+? WHERE id=? RETURNING coin_balance", Long.class, amount, playerId);
        jdbc.update("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id) VALUES (?,?,?,?,?,?,?)",
                id, playerId, amount, balance, reason, op, op);
        return id;
    }

    private UUID operation(String type, String key) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO business_operations(id,actor_player_id,operation_type,idempotency_key,request_hash,status) VALUES (?,?,?,?,repeat('0',64),'COMMITTED')",
                id, playerId, type, key);
        return id;
    }

    private UUID racingResult(boolean dnf) {
        UUID raceId = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO racing_results(id,player_id,race_id,idempotency_key,request_hash,tier,car_id,car_key,stats,
                  map_id,laps,ai_count,dnf,finish_rank,finish_time,best_lap_time,lap_times,response_json,created_at,mode)
                VALUES (?,?,?, ?,repeat('0',64),'silver', 'pass-car','default',CAST('{}' AS jsonb),
                  'pass-map',2,5,?,?,?,30,CAST('[30,30]' AS jsonb),CAST('{}' AS jsonb),now(),'record')
                """, UUID.randomUUID(), playerId, raceId, "pass-race-" + raceId, dnf, dnf ? null : 1, dnf ? null : 60);
        return raceId;
    }
}
