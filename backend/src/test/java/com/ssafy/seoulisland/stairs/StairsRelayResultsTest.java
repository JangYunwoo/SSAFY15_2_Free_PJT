package com.ssafy.seoulisland.stairs;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

import com.ssafy.seoulisland.economy.DailyGameRewardCap;
import com.ssafy.seoulisland.support.PostgresInitializer;

@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class StairsRelayResultsTest {
    @Autowired StairsRelayResults results;
    @Autowired JdbcTemplate jdbc;
    @MockitoBean DailyGameRewardCap cap;

    UUID player() {
        UUID account = UUID.randomUUID(), player = UUID.randomUUID();
        jdbc.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')", account);
        jdbc.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,100)",
                player, account, "계단" + player.toString().substring(0, 8));
        return player;
    }

    StairsRelayMatch room(UUID player) {
        var room = new StairsRelayMatch("보상 회귀", 2, 0, new Random(42));
        room.results = new ArrayList<>(List.of(new HashMap<>(Map.of("player", player, "coins", 40L))));
        return room;
    }

    @Test
    void cappedRewardUpdatesBalanceAndLedgerExactlyOnce() {
        UUID player = player();
        when(cap.clamp(eq(player), any(), anyLong(), any())).thenReturn(25L);
        var room = room(player);
        results.settle(room);
        assertThat(room.results.getFirst().get("coins")).isEqualTo(25L);
        assertThat(jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, player)).isEqualTo(125L);
        var row = jdbc.queryForMap("SELECT amount,balance_after,reason_type,reason_id,business_operation_id,leg_type FROM coin_transactions WHERE player_id=?", player);
        assertThat(row).containsEntry("amount", 25L).containsEntry("balance_after", 125L)
                .containsEntry("reason_type", "GAME_REWARD").containsEntry("leg_type", "PRIMARY");
        assertThat(row.get("reason_id")).isEqualTo(row.get("business_operation_id"));
        room.settled = false; // 서버 결과가 다시 전달돼도 업무 작업 키로 중복 지급을 막는다.
        results.settle(room);
        assertThat(jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, player)).isEqualTo(125L);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id=?", Integer.class, player)).isEqualTo(1);
    }

    @Test
    void exhaustedCapCreatesNoCoinTransaction() {
        UUID player = player();
        when(cap.clamp(eq(player), any(), anyLong(), any())).thenReturn(0L);
        var room = room(player);
        results.settle(room);
        assertThat(room.results.getFirst().get("coins")).isEqualTo(0L);
        assertThat(jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, player)).isEqualTo(100L);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id=?", Integer.class, player)).isZero();
    }

    @Test
    void missingPlayerFailsWithoutPayingOrCommittingOperation() {
        var room = room(UUID.randomUUID());
        results.settle(room);
        assertThat(room.results.getFirst().get("coins")).isEqualTo(0L);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM business_operations WHERE operation_type='STAIRS_RELAY_ROOM' AND idempotency_key=?",
                Integer.class, "stairs-relay:" + room.id)).isZero();
    }
}
