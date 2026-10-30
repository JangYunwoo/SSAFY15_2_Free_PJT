package com.ssafy.seoulisland.story;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.minigame.MinigameDtos.SubmitRequest;
import com.ssafy.seoulisland.minigame.MinigameService;
import com.ssafy.seoulisland.support.PostgresInitializer;

/** 등급 게이트 꺼짐(기본): 모든 등급이 열리고 맛보기 요청도 보통 판 (보상 · 랭킹 그대로, 맛보기 기록 없음). */
@SpringBootTest
@Tag("postgres")
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class ContentTierGateOffPostgresTest {
    @Autowired JdbcTemplate jdbc;
    @Autowired MainStoryService story;
    @Autowired MinigameService minigames;
    @Autowired ContentTierGate gate;
    private UUID playerId;

    @BeforeEach
    void createPlayer() {
        UUID accountId = UUID.randomUUID();
        playerId = UUID.randomUUID();
        jdbc.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')", accountId);
        jdbc.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,0)",
                playerId, accountId, "off" + playerId.toString().substring(0, 6));
        story.enrollNewAccount(playerId);
    }

    @Test
    void withTheSwitchOffEveryTierIsOpenAndATasteRequestIsAnOrdinaryRun() {
        assertThat(gate.enforced()).isFalse();
        assertThat(story.get(playerId).contentTierGates()).isFalse();
        for (String game : new String[] {"fruit", "soccer", "duckboat"})
            assertThat(minigames.start(playerId, game).gameId()).isEqualTo(game);

        var ticket = minigames.start(playerId, "soccer", null, true);
        assertThat(ticket.taste()).isFalse();
        jdbc.update("UPDATE minigame_runs SET started_at=now()-interval '100 seconds' WHERE id=?", ticket.ticketId());
        var result = minigames.submit(playerId, "soccer", new SubmitRequest(ticket.ticketId(), 500, null));
        assertThat(result.accepted()).isTrue();
        assertThat(result.reason()).isNull();
        assertThat(result.coins()).isPositive();
        assertThat(jdbc.queryForObject("SELECT status FROM minigame_runs WHERE id=?", String.class, ticket.ticketId())).isEqualTo("ACCEPTED");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM content_taste_uses WHERE player_id=?", Integer.class, playerId)).isZero();
        assertThat(minigames.ranking("soccer", 50, playerId).me()).isNotNull();
    }
}
