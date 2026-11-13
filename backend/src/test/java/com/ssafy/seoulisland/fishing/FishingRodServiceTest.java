package com.ssafy.seoulisland.fishing;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.when;

import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.Callable;
import java.util.List;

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

@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class FishingRodServiceTest {
    @Autowired FishingRodService rods;
    @Autowired FishingMarketController controller;
    @Autowired FishingMarketService fishing;
    @Autowired JdbcTemplate db;
    @MockitoBean Island island;

    PlayerPrincipal player() {
        UUID account = UUID.randomUUID(), id = UUID.randomUUID();
        db.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')", account);
        db.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,0)", id, account, "rod"+id.toString().substring(0,8));
        when(island.atFishingWorld(account)).thenReturn(true);
        return new PlayerPrincipal(account,id,"낚시꾼");
    }
    UUID cast(PlayerPrincipal me) {
        UUID id = UUID.randomUUID();
        db.update("INSERT INTO sea_fish_catches(id,player_id,species_code,length_cm) VALUES (?,?,'MINNOW',5)", id, me.playerId());
        return id;
    }
    @Test void migration_preserves_existing_wear_and_initializes_new_rods_for_thirty_catches() {
        db.execute((org.springframework.jdbc.core.ConnectionCallback<Void>) connection -> {
            try (var statement = connection.createStatement()) {
                statement.execute("CREATE TEMP TABLE rod_thirty_preview(id integer, durability integer NOT NULL DEFAULT 100)");
                try {
                    statement.execute("INSERT INTO rod_thirty_preview VALUES (1,100),(2,80),(3,0),(4,2),(5,98)");
                    String sql;
                    try {
                        sql = java.nio.file.Files.readString(java.nio.file.Path.of("src/main/resources/db/migration/V20261110084234__fishing_rod_thirty_catches.sql"));
                    } catch (java.io.IOException e) { throw new java.io.UncheckedIOException(e); }
                    statement.execute(sql.replace("player_fishing_rods", "rod_thirty_preview"));
                    statement.execute("INSERT INTO rod_thirty_preview(id) VALUES (6)");
                    var values = new java.util.ArrayList<Integer>();
                    try (var rows = statement.executeQuery("SELECT durability FROM rod_thirty_preview ORDER BY id")) {
                        while (rows.next()) values.add(rows.getInt(1));
                    }
                    assertThat(values).containsExactly(60,48,0,0,58,60);
                    // 이전 앱이 함께 떠 있는 배포 전환 중에도 기존 수리 쓰기가 실패하지 않는다.
                    statement.execute("INSERT INTO rod_thirty_preview VALUES (7,100)");
                } finally { statement.execute("DROP TABLE rod_thirty_preview"); }
            }
            return null;
        });
    }

    void oldEquipment(PlayerPrincipal me) {
        db.update("""
            INSERT INTO player_fishing_rods(player_id,durability,repair_id,repair_ready_at,depleted_attempts,
                restriction_level,restricted_until)
            VALUES (?,0,?,now()+interval '1 hour',5,3,now()+interval '30 minutes')
            """, me.playerId(), UUID.randomUUID());
    }
    void code(Runnable action, String code) {
        assertThatThrownBy(action::run).isInstanceOf(ApiProblem.class).extracting(e->((ApiProblem)e).code()).isEqualTo(code);
    }

    @Test void exhausted_repairing_and_restricted_equipment_no_longer_blocks_casting() {
        var me=player(); oldEquipment(me);
        assertThat(fishing.cast(me,"no-equipment-gate").status()).isEqualTo(201);
        assertThat(rods.state(me)).containsEntry("enabled",false).containsEntry("durability",60)
                .containsEntry("repairing",false).containsEntry("restrictionRemainingMs",0L);
        assertThat(db.queryForObject("SELECT durability FROM player_fishing_rods WHERE player_id=?",Integer.class,me.playerId())).isZero();
    }

    @Test void more_than_thirty_catches_succeed_without_equipment_mutation_and_replays_do_not_duplicate() {
        var me=player(); oldEquipment(me);
        for(int i=0;i<35;i++) {
            UUID id=cast(me); String key="unlimited-"+id;
            assertThat(fishing.claim(me,id,key).status()).isEqualTo(201);
            assertThat(fishing.claim(me,id,key).status()).isEqualTo(201);
        }
        assertThat(db.queryForObject("SELECT count(*) FROM sea_fish_catches WHERE player_id=? AND status='OWNED'",Integer.class,me.playerId())).isEqualTo(35);
        assertThat(db.queryForObject("SELECT durability FROM player_fishing_rods WHERE player_id=?",Integer.class,me.playerId())).isZero();
    }

    @Test void legacy_equipment_endpoints_are_authenticated_no_ops_with_no_cost_wait_or_attempt_receipts() {
        var me=player(); oldEquipment(me);
        assertThat(rods.startRepair(me)).containsEntry("enabled",false).containsEntry("repairing",false).containsEntry("repairCost",0);
        assertThat(rods.finishRepair(me,UUID.randomUUID())).containsEntry("remainingMs",0L);
        assertThat(controller.rodAttempt(me,"old-client-attempt")).containsEntry("depletedAttempts",0);
        assertThat(db.queryForObject("SELECT coin_balance FROM players WHERE id=?",Long.class,me.playerId())).isZero();
        assertThat(db.queryForObject("SELECT depleted_attempts FROM player_fishing_rods WHERE player_id=?",Integer.class,me.playerId())).isEqualTo(5);
        assertThat(db.queryForObject("SELECT count(*) FROM fishing_rod_attempt_receipts WHERE player_id=?",Integer.class,me.playerId())).isZero();
        var other=player();
        var forged=new PlayerPrincipal(other.accountId(),me.playerId(),"위조");
        code(()->rods.state(forged),"AUTH_REQUIRED");
        code(()->rods.startRepair(forged),"AUTH_REQUIRED");
        code(()->rods.finishRepair(forged,UUID.randomUUID()),"AUTH_REQUIRED");
        assertThat(rods.state(other)).containsEntry("enabled",false);
        assertThat(db.queryForObject("SELECT count(*) FROM player_fishing_rods WHERE player_id=?",Integer.class,other.playerId())).isZero();
    }

    @Test void cancellation_only_voids_own_cast_and_claim_ownership_still_applies() {
        var me=player(); var other=player(); UUID id=cast(me);
        rods.cancelCast(other,id);
        assertThat(db.queryForObject("SELECT status FROM sea_fish_catches WHERE id=?",String.class,id)).isEqualTo("CASTING");
        code(()->fishing.claim(other,id,"foreign-catch"),"FISH_CAST_INVALID");
        rods.cancelCast(me,id); rods.cancelCast(me,id);
        code(()->fishing.claim(me,id,"cancelled-catch"),"FISH_CAST_INVALID");
    }

    @Test void simultaneous_claims_do_not_require_remaining_durability() throws Exception {
        var me=player(); oldEquipment(me); UUID one=cast(me),two=cast(me);
        try(var pool=Executors.newFixedThreadPool(2)) {
            List<Callable<Integer>> tasks=List.of(
                    ()->fishing.claim(me,one,"parallel-"+one).status(),
                    ()->fishing.claim(me,two,"parallel-"+two).status());
            for(var result:pool.invokeAll(tasks)) assertThat(result.get()).isEqualTo(201);
        }
        assertThat(db.queryForObject("SELECT count(*) FROM sea_fish_catches WHERE player_id=? AND status='OWNED'",Integer.class,me.playerId())).isEqualTo(2);
    }
}
