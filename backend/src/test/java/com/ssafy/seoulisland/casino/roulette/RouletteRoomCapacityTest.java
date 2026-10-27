package com.ssafy.seoulisland.casino.roulette;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.when;

import java.util.ArrayList;
import java.util.List;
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

@SpringBootTest(properties = "app.casino.enabled=true")
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class RouletteRoomCapacityTest {
    @Autowired RouletteService roulette;
    @Autowired JdbcTemplate db;
    @MockitoBean Island island;

    private PlayerPrincipal player() {
        UUID account = UUID.randomUUID(), player = UUID.randomUUID();
        db.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')", account);
        db.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,1000)",
                player, account, "r" + player.toString().substring(0, 8));
        when(island.atPokerCasino(account)).thenReturn(true);
        return new PlayerPrincipal(account, player, "주민");
    }

    @Test
    void room_accepts_eight_players_rejects_ninth_and_reuses_empty_seat() {
        List<PlayerPrincipal> players = new ArrayList<>();
        for (int i = 0; i < 9; i++) players.add(player());
        Map<String, Object> room = roulette.create(players.get(0), "여덟 명 룰렛", null);
        UUID roomId = (UUID) room.get("roomId");
        for (int i = 1; i < 8; i++) roulette.join(players.get(i), roomId, null);

        assertThat((List<?>) roulette.state(players.get(0)).get("members")).hasSize(8);
        assertThat(db.queryForList("SELECT seat_no FROM casino_roulette_members WHERE room_id=? ORDER BY seat_no", Integer.class, roomId))
                .containsExactly(1, 2, 3, 4, 5, 6, 7, 8);
        assertThatThrownBy(() -> roulette.join(players.get(8), roomId, null))
                .isInstanceOf(ApiProblem.class).hasMessageContaining("8명");

        roulette.leave(players.get(3));
        roulette.join(players.get(8), roomId, null);
        assertThat(db.queryForObject("SELECT seat_no FROM casino_roulette_members WHERE player_id=?", Integer.class, players.get(8).playerId()))
                .isEqualTo(4);
    }
}
