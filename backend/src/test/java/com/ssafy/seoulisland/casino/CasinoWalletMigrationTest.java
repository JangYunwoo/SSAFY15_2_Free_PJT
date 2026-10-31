package com.ssafy.seoulisland.casino;

import static org.assertj.core.api.Assertions.*;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.util.UUID;
import javax.sql.DataSource;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.io.ClassPathResource;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import com.ssafy.seoulisland.support.PostgresInitializer;

@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers=PostgresInitializer.class)
class CasinoWalletMigrationTest {
    @Autowired DataSource source;

    private void fixture(Connection c,int reserved) throws Exception {
        var s=c.createStatement();
        String schema="wallet_migration_"+UUID.randomUUID().toString().replace("-", "");
        s.execute("CREATE SCHEMA "+schema);
        s.execute("SET LOCAL search_path TO "+schema);
        s.execute("CREATE TABLE players(id uuid PRIMARY KEY); CREATE TABLE item_definitions(id int PRIMARY KEY,code text); CREATE TABLE inventory_stacks(player_id uuid,item_definition_id int,quantity int,reserved_quantity int); CREATE TABLE casino_lounge_wallets(player_id uuid PRIMARY KEY,balance bigint,last_grant_date date); CREATE TABLE casino_chip_spins(chip_balance_after int)");
        s.execute("INSERT INTO players VALUES('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002'); INSERT INTO item_definitions VALUES(1,'CASINO_CHIP'),(2,'FRUIT'); INSERT INTO inventory_stacks VALUES('00000000-0000-0000-0000-000000000001',1,888,"+reserved+"),('00000000-0000-0000-0000-000000000002',1,20,0),('00000000-0000-0000-0000-000000000001',2,9,0); INSERT INTO casino_lounge_wallets VALUES('00000000-0000-0000-0000-000000000001',9785,CURRENT_DATE)");
    }

    private String migration() throws Exception {
        return new ClassPathResource("db/migration/V20261031124836__unify_casino_chip_wallet.sql").getContentAsString(StandardCharsets.UTF_8);
    }

    @Test void combines_both_balances_and_preserves_other_items_with_audit() throws Exception {
        try(var c=source.getConnection()) {
            c.setAutoCommit(false);
            try {
                fixture(c,0);
                c.createStatement().execute(migration());
                var r=c.createStatement().executeQuery("SELECT sum(balance) FROM casino_lounge_wallets");r.next();assertThat(r.getLong(1)).isEqualTo(10693);
                r=c.createStatement().executeQuery("SELECT sum(quantity) FROM inventory_stacks WHERE item_definition_id=1");r.next();assertThat(r.getLong(1)).isZero();
                r=c.createStatement().executeQuery("SELECT quantity FROM inventory_stacks WHERE item_definition_id=2");r.next();assertThat(r.getInt(1)).isEqualTo(9);
                r=c.createStatement().executeQuery("SELECT sum(inventory_chips+lounge_chips),sum(balance_after) FROM casino_wallet_migrations");r.next();assertThat(r.getLong(1)).isEqualTo(r.getLong(2));
            } finally { c.rollback(); }
        }
    }

    @Test void outstanding_reservation_prevents_any_transfer() throws Exception {
        try(var c=source.getConnection()) {
            c.setAutoCommit(false);
            try {
                fixture(c,1);
                var before=c.setSavepoint();
                assertThatThrownBy(()->c.createStatement().execute(migration())).hasMessageContaining("Resolve reserved CASINO_CHIP");
                c.rollback(before);
                var r=c.createStatement().executeQuery("SELECT balance FROM casino_lounge_wallets");r.next();assertThat(r.getLong(1)).isEqualTo(9785);
                r=c.createStatement().executeQuery("SELECT quantity FROM inventory_stacks WHERE item_definition_id=1 ORDER BY quantity DESC");r.next();assertThat(r.getInt(1)).isEqualTo(888);
            } finally { c.rollback(); }
        }
    }
    @Test void blackjack_migration_preserves_existing_liabilities_but_converts_unfunded_rounds_and_new_inserts_to_chips() throws Exception {
        try (var c=source.getConnection()) {
            c.setAutoCommit(false);
            try {
                var s=c.createStatement();
                String schema="blackjack_currency_"+UUID.randomUUID().toString().replace("-", "");
                s.execute("CREATE SCHEMA "+schema);
                s.execute("SET LOCAL search_path TO "+schema);
                s.execute("CREATE TABLE casino_blackjack_rounds(id int PRIMARY KEY,phase text); CREATE TABLE casino_blackjack_round_players(round_id int,wager bigint)");
                s.execute("INSERT INTO casino_blackjack_rounds VALUES(1,'PLAYING'),(2,'BETTING'),(3,'BETTING'),(4,'COMPLETE'); INSERT INTO casino_blackjack_round_players VALUES(1,100),(2,100),(3,NULL)");
                s.execute(new ClassPathResource("db/migration/V20261031145650__blackjack_round_currency.sql").getContentAsString(StandardCharsets.UTF_8));
                s.execute("INSERT INTO casino_blackjack_rounds(id,phase) VALUES(5,'BETTING')");
                var r=s.executeQuery("SELECT id,currency FROM casino_blackjack_rounds ORDER BY id");
                for (String expected : new String[]{"COIN","COIN","LOUNGE_CHIP","COIN","LOUNGE_CHIP"}) {
                    assertThat(r.next()).isTrue(); assertThat(r.getString("currency")).isEqualTo(expected);
                }
                assertThat(r.next()).isFalse();
            } finally { c.rollback(); }
        }
    }

}
