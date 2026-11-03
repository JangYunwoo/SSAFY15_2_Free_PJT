package com.ssafy.seoulisland.casino.roulette;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.when;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.time.Instant;
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import com.ssafy.seoulisland.casino.CasinoChipService;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.support.PostgresInitializer;

@SpringBootTest(properties={"app.casino.enabled=true", "app.casino.wheel-tick-ms=3600000"})
@ActiveProfiles("test")
@ContextConfiguration(initializers=PostgresInitializer.class)
class RouletteWheelServiceTest {
    @Autowired RouletteWheelService wheel;
    @Autowired CasinoChipService cashier;
    @Autowired JdbcTemplate db;
    @Autowired org.springframework.transaction.PlatformTransactionManager manager;
    @Autowired org.springframework.jdbc.core.simple.JdbcClient jdbc;
    @Autowired com.ssafy.seoulisland.farm.FarmInventory inventory;
    @Autowired com.ssafy.seoulisland.mvp.BusinessOperations operations;
    @MockitoBean Island island;

    @BeforeEach void clearWheel() {
        db.update("DELETE FROM casino_roulette_wheel_bets");
        db.update("DELETE FROM casino_roulette_wheel_rounds");
        db.update("DELETE FROM casino_roulette_presence");
        db.update("UPDATE casino_roulette_wheel SET round_no=0");
    }

