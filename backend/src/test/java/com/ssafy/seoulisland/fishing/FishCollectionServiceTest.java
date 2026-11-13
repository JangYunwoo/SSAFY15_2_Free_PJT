package com.ssafy.seoulisland.fishing;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.support.PostgresInitializer;

/** 물고기 도감: 직접 낚은 것만 등록, 최초 등록 · 단계 · 구역 보상 한 번 */
@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class FishCollectionServiceTest {
    @Autowired FishingMarketService fishing;
    @Autowired FishCollectionService collection;
    @Autowired FishingFlags flags;
    @Autowired FishingRuleStore rules;
    @Autowired JdbcTemplate db;
    @Autowired TransactionTemplate tx;
    @MockitoBean Island island;

    @AfterEach
    void flagsOn() {
        flags.set(FishingFlags.FISH_COLLECTION, true, null);
    }

    private PlayerPrincipal player() {
        UUID account = UUID.randomUUID();
        UUID player = UUID.randomUUID();
        db.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')", account);
        db.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,0)",
                player, account, "d" + player.toString().substring(0, 8));
        when(island.atFishingWorld(account)).thenReturn(true);
        return new PlayerPrincipal(account, player, "도감");
    }

    /** 입질 · 릴 시간이 지난 v2 던지기 하나 (어종 고정) */
    private UUID readyCast(PlayerPrincipal me, String code, int cm) {
        UUID id = UUID.randomUUID();
        db.update("""
                INSERT INTO sea_fish_catches(id,player_id,species_code,length_cm,grade,size_class,sale_price,zone_code,access,bait,
                                             rule_version,table_version,cast_at,bite_at)
                SELECT ?,?,code,?,grade,'NORMAL',v2_price,'SOUTH_COAST','SHORE','BASIC','fishing-rules:v2','test',
                       now() - interval '20 seconds', now() - interval '10 seconds' FROM fish_species WHERE code=?
                """, id, me.playerId(), cm, code);
        return id;
    }

    private long coins(PlayerPrincipal me) {
        return db.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, me.playerId());
    }

    @Test
    void sellingKeepsCatchHistoryBestLengthAndShowcaseRecord() {
        PlayerPrincipal me = player();
        UUID id = readyCast(me, "SEA_BREAM", 55);
        fishing.claim(me, id, "record-claim-" + id);
        Map<String, Object> before = collection.detail(me.playerId(), "SEA_BREAM");
        when(island.atNoryangjinMarket(me.accountId())).thenReturn(true);
        fishing.sell(me, id, "record-sale-" + id);
        Map<String, Object> after = collection.detail(me.playerId(), "SEA_BREAM");
        assertThat(after.get("obtained")).isEqualTo(true);
        for (String key : List.of("bestCm", "count", "firstCaughtAt", "lastCaughtAt"))
            assertThat(after.get(key)).as(key).isEqualTo(before.get(key));
        assertThat(after.get("showcaseCatchId")).isEqualTo(id);
        assertThat(fishing.showcase(me, id).get("lengthCm")).isEqualTo(55);
        assertThat((List<?>) fishing.inventory(me).get("items")).isEmpty();
        assertThatThrownBy(() -> fishing.sell(me, id, "record-resale-" + id)).isInstanceOf(ApiProblem.class);
    }

    @Test
    void first_catch_registers_once_and_pays_first_reward_xp_and_beginner_title_once() {
        PlayerPrincipal me = player();
        UUID cast = readyCast(me, "SEA_BREAM", 40);
        var claimed = fishing.claim(me, cast, "dex-" + cast);
        assertThat(claimed.body().path("collection").path("newSpecies").asBoolean()).isTrue();
        // 참돔 S 320냥 × 85% = 272냥 + 1종 단계(칭호만)
        assertThat(coins(me)).isEqualTo(272L);
        fishing.claim(me, cast, "dex-" + cast); // 같은 키 재전송
        assertThat(coins(me)).isEqualTo(272L);
        assertThat(db.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='FISH_COLLECTION_REWARD'",
                Long.class, me.playerId())).isEqualTo(1L);
        assertThat(db.queryForList("SELECT xp FROM game_xp_grants WHERE player_id=? AND source_type='FISH_DEX'", Integer.class, me.playerId()))
                .containsExactly(150);
        // 2026-11-07 칭호 개편: 예전 1종 칭호(초보 낚시꾼)는 새로 주지 않음 · 첫 비율 단계(5%)는 여러 종이 필요
        assertThat(db.queryForList("SELECT label FROM player_titles WHERE player_id=?", String.class, me.playerId())).doesNotContain("초보 낚시꾼");

        UUID again = readyCast(me, "SEA_BREAM", 55);
        var second = fishing.claim(me, again, "dex2-" + again);
        assertThat(second.body().path("collection").path("newSpecies").asBoolean()).isFalse();
        assertThat(coins(me)).isEqualTo(272L);
        var row = db.queryForMap("SELECT catch_count,best_cm FROM fish_collection WHERE player_id=? AND species_code='SEA_BREAM'", me.playerId());
        assertThat(row.get("catch_count")).isEqualTo(2);
        assertThat(((Number) row.get("best_cm")).intValue()).isEqualTo(55);
    }

    @Test
    void unobtained_species_hide_name_and_details_and_rates_count_by_zone() {
        PlayerPrincipal me = player();
        UUID cast = readyCast(me, "MINNOW", 4);
        fishing.claim(me, cast, "m-" + cast);
        Map<String, Object> mine = collection.mine(me.playerId());
        assertThat(mine.get("obtained")).isEqualTo(1);
        assertThat(mine.get("total")).isEqualTo(200);
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> species = (List<Map<String, Object>>) mine.get("species");
        Map<String, Object> minnow = species.stream().filter(s -> s.get("code").equals("MINNOW")).findFirst().orElseThrow();
        Map<String, Object> grouper = species.stream().filter(s -> s.get("code").equals("LONGTOOTH_GROUPER")).findFirst().orElseThrow();
        assertThat(minnow.get("name")).isEqualTo("송사리");
        assertThat(grouper).doesNotContainKeys("name", "sci", "traits", "basePrice", "color");
        assertThat(grouper.get("shape")).isNotNull();
        // 수산생물 200종: 못 낚은 것도 구분(kind)은 보인다 (도감 필터) · 민물 갑각류 · 바다 두족류
        Map<String, Map<String, Object>> byCode = species.stream().collect(java.util.stream.Collectors.toMap(s -> (String) s.get("code"), s -> s));
        assertThat(minnow.get("kind")).isEqualTo("FISH");
        assertThat(byCode.get("SNOW_CRAB")).containsEntry("kind", "CRUSTACEAN").containsEntry("shape", "crab").doesNotContainKey("name");
        assertThat(byCode.get("MITTEN_CRAB")).containsEntry("kind", "CRUSTACEAN").containsEntry("water", "FRESH");
        assertThat(byCode.get("FIREFLY_SQUID")).containsEntry("kind", "CEPHALOPOD").containsEntry("water", "SEA");
        assertThat(byCode.get("GIANT_PACIFIC_OCTOPUS")).containsEntry("shape", "octopus");
        @SuppressWarnings("unchecked")
        Map<String, Map<String, Object>> zones = (Map<String, Map<String, Object>>) mine.get("zones");
        assertThat(zones.get("HAN_RIVER").get("obtained")).isEqualTo(1);
        assertThat(collection.detail(me.playerId(), "LONGTOOTH_GROUPER")).doesNotContainKey("name");
        assertThat(collection.detail(me.playerId(), "MINNOW")).containsKeys("sales", "serverBestCm", "bestByBait");
        assertThatThrownBy(() -> collection.detail(me.playerId(), "NOPE")).isInstanceOf(ApiProblem.class);
    }

    @Test
    void hidden_species_are_not_listed() {
        PlayerPrincipal me = player();
        db.update("UPDATE fish_species SET visible=false WHERE code='GOBY'");
        try {
            rules.reload();
            Map<String, Object> mine = collection.mine(me.playerId());
            assertThat(mine.get("total")).isEqualTo(199);
            assertThatThrownBy(() -> collection.detail(me.playerId(), "GOBY")).isInstanceOf(ApiProblem.class);
        } finally {
            db.update("UPDATE fish_species SET visible=true WHERE code='GOBY'");
            rules.reload();
        }
    }

    @Test
    void milestone_and_zone_titles_are_granted_once_when_reached() {
        PlayerPrincipal me = player();
        List<String> all = rules.current().species().stream().map(FishingRules.Species::code).toList();
        for (String code : all)
            tx.executeWithoutResult(s -> collection.register(me.playerId(), UUID.randomUUID(), code, 10, "NORMAL", "SOUTH_COAST", "SHORE"));
        // 재등록해도 보상은 그대로
        for (String code : all)
            tx.executeWithoutResult(s -> collection.register(me.playerId(), UUID.randomUUID(), code, 12, "NORMAL", "SOUTH_COAST", "SHORE"));
        List<String> titles = db.queryForList("SELECT label FROM player_titles WHERE player_id=?", String.class, me.playerId());
        // 2026-11-07 개편: 비율 단계(5 · 15 · 30 · 50 · 75 · 100%)만 새로 주고 예전 단계(legacy)는 새로 주지 않는다
        assertThat(titles).contains("새싹 낚시꾼", "물길 탐험가", "바다 사냥꾼", "어류 연구가", "어류 박사", "서울 어류 대도감",
                "한강 · 하천 도감 완성", "제주 암초 도감 완성");
        assertThat(titles).doesNotContain("초보 낚시꾼", "한국 어류 박사");
        assertThat(db.queryForObject("SELECT count(*) FROM fish_collection_rewards WHERE player_id=? AND reward_code LIKE 'dex2:%'",
                Long.class, me.playerId())).isEqualTo(6L);
        assertThat(db.queryForObject("SELECT count(*) FROM fish_collection_rewards WHERE player_id=? AND reward_code LIKE 'first:%'",
                Long.class, me.playerId())).isEqualTo(200L);
        long expected = rules.current().species().stream()
                .mapToLong(s -> Math.max(1, Math.round(s.price() * FishingRules.GRADE_INFO.get(s.grade()).firstRewardRate()))).sum() + 30;
        assertThat(coins(me)).isEqualTo(expected);
        assertThat(expected).isBetween(24000L, 28500L); // 수산생물 200종 (기존 83종 + 새 117종) 첫 등록 보상 합계 — 한 번씩만 받는다
    }

    // Value: protects=200종 기준 칭호 개편 · 예전 칭호 보존 · 한 번만 지급; fails_when=예전 칭호가 사라지거나 새 단계가 두 번 나가거나 내부 메모가 화면 DTO 에 남음; why_new=칭호 개편 (11-07 터미널 3)
    @Test
    void legacy_titles_stay_and_new_tiers_follow_configured_total() {
        PlayerPrincipal me = player();
        // 개편 전에 받은 예전 단계 (1종 · 초보 낚시꾼)
        db.update("INSERT INTO fish_collection_rewards(player_id,reward_code,coins,xp,title_code) VALUES (?,'dex:1',0,0,'fishdex:1')", me.playerId());
        collection.dexTotalSpecies(200);
        try {
            List<String> ten = rules.current().species().stream().filter(FishingRules.Species::visible).map(FishingRules.Species::code)
                    .limit(10).toList();
            for (String code : ten)
                tx.executeWithoutResult(s -> collection.register(me.playerId(), UUID.randomUUID(), code, 10, "NORMAL", "SOUTH_COAST", "SHORE"));
            // 같은 어종을 다시 낚아도 (재정산 · 재전송) 단계 보상은 한 번
            tx.executeWithoutResult(s -> collection.register(me.playerId(), UUID.randomUUID(), ten.getFirst(), 11, "NORMAL", "SOUTH_COAST", "SHORE"));
            assertThat(db.queryForObject("SELECT count(*) FROM fish_collection_rewards WHERE player_id=? AND reward_code='dex2:p5'",
                    Long.class, me.playerId())).isEqualTo(1L);
            assertThat(db.queryForObject("SELECT count(*) FROM fish_collection_rewards WHERE player_id=? AND reward_code='dex2:p15'",
                    Long.class, me.playerId())).isZero(); // 200종 기준 30종 필요
            assertThat(db.queryForObject("SELECT count(*) FROM fish_collection_rewards WHERE player_id=? AND reward_code='dex:1'",
                    Long.class, me.playerId())).as("legacy 기록은 회수하지 않음").isEqualTo(1L);

            @SuppressWarnings("unchecked")
            List<Map<String, Object>> steps = (List<Map<String, Object>>) collection.mine(me.playerId()).get("milestones");
            assertThat(steps.stream().filter(x -> Boolean.FALSE.equals(x.get("legacy"))).map(x -> x.get("count")).toList())
                    .containsExactly(10, 30, 60, 100, 150, 200);
            assertThat(steps.getFirst()).containsEntry("reached", true).containsEntry("title", "새싹 낚시꾼");
            assertThat(steps).anySatisfy(x -> assertThat(x).containsEntry("legacy", true).containsEntry("title", "초보 낚시꾼"));
            assertThat(steps).allSatisfy(x -> assertThat(x).doesNotContainKey("note"));
        } finally {
            collection.dexTotalSpecies(0);
        }
    }

    @Test
    void collection_flag_off_stops_registration() {
        flags.set(FishingFlags.FISH_COLLECTION, false, null);
        PlayerPrincipal me = player();
        UUID cast = readyCast(me, "CARP", 40);
        var claimed = fishing.claim(me, cast, "off-" + cast);
        assertThat(claimed.body().has("collection")).isFalse();
        assertThat(db.queryForObject("SELECT count(*) FROM fish_collection WHERE player_id=?", Long.class, me.playerId())).isZero();
    }
}
