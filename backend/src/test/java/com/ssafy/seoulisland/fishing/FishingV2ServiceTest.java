package com.ssafy.seoulisland.fishing;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.when;

import java.util.Optional;
import java.util.UUID;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

import com.ssafy.seoulisland.fishing.FishingMarketService.CastRequest;
import com.ssafy.seoulisland.fishing.FishingMarketService.HookResult;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.support.PostgresInitializer;

/** 낚시 v2 (35종 확률표 · 서버 입질 시각 · 잡을 때 판매가 저장 · 기능 플래그) */
@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class FishingV2ServiceTest {
    @Autowired FishingMarketService fishing;
    @Autowired FishingFlags flags;
    @Autowired FishingRuleStore store;
    @Autowired JdbcTemplate db;
    @MockitoBean Island island;

    @AfterEach
    void flagOn() {
        flags.set(FishingFlags.FISHING_V2, true, null);
    }

    private PlayerPrincipal player() {
        UUID account = UUID.randomUUID();
        UUID player = UUID.randomUUID();
        db.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')", account);
        db.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,0)",
                player, account, "v" + player.toString().substring(0, 8));
        PlayerPrincipal me = new PlayerPrincipal(account, player, "낚시꾼");
        when(island.atFishingWorld(account)).thenReturn(true);
        when(island.atNoryangjinMarket(account)).thenReturn(true);
        return me;
    }

    @Test
    void db_seed_matches_the_catalog_file() {
        FishingRules db = store.reload();
        FishingRules file = FishingRules.fromCatalogResource();
        assertThat(db.validate()).isEmpty();
        assertThat(db.species()).hasSize(200);
        assertThat(db.tableVersion()).isEqualTo(file.tableVersion());
        // 수산생물 구분(kind)도 카탈로그 파일과 같다 (물고기 · 갑각류 · 두족류)
        try (var in = getClass().getResourceAsStream("/fishing/fish-catalog.v2.json")) {
            var json = tools.jackson.databind.json.JsonMapper.builder().build().readTree(in);
            java.util.Map<String, String> kinds = new java.util.HashMap<>();
            json.path("species").forEach(s -> kinds.put(s.path("code").asString(), s.path("kind").asString()));
            java.util.Map<String, String> rows = new java.util.HashMap<>();
            this.db.query("SELECT code,kind FROM fish_species", rs -> { rows.put(rs.getString(1), rs.getString(2)); });
            assertThat(rows).containsAllEntriesOf(kinds);
            assertThat(kinds.values()).contains("FISH", "CRUSTACEAN", "CEPHALOPOD");
        } catch (java.io.IOException e) {
            throw new IllegalStateException(e);
        }
    }

    @Test
    void cast_records_server_decided_bite_grade_size_and_price_without_revealing_them() {
        PlayerPrincipal me = player();
        var cast = fishing.cast(me, "c-" + UUID.randomUUID(), new CastRequest(null, null, "han", "DOUGH"));
        assertThat(cast.body().path("biteInMs").asLong()).isBetween(4000L, 10000L);
        assertThat(cast.body().path("zone").asString()).isEqualTo("HAN_RIVER");
        assertThat(cast.body().path("access").asString()).isEqualTo("SHORE");
        assertThat(cast.body().has("speciesCode")).isFalse();
        assertThat(cast.body().has("grade")).isFalse();
        UUID id = UUID.fromString(cast.body().path("castId").asString());
        var row = db.queryForMap("SELECT s.water,f.grade,f.size_class,f.sale_price,f.zone_code,f.access,f.bait,f.rule_version,f.table_version,f.bite_at"
                + " FROM sea_fish_catches f JOIN fish_species s ON s.code=f.species_code WHERE f.id=?", id);
        assertThat(row.get("zone_code")).isEqualTo("HAN_RIVER");
        assertThat(row.get("bait")).isEqualTo("DOUGH");
        assertThat(row.get("rule_version")).isEqualTo(FishingRules.RULE_VERSION);
        assertThat(row.get("table_version")).isEqualTo(store.current().tableVersion());
        assertThat(row.get("grade")).isNotNull();
        assertThat(row.get("bite_at")).isNotNull();
        assertThat(((Number) row.get("sale_price")).longValue()).isPositive();
    }

    @Test
    void claim_before_server_bite_plus_reel_time_is_rejected_and_after_is_accepted_with_the_stored_price() {
        PlayerPrincipal me = player();
        var cast = fishing.cast(me, "c-" + UUID.randomUUID(), null);
        UUID id = UUID.fromString(cast.body().path("castId").asString());
        // 입질 시각은 아직 안 옴 → 너무 빠른 성공
        assertThatThrownBy(() -> fishing.claim(me, id, "early-" + id))
                .isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "FISH_CAST_INVALID");
        // 입질 2초 뒤 (릴 최소 3초 전) → 거절
        db.update("UPDATE sea_fish_catches SET bite_at=now() - interval '2 seconds', cast_at=now() - interval '12 seconds' WHERE id=?", id);
        assertThatThrownBy(() -> fishing.claim(me, id, "reel-" + id))
                .isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "FISH_CAST_INVALID");
        db.update("UPDATE sea_fish_catches SET bite_at=now() - interval '4 seconds' WHERE id=?", id);
        db.update("UPDATE sea_fish_catches SET sale_price=777 WHERE id=?", id);
        var claimed = fishing.claim(me, id, "ok-" + id);
        assertThat(claimed.body().path("salePrice").asLong()).isEqualTo(777);
        assertThat(claimed.body().path("grade").asString()).isNotBlank();
        // 기준가를 바꿔도 가방 속 생선 값은 잡을 때 정한 값
        db.update("UPDATE fish_species SET v2_price=v2_price*10 WHERE code=(SELECT species_code FROM sea_fish_catches WHERE id=?)", id);
        var sold = fishing.sell(me, id, "sell-" + id);
        assertThat(sold.body().path("salePrice").asLong()).isEqualTo(777);
        db.update("UPDATE fish_species SET v2_price=v2_price/10 WHERE code=(SELECT species_code FROM sea_fish_catches WHERE id=?)", id);
    }

    @Test
    void flag_off_falls_back_to_the_old_six_species_and_v1_rows() {
        flags.set(FishingFlags.FISHING_V2, false, null);
        PlayerPrincipal me = player();
        for (int i = 0; i < 5; i++) {
            db.update("DELETE FROM sea_fish_catches WHERE player_id=?", me.playerId());
            var cast = fishing.cast(me, "off-" + UUID.randomUUID(), new CastRequest(1.0, 1.0, "sea", "SQUID"));
            assertThat(cast.body().has("biteInMs")).isFalse();
            var row = db.queryForMap("SELECT s.legacy,f.grade,f.bite_at FROM sea_fish_catches f JOIN fish_species s ON s.code=f.species_code WHERE f.id=?::uuid",
                    cast.body().path("castId").asString());
            assertThat(row.get("legacy")).isEqualTo(true);
            assertThat(row.get("grade")).isNull();
            assertThat(row.get("bite_at")).isNull();
        }
    }

    @Test
    void unknown_bait_far_bobber_and_half_positions_are_rejected() {
        PlayerPrincipal me = player();
        assertThatThrownBy(() -> fishing.cast(me, "b-" + UUID.randomUUID(), new CastRequest(null, null, "sea", "GOLD")))
                .isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "FISH_BAIT_UNKNOWN");
        assertThatThrownBy(() -> fishing.cast(me, "h-" + UUID.randomUUID(), new CastRequest(1.0, null, "sea", null)))
                .isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "FISH_SPOT_INVALID");
        when(island.fishingPose(me.accountId())).thenReturn(Optional.of(new Island.FishingPose("world", 0, 0)));
        assertThatThrownBy(() -> fishing.cast(me, "f-" + UUID.randomUUID(), new CastRequest(100.0, 0.0, "sea", null)))
                .isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "FISH_CAST_TOO_FAR");
        var ok = fishing.cast(me, "n-" + UUID.randomUUID(), new CastRequest(10.0, 5.0, "sea", null));
        assertThat(ok.body().path("zone").asString()).isEqualTo("SOUTH_COAST");
    }

    @Test
    void same_idempotency_key_returns_the_same_cast() {
        PlayerPrincipal me = player();
        String key = "same-" + UUID.randomUUID();
        var a = fishing.cast(me, key, null);
        var b = fishing.cast(me, key, null);
        assertThat(b.body().path("castId").asString()).isEqualTo(a.body().path("castId").asString());
        assertThat(db.queryForObject("SELECT count(*) FROM sea_fish_catches WHERE player_id=?", Long.class, me.playerId())).isEqualTo(1L);
    }

    // 1101 #9: 필드 낚시 "!" 연타 결과를 서버가 등급 표 · 입질 시각으로 다시 검증
    @Test
    void hook_mash_result_is_checked_against_the_grade_table_and_server_bite_time() {
        PlayerPrincipal me = player();
        var cast = fishing.cast(me, "c-" + UUID.randomUUID(), null);
        UUID id = UUID.fromString(cast.body().path("castId").asString());
        int presses = cast.body().path("hook").path("presses").asInt();
        int window = cast.body().path("hook").path("windowMs").asInt();
        String grade = db.queryForObject("SELECT grade FROM sea_fish_catches WHERE id=?", String.class, id);
        assertThat(presses).isEqualTo(FishingRules.hook(grade, 0).presses());
        assertThat(window).isEqualTo(FishingRules.hook(grade, 0).windowMs());
        // 진짜 입질 전 (bite_at 이 아직 안 옴) → 거절
        assertThatThrownBy(() -> fishing.claim(me, id, "pre-" + id, new HookResult(presses, ok(presses))))
                .isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "FISH_CAST_INVALID");
        db.update("UPDATE sea_fish_catches SET bite_at=now() - interval '1.5 seconds', cast_at=now() - interval '10 seconds' WHERE id=?", id);
        assertThatThrownBy(() -> fishing.claim(me, id, "few-" + id, new HookResult(presses - 1, ok(presses))))
                .isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "FISH_HOOK_INVALID");
        assertThatThrownBy(() -> fishing.claim(me, id, "fast-" + id, new HookResult(presses, 20)))
                .isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "FISH_HOOK_INVALID");
        assertThatThrownBy(() -> fishing.claim(me, id, "many-" + id, new HookResult(presses + 60, ok(presses))))
                .isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "FISH_HOOK_INVALID");
        // 입질 뒤 1.5초밖에 안 지났는데 연타에 2.2초 이상 걸렸다고 함 → 거절
        assertThatThrownBy(() -> fishing.claim(me, id, "long-" + id, new HookResult(presses, window)))
                .isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "FISH_CAST_INVALID");
        var claimed = fishing.claim(me, id, "ok-" + id, new HookResult(presses, ok(presses)));
        assertThat(claimed.body().path("name").asString()).isNotBlank();
        assertThat(claimed.body().has("shape")).isTrue();
        assertThat(db.queryForObject("SELECT status FROM sea_fish_catches WHERE id=?", String.class, id)).isEqualTo("OWNED");
    }

    @Test
    void hook_claim_long_after_the_bite_window_is_rejected() {
        PlayerPrincipal me = player();
        var cast = fishing.cast(me, "c-" + UUID.randomUUID(), null);
        UUID id = UUID.fromString(cast.body().path("castId").asString());
        int presses = cast.body().path("hook").path("presses").asInt();
        db.update("UPDATE sea_fish_catches SET bite_at=now() - interval '40 seconds', cast_at=now() - interval '50 seconds' WHERE id=?", id);
        assertThatThrownBy(() -> fishing.claim(me, id, "late-" + id, new HookResult(presses, ok(presses))))
                .isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "FISH_CAST_INVALID");
    }

    /** 🐟 낚은 수 100 이상이면 고등어 크로스백 한 번 (99 → 없음 · 100 → 선물 · 다음엔 다시 안 줌 · 이미 가졌으면 없음) */
    @Test
    void hundredth_catch_gifts_the_mackerel_bag_once() {
        PlayerPrincipal me = player();
        String code = db.queryForObject("SELECT code FROM fish_species ORDER BY rank_order LIMIT 1", String.class);
        for (int i = 0; i < FishingMarketService.MACKEREL_BAG_CATCHES - 1; i++)
            db.update("INSERT INTO sea_fish_catches(player_id,species_code,length_cm,status,caught_at) VALUES (?,?,10,'OWNED',now())", me.playerId(), code);
        var out = new java.util.LinkedHashMap<String, Object>();
        fishing.catchCountGift(me.playerId(), out);
        assertThat(out).as("99마리").doesNotContainKey("giftItem");

        db.update("INSERT INTO sea_fish_catches(player_id,species_code,length_cm,status,caught_at,sold_at,sold_price) VALUES (?,?,10,'SOLD',now(),now(),5)", me.playerId(), code);
        fishing.catchCountGift(me.playerId(), out);
        assertThat(out.get("giftItem")).as("100마리 (판 것도 셈)").isEqualTo(java.util.Map.of("id", "bag_mackerel", "name", "고등어 크로스백", "catches", 100));
        assertThat(db.queryForObject("SELECT count(*) FROM customization_stock WHERE player_id=? AND item_code='bag_mackerel'", Integer.class, me.playerId())).isEqualTo(1);

        var again = new java.util.LinkedHashMap<String, Object>();
        fishing.catchCountGift(me.playerId(), again);
        assertThat(again).as("두 번 안 줌").doesNotContainKey("giftItem");
    }

    @Test
    void mackerel_bag_is_reward_only_and_not_sold_in_the_shop() throws Exception {
        try (var in = getClass().getResourceAsStream("/customization.json")) {
            tools.jackson.databind.JsonNode item = null;
            for (var it : tools.jackson.databind.json.JsonMapper.builder().build().readTree(in).path("items"))
                if ("bag_mackerel".equals(it.path("id").asString())) item = it;
            assertThat(item).isNotNull();
            assertThat(item.path("reward").asBoolean()).isTrue();
            assertThat(item.path("price").asInt()).isZero();
        }
    }

    /** 사람이 낼 수 있는 연타 시간 — 1초, S · S+ 처럼 횟수가 많으면 가장 빠른 연타 시간 (어떤 등급이 나와도 같은 테스트) */
    static int ok(int presses) {
        return (int) Math.max(1000, new FishingRules.Hook(presses, 3000).fastestMs());
    }
}
