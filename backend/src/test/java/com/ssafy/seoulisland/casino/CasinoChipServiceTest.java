package com.ssafy.seoulisland.casino;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.when;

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
class CasinoChipServiceTest {
    @Autowired CasinoChipService chips;
    @Autowired JdbcTemplate db;
    @MockitoBean Island island;

    private PlayerPrincipal player(long balance) {
        UUID account = UUID.randomUUID(), player = UUID.randomUUID();
        db.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')", account);
        db.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,?)",
                player, account, "c" + player.toString().substring(0, 8), balance);
        when(island.atPokerCasino(account)).thenReturn(true);
        return new PlayerPrincipal(account, player, "주민");
    }

    @Test void buy_sell_and_retry_keep_nyang_inventory_and_ledgers_in_sync() {
        PlayerPrincipal me = player(1000);
        var buy = chips.exchange(me, new CasinoChipService.ExchangeRequest("BUY", 3), "chip-buy-1");
        assertThat(buy.body().path("coinBalance").asLong()).isEqualTo(700);
        assertThat(buy.body().path("chipBalance").asInt()).isEqualTo(3);
        var replay = chips.exchange(me, new CasinoChipService.ExchangeRequest("BUY", 3), "chip-buy-1");
        assertThat(replay.body().path("coinBalance").asLong()).isEqualTo(700);
        assertThat(replay.body().path("chipBalance").asInt()).isEqualTo(3);
        var sell = chips.exchange(me, new CasinoChipService.ExchangeRequest("SELL", 2), "chip-sell-1");
        assertThat(sell.body().path("coinBalance").asLong()).isEqualTo(900);
        assertThat(sell.body().path("chipBalance").asInt()).isEqualTo(1);
        assertThat(chips.balance(me).get("chipBalance")).isEqualTo(1);
        assertThat(db.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type LIKE 'CASINO_CHIP_%'", Long.class, me.playerId()))
                .isEqualTo(2);
        assertThat(db.queryForObject("SELECT count(*) FROM item_transactions WHERE player_id=? AND reason_type LIKE 'CASINO_CHIP_%'", Long.class, me.playerId()))
                .isEqualTo(2);
    }

    @Test void insufficient_funds_or_chips_and_wrong_location_change_nothing() {
        PlayerPrincipal me = player(99);
        assertThatThrownBy(() -> chips.exchange(me, new CasinoChipService.ExchangeRequest("BUY", 1), "low-nyang"))
                .isInstanceOf(ApiProblem.class).hasMessageContaining("모자랍니다");
        assertThatThrownBy(() -> chips.exchange(me, new CasinoChipService.ExchangeRequest("SELL", 1), "low-chip"))
                .isInstanceOf(ApiProblem.class).hasMessageContaining("모자라요");
        assertThat(db.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, me.playerId())).isEqualTo(99);
        when(island.atPokerCasino(me.accountId())).thenReturn(false);
        assertThatThrownBy(() -> chips.exchange(me, new CasinoChipService.ExchangeRequest("BUY", 1), "outside"))
                .isInstanceOf(ApiProblem.class).hasMessageContaining("카지노 안");
    }
}
