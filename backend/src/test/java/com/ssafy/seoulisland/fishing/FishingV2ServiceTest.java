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
        assertThat(db.species()).hasSize(35);
        assertThat(db.tableVersion()).isEqualTo(file.tableVersion());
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
}
