package com.ssafy.seoulisland.mail;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.support.PostgresInitializer;

@SpringBootTest
@Tag("postgres")
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class MailNotificationPostgresTest {
    @Autowired MailService mail;
    @Autowired JdbcTemplate jdbc;
    private UUID player;

    @BeforeEach
    void player() {
        UUID account = UUID.randomUUID();
        player = UUID.randomUUID();
        jdbc.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')", account);
        jdbc.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,0)", player, account, "mk" + player.toString().substring(0, 6));
    }

    @Test
    void ordinaryNotificationsAllowNullKeysAndKeyedNotificationsStillDeduplicate() {
        assertThat(mail.send(player, MailService.Kind.ADMIN_NOTICE, "notice", "body", null, null)).isTrue();
        assertThat(mail.send(player, MailService.Kind.ADMIN_NOTICE, "notice", "body", Map.of(), null)).isTrue();
        assertThat(mail.send(player, MailService.Kind.ADMIN_NOTICE, "once", "body", Map.of(), "notice:once")).isTrue();
        assertThat(mail.send(player, MailService.Kind.ADMIN_NOTICE, "once", "body", Map.of(), "notice:once")).isFalse();
        assertThat((List<?>) mail.list(player, null).get("items")).hasSize(3);
    }

    @Test
    void nullKeyCoinMailIsClaimableAndStarterFundStillRequiresCityHall() {
        mail.sendCoins(player, MailService.Kind.STORY_REWARD, "coins", "body", Map.of(), null, 20, "MAIN_STORY_REWARD", null);
        Map<?, ?> row = (Map<?, ?>) ((List<?>) mail.list(player, null).get("items")).get(0);
        assertThat(((Map<?, ?>) row.get("attachment")).containsKey("claimAt")).isFalse();
        assertThat(mail.claim(player, ((Number) row.get("id")).longValue()).get("coins")).isEqualTo(20L);
        mail.sendCoins(player, MailService.Kind.STORY_REWARD, "starter", "body", Map.of(), MailService.STARTER_FUND_KEY, 30, "MAIN_STORY_REWARD", null);
        row = (Map<?, ?>) ((List<?>) mail.list(player, null).get("items")).get(0);
        assertThat(((Map<?, ?>) row.get("attachment")).get("claimAt")).isEqualTo("cityhall");
        long id = ((Number) row.get("id")).longValue();
        assertThatThrownBy(() -> mail.claim(player, id)).isInstanceOf(ApiProblem.class).hasMessageContaining("서울시청");
        assertThat(mail.claimAtCityHall(player).get("coins")).isEqualTo(30L);
        assertThat(jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, player)).isEqualTo(50L);
    }
}
