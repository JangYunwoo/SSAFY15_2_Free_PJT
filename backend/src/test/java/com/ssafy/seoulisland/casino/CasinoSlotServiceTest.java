package com.ssafy.seoulisland.casino;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import com.ssafy.seoulisland.casino.roulette.RouletteWheelService;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.support.PostgresInitializer;

@SpringBootTest(properties="app.casino.enabled=true")
@ActiveProfiles("test")
@ContextConfiguration(initializers=PostgresInitializer.class)
class CasinoSlotServiceTest {
    @Autowired CasinoSlotService slots;
    @Autowired CasinoChipService cashier;
    @Autowired RouletteWheelService wheel;
    @Autowired com.ssafy.seoulisland.casino.lounge.LoungeService lounge;
    @Autowired JdbcTemplate db;
    @MockitoBean Island island;
    @MockitoBean CasinoSlotDraw draw;

    private PlayerPrincipal player(int chips) {
        UUID account=UUID.randomUUID(),player=UUID.randomUUID();
        db.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')",account);
        db.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,1000)",player,account,"s"+player.toString().substring(0,8));
        db.update("INSERT INTO casino_lounge_wallets(player_id,balance,last_grant_date) VALUES(?,?,CURRENT_DATE)",player,chips);
        when(island.atPokerCasino(account)).thenReturn(true);
        when(draw.next()).thenReturn(List.of(1,2,3));
        return new PlayerPrincipal(account,player,"슬롯주민");
    }

    @Test void ten_chip_paytable_and_rtp_are_exact() {
        assertThat(CasinoSlotService.WAGER).isEqualTo(10);
        assertThat(CasinoSlotService.payout(List.of(7,7,7))).isEqualTo(1000);
        assertThat(CasinoSlotService.payout(List.of(0,0,0))).isEqualTo(380);
        assertThat(CasinoSlotService.payout(List.of(7,7,0))).isEqualTo(50);
        assertThat(CasinoSlotService.payout(List.of(7,0,0))).isEqualTo(10);
        assertThat(CasinoSlotService.payout(List.of(1,2,3))).isZero();
        assertThat(CasinoSlotService.expectedReturn()).isEqualTo(0.82);
    }

    @Test void jackpot_and_replay_credit_exactly_once_without_changing_nyang() throws Exception {
        var me=player(10);
        when(draw.next()).thenReturn(List.of(7,7,7));
        try(var pool=Executors.newFixedThreadPool(2)) {
            var results=pool.invokeAll(List.<Callable<com.ssafy.seoulisland.mvp.BusinessOperations.Result>>of(
                    ()->slots.spin(me,"same-spin"),()->slots.spin(me,"same-spin")));
            var first=results.get(0).get().body();
            assertThat(tools.jackson.databind.json.JsonMapper.builder().build().readTree(results.get(1).get().body().toString())).isEqualTo(tools.jackson.databind.json.JsonMapper.builder().build().readTree(first.toString()));
            assertThat(first.path("payout").asInt()).isEqualTo(CasinoSlotService.JACKPOT);
            assertThat(first.path("chipBalance").asInt()).isEqualTo(CasinoSlotService.JACKPOT);
            assertThat(first.path("currency").asString()).isEqualTo("CASINO_CHIP");
        }
        assertThat(slots.status(me).get("chipBalance")).isEqualTo((long)CasinoSlotService.JACKPOT);
        assertThat(db.queryForObject("SELECT coin_balance FROM players WHERE id=?",Long.class,me.playerId())).isEqualTo(1000);
        assertThat(db.queryForObject("SELECT count(*) FROM casino_chip_spins WHERE player_id=?",Long.class,me.playerId())).isEqualTo(1);
        assertThat(db.queryForObject("SELECT count(*) FROM casino_lounge_ledger WHERE player_id=? AND reason LIKE 'CASINO_CHIP_SLOT_%'",Long.class,me.playerId())).isEqualTo(2);
        assertThat(db.queryForObject("SELECT count(*) FROM casino_spins WHERE player_id=?",Long.class,me.playerId())).isZero();
        verify(draw,times(1)).next();
        verify(island,never()).announceGangwonJackpot(any(),anyLong());
    }

    @Test void status_keeps_the_recorded_wager_for_historical_spins() {
        var me=player(10);
        slots.spin(me,"historical-spin");
        db.update("UPDATE casino_chip_spins SET wager=1 WHERE player_id=?",me.playerId());
        var last=(java.util.Map<?,?>)slots.status(me).get("lastSpin");
        assertThat(last.get("wager")).isEqualTo(1);
        assertThat(slots.status(me).get("wager")).isEqualTo(10);
    }

    @Test void loss_debits_ten_chips_and_status_recovers_last_spin_with_current_balance() {
        var me=player(40);
        assertThat(slots.status(me).get("lastSpin")).isNull();
        var loss=slots.spin(me,"lost-spin").body();
        assertThat(loss.path("wager").asInt()).isEqualTo(10);
        assertThat(loss.path("payout").asInt()).isZero();
        assertThat(loss.path("chipBalance").asInt()).isEqualTo(30);
        cashier.exchange(me,new CasinoChipService.ExchangeRequest("BUY",1),"post-spin-buy");
        var status=slots.status(me);
        assertThat(status.get("chipBalance")).isEqualTo(31L);
        var last=(java.util.Map<?,?>)status.get("lastSpin");
        assertThat(last.get("idempotencyKey")).isEqualTo("lost-spin");
        assertThat(last.get("chipBalance")).isEqualTo(30L);
        assertThat(tools.jackson.databind.json.JsonMapper.builder().build().readTree(slots.spin(me,"lost-spin").body().toString())).isEqualTo(tools.jackson.databind.json.JsonMapper.builder().build().readTree(loss.toString()));
        assertThat(db.queryForObject("SELECT count(*) FROM casino_lounge_ledger WHERE player_id=? AND reason='CASINO_CHIP_SLOT_PRIZE'",Long.class,me.playerId())).isZero();
    }

    @Test void insufficient_reserved_outside_and_missing_key_requests_do_not_draw_or_debit() {
        var me=player(9);
        assertThatThrownBy(()->slots.spin(me,"empty")).isInstanceOf(ApiProblem.class);
        db.update("INSERT INTO inventory_stacks(player_id,item_definition_id,quantity,reserved_quantity) SELECT ?,id,1,1 FROM item_definitions WHERE code='CASINO_CHIP'",me.playerId());
        assertThatThrownBy(()->slots.spin(me,"reserved")).isInstanceOf(ApiProblem.class);
        db.update("UPDATE casino_lounge_wallets SET balance=1 WHERE player_id=?",me.playerId());
        assertThatThrownBy(()->slots.spin(me,null)).isInstanceOf(ApiProblem.class);
        when(island.atPokerCasino(me.accountId())).thenReturn(false);
        assertThatThrownBy(()->slots.spin(me,"outside")).isInstanceOf(ApiProblem.class);
        assertThatThrownBy(()->slots.status(me)).isInstanceOf(ApiProblem.class);
        verify(draw,never()).next();
        assertThat(db.queryForObject("SELECT count(*) FROM casino_chip_spins WHERE player_id=?",Long.class,me.playerId())).isZero();
    }

    @Test void two_distinct_simultaneous_spins_cannot_spend_the_same_last_ten_chips() throws Exception {
        var me=player(10);
        try(var pool=Executors.newFixedThreadPool(2)) {
            var results=pool.invokeAll(List.<Callable<Boolean>>of(
                    ()->{try{slots.spin(me,"spin-a");return true;}catch(ApiProblem e){return false;}},
                    ()->{try{slots.spin(me,"spin-b");return true;}catch(ApiProblem e){return false;}}));
            assertThat(results.get(0).get() ^ results.get(1).get()).isTrue();
        }
        assertThat(slots.status(me).get("chipBalance")).isEqualTo(0L);
        assertThat(db.queryForObject("SELECT count(*) FROM casino_chip_spins WHERE player_id=?",Long.class,me.playerId())).isEqualTo(1);
    }

    @Test void stale_inventory_does_not_create_a_second_spendable_balance() {
        var me=player(40);
        db.update("INSERT INTO inventory_stacks(player_id,item_definition_id,quantity,reserved_quantity) SELECT ?,id,100,2 FROM item_definitions WHERE code='CASINO_CHIP'",me.playerId());
        assertThat(slots.status(me).get("chipBalance")).isEqualTo(40L);
        slots.spin(me,"shared-wallet");
        assertThat(slots.status(me).get("chipBalance")).isEqualTo(30L);
        assertThat(cashier.balance(me).get("chipBalance")).isEqualTo(30L);
        assertThat(db.queryForObject("SELECT quantity FROM inventory_stacks WHERE player_id=?",Integer.class,me.playerId())).isEqualTo(100);
    }

    @Test void all_four_lounge_games_share_cashier_slot_and_wheel_balance() {
        var me=player(5000);
        var entry=lounge.enter(me,"shared-entry").body();
        assertThat(entry.path("wallet").path("balance").asLong()).isEqualTo(5000);
        long expected=5000;
        for(String game:List.of("sicbo","roulette","baccarat","blackjack")) {
            String target=switch(game){case "sicbo"->"small";case "roulette"->"red";case "baccarat"->"player";default->"hand";};
            var result=lounge.start(me,new com.ssafy.seoulisland.casino.lounge.LoungeService.StartRequest(game,
                    List.of(new com.ssafy.seoulisland.casino.lounge.LoungeRules.Bet(target,100))),"game-"+game).body();
            if(!result.path("activeRound").isNull()) result=lounge.leave(me,"finish-blackjack").body();
            expected=expected-100+result.path("lastRound").path("payoutTotal").asLong();
            assertThat(result.path("wallet").path("balance").asLong()).isEqualTo(expected);
            assertThat(cashier.balance(me).get("chipBalance")).isEqualTo(expected);
            assertThat(slots.status(me).get("chipBalance")).isEqualTo(expected);
            assertThat(wheel.state(me).get("chipBalance")).isEqualTo(expected);
        }
        slots.spin(me,"shared-slot-loss");
        assertThat(((java.util.Map<?,?>)lounge.state(me).get("wallet")).get("balance")).isEqualTo(expected-10);
    }

    @Test void jackpot_capacity_is_checked_before_drawing_and_uses_total_stack_quantity() {
        var me=player(Integer.MAX_VALUE-CasinoSlotService.JACKPOT+11);
        assertThatThrownBy(()->slots.spin(me,"overflow")).isInstanceOf(ApiProblem.class);
        verify(draw,never()).next();
        db.update("UPDATE casino_lounge_wallets SET balance=? WHERE player_id=?",Integer.MAX_VALUE-CasinoSlotService.JACKPOT+10,me.playerId());
        when(draw.next()).thenReturn(List.of(7,7,7));
        assertThat(slots.spin(me,"exact-limit").body().path("chipBalance").asInt()).isEqualTo(Integer.MAX_VALUE);
    }

    @Test void pending_roulette_prize_capacity_cannot_be_spent_by_a_slot_spin() {
        var me=player(Integer.MAX_VALUE-CasinoSlotService.JACKPOT+10);
        var state=wheel.presence(me);
        wheel.seat(me,1);
        wheel.bet(me,(UUID)state.get("roundId"),1L,"capacity-roulette");
        assertThatThrownBy(()->slots.spin(me,"reserved-prize")).isInstanceOf(ApiProblem.class);
        verify(draw,never()).next();
        wheel.leave(me);
    }

    @Test void concurrent_slot_roulette_and_cashier_updates_keep_the_chip_ledger_consistent() throws Exception {
        var me=player(11);
        var state=wheel.presence(me);
        wheel.seat(me,2);
        when(draw.next()).thenReturn(List.of(7,7,7));
        try(var pool=Executors.newFixedThreadPool(3)) {
            for(var result:pool.invokeAll(List.<Callable<Boolean>>of(
                    ()->{slots.spin(me,"parallel-slot");return true;},
                    ()->{wheel.bet(me,(UUID)state.get("roundId"),1L,"parallel-wheel");return true;},
                    ()->{cashier.exchange(me,new CasinoChipService.ExchangeRequest("BUY",1),"parallel-buy");return true;})))
                assertThat(result.get()).isTrue();
        }
        assertThat(slots.status(me).get("chipBalance")).isEqualTo(CasinoSlotService.JACKPOT+1L);
        assertThat(db.queryForObject("SELECT sum(amount) FROM casino_lounge_ledger WHERE player_id=?",Long.class,me.playerId())).isEqualTo(CasinoSlotService.JACKPOT-10L);
        wheel.leave(me);
    }
}
