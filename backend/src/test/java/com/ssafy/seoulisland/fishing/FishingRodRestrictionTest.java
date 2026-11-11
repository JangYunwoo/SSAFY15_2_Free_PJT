package com.ssafy.seoulisland.fishing;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import java.util.stream.IntStream;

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
@ContextConfiguration(initializers=PostgresInitializer.class)
class FishingRodRestrictionTest {
    @Autowired FishingRodRestriction restriction;
    @Autowired FishingRodService rods;
    @Autowired FishingMarketService fishing;
    @Autowired FishingMarketController controller;
    @Autowired JdbcTemplate db;
    @MockitoBean Island island;

    PlayerPrincipal player(int durability) {
        UUID account=UUID.randomUUID(), player=UUID.randomUUID();
        db.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')",account);
        db.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,0)",player,account,"guard"+player.toString().substring(0,8));
        var me=new PlayerPrincipal(account,player,"낚시꾼");
        rods.state(me);
        db.update("UPDATE player_fishing_rods SET durability=? WHERE player_id=?",durability,player);
        when(island.atFishingWorld(account)).thenReturn(true);
        return me;
    }
    String key() { return "rod-"+UUID.randomUUID(); }
    void code(Runnable action,String expected) {
        assertThatThrownBy(action::run).isInstanceOf(ApiProblem.class).extracting(e->((ApiProblem)e).code()).isEqualTo(expected);
    }
    void enforce(PlayerPrincipal me) {
        assertThat(restriction.attempt(me,key()).restricted()).isFalse(); // 첫 시도는 안내만
        for(int i=0;i<4;i++) assertThat(restriction.attempt(me,key()).restricted()).isFalse();
        assertThat(restriction.attempt(me,key()).restricted()).isTrue();
    }
    void expire(PlayerPrincipal me) {
        db.update("UPDATE player_fishing_rods SET restricted_until=now()-interval '1 second' WHERE player_id=?",me.playerId());
    }

    @Test void first_warning_and_five_more_attempts_restrict_for_thirty_seconds_without_extending_on_more_requests() {
        var me=player(0);
        assertThat(controller.rodAttempt(me,key())).containsEntry("restrictionLevel",0).containsEntry("depletedAttempts",0);
        for(int i=1;i<5;i++) assertThat(controller.rodAttempt(me,key())).containsEntry("restrictionLevel",0).containsEntry("depletedAttempts",i);
        Map<String,Object> blocked=controller.rodAttempt(me,key());
        assertThat(blocked).containsEntry("restrictionLevel",1);
        assertThat((long)blocked.get("restrictionRemainingMs")).isBetween(25000L,30000L);
        for(int i=0;i<10;i++) assertThat(restriction.attempt(me,key()).restricted()).isTrue();
        assertThat(rods.state(me)).containsEntry("restrictionLevel",1).containsEntry("restrictedUntil",blocked.get("restrictedUntil"));
    }

    @Test void repeat_offenses_increase_to_five_and_thirty_minutes_then_cap_and_reset_after_twenty_four_hours() {
        var me=player(0);
        int[] levels={1,2,3,3}, durations={30,300,1800,1800};
        for(int i=0;i<levels.length;i++) {
            enforce(me);
            var state=rods.state(me);
            assertThat(state).containsEntry("restrictionLevel",levels[i]);
            assertThat((long)state.get("restrictionRemainingMs")).isBetween(durations[i]*1000L-5000,durations[i]*1000L);
            expire(me);
        }
        db.update("UPDATE player_fishing_rods SET last_restricted_at=now()-interval '25 hours' WHERE player_id=?",me.playerId());
        enforce(me);
        assertThat(rods.state(me)).containsEntry("restrictionLevel",1);
    }

    @Test void rejected_cast_attempts_stay_recorded_after_cast_failure_and_cannot_bypass_the_api_path() {
        var me=player(0);
        String first=key();
        code(()->fishing.cast(me,first),"FISH_ROD_WORN");
        for(int i=0;i<10;i++) code(()->fishing.cast(me,first),"FISH_ROD_WORN");
        assertThat(rods.state(me)).containsEntry("depletedAttempts",0);
        for(int i=0;i<4;i++) code(()->fishing.cast(me,key()),"FISH_ROD_WORN");
        code(()->fishing.cast(me,key()),"FISH_ROD_RESTRICTED");
        assertThat(rods.state(me)).containsEntry("restrictionLevel",1);
        assertThat(db.queryForObject("SELECT count(*) FROM sea_fish_catches WHERE player_id=?",Integer.class,me.playerId())).isZero();
    }

    @Test void repair_is_allowed_during_restriction_but_does_not_clear_it_and_expiry_allows_casting() {
        var me=player(0); enforce(me);
        var repair=rods.startRepair(me);
        assertThat(repair).containsEntry("repairing",true);
        db.update("UPDATE player_fishing_rods SET repair_ready_at=now()-interval '1 millisecond' WHERE player_id=?",me.playerId());
        rods.finishRepair(me,UUID.fromString(repair.get("repairId").toString()));
        assertThat(rods.state(me)).containsEntry("durability",60).containsEntry("restrictionLevel",1);
        code(()->fishing.cast(me,key()),"FISH_ROD_RESTRICTED");
        expire(me);
        assertThat(fishing.cast(me,key()).status()).isEqualTo(201);
        assertThat(rods.state(me)).containsEntry("durability",60); // 던지기에는 소모 없음
    }

    @Test void a_slow_attempt_starts_a_new_warning_window_and_healthy_or_repairing_rods_never_count() {
        var me=player(0);
        for(int i=0;i<5;i++) restriction.attempt(me,key());
        db.update("UPDATE player_fishing_rods SET depleted_warning_at=now()-interval '11 seconds' WHERE player_id=?",me.playerId());
        restriction.attempt(me,key());
        assertThat(rods.state(me)).containsEntry("depletedAttempts",0).containsEntry("restrictionLevel",0);
        rods.startRepair(me);
        for(int i=0;i<10;i++) assertThat(restriction.attempt(me,key())).isNull();
        assertThat(rods.state(me)).containsEntry("depletedAttempts",0).containsEntry("restrictionLevel",0);
        var healthy=player(60);
        for(int i=0;i<10;i++) assertThat(restriction.attempt(healthy,key())).isNull();
        assertThat(rods.state(healthy)).containsEntry("depletedAttempts",0).containsEntry("restrictionLevel",0);
    }

    @Test void simultaneous_attempts_create_one_offense_and_other_accounts_and_invalid_keys_do_not_affect_it() throws Exception {
        var me=player(0); var other=player(0);
        restriction.attempt(me,key());
        try(var pool=Executors.newFixedThreadPool(8)) {
            List<Callable<FishingRodRestriction.Denial>> tasks=IntStream.range(0,8)
                    .mapToObj(i->(Callable<FishingRodRestriction.Denial>)()->restriction.attempt(me,key())).toList();
            for(var result:pool.invokeAll(tasks)) result.get();
        }
        assertThat(rods.state(me)).containsEntry("restrictionLevel",1);
        assertThat(rods.state(other)).containsEntry("restrictionLevel",0).containsEntry("depletedAttempts",0);
        code(()->restriction.attempt(other,"invalid key"),"INVALID_IDEMPOTENCY_KEY");
        code(()->restriction.attempt(new PlayerPrincipal(other.accountId(),me.playerId(),"다른 사람"),key()),"AUTH_REQUIRED");
        assertThat(rods.state(other)).containsEntry("restrictionLevel",0);
    }
}
