package com.ssafy.seoulisland.fishing;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

import com.ssafy.seoulisland.fishing.FishingAdminService.FlagUpdate;
import com.ssafy.seoulisland.fishing.FishingAdminService.MixUpdate;
import com.ssafy.seoulisland.fishing.FishingAdminService.SpeciesUpdate;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.support.PostgresInitializer;

/** 관리자 낚시 · 도감: 어종 수정 · 숨기기, 등급 확률 합 검사, 기능 플래그, 테스트 계정 강제 등록 · 초기화 */
@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class FishingAdminServiceTest {
    @Autowired FishingAdminService admin;
    @Autowired FishingRuleStore rules;
    @Autowired FishingFlags flags;
    @Autowired JdbcTemplate db;
    @Autowired FishCollectionService collection;
    @Autowired org.springframework.transaction.support.TransactionTemplate tx;
    @MockitoBean Island island;

    private UUID player(String role) {
        UUID account = UUID.randomUUID(), player = UUID.randomUUID();
        db.update("INSERT INTO accounts(id,role,status) VALUES (?,?,'ACTIVE')", account, role);
        db.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,0)", player, account, "a" + player.toString().substring(0, 8));
        return player;
    }

    @Test
    void grade_mix_must_sum_to_100_and_changes_the_table_version() {
        UUID me = player("ADMIN");
        String before = rules.current().tableVersion();
        var beforeMix = rules.current().mix();
        var beforeSpecies = rules.current().species();
        assertThatThrownBy(() -> admin.updateMix(me, new MixUpdate("SHORE", Map.of("S+", 0.0, "S", 1.0, "A", 5.5, "B", 22.0, "C", 72.0), "테스트")))
                .isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "FISH_MIX_SUM");
        assertThatThrownBy(() -> admin.updateMix(me, new MixUpdate("SHORE", Map.of("S", 1.0, "A", 5.5, "B", 22.0, "C", 71.5), "테스트")))
                .isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "FISH_MIX_GRADES");
        assertThatThrownBy(() -> admin.updateMix(me, new MixUpdate("SHORE", Map.of("S+", 0.0, "S", 0.5, "A", 5.5, "B", 22.0, "C", 72.0), " ")))
                .isInstanceOf(com.ssafy.seoulisland.global.error.ApiV1Exception.class)
                .extracting(e -> ((com.ssafy.seoulisland.global.error.ApiV1Exception) e).code())
                .isEqualTo(com.ssafy.seoulisland.global.error.ErrorCode.INVALID_REQUEST);
        try {
            admin.updateMix(me, new MixUpdate("SHORE", Map.of("S+", 0.0, "S", 1.0, "A", 5.0, "B", 22.0, "C", 72.0), "확률 조정 테스트"));
            assertThat(rules.current().mix().get(FishingRules.Access.SHORE).get("S")).isEqualTo(1.0);
            assertThat(rules.current().tableVersion()).isNotEqualTo(before);
            assertThat(db.queryForObject("SELECT count(*) FROM admin_actions WHERE admin_player_id=? AND action='FISH_GRADE_MIX_UPDATE'",
                    Long.class, me)).isEqualTo(1L);
        } finally {
            admin.updateMix(me, new MixUpdate("SHORE", beforeMix.get(FishingRules.Access.SHORE), "되돌림"));
        }
        assertThat(rules.current().mix()).as("mix restored").isEqualTo(beforeMix);
        assertThat(rules.current().species()).as("species").isEqualTo(beforeSpecies);
        assertThat(rules.current().tableVersion()).isEqualTo(before);
    }

    @Test
    void species_can_be_edited_and_hidden_but_not_broken() {
        UUID me = player("ADMIN");
        long gobyPrice = rules.current().byCode("GOBY").price();
        assertThatThrownBy(() -> admin.updateSpecies(me, "GOBY", new SpeciesUpdate(null, "X", null, null, null, "등급 테스트")))
                .isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "FISH_GRADE_INVALID");
        assertThatThrownBy(() -> admin.updateSpecies(me, "GOBY", new SpeciesUpdate("송사리", null, null, null, null, "이름 중복")))
                .isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "FISH_NAME_DUPLICATE");
        assertThatThrownBy(() -> admin.updateSpecies(me, "NOPE", new SpeciesUpdate(null, null, 5L, null, null, "없는 어종")))
                .isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "FISH_SPECIES_NOT_FOUND");
        try {
            var r = admin.updateSpecies(me, "GOBY", new SpeciesUpdate(null, null, 6L, null, false, "숨기기 테스트"));
            assertThat(r.get("warnings").toString()).contains("기준가");
            assertThat(rules.current().byCode("GOBY").visible()).isFalse();
            assertThat(rules.current().byCode("GOBY").price()).isEqualTo(6L);
            assertThat(rules.current().pool(new FishingRules.Conditions("HAN_RIVER", FishingRules.Access.SHORE, false, "SPRING", "BASIC")))
                    .noneMatch(e -> e.species().code().equals("GOBY"));
        } finally {
            admin.updateSpecies(me, "GOBY", new SpeciesUpdate(null, null, gobyPrice, null, true, "되돌림"));
        }
        assertThat(rules.current().byCode("GOBY").visible()).isTrue();
    }

    @Test
    void flags_toggle_with_reason_and_unknown_flags_are_rejected() {
        UUID me = player("ADMIN");
        try {
            assertThat(admin.setFlag(me, FishingFlags.FISH_COLLECTION, new FlagUpdate(false, "점검")).get(FishingFlags.FISH_COLLECTION)).isFalse();
            assertThat(flags.on(FishingFlags.FISH_COLLECTION)).isFalse();
        } finally {
            admin.setFlag(me, FishingFlags.FISH_COLLECTION, new FlagUpdate(true, "되돌림"));
        }
        assertThatThrownBy(() -> admin.setFlag(me, "NOPE", new FlagUpdate(true, "모름"))).isInstanceOf(ApiProblem.class);
    }

    @Test
    void force_register_only_for_test_admin_accounts_and_reset_works() {
        UUID me = player("ADMIN");
        UUID user = player("USER");
        assertThatThrownBy(() -> admin.forceRegister(me, user, "MINNOW", "QA 등록"))
                .isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "FISH_TEST_ACCOUNT_ONLY");
        UUID tester = player("ADMIN");
        assertThat(admin.forceRegister(me, tester, "MINNOW", "QA 등록").get("newSpecies")).isEqualTo(true);
        // 이미 등록돼 있으면 다시 잡은 기록을 만들지 않고 changed:false (9번 2-c)
        Map<String, Object> again = admin.forceRegister(me, tester, "MINNOW", "QA 등록");
        assertThat(again.get("changed")).isEqualTo(false);
        assertThat(db.queryForObject("SELECT catch_count FROM fish_collection WHERE player_id=? AND species_code='MINNOW'", Integer.class, tester))
                .isEqualTo(1);
        // 2026-11-07 개편: 1종 단계(legacy dex:1)는 새로 주지 않는다. 첫 단계는 전체 공개 어종의 5%
        long firstTier = (long) Math.ceil(rules.current().species().stream().filter(FishingRules.Species::visible).count() * 5 / 100.0);
        assertThat(db.queryForObject("SELECT count(*) FROM player_titles WHERE player_id=? AND code LIKE 'fishdex:%'", Long.class, tester))
                .isEqualTo(firstTier <= 1 ? 1L : 0L);
        Map<String, Object> reset = admin.resetCollection(me, tester, "QA 초기화");
        assertThat(reset.get("entries")).isEqualTo(1);
        assertThat(db.queryForObject("SELECT count(*) FROM fish_collection WHERE player_id=?", Long.class, tester)).isZero();
        assertThat(db.queryForObject("SELECT count(*) FROM fish_collection_rewards WHERE player_id=?", Long.class, tester)).isZero();
        assertThat(admin.forceRegister(me, tester, "MINNOW", "QA 다시").get("newSpecies")).isEqualTo(true);
    }

    private long count(String sql, Object... args) {
        return db.queryForObject(sql, Long.class, args);
    }

    @Test
    void unlock_all_works_for_any_account_without_rewards_and_is_idempotent() {
        UUID me = player("ADMIN");
        UUID user = player("USER");
        db.update("UPDATE players SET coin_balance=777 WHERE id=?", user);
        long visible = rules.current().species().stream().filter(FishingRules.Species::visible).count();
        // 이미 있는 어종은 건너뛴다
        db.update("""
                INSERT INTO fish_collection(player_id,species_code,first_caught_at,first_catch_id,catch_count,best_cm,last_caught_at)
                VALUES (?,'MINNOW',now(),?,3,9,now())
                """, user, UUID.randomUUID());
        assertThatThrownBy(() -> admin.unlockAll(me, user, " "))
                .isInstanceOf(com.ssafy.seoulisland.global.error.ApiV1Exception.class)
                .extracting(e -> ((com.ssafy.seoulisland.global.error.ApiV1Exception) e).code())
                .isEqualTo(com.ssafy.seoulisland.global.error.ErrorCode.INVALID_REQUEST);
        assertThat(count("SELECT count(*) FROM fish_collection WHERE player_id=?", user)).isEqualTo(1L);

        Map<String, Object> r = admin.unlockAll(me, user, "QA 도감 전체");
        assertThat(r.get("added")).isEqualTo((int) visible - 1);
        assertThat(r.get("changed")).isEqualTo(true);
        assertThat(count("SELECT count(*) FROM fish_collection WHERE player_id=?", user)).isEqualTo(visible);
        assertThat(db.queryForObject("SELECT catch_count FROM fish_collection WHERE player_id=? AND species_code='MINNOW'", Integer.class, user))
                .as("existing row untouched").isEqualTo(3);
        assertThat(db.queryForObject("SELECT best_cm FROM fish_collection WHERE player_id=? AND species_code='GOBY'", Integer.class, user))
                .isEqualTo(rules.current().byCode("GOBY").minCm());
        // 보상 없음: 냥 · 원장 · 경험치 · 칭호 그대로, 보상 키는 0냥 · 0경험치 · 칭호 없음 표시뿐
        assertThat(count("SELECT coin_balance FROM players WHERE id=?", user)).isEqualTo(777L);
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE player_id=?", user)).isZero();
        assertThat(count("SELECT count(*) FROM player_game_xp WHERE player_id=?", user)).isZero();
        assertThat(count("SELECT count(*) FROM player_titles WHERE player_id=?", user)).isZero();
        assertThat(count("SELECT count(*) FROM fish_collection_rewards WHERE player_id=? AND (coins>0 OR xp>0 OR title_code IS NOT NULL)", user)).isZero();
        assertThat(count("SELECT count(*) FROM fish_collection_rewards WHERE player_id=? AND reward_code='dex:1'", user)).isEqualTo(1L);
        assertThat(count("SELECT count(*) FROM fish_collection_rewards WHERE player_id=? AND reward_code='first:MINNOW'", user))
                .as("skipped species gets no marker").isZero();
        assertThat(count("SELECT count(*) FROM admin_actions WHERE admin_player_id=? AND action='FISH_COLLECTION_UNLOCK_ALL'", me)).isEqualTo(1L);

        // 두 번째는 0종, 감사 기록 추가 없음
        Map<String, Object> again = admin.unlockAll(me, user, "QA 도감 전체");
        assertThat(again.get("added")).isEqualTo(0);
        assertThat(again.get("changed")).isEqualTo(false);
        assertThat(count("SELECT count(*) FROM admin_actions WHERE admin_player_id=? AND action='FISH_COLLECTION_UNLOCK_ALL'", me)).isEqualTo(1L);

        assertThatThrownBy(() -> admin.unlockAll(me, UUID.randomUUID(), "없는 사람"))
                .isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "PLAYER_NOT_FOUND");
    }

    @Test
    void unlock_all_markers_stop_retroactive_milestone_rewards_on_a_later_real_registration() {
        UUID me = player("ADMIN");
        UUID user = player("USER");
        try {
            admin.updateSpecies(me, "GOBY", new SpeciesUpdate(null, null, null, null, false, "숨기기"));
            admin.unlockAll(me, user, "QA 도감 전체");
            assertThat(count("SELECT count(*) FROM fish_collection WHERE player_id=? AND species_code='GOBY'", user)).isZero();
        } finally {
            admin.updateSpecies(me, "GOBY", new SpeciesUpdate(null, null, null, null, true, "되돌림"));
        }
        // 다시 공개된 어종을 실제로 낚아 등록하면 그 어종 첫 보상만 받고, 수집 단계 · 칭호는 소급되지 않는다
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> rewards = (List<Map<String, Object>>) tx.execute(st ->
                collection.register(user, UUID.randomUUID(), "GOBY", rules.current().byCode("GOBY").minCm(), "NORMAL", null, null)).get("rewards");
        assertThat(rewards).isNotEmpty().allSatisfy(x -> assertThat(x.get("kind")).isEqualTo("first"));
        assertThat(count("SELECT count(*) FROM player_titles WHERE player_id=?", user)).isZero();
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE player_id=?", user)).isEqualTo(1L);
    }

    // Value: protects=admin user-panel fish dex switch turns off only the unlock-all rows and keeps real catches; fails_when=OFF deletes real catches or leaves zero-reward markers; why_new=ON/OFF switch is new (QA 11-02); seam=none; no_claim=admin UI rendering
    @Test
    void lock_all_removes_only_unlocked_rows_and_their_markers() {
        UUID me = player("ADMIN");
        UUID user = player("USER");
        db.update("""
                INSERT INTO fish_collection(player_id,species_code,first_caught_at,first_catch_id,first_zone,first_access,catch_count,best_cm,last_caught_at)
                VALUES (?,'MINNOW',now(),?,NULL,'SHORE',2,9,now())
                """, user, UUID.randomUUID());
        assertThat(admin.unlockAllState(user)).containsEntry("enabled", false);
        admin.unlockAll(me, user, "켜기");
        assertThat(admin.unlockAllState(user)).containsEntry("enabled", true);
        // 켠 뒤 실제로 또 낚은 어종 (GOBY) 은 남는다
        db.update("UPDATE fish_collection SET catch_count=2 WHERE player_id=? AND species_code='GOBY'", user);

        Map<String, Object> off = admin.lockAll(me, user, "끄기");
        assertThat(off.get("changed")).isEqualTo(true);
        assertThat(admin.unlockAllState(user)).containsEntry("enabled", false);
        assertThat(count("SELECT count(*) FROM fish_collection WHERE player_id=?", user)).isEqualTo(2L);
        assertThat(count("SELECT count(*) FROM fish_collection WHERE player_id=? AND species_code IN ('MINNOW','GOBY')", user)).isEqualTo(2L);
        assertThat(count("SELECT count(*) FROM fish_collection_rewards WHERE player_id=? AND reward_code<>'first:GOBY'", user)).isZero();
        assertThat(count("SELECT count(*) FROM admin_actions WHERE admin_player_id=? AND action='FISH_COLLECTION_LOCK_ALL'", me)).isEqualTo(1L);
        assertThat(admin.lockAll(me, user, "또 끄기").get("changed")).isEqualTo(false);
        assertThat(admin.unlockAll(me, user, "다시 켜기").get("changed")).isEqualTo(true);
    }

    @Test
    void reset_works_on_a_regular_account_and_clears_unlock_all() {
        UUID me = player("ADMIN");
        UUID user = player("USER");
        admin.unlockAll(me, user, "QA 도감 전체");
        Map<String, Object> reset = admin.resetCollection(me, user, "QA 초기화");
        assertThat((Integer) reset.get("entries")).isPositive();
        assertThat(count("SELECT count(*) FROM fish_collection WHERE player_id=?", user)).isZero();
        assertThat(count("SELECT count(*) FROM fish_collection_rewards WHERE player_id=?", user)).isZero();
        assertThat(count("SELECT count(*) FROM admin_actions WHERE admin_player_id=? AND action='FISH_COLLECTION_RESET'", me)).isEqualTo(1L);
        assertThat(admin.unlockAll(me, user, "다시 켜기").get("changed")).isEqualTo(true);
        assertThatThrownBy(() -> admin.resetCollection(me, UUID.randomUUID(), "없는 사람"))
                .isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "PLAYER_NOT_FOUND");
    }

    @Test
    @SuppressWarnings("unchecked")
    void view_collection_is_read_only_and_matches_the_player_dex_shape() {
        UUID me = player("ADMIN");
        UUID user = player("USER");
        db.update("""
                INSERT INTO fish_collection(player_id,species_code,first_caught_at,first_catch_id,catch_count,best_cm,best_size_class,last_caught_at)
                VALUES (?,'MINNOW',now(),?,4,11,'LARGE',now())
                """, user, UUID.randomUUID());
        Map<String, Object> mine = collection.mine(user);
        Map<String, Object> view = admin.viewCollection(user);

        assertThat(view.get("obtained")).isEqualTo(1).isEqualTo(mine.get("obtained"));
        assertThat(view.get("total")).isEqualTo(mine.get("total"));
        assertThat(view.get("zones")).isEqualTo(mine.get("zones"));
        assertThat(view.get("milestones")).isEqualTo(mine.get("milestones"));
        assertThat(((Map<String, Object>) view.get("player")).get("id")).isEqualTo(user);
        List<Map<String, Object>> species = (List<Map<String, Object>>) view.get("species");
        assertThat(species).hasSameSizeAs((List<?>) mine.get("species"));
        Map<String, Object> minnow = species.stream().filter(s -> "MINNOW".equals(s.get("code"))).findFirst().orElseThrow();
        assertThat(minnow).containsEntry("obtained", true).containsEntry("count", 4).containsEntry("bestCm", 11)
                .containsEntry("bestSizeClass", "LARGE");
        // 안 잡은 어종도 운영자는 이름을 본다 (플레이어 카드의 name 은 여전히 숨김)
        Map<String, Object> goby = species.stream().filter(s -> "GOBY".equals(s.get("code"))).findFirst().orElseThrow();
        assertThat(goby).containsEntry("obtained", false).doesNotContainKey("name")
                .containsEntry("speciesName", rules.current().byCode("GOBY").name());

        // 읽기 전용: 도감 · 보상 · 감사 기록 그대로
        assertThat(count("SELECT count(*) FROM fish_collection WHERE player_id=?", user)).isEqualTo(1L);
        assertThat(count("SELECT count(*) FROM fish_collection_rewards WHERE player_id=?", user)).isZero();
        assertThat(count("SELECT count(*) FROM admin_actions WHERE admin_player_id=?", me)).isZero();
        assertThatThrownBy(() -> admin.viewCollection(UUID.randomUUID()))
                .isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "PLAYER_NOT_FOUND");
    }
}
