package com.ssafy.seoulisland.casino;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.when;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Executors;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

import com.ssafy.seoulisland.casino.lounge.LoungeService;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.QuestService;
import com.ssafy.seoulisland.support.PostgresInitializer;

import tools.jackson.databind.json.JsonMapper;

@SpringBootTest(properties = {"app.casino.enabled=true", "app.casino.blackjack-tick-ms=3600000"})
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class CasinoSafetyTest {
    @Autowired CasinoChipService cashier;
    @Autowired BlackjackService blackjack;
    @Autowired CasinoService legacySlot;
    @Autowired LoungeService lounge;
    @Autowired JsonMapper json;
    @Autowired JdbcTemplate db;
    @MockitoBean Island island;

    private PlayerPrincipal player(long coins) {
        UUID account = UUID.randomUUID(), player = UUID.randomUUID();
        db.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')", account);
        db.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,?)",
                player, account, "k" + player.toString().substring(0, 8), coins);
        db.update("INSERT INTO casino_lounge_wallets(player_id,balance,last_grant_date) VALUES(?,1000,CURRENT_DATE)", player);
        when(island.atPokerCasino(account)).thenReturn(true);
        return new PlayerPrincipal(account, player, "주민");
    }

    private long coins(PlayerPrincipal me) {
        return db.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, me.playerId());
    }

    private long chips(PlayerPrincipal me) {
        return db.queryForObject("SELECT coalesce((SELECT balance FROM casino_lounge_wallets WHERE player_id=?),0)", Long.class, me.playerId());
    }

    private static String code(Throwable error) {
        Throwable cause = error instanceof ExecutionException ? error.getCause() : error;
        return cause instanceof ApiProblem problem ? problem.code() : cause.toString();
    }

    private void buy(PlayerPrincipal me, int quantity) {
        cashier.exchange(me, new CasinoChipService.ExchangeRequest("BUY", quantity), "buy-" + UUID.randomUUID());
    }

    @Test void blackjack_rejects_invalid_wagers_and_accepts_more_than_five_hundred() {
        PlayerPrincipal me = player(1000);
        blackjack.create(me, "한도 테이블", null);
        blackjack.action(me, "start", null, null);
        long before = chips(me);
        for (long amount : new long[] {-100, -1, 0, Long.MAX_VALUE}) {
            assertThatThrownBy(() -> blackjack.action(me, "bet", amount, "bad-" + amount))
                    .isInstanceOfSatisfying(ApiProblem.class, e -> {
                        assertThat(e.status()).isEqualTo(400);
                        assertThat(e.code()).isEqualTo("BLACKJACK_INVALID_WAGER");
                    });
        }
        assertThat(chips(me)).isEqualTo(before);
        assertThat(db.queryForObject("SELECT count(*) FROM casino_lounge_ledger WHERE player_id=? AND reason='BLACKJACK_BET'", Long.class, me.playerId())).isZero();
        blackjack.action(me, "bet", 600L, "large-bet");
        assertThat(chips(me)).isEqualTo(before - 600);
        assertThat(blackjack.state(me)).doesNotContainKey("maxWager");
        assertThat(blackjack.state(me).get("minWager")).isEqualTo(1L);
    }

    @Test void blackjack_accepts_a_single_chip_wager() {
        PlayerPrincipal me = player(1000);
        blackjack.create(me, "1칩 테이블", null);
        blackjack.action(me, "start", null, null);
        long before = chips(me);
        blackjack.action(me, "bet", 1L, "one-chip");
        assertThat(chips(me)).isEqualTo(before - 1);
        assertThat(blackjack.state(me).get("myWager")).isEqualTo(1L);
    }

    @Test void client_sent_payout_price_or_outcome_fields_are_ignored() throws Exception {
        // 화면이 결과 · 배당 · 가격을 끼워 보내도 요청 레코드에 자리가 없다 — 서버 규칙과 서버 난수가 정한다
        var action = json.readValue("{\"kind\":\"bet\",\"amount\":100,\"payout\":999999,\"outcome\":\"WIN\",\"cards\":[12,25]}",
                BlackjackController.Action.class);
        assertThat(action).isEqualTo(new BlackjackController.Action("bet", 100L));
        var request = json.readValue("{\"direction\":\"BUY\",\"quantity\":2,\"nyangPerChip\":1,\"price\":1,\"amount\":2}",
                CasinoChipService.ExchangeRequest.class);
        PlayerPrincipal me = player(1000);
        blackjack.create(me, "위조 결과", null, true);
        long before = chips(me);
        Map<String, Object> state = blackjack.action(me, action.kind(), action.amount(), "forged-bet");
        if ("PLAYING".equals(state.get("phase"))) state = blackjack.action(me, "stand", null, "forged-stand");
        Map<?, ?> seat = ((List<Map<?, ?>>) state.get("members")).stream()
                .filter(m -> me.playerId().equals(m.get("playerId"))).findFirst().orElseThrow();
        long payout = ((Number) seat.get("payout")).longValue();
        assertThat(payout).isIn(0L, 100L, 200L, 250L);
        assertThat(chips(me)).isEqualTo(before - 100 + payout);

        var result = cashier.exchange(me, request, "forged-price");
        assertThat(result.body().path("coinBalance").asLong()).isEqualTo(800);
        assertThat(coins(me)).isEqualTo(800);
    }

    @Test void overflowing_json_numbers_cannot_be_read_into_requests() {
        assertThatThrownBy(() -> json.readValue("{\"kind\":\"bet\",\"amount\":100000000000000000000000}", BlackjackController.Action.class))
                .isInstanceOf(RuntimeException.class);
        assertThatThrownBy(() -> json.readValue("{\"direction\":\"BUY\",\"quantity\":9223372036854775808}", CasinoChipService.ExchangeRequest.class))
                .isInstanceOf(RuntimeException.class);
        PlayerPrincipal me = player(1000);
        for (int quantity : new int[] {0, -1, Integer.MIN_VALUE})
            assertThatThrownBy(() -> cashier.exchange(me, new CasinoChipService.ExchangeRequest("BUY", quantity), "q" + quantity))
                    .isInstanceOfSatisfying(ApiProblem.class, e -> assertThat(e.status()).isEqualTo(400));
        assertThat(coins(me)).isEqualTo(1000);
    }

    @Test void concurrent_chip_purchases_have_no_daily_loss_cap() throws Exception {
        PlayerPrincipal me = player(20_000);
        List<Callable<Object>> calls = new ArrayList<>();
        for (int i = 0; i < 6; i++) {
            String key = "buy-" + i;
            calls.add(() -> cashier.exchange(me, new CasinoChipService.ExchangeRequest("BUY", 10), key));
        }
        try (var pool = Executors.newFixedThreadPool(6)) {
            for (var future : pool.invokeAll(calls)) future.get();
        }
        assertThat(coins(me)).isEqualTo(14_000);
        assertThat(chips(me)).isEqualTo(1060);
        assertThat(cashier.balance(me)).doesNotContainKey("dailyLoss");
    }

    @Test void replayed_purchase_key_debits_once_even_when_sent_concurrently() throws Exception {
        PlayerPrincipal me = player(5_000);
        try (var pool = Executors.newFixedThreadPool(3)) {
            List<Callable<Object>> same = List.of(
                    () -> cashier.exchange(me, new CasinoChipService.ExchangeRequest("BUY", 10), "same-key").body().toString(),
                    () -> cashier.exchange(me, new CasinoChipService.ExchangeRequest("BUY", 10), "same-key").body().toString(),
                    () -> cashier.exchange(me, new CasinoChipService.ExchangeRequest("BUY", 10), "same-key").body().toString());
            for (var future : pool.invokeAll(same)) future.get();
        }
        assertThat(coins(me)).isEqualTo(4_000);
        assertThat(chips(me)).isEqualTo(1010);
        assertThat(db.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='CASINO_CHIP_BUY'", Long.class, me.playerId())).isEqualTo(1);
        assertThatThrownBy(() -> cashier.exchange(me, new CasinoChipService.ExchangeRequest("BUY", 20), "same-key"))
                .isInstanceOfSatisfying(ApiProblem.class, e -> assertThat(e.status()).isEqualTo(409));
    }

    @Test void exchange_accepts_more_than_the_previous_million_chip_limit() {
        PlayerPrincipal me=player(200_000_000);
        buy(me,1_000_001);
        assertThat(chips(me)).isEqualTo(1_001_001);
        assertThat(coins(me)).isEqualTo(99_999_900);
        assertThatThrownBy(()->cashier.exchange(me,new CasinoChipService.ExchangeRequest("BUY",Long.MAX_VALUE),"overflow-price"))
            .isInstanceOfSatisfying(ApiProblem.class,e->assertThat(e.code()).isEqualTo("INVALID_QUANTITY"));
    }

    @Test void legacy_coin_slot_has_no_daily_loss_cap() {
        PlayerPrincipal me = player(10_000);
        buy(me, 40);
        legacySlot.spin(me.accountId(), "legacy-unlimited");
        assertThat(db.queryForObject("SELECT count(*) FROM casino_spins WHERE player_id=?", Long.class, me.playerId())).isEqualTo(1);
    }

    @Test void existing_granted_chips_and_winnings_are_ordinary_cashable_chips() {
        PlayerPrincipal me = player(1_000);
        lounge.enter(me, "enter");
        long existing=(long)Integer.MAX_VALUE+10500;
        db.update("UPDATE casino_lounge_wallets SET balance=? WHERE player_id=?",existing, me.playerId());
        var sale=cashier.exchange(me,new CasinoChipService.ExchangeRequest("SELL",existing),"sell-existing");
        assertThat(sale.body().path("chipBalance").asLong()).isZero();
        assertThat(coins(me)).isEqualTo(1000+existing*100);
        assertThatThrownBy(() -> cashier.exchange(me,new CasinoChipService.ExchangeRequest("SELL",1),"oversell"))
            .isInstanceOfSatisfying(ApiProblem.class,e->assertThat(e.code()).isEqualTo("INSUFFICIENT_CHIP"));
    }
}
