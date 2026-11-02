package com.ssafy.seoulisland.fishing;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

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
            admin.updateMix(me, new MixUpdate("SHORE", Map.of("S+", 0.0, "S", 0.5, "A", 5.5, "B", 22.0, "C", 72.0), "되돌림"));
        }
        assertThat(rules.current().mix()).as("mix restored").isEqualTo(beforeMix);
        assertThat(rules.current().species()).as("species").isEqualTo(beforeSpecies);
        assertThat(rules.current().tableVersion()).isEqualTo(before);
    }

    @Test
    void species_can_be_edited_and_hidden_but_not_broken() {
        UUID me = player("ADMIN");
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
            admin.updateSpecies(me, "GOBY", new SpeciesUpdate(null, null, 4L, null, true, "되돌림"));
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
    void force_register_and_reset_only_for_test_admin_accounts() {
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
        assertThat(db.queryForObject("SELECT count(*) FROM player_titles WHERE player_id=? AND code LIKE 'fishdex:%'", Long.class, tester)).isEqualTo(1L);
        Map<String, Object> reset = admin.resetCollection(me, tester, "QA 초기화");
        assertThat(reset.get("entries")).isEqualTo(1);
        assertThat(db.queryForObject("SELECT count(*) FROM fish_collection WHERE player_id=?", Long.class, tester)).isZero();
        assertThat(db.queryForObject("SELECT count(*) FROM fish_collection_rewards WHERE player_id=?", Long.class, tester)).isZero();
        assertThat(admin.forceRegister(me, tester, "MINNOW", "QA 다시").get("newSpecies")).isEqualTo(true);
    }
}
