package com.ssafy.seoulisland;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.support.PostgresInitializer;

@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class F1AccountGrantMigrationTest {

    @Autowired
    private JdbcTemplate jdbc;

    @Test
    @Transactional
    void renamedDemoAccountReceivesARealNonTradableF1Vehicle() throws Exception {
        UUID accountId = UUID.randomUUID();
        UUID playerId = UUID.randomUUID();
        jdbc.update("INSERT INTO accounts(id, role, status) VALUES (?, 'USER', 'ACTIVE')", accountId);
        jdbc.update("INSERT INTO auth_identities(account_id, provider, provider_subject, password_hash) VALUES (?, 'LOCAL', 'tst1234', 'test-only')",
                accountId);
        jdbc.update("INSERT INTO players(id, account_id, nickname) VALUES (?, ?, '오현민')", playerId, accountId);

        String migration;
        try (var input = new ClassPathResource(
                "db/migration/V20261028011953__grant_f1_to_oh_hyunmin_account.sql").getInputStream()) {
            migration = new String(input.readAllBytes(), StandardCharsets.UTF_8);
        }
        jdbc.execute(migration);

        assertThat(jdbc.queryForObject(
                "SELECT count(*) FROM racing_rewards WHERE player_id=? AND code='completion:f1'",
                Integer.class, playerId)).isEqualTo(1);
        assertThat(jdbc.queryForObject("""
                SELECT count(*)
                  FROM racing_reward_vehicles rv
                  JOIN owned_assets oa ON oa.id=rv.owned_asset_id
                  JOIN vehicle_instances vi ON vi.owned_asset_id=oa.id
                 WHERE rv.player_id=? AND rv.reward_code='completion:f1'
                   AND oa.owner_player_id=? AND oa.lifecycle_status='ACTIVE' AND NOT oa.tradable
                   AND vi.model_code='racing-f1'
                """, Integer.class, playerId, playerId)).isEqualTo(1);
    }

    @Test
    @Transactional
    void everyActiveAdminReceivesF1ButRegularUsersDoNot() throws Exception {
        UUID firstAdmin = player("admin-a", "ADMIN", "ACTIVE");
        UUID secondAdmin = player("admin-b", "ADMIN", "ACTIVE");
        UUID regularUser = player("regular-user", "USER", "ACTIVE");
        UUID suspendedAdmin = player("admin-suspended", "ADMIN", "SUSPENDED");

        executeMigration("db/migration/V20261028013936__grant_f1_to_all_admin_accounts.sql");

        assertThat(f1Count(firstAdmin)).isEqualTo(1);
        assertThat(f1Count(secondAdmin)).isEqualTo(1);
        assertThat(f1Count(regularUser)).isZero();
        assertThat(f1Count(suspendedAdmin)).isZero();
    }

    private UUID player(String nickname, String role, String status) {
        UUID accountId = UUID.randomUUID();
        UUID playerId = UUID.randomUUID();
        jdbc.update("INSERT INTO accounts(id, role, status) VALUES (?, ?, ?)", accountId, role, status);
        jdbc.update("INSERT INTO players(id, account_id, nickname) VALUES (?, ?, ?)", playerId, accountId, nickname);
        return playerId;
    }

    private void executeMigration(String path) throws Exception {
        try (var input = new ClassPathResource(path).getInputStream()) {
            jdbc.execute(new String(input.readAllBytes(), StandardCharsets.UTF_8));
        }
    }

    private int f1Count(UUID playerId) {
        return jdbc.queryForObject("""
                SELECT count(*)
                  FROM owned_assets oa
                  JOIN vehicle_instances vi ON vi.owned_asset_id=oa.id
                 WHERE oa.owner_player_id=? AND oa.lifecycle_status='ACTIVE'
                   AND NOT oa.tradable AND vi.model_code='racing-f1'
                """, Integer.class, playerId);
    }
}
