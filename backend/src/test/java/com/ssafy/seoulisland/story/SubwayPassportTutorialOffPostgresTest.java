package com.ssafy.seoulisland.story;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import com.ssafy.seoulisland.support.FakeIslandPositions;
import com.ssafy.seoulisland.support.PostgresInitializer;

@SpringBootTest(properties = "app.story.features.kimssafy-tutorial=false")
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
@org.springframework.context.annotation.Import(FakeIslandPositions.Config.class)
class SubwayPassportTutorialOffPostgresTest {
    @Autowired JdbcTemplate jdbc;
    @Autowired MainStoryService story;
    @Autowired StoryProgressionService progression;

    @Test
    void validTravelKeepsThePassportWhenTheTutorialIsDisabled() {
        UUID account = UUID.randomUUID();
        UUID player = UUID.randomUUID();
        jdbc.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')", account);
        jdbc.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,0)", player, account, "sp" + player.toString().substring(0, 8));
        story.enrollNewAccount(player);
        String before = jdbc.queryForObject("SELECT current_step FROM main_story_progress WHERE player_id=?", String.class, player);
        progression.completedSubwayRide(player, "gangnam", "jamsil");
        progression.completedSubwayRide(player, "gangnam", "jamsil");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM player_passport_entries WHERE player_id=? AND item_code='MOVE_SUBWAY'", Integer.class, player)).isOne();
        assertThat(jdbc.queryForObject("SELECT current_step FROM main_story_progress WHERE player_id=?", String.class, player)).isEqualTo(before);
    }
}
