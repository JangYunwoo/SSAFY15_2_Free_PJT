package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.*;

import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.json.JsonMapper;

/** 5번 추가할 일 A-5: 강제 종료 기록이 실제 Postgres 에서 보상 0 · 감사 로그 1줄 · 이후 결과 확정 거절 */
@org.junit.jupiter.api.Tag("postgres")
@org.springframework.boot.test.context.SpringBootTest(webEnvironment = org.springframework.boot.test.context.SpringBootTest.WebEnvironment.RANDOM_PORT)
@org.springframework.test.context.ActiveProfiles({"test", "local"})
@org.springframework.test.context.ContextConfiguration(initializers = com.ssafy.seoulisland.support.PostgresInitializer.class)
class BattleAdminPostgresTest {
    @org.springframework.beans.factory.annotation.Autowired BattleStore store;
    @org.springframework.beans.factory.annotation.Autowired JdbcTemplate sql;
    @org.springframework.beans.factory.annotation.Autowired JsonMapper mapper;

    UUID player() {
        UUID account = UUID.randomUUID(), id = UUID.randomUUID();
        sql.update("INSERT INTO accounts(id) VALUES(?)", account);
        sql.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES(?,?,?,0)", id, account, "adm-" + id.toString().substring(0, 8));
        return id;
    }

    BattleMatch match() {
        BattleMatch r = new BattleMatch(0, new Random(1));
        for (int i = 0; i < 4; i++) { UUID id = player(); r.join(id, "p", mapper.readTree("{}"), null, 0); r.attach(id, "s" + i, 0); }
        r.start(0);
        return r;
    }

    @Test
    void 강제_종료_기록은_보상_없이_한_줄이고_이후_결과_확정은_거절() {
        BattleMatch r = match();
        store.startedSnapshot(BattleStore.startOf(r));
        UUID admin = player(), audit = UUID.randomUUID();
        var record = new BattleStore.AdminEndRecord(r.id, admin, "버그로 중단", "10.1.2.3", "req-battle-1",
                Map.of("phaseBefore", "playing", "humans", 4), audit, true);
        store.adminEnded(record);
        store.adminEnded(record); // 큐 재시도 · 중복 실행: 같은 auditId 라 한 줄

        Map<String, Object> row = sql.queryForMap("SELECT status,end_reason,ended_by,finished_at FROM battle_matches WHERE id=?", r.id);
        assertThat(row).containsEntry("status", "aborted").containsEntry("end_reason", "admin").containsEntry("ended_by", admin);
        assertThat(row.get("finished_at")).isNotNull();
        assertThat(sql.queryForObject("SELECT COUNT(*) FROM battle_results WHERE match_id=?", Integer.class, r.id)).isZero();
        assertThat(sql.queryForObject("SELECT COUNT(*) FROM game_xp_grants WHERE source_id=?", Integer.class, r.id.toString())).isZero();
        Map<String, Object> action = sql.queryForMap(
                "SELECT admin_player_id,action,target_type,target_id,reason,request_ip,request_id,payload::text AS payload FROM admin_actions WHERE id=?", audit);
        assertThat(action).containsEntry("admin_player_id", admin).containsEntry("action", "BATTLE_FORCE_END").containsEntry("target_type", "battle_match")
                .containsEntry("target_id", r.id.toString()).containsEntry("reason", "버그로 중단").containsEntry("request_ip", "10.1.2.3")
                .containsEntry("request_id", "req-battle-1");
        assertThat(mapper.readTree((String) action.get("payload")).path("humans").asInt()).isEqualTo(4);
        assertThat(sql.queryForObject("SELECT COUNT(*) FROM admin_actions WHERE target_id=?", Integer.class, r.id.toString())).isEqualTo(1);

        for (var p : r.players.values()) p.placement = 1;
        r.phase = "finished";
        assertThatThrownBy(() -> store.finishedSnapshot(BattleStore.resultOf(r))).isInstanceOf(IllegalArgumentException.class);
        assertThat(sql.queryForObject("SELECT COUNT(*) FROM battle_results WHERE match_id=?", Integer.class, r.id)).isZero();
        assertThat(sql.queryForObject("SELECT status FROM battle_matches WHERE id=?", String.class, r.id)).isEqualTo("aborted");
    }

    @Test
    void 행_없는_대기실은_감사_로그만() {
        UUID admin = player(), audit = UUID.randomUUID(), room = UUID.randomUUID();
        store.adminEnded(new BattleStore.AdminEndRecord(room, admin, "대기실 정리", null, null, Map.of(), audit, true));
        assertThat(sql.queryForObject("SELECT COUNT(*) FROM battle_matches WHERE id=?", Integer.class, room)).isZero();
        assertThat(sql.queryForObject("SELECT COUNT(*) FROM admin_actions WHERE id=?", Integer.class, audit)).isEqualTo(1);
    }

    @Test
    void 이미_자연_종료된_행은_건드리지_않는다() {
        BattleMatch r = match();
        store.startedSnapshot(BattleStore.startOf(r));
        for (var p : r.players.values()) p.placement = 1;
        r.phase = "finished"; r.endReason = "last_standing";
        store.finishedSnapshot(BattleStore.resultOf(r));
        UUID admin = player();
        store.adminEnded(new BattleStore.AdminEndRecord(r.id, admin, "늦게 도착", null, null, Map.of(), UUID.randomUUID(), true));
        assertThat(sql.queryForMap("SELECT status,end_reason,ended_by FROM battle_matches WHERE id=?", r.id))
                .containsEntry("status", "finished").containsEntry("end_reason", "last_standing").containsEntry("ended_by", null);
        assertThat(sql.queryForObject("SELECT COUNT(*) FROM battle_results WHERE match_id=?", Integer.class, r.id)).isEqualTo(4);
    }
}