    private PlayerPrincipal player(int chips) {
        UUID account=UUID.randomUUID(), player=UUID.randomUUID();
        db.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')", account);
        db.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,100000)",
                player, account, "w"+player.toString().substring(0,8));
        db.update("INSERT INTO casino_lounge_wallets(player_id,balance,last_grant_date) VALUES(?,?,CURRENT_DATE)", player, chips);
        when(island.atPokerCasino(account)).thenReturn(true);
        return new PlayerPrincipal(account,player,"주민");
    }

    private UUID sit(PlayerPrincipal player, int seat) {
        wheel.presence(player);
        return (UUID)wheel.seat(player,seat).get("roundId");
    }

    private void ageRound(UUID round, int seconds) {
        db.update("UPDATE casino_roulette_wheel_rounds SET started_at=started_at-?*interval '1 second', betting_closes_at=betting_closes_at-?*interval '1 second',result_at=result_at-?*interval '1 second',next_round_at=next_round_at-?*interval '1 second' WHERE id=?",
                seconds,seconds,seconds,seconds,round);
    }

    @Test void spectators_start_clock_and_every_round_has_fifteen_seconds_to_bet() {
        PlayerPrincipal me=player(0);
        Map<String,Object> first=wheel.presence(me);
        Instant now=Instant.parse((String)first.get("serverNow"));
        assertThat(Instant.parse((String)first.get("bettingClosesAt"))).isEqualTo(now.plusSeconds(15));
        assertThat(first.get("mySeatNo")).isNull();
        assertThat(first.get("phase")).isEqualTo("BETTING");
        UUID round=(UUID)first.get("roundId");
        ageRound(round,22);
        Instant previousSpin=db.queryForObject("SELECT betting_closes_at FROM casino_roulette_wheel_rounds WHERE id=?", java.sql.Timestamp.class,round).toInstant();
        wheel.tick();
        Map<String,Object> second=wheel.state(me);
        assertThat(second.get("roundNo")).isEqualTo(2L);
        Instant secondStart=db.queryForObject("SELECT started_at FROM casino_roulette_wheel_rounds WHERE id=?", java.sql.Timestamp.class,second.get("roundId")).toInstant();
        assertThat(secondStart).isEqualTo(previousSpin.plusSeconds(6));
        assertThat(Instant.parse((String)second.get("bettingClosesAt"))).isEqualTo(secondStart.plusSeconds(15));
        assertThat(second.get("chipBalance")).isEqualTo(0L);
    }

    @Test void nine_seats_are_exclusive_and_can_be_released_or_expire() throws Exception {
        for(int i=1;i<=8;i++) sit(player(0),i);
        PlayerPrincipal a=player(0),b=player(0);
        wheel.presence(a); wheel.presence(b);
        try(var pool=Executors.newFixedThreadPool(2)) {
            Callable<Boolean> claimA=()->{try{wheel.seat(a,9);return true;}catch(ApiProblem e){return false;}};
            Callable<Boolean> claimB=()->{try{wheel.seat(b,9);return true;}catch(ApiProblem e){return false;}};
            var result=pool.invokeAll(List.of(claimA,claimB));
            assertThat(result.get(0).get() ^ result.get(1).get()).isTrue();
        }
        assertThat(db.queryForObject("SELECT count(*) FROM casino_roulette_presence WHERE seat_no IS NOT NULL",Long.class)).isEqualTo(9);
        db.update("UPDATE casino_roulette_presence SET expires_at=clock_timestamp()-interval '1 second' WHERE seat_no=9");
        wheel.tick(); wheel.presence(a);
        assertThat(wheel.seat(a,9).get("mySeatNo")).isEqualTo(9);
        wheel.seat(a,null);
        wheel.presence(b);
        assertThat(wheel.seat(b,9).get("mySeatNo")).isEqualTo(9);
        assertThatThrownBy(()->wheel.seat(b,10)).isInstanceOf(ApiProblem.class);
    }

    @Test void duplicate_concurrent_bets_and_ticks_debit_and_pay_once_even_after_last_player_leaves() throws Exception {
        PlayerPrincipal me=player(100);
        UUID round=sit(me,1);
        try(var pool=Executors.newFixedThreadPool(2)) {
            var results=pool.invokeAll(List.<Callable<Map<String,Object>>>of(
                    ()->wheel.bet(me,round,17L,"same"), ()->wheel.bet(me,round,17L,"same")));
            for(var result:results) assertThat(result.get().get("chipBalance")).isEqualTo(83L);
        }
        assertThatThrownBy(()->wheel.bet(me,round,18L,"same")).isInstanceOf(ApiProblem.class);
        assertThatThrownBy(()->wheel.bet(me,round,17L,"different")).isInstanceOf(ApiProblem.class);
        wheel.leave(me);
        ageRound(round,40);
        db.update("UPDATE casino_roulette_wheel_rounds SET segment=0,multiplier=20 WHERE id=?",round);
        try(var pool=Executors.newFixedThreadPool(2)) {
            for(var f:pool.invokeAll(List.<Callable<Boolean>>of(()->{wheel.tick();return true;},()->{wheel.tick();return true;}))) f.get();
        }
        assertThat(wheel.state(me).get("phase")).isEqualTo("IDLE");
        assertThat(wheel.state(me).get("chipBalance")).isEqualTo(423L);
        assertThat(db.queryForObject("SELECT count(*) FROM casino_roulette_wheel_rounds",Long.class)).isEqualTo(1);
        assertThat(db.queryForObject("SELECT count(*) FROM casino_lounge_ledger WHERE player_id=? AND reason='ROULETTE_WHEEL_BET'",Long.class,me.playerId())).isEqualTo(1);
        assertThat(db.queryForObject("SELECT count(*) FROM casino_lounge_ledger WHERE player_id=? AND reason='ROULETTE_WHEEL_PRIZE'",Long.class,me.playerId())).isEqualTo(1);
        assertThat(wheel.bet(me,round,17L,"same").get("chipBalance")).isEqualTo(423L);
    }

    @Test void outside_spectator_insufficient_invalid_expired_and_stale_bets_do_not_debit() {
        PlayerPrincipal me=player(12);
        UUID round=(UUID)wheel.presence(me).get("roundId");
        assertThatThrownBy(()->wheel.bet(me,round,1L,"spectator")).isInstanceOf(ApiProblem.class);
        wheel.seat(me,1);
        for(Long amount:List.of(0L,-1L,13L,Long.MAX_VALUE))
            assertThatThrownBy(()->wheel.bet(me,round,amount,"invalid"+amount)).isInstanceOf(ApiProblem.class);
        assertThatThrownBy(()->wheel.bet(me,UUID.randomUUID(),1L,"stale")).isInstanceOf(ApiProblem.class);
        ageRound(round,16);
        assertThatThrownBy(()->wheel.bet(me,round,1L,"late")).isInstanceOf(ApiProblem.class);
        assertThat(wheel.state(me).get("chipBalance")).isEqualTo(12L);
        when(island.atPokerCasino(me.accountId())).thenReturn(false);
        assertThatThrownBy(()->wheel.presence(me)).isInstanceOf(ApiProblem.class);
        assertThatThrownBy(()->wheel.seat(me,2)).isInstanceOf(ApiProblem.class);
        assertThatThrownBy(()->wheel.bet(me,round,1L,"outside")).isInstanceOf(ApiProblem.class);
    }

    @Test void pending_prize_reserves_inventory_capacity_until_settlement() {
        PlayerPrincipal me=player(Integer.MAX_VALUE-19);
        UUID round=sit(me,1);
        wheel.bet(me,round,1L,"large-balance");
        assertThatThrownBy(()->cashier.exchange(me,new CasinoChipService.ExchangeRequest("BUY",1),"overflow"))
                .isInstanceOf(ApiProblem.class);
        wheel.leave(me);
        ageRound(round,40);
        db.update("UPDATE casino_roulette_wheel_rounds SET segment=0,multiplier=20 WHERE id=?",round);
        wheel.tick();
        assertThat(wheel.state(me).get("chipBalance")).isEqualTo((long)Integer.MAX_VALUE);
    }

    @Test void spin_outcome_is_durable_and_losing_bet_settles_without_prize_ledger() {
        PlayerPrincipal me=player(10);
        UUID round=sit(me,1);
        wheel.bet(me,round,10L,"all-in");
        ageRound(round,16);
        wheel.tick();
        Map<String,Object> spin=wheel.state(me);
        assertThat(spin.get("phase")).isEqualTo("SPINNING");
        assertThat(spin.get("segment")).isNotNull();
        assertThat(spin.get("payout")).isNull();
        wheel.tick();
        assertThat(wheel.state(me).get("segment")).isEqualTo(spin.get("segment"));
        db.update("UPDATE casino_roulette_wheel_rounds SET segment=1,multiplier=0 WHERE id=?",round);
        ageRound(round,5);
        wheel.leave(me); wheel.tick();
        assertThat(db.queryForObject("SELECT payout FROM casino_roulette_wheel_bets WHERE round_id=?",Integer.class,round)).isZero();
        assertThat(db.queryForObject("SELECT count(*) FROM casino_lounge_ledger WHERE player_id=? AND reason='ROULETTE_WHEEL_PRIZE'",Long.class,me.playerId())).isZero();
        Map<?,?> settlement=(Map<?,?>)wheel.presence(me).get("lastSettlement");
        assertThat(settlement.get("payout")).isEqualTo(0);
        assertThat(settlement.get("wager")).isEqualTo(10);
    }

    @Test void empty_casino_reentry_starts_a_fresh_fifteen_second_betting_window() {
        PlayerPrincipal me=player(10);
        UUID round=sit(me,1);
        wheel.leave(me);
        ageRound(round,30);
        wheel.tick();
        Map<String,Object> restarted=wheel.presence(me);
        Instant now=Instant.parse((String)restarted.get("serverNow"));
        assertThat(restarted.get("roundNo")).isEqualTo(2L);
        assertThat(Instant.parse((String)restarted.get("bettingClosesAt"))).isEqualTo(now.plusSeconds(15));
        assertThat(restarted.get("mySeatNo")).isNull();
    }

    @Test void bet_waiting_for_floor_lock_is_rejected_when_deadline_passes() throws Exception {
        PlayerPrincipal me=player(10);
        UUID round=sit(me,1);
        ageRound(round,14);
        CountDownLatch locked=new CountDownLatch(1);
        try(var pool=Executors.newSingleThreadExecutor()) {
            var blocker=pool.submit(()->new org.springframework.transaction.support.TransactionTemplate(manager).execute(status->{
                db.queryForObject("SELECT id FROM casino_roulette_wheel WHERE id=1 FOR UPDATE",Integer.class);
                locked.countDown();
                db.execute("SELECT pg_sleep(2)");
                return true;
            }));
            assertThat(locked.await(5,TimeUnit.SECONDS)).isTrue();
            assertThatThrownBy(()->wheel.bet(me,round,1L,"waiting-bet")).isInstanceOf(ApiProblem.class);
            blocker.get();
        }
        assertThat(wheel.state(me).get("chipBalance")).isEqualTo(10L);
    }

    @Test void higher_uuid_newcomer_waits_for_lower_uuid_bettor_before_its_own_lock() throws Exception {
        PlayerPrincipal first=player(20), second=player(20);
        List<UUID> order=db.queryForList("SELECT id FROM players WHERE id IN (?,?) ORDER BY id",UUID.class,
                first.playerId(),second.playerId());
        PlayerPrincipal low=first.playerId().equals(order.getFirst())?first:second;
        PlayerPrincipal high=low==first?second:first;
        UUID round=sit(low,1);
        wheel.bet(low,round,5L,"low-bet-"+UUID.randomUUID());
        ageRound(round,22);
        CountDownLatch lowLocked=new CountDownLatch(1), releaseLow=new CountDownLatch(1), actorReady=new CountDownLatch(1);
        var actorPid=new java.util.concurrent.atomic.AtomicInteger();
        try(var pool=Executors.newFixedThreadPool(2)) {
            var hold=pool.submit(()->new org.springframework.transaction.support.TransactionTemplate(manager).execute(status->{
                db.queryForObject("SELECT id FROM players WHERE id=? FOR UPDATE",UUID.class,low.playerId());
                lowLocked.countDown();
                try { releaseLow.await(10,TimeUnit.SECONDS); }
                catch(InterruptedException e) { Thread.currentThread().interrupt(); throw new RuntimeException(e); }
                return null;
            }));
            assertThat(lowLocked.await(5,TimeUnit.SECONDS)).isTrue();
            var presence=pool.submit(()->new org.springframework.transaction.support.TransactionTemplate(manager).execute(status->{
                actorPid.set(db.queryForObject("SELECT pg_backend_pid()",Integer.class));
                actorReady.countDown();
                return wheel.presence(high);
            }));
            assertThat(actorReady.await(5,TimeUnit.SECONDS)).isTrue();
            boolean waiting=false;
            for(int attempt=0;attempt<100;attempt++) {
                waiting=Boolean.TRUE.equals(db.queryForObject("SELECT wait_event_type='Lock' AND query LIKE '%players%FOR UPDATE%' FROM pg_stat_activity WHERE pid=?",Boolean.class,actorPid.get()));
                if(waiting)break;
                Thread.sleep(25);
            }
            assertThat(waiting).as("due settlement waits for lower UUID player").isTrue();
            try {
                new org.springframework.transaction.support.TransactionTemplate(manager).execute(status->
                        db.queryForObject("SELECT id FROM players WHERE id=? FOR UPDATE NOWAIT",UUID.class,high.playerId()));
            } finally { releaseLow.countDown(); }
            presence.get(10,TimeUnit.SECONDS);
            hold.get(10,TimeUnit.SECONDS);
        }
        assertThat(db.queryForObject("SELECT settled_at IS NOT NULL FROM casino_roulette_wheel_rounds WHERE id=?",Boolean.class,round)).isTrue();
    }

    @Test void lower_uuid_newcomer_locks_before_higher_uuid_bettor_settlement() throws Exception {
        PlayerPrincipal first=player(20), second=player(20);
        List<UUID> order=db.queryForList("SELECT id FROM players WHERE id IN (?,?) ORDER BY id",UUID.class,
                first.playerId(),second.playerId());
        PlayerPrincipal low=first.playerId().equals(order.getFirst())?first:second;
        PlayerPrincipal high=low==first?second:first;
        UUID round=sit(high,1);
        wheel.bet(high,round,5L,"high-bet-"+UUID.randomUUID());
        ageRound(round,22);
        CountDownLatch lowLocked=new CountDownLatch(1), releaseLow=new CountDownLatch(1), actorReady=new CountDownLatch(1);
        var actorPid=new java.util.concurrent.atomic.AtomicInteger();
        try(var pool=Executors.newFixedThreadPool(2)) {
            var hold=pool.submit(()->new org.springframework.transaction.support.TransactionTemplate(manager).execute(status->{
                db.queryForObject("SELECT id FROM players WHERE id=? FOR UPDATE",UUID.class,low.playerId());
                lowLocked.countDown();
                try { releaseLow.await(10,TimeUnit.SECONDS); }
                catch(InterruptedException e) { Thread.currentThread().interrupt(); throw new RuntimeException(e); }
                return null;
            }));
            assertThat(lowLocked.await(5,TimeUnit.SECONDS)).isTrue();
            var presence=pool.submit(()->new org.springframework.transaction.support.TransactionTemplate(manager).execute(status->{
                actorPid.set(db.queryForObject("SELECT pg_backend_pid()",Integer.class));
                actorReady.countDown();
                return wheel.presence(low);
            }));
            assertThat(actorReady.await(5,TimeUnit.SECONDS)).isTrue();
            boolean waiting=false;
            for(int attempt=0;attempt<100;attempt++) {
                waiting=Boolean.TRUE.equals(db.queryForObject("SELECT wait_event_type='Lock' AND query LIKE '%players%FOR UPDATE%' FROM pg_stat_activity WHERE pid=?",Boolean.class,actorPid.get()));
                if(waiting)break;
                Thread.sleep(25);
            }
            assertThat(waiting).as("presence waits for lower newcomer before locking bettor").isTrue();
            try {
                new org.springframework.transaction.support.TransactionTemplate(manager).execute(status->
                        db.queryForObject("SELECT id FROM players WHERE id=? FOR UPDATE NOWAIT",UUID.class,high.playerId()));
            } finally { releaseLow.countDown(); }
            presence.get(10,TimeUnit.SECONDS);
            hold.get(10,TimeUnit.SECONDS);
        }
        assertThat(db.queryForObject("SELECT settled_at IS NOT NULL FROM casino_roulette_wheel_rounds WHERE id=?",Boolean.class,round)).isTrue();
    }

    @Test void new_service_instance_recovers_persisted_spin_and_settles_departed_bettor_once() {
        PlayerPrincipal me=player(20);
        UUID round=sit(me,1);
        wheel.bet(me,round,5L,"before-restart");
        ageRound(round,16);
        wheel.tick();
        Integer segment=(Integer)wheel.state(me).get("segment");
        Integer multiplier=(Integer)wheel.state(me).get("multiplier");
        wheel.leave(me);
        var restarted=new RouletteWheelService(jdbc,island,inventory,operations,manager,true);
        ageRound(round,6);
        restarted.tick(); restarted.tick();
        assertThat(wheel.state(me).get("segment")).isEqualTo(segment);
        assertThat(wheel.state(me).get("chipBalance")).isEqualTo(15L+5*multiplier);
        assertThat(db.queryForObject("SELECT count(*) FROM business_operations WHERE actor_player_id=? AND operation_type='ROULETTE_WHEEL_SETTLEMENT'",Long.class,me.playerId())).isEqualTo(1);
    }

    @Test void migration_accepts_legacy_and_new_betting_durations_but_rejects_other_durations() {
        String insert="""
                INSERT INTO casino_roulette_wheel_rounds(id,round_no,started_at,betting_closes_at,result_at,next_round_at)
                SELECT ?,?,now(),now()+?*interval '1 second',
                    now()+?*interval '1 second'+interval '5.2 seconds',
                    now()+?*interval '1 second'+interval '6 seconds'
                """;
        for (int duration : new int[]{9,15,24,30})
            assertThat(db.update(insert,UUID.randomUUID(),duration,duration,duration,duration)).isEqualTo(1);
        assertThatThrownBy(()->db.update(insert,UUID.randomUUID(),10,10,10,10))
                .isInstanceOf(org.springframework.dao.DataIntegrityViolationException.class);
    }
    @Test void non_main_node_skips_the_wheel_tick_without_opening_a_transaction() {
        var gate=org.mockito.Mockito.mock(com.ssafy.seoulisland.ops.role.MainJobGate.class);
        when(gate.enabled()).thenReturn(false);
        var transactionManager=org.mockito.Mockito.mock(org.springframework.transaction.PlatformTransactionManager.class);
        var isolated=new RouletteWheelService(jdbc,island,inventory,operations,transactionManager,true);
        isolated.mainJobGate(gate);
        isolated.tick();
        org.mockito.Mockito.verifyNoInteractions(transactionManager);
    }

}
