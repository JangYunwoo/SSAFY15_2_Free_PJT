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

import com.ssafy.seoulisland.fishing.FishingBoatService.StartRequest;
import com.ssafy.seoulisland.fishing.FishingMarketService.CastRequest;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.support.PostgresInitializer;

/** 배낚시: 출항권 · 탑승 · 정박 · 구역 · 동승자 · 연결 끊김 정리를 서버가 다시 검증 */
@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class FishingBoatServiceTest {
    @Autowired FishingBoatService boats;
    @Autowired FishingMarketService fishing;
    @Autowired FishingFlags flags;
    @Autowired JdbcTemplate db;
    @MockitoBean Island island;

    @AfterEach
    void flagOn() {
        flags.set(FishingFlags.BOAT_FISHING, true, null);
    }

    private PlayerPrincipal player(long coins, int fishXp) {
        UUID account = UUID.randomUUID();
        UUID player = UUID.randomUUID();
        db.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')", account);
        db.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,?)",
                player, account, "b" + player.toString().substring(0, 8), coins);
        if (fishXp > 0)
            db.update("INSERT INTO player_game_xp(player_id,game_id,xp,plays,wins,updated_at) VALUES (?,'fish',?,1,0,now())", player, fishXp);
        when(island.atFishingWorld(account)).thenReturn(true);
        return new PlayerPrincipal(account, player, "선장");
    }

    private void aboard(PlayerPrincipal me, double speed, UUID driver) {
        when(island.fishingPose(me.accountId())).thenReturn(Optional.of(new Island.FishingPose("boat", 10, 10, speed, driver)));
    }

    private long coins(PlayerPrincipal me) {
        return db.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, me.playerId());
    }

    private UUID cast(PlayerPrincipal me, String water) {
        var r = fishing.cast(me, "bc-" + UUID.randomUUID(), new CastRequest(12.0, 12.0, water, null));
        return UUID.fromString(r.body().path("castId").asString());
    }

    @Test
    void buying_a_trip_charges_once_needs_level_and_allows_one_at_a_time() {
        PlayerPrincipal novice = player(500, 0);
        assertThatThrownBy(() -> boats.start(novice, "t-" + UUID.randomUUID(), new StartRequest("FISHING_BOAT", "SOUTH_COAST")))
                .isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "FISH_BOAT_LEVEL");
        PlayerPrincipal me = player(500, 100_000);
        String key = "t-" + UUID.randomUUID();
        var a = boats.start(me, key, new StartRequest("FISHING_BOAT", "SOUTH_COAST"));
        var b = boats.start(me, key, new StartRequest("FISHING_BOAT", "SOUTH_COAST"));
        assertThat(b.body().path("id").asString()).isEqualTo(a.body().path("id").asString());
        assertThat(coins(me)).isEqualTo(450L);
        assertThat(db.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='FISHING_BOAT_FEE'",
                Long.class, me.playerId())).isEqualTo(1L);
        assertThatThrownBy(() -> boats.start(me, "t2-" + UUID.randomUUID(), new StartRequest("SMALL_BOAT", "HAN_RIVER")))
                .isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "FISH_BOAT_TRIP_ACTIVE");
        assertThatThrownBy(() -> boats.start(player(500, 100_000), "t3-" + UUID.randomUUID(), new StartRequest("SMALL_BOAT", "JEJU_REEF")))
                .isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "FISH_ACCESS_DENIED");
        PlayerPrincipal poor = player(10, 0);
        assertThatThrownBy(() -> boats.start(poor, "t4-" + UUID.randomUUID(), new StartRequest("SMALL_BOAT", "HAN_RIVER")))
                .isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "INSUFFICIENT_COINS");
    }

    @Test
    void dex25_discount_needs_the_real_reward_not_an_admin_unlock_marker() {
        PlayerPrincipal real = player(500, 100_000);
        db.update("INSERT INTO fish_collection_rewards(player_id,reward_code,coins,xp,title_code) VALUES (?,'dex:25',0,0,'fishdex:25')", real.playerId());
        boats.start(real, "d-" + UUID.randomUUID(), new StartRequest("FISHING_BOAT", "SOUTH_COAST"));
        assertThat(coins(real)).isEqualTo(460L);
        PlayerPrincipal marked = player(500, 100_000);
        db.update("INSERT INTO fish_collection_rewards(player_id,reward_code,coins,xp,title_code) VALUES (?,'dex:25',0,0,NULL)", marked.playerId());
        boats.start(marked, "d-" + UUID.randomUUID(), new StartRequest("FISHING_BOAT", "SOUTH_COAST"));
        assertThat(coins(marked)).isEqualTo(450L);
    }

    @Test
    void anchored_boat_cast_uses_the_trip_zone_and_access_and_spends_bait() {
        PlayerPrincipal me = player(500, 100_000);
        boats.start(me, "t-" + UUID.randomUUID(), new StartRequest("OFFSHORE_BOAT", "JEJU_REEF"));
        aboard(me, 0.1, null);
        UUID id = cast(me, "sea");
        var row = db.queryForMap("SELECT zone_code,access,trip_id FROM sea_fish_catches WHERE id=?", id);
        assertThat(row.get("zone_code")).isEqualTo("JEJU_REEF");
        assertThat(row.get("access")).isEqualTo("OFFSHORE_BOAT");
        assertThat(row.get("trip_id")).isNotNull();
        assertThat(db.queryForObject("SELECT bait_left FROM fishing_boat_trips WHERE player_id=?", Integer.class, me.playerId()))
                .isEqualTo(FishingBoatService.BAIT_PER_TRIP - 1);
    }

    @Test
    void moving_boat_no_trip_wrong_water_and_flag_off_are_rejected() {
        PlayerPrincipal me = player(500, 100_000);
        aboard(me, 0, null);
        assertThatThrownBy(() -> cast(me, "sea")).isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "FISH_BOAT_NO_TRIP");
        boats.start(me, "t-" + UUID.randomUUID(), new StartRequest("FISHING_BOAT", "EAST_COAST"));
        aboard(me, 2.5, null);
        assertThatThrownBy(() -> cast(me, "sea")).isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "FISH_BOAT_MOVING");
        aboard(me, 0, null);
        // 신고 "배타고 나가서도 낚시 안되네": 바다 출항권으로 한강에서 던지면 어디로 가야 하는지 알려 준다
        assertThatThrownBy(() -> cast(me, "han")).isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "FISH_ACCESS_DENIED")
                .hasMessageContaining("낚싯배 출항권은 바다에서 낚시해요").hasMessageContaining("강동 선착장 동쪽 바다");
        flags.set(FishingFlags.BOAT_FISHING, false, null);
        assertThatThrownBy(() -> cast(me, "sea")).isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "FISH_BOAT_OFF");
    }

    @Test
    void a_han_river_ticket_fishes_the_han_and_is_told_to_go_back_on_the_sea() {
        PlayerPrincipal me = player(500, 0);
        boats.start(me, "t-" + UUID.randomUUID(), new StartRequest("SMALL_BOAT", "HAN_RIVER"));
        aboard(me, 0, null);
        assertThatThrownBy(() -> cast(me, "sea")).isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "FISH_ACCESS_DENIED")
                .hasMessageContaining("소형 보트 출항권은 한강에서만");
        assertThat(db.queryForObject("SELECT bait_left FROM fishing_boat_trips WHERE player_id=?", Integer.class, me.playerId()))
                .isEqualTo(FishingBoatService.BAIT_PER_TRIP);
        UUID id = cast(me, "han");
        var row = db.queryForMap("SELECT zone_code,access FROM sea_fish_catches WHERE id=?", id);
        assertThat(row.get("zone_code")).isEqualTo("HAN_RIVER");
        assertThat(row.get("access")).isEqualTo("COASTAL_BOAT");
    }

    @Test
    void a_rider_fishes_on_the_driver_trip_with_their_own_result_and_cooldown() {
        PlayerPrincipal driver = player(500, 100_000);
        PlayerPrincipal rider = player(0, 0);
        boats.start(driver, "t-" + UUID.randomUUID(), new StartRequest("FISHING_BOAT", "WEST_TIDAL"));
        aboard(driver, 0, null);
        aboard(rider, 0, driver.playerId());
        UUID mine = cast(driver, "sea");
        UUID theirs = cast(rider, "sea");
        assertThat(db.queryForObject("SELECT player_id FROM sea_fish_catches WHERE id=?", UUID.class, theirs)).isEqualTo(rider.playerId());
        assertThat(db.queryForObject("SELECT trip_id FROM sea_fish_catches WHERE id=?", UUID.class, theirs))
                .isEqualTo(db.queryForObject("SELECT trip_id FROM sea_fish_catches WHERE id=?", UUID.class, mine));
        assertThatThrownBy(() -> cast(rider, "sea")).isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "FISH_CAST_COOLDOWN");
        assertThat(coins(rider)).isZero();
    }

    @Test
    void leaving_the_boat_or_disconnecting_voids_the_cast_and_refunds_bait_once() {
        PlayerPrincipal me = player(500, 100_000);
        boats.start(me, "t-" + UUID.randomUUID(), new StartRequest("FISHING_BOAT", "SOUTH_COAST"));
        aboard(me, 0, null);
        UUID id = cast(me, "sea");
        db.update("UPDATE sea_fish_catches SET cast_at=now() - interval '15 seconds', bite_at=now() - interval '6 seconds' WHERE id=?", id);
        when(island.fishingPose(me.accountId())).thenReturn(Optional.of(new Island.FishingPose("world", 10, 10)));
        assertThatThrownBy(() -> fishing.claim(me, id, "left-" + id))
                .isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "FISH_BOAT_LEFT");
        assertThat(db.queryForObject("SELECT status FROM sea_fish_catches WHERE id=?", String.class, id)).isEqualTo("VOID");
        assertThat(db.queryForObject("SELECT bait_left FROM fishing_boat_trips WHERE player_id=?", Integer.class, me.playerId()))
                .isEqualTo(FishingBoatService.BAIT_PER_TRIP);

        db.update("UPDATE sea_fish_catches SET cast_at=now() - interval '1 minute' WHERE player_id=?", me.playerId());
        aboard(me, 0, null);
        UUID second = cast(me, "sea");
        boats.disconnected(me.playerId());
        boats.disconnected(me.playerId()); // 두 번 불러도 같음
        assertThat(db.queryForObject("SELECT status FROM sea_fish_catches WHERE id=?", String.class, second)).isEqualTo("VOID");
        assertThat(db.queryForObject("SELECT status FROM fishing_boat_trips WHERE player_id=?", String.class, me.playerId())).isEqualTo("VOID");
        assertThat(db.queryForObject("SELECT bait_left FROM fishing_boat_trips WHERE player_id=?", Integer.class, me.playerId()))
                .isEqualTo(FishingBoatService.BAIT_PER_TRIP);
        assertThatThrownBy(() -> fishing.claim(me, second, "dc-" + second)).isInstanceOf(ApiProblem.class);
    }

    @Test
    void ending_a_trip_is_idempotent_and_shore_casts_stay_shore() {
        PlayerPrincipal me = player(500, 0);
        boats.start(me, "t-" + UUID.randomUUID(), new StartRequest("SMALL_BOAT", "HAN_RIVER"));
        assertThat(boats.end(me).get("ended")).isEqualTo(true);
        assertThat(boats.end(me).get("ended")).isEqualTo(false);
        when(island.fishingPose(me.accountId())).thenReturn(Optional.of(new Island.FishingPose("world", 10, 10)));
        UUID id = cast(me, "han");
        assertThat(db.queryForObject("SELECT access FROM sea_fish_catches WHERE id=?", String.class, id)).isEqualTo("SHORE");
    }
}
