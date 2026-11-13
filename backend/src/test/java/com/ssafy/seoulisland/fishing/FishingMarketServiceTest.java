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
    @Autowired DailyFishSaleCap saleCap;
    @Autowired JdbcTemplate db;
    @Autowired FishCartSpot cart;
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
    void claim_grants_fishing_mastery_once_per_cast() {
        PlayerPrincipal me = player();
        UUID cast = UUID.randomUUID();
        db.update("""
                INSERT INTO sea_fish_catches(id,player_id,species_code,length_cm,status,cast_at)
                VALUES (?,?,'SEA_BREAM',45,'CASTING',now() - interval '10 seconds')
                """, cast, me.playerId());
        String key = "claim-" + cast;
        fishing.claim(me, cast, key);
        fishing.claim(me, cast, key); // 같은 키 재전송
        assertThat(db.queryForList("SELECT xp FROM game_xp_grants WHERE player_id=? AND source_type='SEA_FISH' AND game_id='fish'", Integer.class,
                me.playerId())).containsExactly(6); // 2 + 월척 2 + 희귀 2
        assertThat(db.queryForObject("SELECT plays FROM player_game_xp WHERE player_id=? AND game_id='fish'", Integer.class, me.playerId())).isEqualTo(1);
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
        assertThat(sold.body().path("salePrice").asLong()).isEqualTo(40L);
        var repeated = fishing.sell(me, first, key);
        assertThat(repeated.body().path("fishId").asText()).isEqualTo(first.toString());
        assertThat(repeated.body().path("salePrice").asLong()).isEqualTo(40L);
        assertThat(db.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, me.playerId())).isEqualTo(40L);
        assertThat(db.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='FISH_SALE'", Long.class, me.playerId())).isEqualTo(1L);
        assertThat(db.queryForObject("SELECT status FROM sea_fish_catches WHERE id=?", String.class, first)).isEqualTo("SOLD");
        assertThat((java.util.List<?>) fishing.inventory(me).get("items")).hasSize(2);
        assertThat(db.queryForObject("SELECT count(*) FROM sea_fish_catches WHERE id IN (?,?) AND status='OWNED'", Long.class, second, third)).isEqualTo(2L);

        UUID outsider = owned(other, 9);
        String allKey = "fish-all-" + me.playerId();
        var all = fishing.sellAll(me, allKey);
        assertThat(all.body().path("soldCount").asInt()).isEqualTo(2);
        assertThat(all.body().path("totalPrice").asLong()).isEqualTo(90L);
        assertThat(all.body().path("coinBalance").asLong()).isEqualTo(130L);
        assertThat(fishing.sellAll(me, allKey).body().path("totalPrice").asLong()).isEqualTo(90L);
        assertThat(db.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, me.playerId())).isEqualTo(130L);
        assertThat(db.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='FISH_SALE'", Long.class, me.playerId())).isEqualTo(2L);
        assertThat((java.util.List<?>) fishing.inventory(me).get("items")).isEmpty();
        assertThat(db.queryForObject("SELECT status FROM sea_fish_catches WHERE id=?", String.class, outsider)).isEqualTo("OWNED");
        assertThatThrownBy(() -> fishing.sellAll(me, "empty-" + me.playerId())).isInstanceOf(ApiProblem.class);
    }

    @Test
    void casino_island_fish_cart_buys_fish_with_the_same_rules_as_the_market() {
        PlayerPrincipal me = player();
        UUID first = owned(me, 5);   // 40냥 (노량진과 같은 값)
        UUID second = owned(me, 6);  // 45냥

        // 카트에서 멀리 있으면 (실내도 아님) 팔 수 없다
        assertThatThrownBy(() -> fishing.sell(me, first, "far-" + first))
                .isInstanceOfSatisfying(ApiProblem.class, e -> assertThat(e.getMessage()).contains("생선 판매 카트"));

        // 카트 앞 (shared/fishCart.json 자리 · 반경 안) — 같은 가격 · 같은 원장 사유 · 같은 멱등 키 처리
        when(island.standingNear(me.accountId(), cart.x(), cart.z(), cart.sellRadius())).thenReturn(true);
        String key = "cart-" + first;
        var sold = fishing.sell(me, first, key);
        assertThat(sold.body().path("salePrice").asLong()).isEqualTo(40L);
        assertThat(fishing.sell(me, first, key).body().path("salePrice").asLong()).isEqualTo(40L); // 다시 눌러도 한 번만
        var all = fishing.sellAll(me, "cart-all-" + me.playerId());
        assertThat(all.body().path("soldCount").asInt()).isEqualTo(1);
        assertThat(all.body().path("totalPrice").asLong()).isEqualTo(45L);
        assertThat(db.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, me.playerId())).isEqualTo(85L);
        assertThat(db.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='FISH_SALE'", Long.class, me.playerId())).isEqualTo(2L);
        assertThat(db.queryForObject("SELECT status FROM sea_fish_catches WHERE id=?", String.class, second)).isEqualTo("SOLD");
    }

    @Test
    void fish_cart_spot_matches_the_shared_file() {
        assertThat(cart.x()).isEqualTo(238.4);
        assertThat(cart.z()).isEqualTo(-71.5);
        assertThat(cart.sellRadius()).isBetween(2.0, 6.0);
    }

    private void soldEarlierToday(PlayerPrincipal me, long amount) {
        db.update("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type) VALUES (?,?,?,?,'FISH_SALE')",
                UUID.randomUUID(), me.playerId(), amount, amount);
        db.update("UPDATE players SET coin_balance=? WHERE id=?", amount, me.playerId());
    }

    private UUID casting(PlayerPrincipal me, int secondsAgo) {
        UUID id = UUID.randomUUID();
        db.update("INSERT INTO sea_fish_catches(id,player_id,species_code,length_cm,cast_at) VALUES (?,?,'MINNOW',6,now() - make_interval(secs => ?))",
                id, me.playerId(), secondsAgo);
        return id;
    }

    @Test
    void daily_sale_cap_is_off_by_default_so_every_fish_sells() {
        // 2026-11-04: 하루 판매 한도 기본 꺼짐 — 예전 한도(2,000냥)를 넘게 팔았어도 계속 제값에 산다
        PlayerPrincipal me = player();
        when(island.atNoryangjinMarket(me.accountId())).thenReturn(true);
        assertThat(saleCap.enabled()).isFalse();
        long cap = saleCap.cap();
        soldEarlierToday(me, cap + 500);
        UUID first = owned(me, 5);   // 40냥
        UUID second = owned(me, 6);  // 45냥
        UUID third = owned(me, 6);   // 45냥

        assertThat(fishing.inventory(me).get("dailySale")).isEqualTo(saleCap.view(cap + 500, java.time.Instant.now()));
        var one = fishing.sell(me, first, "nocap-one-" + first);
        assertThat(one.body().path("salePrice").asLong()).isEqualTo(40L);
        assertThat(one.body().path("dailySale").path("enabled").asBoolean()).isFalse();
        var all = fishing.sellAll(me, "nocap-all-" + me.playerId());
        assertThat(all.body().path("soldCount").asInt()).isEqualTo(2);
        assertThat(all.body().path("keptCount").asInt()).isZero();
        assertThat(all.body().path("totalPrice").asLong()).isEqualTo(90L);
        assertThat(all.body().path("soldIds").toString()).contains(second.toString(), third.toString());
        assertThat(db.queryForObject("SELECT count(*) FROM sea_fish_catches WHERE player_id=? AND status='OWNED'", Long.class, me.playerId())).isZero();
    }

    @Test
    void any_own_unclaimed_cast_is_landed_without_timing_checks() {
        // 2026-11-10: 낚시는 무조건 잡힌다 — 먼저 던진 것 · 바로 끌어올린 것도 낚인다 (한 번만)
        PlayerPrincipal me = player();
        UUID older = casting(me, 20);
        UUID latest = casting(me, 10);
        assertThat(fishing.claim(me, older, "old-" + older).status()).isEqualTo(201);
        assertThat(fishing.claim(me, latest, "new-" + latest).body().path("lengthCm").asInt()).isEqualTo(6);
        assertThatThrownBy(() -> fishing.claim(me, latest, "again-" + latest))
                .isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "FISH_CAST_INVALID");

        PlayerPrincipal quick = player();
        UUID soon = casting(quick, 0);
        assertThat(fishing.claim(quick, soon, "soon-" + soon).status()).isEqualTo(201);
    }

    @Test
    void showcase_uses_owned_species_and_length_without_consuming_the_fish() {
        PlayerPrincipal me = player(); UUID id = owned(me, 42);
        var shown = fishing.showcase(me, id);
        assertThat(shown).containsEntry("id", id).containsEntry("speciesCode", "MINNOW").containsEntry("lengthCm", 42);
        org.mockito.Mockito.verify(island).showFish(me.playerId(), shown);
        assertThat(db.queryForObject("SELECT status FROM sea_fish_catches WHERE id=?", String.class, id)).isEqualTo("OWNED");
        assertThatThrownBy(() -> fishing.showcase(player(), id)).isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "FISH_NOT_OWNED");
        db.update("UPDATE sea_fish_catches SET status='SOLD',sold_at=now(),sold_price=1 WHERE id=?", id);
        assertThat(fishing.showcase(me, id)).containsEntry("lengthCm", 42);
        assertThat(db.queryForObject("SELECT status FROM sea_fish_catches WHERE id=?", String.class, id)).isEqualTo("SOLD");
    }

}
