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

/** 배낚시: 출항권 없음 · 탑승 · 정박 · 구역 · 동승자 · 연결 끊김 정리를 서버가 다시 검증 */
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

    // 서버가 물 지도(shared/water-mask.json)로 바다 · 한강을 정하므로 배 위치를 진짜 물 위에 둔다: 이촌 선착장 앞 한강 · 강원 아일랜드 앞 바다
    static final double[] HAN = {1.5, 57.4}, SEA = {255, -46.5};

    private UUID cast(PlayerPrincipal me, String water) {
        var pose = island.fishingPose(me.accountId()).orElse(null);
        double x = 12, z = 12;
        if (pose != null && "boat".equals(pose.place())) {
            double[] at = "han".equals(water) ? HAN : SEA;
            when(island.fishingPose(me.accountId())).thenReturn(Optional.of(new Island.FishingPose("boat", at[0], at[1], pose.speed(), pose.driverPlayer())));
            x = at[0] + 2; z = at[1] + 2;
        }
        var r = fishing.cast(me, "bc-" + UUID.randomUUID(), new CastRequest(x, z, water, null));
        return UUID.fromString(r.body().path("castId").asString());
    }

    @Test
    void buying_a_ticket_is_gone_and_never_charges() {
        PlayerPrincipal me = player(500, 100_000);
        for (StartRequest req : java.util.List.of(new StartRequest("FISHING_BOAT", "SOUTH_COAST"), new StartRequest("SMALL_BOAT", "HAN_RIVER")))
            assertThatThrownBy(() -> boats.start(me, "t-" + UUID.randomUUID(), req))
                    .isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "FISH_BOAT_TICKET_GONE");
        assertThat(coins(me)).isEqualTo(500L);
        assertThat(db.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='FISHING_BOAT_FEE'",
                Long.class, me.playerId())).isZero();
        assertThat(db.queryForObject("SELECT count(*) FROM fishing_boat_trips WHERE player_id=?", Long.class, me.playerId())).isZero();
    }

    @Test
    void anyone_on_an_anchored_boat_fishes_without_a_ticket() {
        PlayerPrincipal me = player(0, 0);
        aboard(me, 0.1, null);
        UUID sea = cast(me, "sea");
        var row = db.queryForMap("SELECT zone_code,access,trip_id FROM sea_fish_catches WHERE id=?", sea);
        assertThat(FishingBoatService.SEA_ZONES).contains((String) row.get("zone_code"));
        assertThat(row.get("access")).isIn("COASTAL_BOAT", "OFFSHORE_BOAT");
        assertThat(row.get("trip_id")).isNull();
        assertThat(coins(me)).isZero();

        PlayerPrincipal river = player(0, 0);
        aboard(river, 0, null);
        UUID han = cast(river, "han");
        var hanRow = db.queryForMap("SELECT zone_code,access FROM sea_fish_catches WHERE id=?", han);
        assertThat(hanRow.get("zone_code")).isEqualTo("HAN_RIVER");
        assertThat(hanRow.get("access")).isEqualTo("COASTAL_BOAT");
    }

    @Test
    void moving_boat_and_flag_off_are_rejected() {
        PlayerPrincipal me = player(0, 0);
        aboard(me, 2.5, null);
        assertThatThrownBy(() -> cast(me, "sea")).isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "FISH_BOAT_MOVING");
        aboard(me, 0, null);
        flags.set(FishingFlags.BOAT_FISHING, false, null);
        assertThatThrownBy(() -> cast(me, "sea")).isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "FISH_BOAT_OFF");
    }

    @Test
    void a_rider_fishes_with_their_own_result_and_cooldown() {
        PlayerPrincipal driver = player(0, 0);
        PlayerPrincipal rider = player(0, 0);
        aboard(driver, 0, null);
        aboard(rider, 0, driver.playerId());
        cast(driver, "sea");
        UUID theirs = cast(rider, "sea");
        assertThat(db.queryForObject("SELECT player_id FROM sea_fish_catches WHERE id=?", UUID.class, theirs)).isEqualTo(rider.playerId());
        assertThatThrownBy(() -> cast(rider, "sea")).isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "FISH_CAST_COOLDOWN");
    }

    @Test
    void disconnecting_voids_the_open_cast() {
        PlayerPrincipal me = player(0, 0);
        aboard(me, 0, null);
        UUID id = cast(me, "sea");
        boats.disconnected(me.playerId());
        boats.disconnected(me.playerId()); // 두 번 불러도 같음
        assertThat(db.queryForObject("SELECT status FROM sea_fish_catches WHERE id=?", String.class, id)).isEqualTo("VOID");
        assertThatThrownBy(() -> fishing.claim(me, id, "dc-" + id)).isInstanceOf(ApiProblem.class);
    }

    @Test
    void ending_a_trip_is_idempotent_and_shore_casts_stay_shore() {
        PlayerPrincipal me = player(500, 0);
        // 출항권을 없애기 전에 산 예전 기록도 끝낼 수 있다
        db.update("""
                INSERT INTO fishing_boat_trips(id,player_id,boat_type,access,zone_code,fee,bait_left,expires_at)
                VALUES (?,?,'SMALL_BOAT','COASTAL_BOAT','HAN_RIVER',20,120,now() + interval '20 minutes')
                """, UUID.randomUUID(), me.playerId());
        assertThat(boats.end(me).get("ended")).isEqualTo(true);
        assertThat(boats.end(me).get("ended")).isEqualTo(false);
        when(island.fishingPose(me.accountId())).thenReturn(Optional.of(new Island.FishingPose("world", 10, 10)));
        UUID id = cast(me, "han");
        assertThat(db.queryForObject("SELECT access FROM sea_fish_catches WHERE id=?", String.class, id)).isEqualTo("SHORE");
    }
}
