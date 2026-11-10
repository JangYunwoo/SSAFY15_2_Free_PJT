package com.ssafy.seoulisland.story;

import static org.assertj.core.api.Assertions.assertThat;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.economy.LegacyBusinessAssets;

/** Removed business routes cannot charge players or mutate their preserved records. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class BusinessRetirementApiTest {
    @Value("${local.server.port}") int port;
    @Autowired JdbcTemplate jdbc;
    @Autowired LegacyBusinessAssets assets;

    @Test
    void retiredRoutesReturnNotFoundWithoutCharges() {
        assertRetiredRoutes(false);
        assertRetiredRoutes(true);
    }

    private void assertRetiredRoutes(boolean legacy) {
        var fx = new AdminFixtures(new ApiClient(port), jdbc);
        var player = fx.member();
        var id = player.playerId();
        jdbc.update("UPDATE players SET coin_balance=10000 WHERE id=?", id);
        if (legacy) {
            UUID operation = UUID.randomUUID();
            jdbc.update("INSERT INTO business_operations(id,actor_player_id,operation_type,idempotency_key,request_hash,status) VALUES (?,?,'BUSINESS_REGISTER',?,repeat('0',64),'COMMITTED')",
                    operation, id, "legacy-" + id);
            jdbc.update("INSERT INTO business_profiles(player_id,sector,registration_fee,investment_total,business_operation_id) VALUES (?,'FISHERY',3000,4000,?)", id, operation);
        }
        var profiles = jdbc.queryForList("SELECT * FROM business_profiles WHERE player_id=?", id);
        long ledgerCount = jdbc.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id=?", Long.class, id);
        assertThat(fx.call(player, "GET", "/api/v1/me/business", null).status()).isEqualTo(404);
        for (String route : new String[] {"register", "settle", "equipment", "stock", "flyer", "missions/customer"}) {
            var response = fx.call(player, "POST", "/api/v1/me/business/" + route,
                    Map.of("sector", "FISHERY"), "retired-" + route + "-" + id);
            assertThat(response.status()).as(route).isEqualTo(404);
        }
        assertThat(jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, id)).isEqualTo(10_000);
        assertThat(jdbc.queryForList("SELECT * FROM business_profiles WHERE player_id=?", id)).isEqualTo(profiles);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id=?", Long.class, id)).isEqualTo(ledgerCount);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM business_operations WHERE actor_player_id=?", Integer.class, id)).isEqualTo(legacy ? 1 : 0);
        assertThat(assets.value(id)).isEqualTo(legacy ? 7_000 : 0);
        if (legacy) {
            jdbc.update("UPDATE business_profiles SET status='CLOSED',closed_at=now() WHERE player_id=?", id);
            assertThat(assets.value(id)).isZero();
        }
    }
}
