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
    void wear(PlayerPrincipal me, int durability) {
        rods.state(me);
        db.update("UPDATE player_fishing_rods SET durability=? WHERE player_id=?", durability, me.playerId());
    }
    void ready(PlayerPrincipal me) {
        db.update("UPDATE player_fishing_rods SET repair_ready_at=now()-interval '1 millisecond' WHERE player_id=?",me.playerId());
    }
    UUID repairId(PlayerPrincipal me) { return UUID.fromString(rods.state(me).get("repairId").toString()); }
    void code(Runnable action, String code) {
        assertThatThrownBy(action::run).isInstanceOf(ApiProblem.class).extracting(e->((ApiProblem)e).code()).isEqualTo(code);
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

    @Test void rod_is_full_and_independent_for_each_account_and_survives_reloads() {
        var one=player(); var two=player();
        assertThat(rods.state(one)).containsEntry("durability",60).containsEntry("repairCost",0).containsEntry("repairDurationMs",2000);
        wear(one,24);
        assertThat(rods.state(one)).containsEntry("durability",24);
        assertThat(rods.state(two)).containsEntry("durability",60);
        wear(two,100); // 이전 앱이 남긴 복구값도 다음 조회부터 30회로 제한
        assertThat(rods.state(two)).containsEntry("durability",60);
    }

    @Test void thirty_catches_use_the_rod_and_replayed_claims_never_charge_twice() {
        var me=player(); UUID last=null;
        for(int i=0;i<30;i++) {
            last=cast(me);
            var result=fishing.claim(me,last,"rod-claim-"+last);
            assertThat(result.body().path("rod").path("durability").asInt()).isEqualTo(58-i*2);
            assertThat(fishing.claim(me,last,"rod-claim-"+last).status()).isEqualTo(201);
        }
        assertThat(rods.state(me)).containsEntry("durability",0);
        assertThat(fishing.claim(me,last,"rod-claim-"+last).status()).isEqualTo(201);
        code(()->fishing.cast(me,"worn"),"FISH_ROD_WORN");
        UUID extra=cast(me);
        code(()->fishing.claim(me,extra,"worn-claim"),"FISH_ROD_WORN");
        assertThat(db.queryForObject("SELECT status FROM sea_fish_catches WHERE id=?",String.class,extra)).isEqualTo("CASTING");
    }

    @Test void repair_is_free_requires_two_seconds_and_retries_do_not_restart_it() {
        var me=player(); wear(me,0);
        var started=rods.startRepair(me);
        assertThat(started).containsEntry("repairing",true).containsEntry("durability",0);
        assertThat((long)started.get("remainingMs")).isBetween(1L,2000L);
        var id=repairId(me);
        assertThat(rods.startRepair(me).get("repairId")).isEqualTo(id.toString());
        code(()->rods.finishRepair(me,id),"FISH_ROD_REPAIR_WAIT");
        code(()->fishing.cast(me,"during-repair"),"FISH_ROD_REPAIRING");
        ready(me);
        assertThat(rods.finishRepair(me,id)).containsEntry("durability",60).containsEntry("repairing",false);
        assertThat(db.queryForObject("SELECT coin_balance FROM players WHERE id=?",Long.class,me.playerId())).isZero();
        UUID catchId=cast(me); fishing.claim(me,catchId,"after-repair");
        assertThat(rods.finishRepair(me,id)).containsEntry("durability",58);
    }

    @Test void repair_waits_for_cast_cancellation_and_cancellation_costs_nothing() {
        var me=player(); wear(me,42); UUID cast=cast(me);
        code(()->rods.startRepair(me),"FISH_ROD_CAST_ACTIVE");
        assertThat(rods.cancelCast(me,cast)).containsEntry("durability",42);
        assertThat(rods.cancelCast(me,cast)).containsEntry("durability",42);
        code(()->fishing.claim(me,cast,"cancelled"),"FISH_CAST_INVALID");
        assertThat(rods.startRepair(me)).containsEntry("repairing",true);
    }

    @Test void other_accounts_cannot_cancel_or_finish_my_work_and_a_full_rod_does_not_repair() {
        var me=player(); var other=player();
        assertThat(rods.startRepair(me)).containsEntry("repairing",false);
        wear(me,20); UUID cast=cast(me);
        rods.cancelCast(other,cast);
        assertThat(db.queryForObject("SELECT status FROM sea_fish_catches WHERE id=?",String.class,cast)).isEqualTo("CASTING");
        rods.cancelCast(me,cast); rods.startRepair(me);
        code(()->rods.finishRepair(other,repairId(me)),"FISH_ROD_REPAIR_INVALID");
        assertThat(rods.state(other)).containsEntry("durability",60).containsEntry("repairing",false);
    }

    @Test void old_casts_are_voided_by_repair_and_an_old_repair_id_cannot_refill_a_later_repair() {
        var me=player(); wear(me,20); UUID cast=cast(me);
        db.update("UPDATE sea_fish_catches SET cast_at=now()-interval '6 minutes' WHERE id=?",cast);
        rods.startRepair(me); UUID old=repairId(me); ready(me); rods.finishRepair(me,old);
        code(()->fishing.claim(me,cast,"old-cast"),"FISH_CAST_INVALID");
        wear(me,40); rods.startRepair(me);
        code(()->rods.finishRepair(me,old),"FISH_ROD_REPAIR_INVALID");
        assertThat(rods.state(me)).containsEntry("durability",40).containsEntry("repairing",true);
    }

    @Test void simultaneous_claims_cannot_take_more_than_the_remaining_durability() throws Exception {
        var me=player(); wear(me,2); UUID one=cast(me),two=cast(me);
        try(var pool=Executors.newFixedThreadPool(2)) {
            List<Callable<Integer>> tasks=List.of(()->claimStatus(me,one),()->claimStatus(me,two));
            int successes=0; for(var result:pool.invokeAll(tasks)) if(result.get()==201)successes++;
            assertThat(successes).isEqualTo(1);
        }
        assertThat(rods.state(me)).containsEntry("durability",0);
        assertThat(db.queryForObject("SELECT count(*) FROM sea_fish_catches WHERE player_id=? AND status='OWNED'",Integer.class,me.playerId())).isEqualTo(1);
    }
    int claimStatus(PlayerPrincipal me,UUID id) {
        try { return fishing.claim(me,id,"concurrent-"+id).status(); }
        catch(ApiProblem e) { assertThat(e.code()).isEqualTo("FISH_ROD_WORN"); return e.status(); }
    }

    /** AI 에이전트 계정 (agent_cards 의 켜진 카드 · LOCAL 로그인) */
    PlayerPrincipal agentPlayer() {
        var me = player();
        String login = "rodag" + me.playerId().toString().substring(0, 8);
        db.update("INSERT INTO auth_identities(id, account_id, provider, provider_subject, password_hash) VALUES (?, ?, 'LOCAL', ?, 'test')",
                UUID.randomUUID(), me.accountId(), login);
        db.update("INSERT INTO agent_cards(login_id,nickname,card) VALUES (?,?,CAST('{}' AS jsonb))", login, "낚" + me.playerId().toString().substring(0, 6));
        return me;
    }

    @Test void agent_rods_never_wear_and_humans_still_do() {
        var agent = agentPlayer(); var human = player();
        for (int i = 0; i < 35; i++) { // 사람이면 30번째에 다 닳는다
            UUID c = cast(agent);
            assertThat(fishing.claim(agent, c, "agent-rod-" + c).body().path("rod").path("durability").asInt()).isEqualTo(60);
        }
        UUID h = cast(human);
        assertThat(fishing.claim(human, h, "human-rod-" + h).body().path("rod").path("durability").asInt()).isEqualTo(58);
    }

    @Test void a_worn_or_restricted_agent_rod_is_restored_on_next_use() {
        var agent = agentPlayer();
        wear(agent, 0);
        db.update("UPDATE player_fishing_rods SET depleted_attempts=3,restricted_until=now()+interval '30 minutes',restriction_level=2 WHERE player_id=?", agent.playerId());
        assertThat(rods.state(agent)).containsEntry("durability", 60).containsEntry("repairing", false).containsEntry("restrictionRemainingMs", 0L)
                .containsEntry("depletedAttempts", 0);
        wear(agent, 0); // 예전 앱이 남긴 닳은 낚싯대도 던질 때 바로 (경고 · 단속 없이)
        UUID c = cast(agent);
        assertThat(fishing.claim(agent, c, "restored-" + c).status()).isEqualTo(201);
        var human = player(); wear(human, 0);
        assertThat(rods.state(human)).containsEntry("durability", 0); // 사람은 그대로
    }
}
