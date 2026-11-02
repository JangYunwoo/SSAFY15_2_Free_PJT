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

/** 13번 6장 카지노 안전 장치 위조 요청 테스트: 베팅 한도 · 하루 순손실 한도 · 무료 칩 현금화 · 재전송 · 동시 요청 · 오버플로. */
@SpringBootTest(properties = {"app.casino.enabled=true", "app.casino.lounge.initial-grant=1000",
        "app.casino.blackjack-tick-ms=3600000"})
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class CasinoSafetyTest {
    @Autowired CasinoChipService cashier;
    @Autowired BlackjackService blackjack;
    @Autowired CasinoService legacySlot;
    @Autowired LoungeService lounge;
    @Autowired CasinoDailyLossCap lossCap;
    @Autowired JsonMapper json;
    @Autowired JdbcTemplate db;
    @MockitoBean Island island;

    private PlayerPrincipal player(long coins) {
        UUID account = UUID.randomUUID(), player = UUID.randomUUID();
        db.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')", account);
        db.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,?)",
                player, account, "k" + player.toString().substring(0, 8), coins);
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

    @Test void blackjack_bet_outside_ten_to_five_hundred_is_400_and_changes_nothing() {
        PlayerPrincipal me = player(1000);
        blackjack.create(me, "한도 테이블", null);
        blackjack.action(me, "start", null, null);
        long before = chips(me);
        for (long amount : new long[] {-100, 0, 9, 501, 1_000_000, Long.MAX_VALUE / 5, Long.MAX_VALUE}) {
            assertThatThrownBy(() -> blackjack.action(me, "bet", amount, "bad-" + amount))
                    .isInstanceOfSatisfying(ApiProblem.class, e -> {
                        assertThat(e.status()).isEqualTo(400);
                        assertThat(e.code()).isEqualTo("BLACKJACK_INVALID_WAGER");
                    });
        }
        assertThat(chips(me)).isEqualTo(before);
        assertThat(db.queryForObject("SELECT count(*) FROM casino_lounge_ledger WHERE player_id=? AND reason='BLACKJACK_BET'", Long.class, me.playerId())).isZero();
        blackjack.action(me, "bet", 500L, "max-bet");
        assertThat(chips(me)).isEqualTo(before - 500);
        assertThat(blackjack.state(me).get("maxWager")).isEqualTo(500L);
        assertThat(blackjack.state(me).get("minWager")).isEqualTo(10L);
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
        assertThatThrownBy(() -> json.readValue("{\"direction\":\"BUY\",\"quantity\":2147483648}", CasinoChipService.ExchangeRequest.class))
                .isInstanceOf(RuntimeException.class);
        PlayerPrincipal me = player(1000);
        for (int quantity : new int[] {0, -1, 1_000_001, Integer.MAX_VALUE, Integer.MIN_VALUE})
            assertThatThrownBy(() -> cashier.exchange(me, new CasinoChipService.ExchangeRequest("BUY", quantity), "q" + quantity))
                    .isInstanceOfSatisfying(ApiProblem.class, e -> assertThat(e.status()).isEqualTo(400));
        assertThat(coins(me)).isEqualTo(1000);
    }

    @Test void concurrent_chip_purchases_never_exceed_the_daily_loss_cap() throws Exception {
        PlayerPrincipal me = player(20_000);
        List<Callable<Object>> calls = new ArrayList<>();
        for (int i = 0; i < 6; i++) {
            String key = "cap-" + i;
            calls.add(() -> cashier.exchange(me, new CasinoChipService.ExchangeRequest("BUY", 10), key));
        }
        int ok = 0, capped = 0;
        try (var pool = Executors.newFixedThreadPool(6)) {
            for (var future : pool.invokeAll(calls)) {
                try { future.get(); ok++; }
                catch (ExecutionException e) {
                    assertThat(code(e)).isEqualTo("CASINO_DAILY_LOSS_CAP");
                    capped++;
                }
            }
        }
        assertThat(ok).isEqualTo(3);
        assertThat(capped).isEqualTo(3);
        assertThat(coins(me)).isEqualTo(17_000);
        assertThat(lossCap.netLossToday(me.playerId(), Instant.now())).isEqualTo(3_000);
        assertThat(((Map<?, ?>) cashier.balance(me).get("dailyLoss")).get("reached")).isEqualTo(true);
        // 되팔기는 한도에 닿아도 허용, 되판 만큼 다시 살 수 있다 (순손실 기준)
        cashier.exchange(me, new CasinoChipService.ExchangeRequest("SELL", 5), "cap-sell");
        assertThat(lossCap.netLossToday(me.playerId(), Instant.now())).isEqualTo(2_500);
        assertThatThrownBy(() -> buy(me, 6)).isInstanceOfSatisfying(ApiProblem.class, e -> {
            assertThat(e.status()).isEqualTo(422);
            assertThat(e.code()).isEqualTo("CASINO_DAILY_LOSS_CAP");
        });
        buy(me, 5);
        assertThat(lossCap.netLossToday(me.playerId(), Instant.now())).isEqualTo(3_000);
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
        assertThat(chips(me)).isEqualTo(10);
        assertThat(db.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='CASINO_CHIP_BUY'", Long.class, me.playerId())).isEqualTo(1);
        assertThatThrownBy(() -> cashier.exchange(me, new CasinoChipService.ExchangeRequest("BUY", 20), "same-key"))
                .isInstanceOfSatisfying(ApiProblem.class, e -> assertThat(e.status()).isEqualTo(409));
    }

    @Test void yesterdays_losses_do_not_count_after_the_five_am_boundary() {
        PlayerPrincipal me = player(10_000);
        Instant start = QuestService.periodStart(Instant.now());
        db.update("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,created_at) VALUES(?,?,?,?,'CASINO_CHIP_BUY',?)",
                UUID.randomUUID(), me.playerId(), -3_000, 10_000, Timestamp.from(start.minusSeconds(60)));
        assertThat(lossCap.netLossToday(me.playerId(), Instant.now())).isZero();
        buy(me, 30);
        assertThat(lossCap.netLossToday(me.playerId(), Instant.now())).isEqualTo(3_000);
        assertThatThrownBy(() -> buy(me, 1)).isInstanceOf(ApiProblem.class).hasMessageContaining("오늘은 여기까지");
    }

    @Test void legacy_coin_slot_spin_also_respects_the_daily_loss_cap() {
        PlayerPrincipal me = player(10_000);
        buy(me, 30);
        long before = coins(me);
        assertThatThrownBy(() -> legacySlot.spin(me.accountId(), "legacy-capped"))
                .isInstanceOfSatisfying(ApiProblem.class, e -> assertThat(e.code()).isEqualTo("CASINO_DAILY_LOSS_CAP"));
        assertThat(coins(me)).isEqualTo(before);
        cashier.exchange(me, new CasinoChipService.ExchangeRequest("SELL", 1), "legacy-room");
        legacySlot.spin(me.accountId(), "legacy-ok");
        assertThat(lossCap.netLossToday(me.playerId(), Instant.now())).isLessThanOrEqualTo(3_000);
    }

    @Test void free_lounge_chips_cannot_be_cashed_out_but_bought_chips_can() {
        PlayerPrincipal me = player(1_000);
        lounge.enter(me, "enter-" + UUID.randomUUID());
        assertThat(chips(me)).isEqualTo(1_000);
        assertThatThrownBy(() -> cashier.exchange(me, new CasinoChipService.ExchangeRequest("SELL", 1), "free-sell"))
                .isInstanceOfSatisfying(ApiProblem.class, e -> {
                    assertThat(e.status()).isEqualTo(422);
                    assertThat(e.code()).isEqualTo("CASINO_CASHOUT_LIMIT");
                });
        assertThat(coins(me)).isEqualTo(1_000);
        buy(me, 5);
        cashier.exchange(me, new CasinoChipService.ExchangeRequest("SELL", 5), "bought-sell");
        assertThat(coins(me)).isEqualTo(1_000);
        assertThatThrownBy(() -> cashier.exchange(me, new CasinoChipService.ExchangeRequest("SELL", 1), "over-sell"))
                .isInstanceOfSatisfying(ApiProblem.class, e -> assertThat(e.code()).isEqualTo("CASINO_CASHOUT_LIMIT"));
        assertThat(((Map<?, ?>) cashier.balance(me).get("dailyLoss")).get("cashableChips")).isEqualTo(0L);
    }
}
