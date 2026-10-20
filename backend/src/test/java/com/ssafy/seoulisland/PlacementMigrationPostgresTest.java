package com.ssafy.seoulisland;

import static org.assertj.core.api.Assertions.assertThat;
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
class PlacementMigrationPostgresTest {
    @Autowired DataSource source;

    @Test void upgrading_v2_keeps_member_progress_balance_and_ledger() throws Exception {
        // 별도 임시 스키마만 사용한다. 개발 DB/public의 사용자 기록은 건드리지 않는다.
        String schema="placement_test_"+UUID.randomUUID().toString().replace("-", "");
        Flyway.configure().dataSource(source).schemas(schema).defaultSchema(schema).target("4").load().migrate();
        try (Connection c=source.getConnection()) {
            String originalSchema=c.getSchema();
            try {
            c.setSchema(schema);
            try (var sql=c.createStatement()) {
                sql.execute("INSERT INTO accounts(id) VALUES ('20000000-0000-0000-0000-000000000001')");
                sql.execute("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES ('20000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','migration-member',100)");
                sql.execute("INSERT INTO quest_runs(id,player_id,quest_definition_id,attempt_no,status,current_count,target_count,reward_coins_snapshot,content_version_id) VALUES ('20000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000004',1,'CLAIMED',10,10,100,'00000000-0000-0000-0000-000000000001')");
                sql.execute("INSERT INTO inventory_stacks(player_id,item_definition_id,quantity) VALUES ('20000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000002',0)");
                sql.execute("INSERT INTO business_operations(id,actor_player_id,operation_type,idempotency_key,request_hash,status) VALUES ('20000000-0000-0000-0000-000000000004','20000000-0000-0000-0000-000000000002','QUEST_CLAIM','claim',repeat('a',64),'COMMITTED')");
                sql.execute("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id) VALUES ('20000000-0000-0000-0000-000000000005','20000000-0000-0000-0000-000000000002',100,100,'QUEST_REWARD','20000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000004')");
            }
            List<String> tables=List.of("accounts","players","quest_runs","inventory_stacks","business_operations","coin_transactions");
            Map<String,List<String>> before=new HashMap<>();
            for(String table:tables) before.put(table,rows(c,"SELECT to_jsonb(t)::text FROM "+table+" t ORDER BY 1"));
            var migrated=Flyway.configure().dataSource(source).schemas(schema).defaultSchema(schema).target("5").load().migrate();
            assertThat(migrated.migrationsExecuted).isEqualTo(1);
            for(String table:tables) assertThat(rows(c,"SELECT to_jsonb(t)::text FROM "+table+" t ORDER BY 1")).isEqualTo(before.get(table));
            assertThat(rows(c,"SELECT name FROM npc_definitions WHERE code='FRUIT_GUIDE'")).containsExactly("청과상 보리");
            assertThat(rows(c,"SELECT (position->>'x')::numeric::text FROM npc_definitions WHERE code='FRUIT_GUIDE'")).containsExactly("34.9");
            assertThat(rows(c,"SELECT count(*)::text FROM collectible_spawns WHERE respawn_seconds=300 AND (position->>'x')::numeric BETWEEN 30 AND 42")).containsExactly("10");
            assertThat(rows(c,"SELECT reward_coins::text FROM quest_definitions")).containsExactly("100");
            } finally { c.setSchema(originalSchema); }
        } finally {
            // 생성한 고유 이름의 테스트 스키마만 정리한다.
            try(Connection c=source.getConnection();var sql=c.createStatement()) { sql.execute("DROP SCHEMA "+schema+" CASCADE"); }
        }
    }
    private List<String> rows(Connection c,String query) throws Exception {
        List<String> result=new ArrayList<>();
        try(var s=c.createStatement();var rs=s.executeQuery(query)) { while(rs.next()) result.add(rs.getString(1)); }
        return result;
    }
}
