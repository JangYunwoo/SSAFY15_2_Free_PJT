package com.ssafy.seoulisland.fishing;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.when;

import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.support.PostgresInitializer;

@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class FishingMarketServiceTest {
    @Autowired FishingMarketService fishing;
    @Autowired JdbcTemplate db;
    @MockitoBean Island island;

    private PlayerPrincipal player() {
        UUID account = UUID.randomUUID();
        UUID player = UUID.randomUUID();
        db.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')", account);
        db.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,0)",
                player, account, "f" + player.toString().substring(0, 8));
        return new PlayerPrincipal(account, player, "낚시꾼");
    }

    private UUID owned(PlayerPrincipal me, int length) {
        UUID id = UUID.randomUUID();
        db.update("""
                INSERT INTO sea_fish_catches(id,player_id,species_code,length_cm,status,caught_at)
                VALUES (?,?,'MINNOW',?,'OWNED',now())
                """, id, me.playerId(), length);
        return id;
    }

    @Test
    void cast_does_not_reveal_species_or_length_before_the_catch() {
        PlayerPrincipal me = player();
        when(island.atFishingWorld(me.accountId())).thenReturn(true);
        var cast = fishing.cast(me, "cast-" + UUID.randomUUID());
        assertThat(cast.body().has("castId")).isTrue();
        assertThat(cast.body().has("difficulty")).isTrue();
        assertThat(cast.body().has("speciesCode")).isFalse();
        assertThat(cast.body().has("name")).isFalse();
        assertThat(cast.body().has("lengthCm")).isFalse();
    }

    @Test
    void individual_lengths_are_kept_and_sale_credits_once_to_the_owner() {
        PlayerPrincipal me = player();
        PlayerPrincipal other = player();
        UUID first = owned(me, 5);
        UUID second = owned(me, 6);
        UUID third = owned(me, 6);
        when(island.atNoryangjinMarket(me.accountId())).thenReturn(true);
        when(island.atNoryangjinMarket(other.accountId())).thenReturn(true);

        @SuppressWarnings("unchecked")
        var items = (java.util.List<Map<String, Object>>) fishing.inventory(me).get("items");
        assertThat(items).hasSize(3).extracting(item -> item.get("lengthCm")).containsExactlyInAnyOrder(5, 6, 6);
        assertThat(fishing.inventory(other).get("items")).isEqualTo(java.util.List.of());
        assertThatThrownBy(() -> fishing.sell(other, first, "other-" + first)).isInstanceOf(ApiProblem.class);

        String key = "fish-" + first;
        var sold = fishing.sell(me, first, key);
        assertThat(sold.body().path("salePrice").asLong()).isEqualTo(15L);
        var repeated = fishing.sell(me, first, key);
        assertThat(repeated.body().path("fishId").asText()).isEqualTo(first.toString());
        assertThat(repeated.body().path("salePrice").asLong()).isEqualTo(15L);
        assertThat(db.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, me.playerId())).isEqualTo(15L);
        assertThat(db.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='FISH_SALE'", Long.class, me.playerId())).isEqualTo(1L);
        assertThat(db.queryForObject("SELECT status FROM sea_fish_catches WHERE id=?", String.class, first)).isEqualTo("SOLD");
        assertThat((java.util.List<?>) fishing.inventory(me).get("items")).hasSize(2);
        assertThat(db.queryForObject("SELECT count(*) FROM sea_fish_catches WHERE id IN (?,?) AND status='OWNED'", Long.class, second, third)).isEqualTo(2L);

        UUID outsider = owned(other, 9);
        String allKey = "fish-all-" + me.playerId();
        var all = fishing.sellAll(me, allKey);
        assertThat(all.body().path("soldCount").asInt()).isEqualTo(2);
        assertThat(all.body().path("totalPrice").asLong()).isEqualTo(34L);
        assertThat(all.body().path("coinBalance").asLong()).isEqualTo(49L);
        assertThat(fishing.sellAll(me, allKey).body().path("totalPrice").asLong()).isEqualTo(34L);
        assertThat(db.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, me.playerId())).isEqualTo(49L);
        assertThat(db.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='FISH_SALE'", Long.class, me.playerId())).isEqualTo(2L);
        assertThat((java.util.List<?>) fishing.inventory(me).get("items")).isEmpty();
        assertThat(db.queryForObject("SELECT status FROM sea_fish_catches WHERE id=?", String.class, outsider)).isEqualTo("OWNED");
        assertThatThrownBy(() -> fishing.sellAll(me, "empty-" + me.playerId())).isInstanceOf(ApiProblem.class);
    }
}
