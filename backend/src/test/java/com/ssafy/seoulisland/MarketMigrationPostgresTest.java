package com.ssafy.seoulisland;

import static org.assertj.core.api.Assertions.*;
import java.sql.Connection;
import java.util.*;
import javax.sql.DataSource;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;

@Tag("postgres")
@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles({"test","local"})
@org.springframework.test.context.ContextConfiguration(initializers=com.ssafy.seoulisland.support.PostgresInitializer.class)
class MarketMigrationPostgresTest {
    @Autowired DataSource source;

    @Test void v9_to_v10_upgrade_keeps_existing_accounts_balances_quests_and_ledgers() throws Exception {
        String schema="market_upgrade_"+UUID.randomUUID().toString().replace("-","");
        Flyway.configure().dataSource(source).schemas(schema).defaultSchema(schema).target("9").load().migrate();
        try(Connection c=source.getConnection()) {
            String originalSchema=c.getSchema();
            try {
            c.setSchema(schema);
            try(var s=c.createStatement()) {
                s.execute("INSERT INTO accounts(id) VALUES('40000000-0000-0000-0000-000000000001')");
                s.execute("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES('40000000-0000-0000-0000-000000000002','40000000-0000-0000-0000-000000000001','market-upgrade',100)");
                s.execute("INSERT INTO business_operations(id,actor_player_id,operation_type,idempotency_key,request_hash,status) VALUES('40000000-0000-0000-0000-000000000003','40000000-0000-0000-0000-000000000002','QUEST_CLAIM','claim',repeat('a',64),'COMMITTED')");
                s.execute("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id) VALUES('40000000-0000-0000-0000-000000000004','40000000-0000-0000-0000-000000000002',100,100,'QUEST_REWARD','40000000-0000-0000-0000-000000000005','40000000-0000-0000-0000-000000000003')");
            }
            var tables=List.of("accounts","players","business_operations","coin_transactions","quest_definitions","collectible_spawns");
            Map<String,List<String>> before=new HashMap<>(); for(String t:tables) before.put(t,rows(c,"SELECT to_jsonb(x)::text FROM "+t+" x ORDER BY 1"));
            assertThat(Flyway.configure().dataSource(source).schemas(schema).defaultSchema(schema).target("10").load().migrate().migrationsExecuted).isEqualTo(1);
            for(String t:tables) assertThat(rows(c,"SELECT to_jsonb(x)::text FROM "+t+" x ORDER BY 1")).isEqualTo(before.get(t));
            assertThat(rows(c,"SELECT count(*)::text FROM design_templates")).containsExactly("5");
            assertThat(rows(c,"SELECT count(*)::text FROM design_templates WHERE category NOT IN ('VEHICLE','FURNITURE','ACCESSORY')")).containsExactly("0");
            } finally { c.setSchema(originalSchema); }
        } finally {
            // 이 테스트가 생성한 UUID 스키마만 정리한다.
            try(Connection c=source.getConnection();var s=c.createStatement()) { s.execute("DROP SCHEMA "+schema+" CASCADE"); }
        }
    }
    private List<String> rows(Connection c,String query) throws Exception {
        List<String> rows=new ArrayList<>(); try(var s=c.createStatement();var rs=s.executeQuery(query)) { while(rs.next()) rows.add(rs.getString(1)); } return rows;
    }
}
