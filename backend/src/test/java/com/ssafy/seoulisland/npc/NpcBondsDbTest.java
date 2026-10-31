package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.PostgresInitializer;

/** npc_bonds 를 실제 PostgreSQL 로: 회원 · 주민마다 따로 · 섬 하루 1번 · 하루 상한 · 90일 지나면 단계 하나 내려감 · GET /npcs/bonds */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "app.npc.enabled=true",
        "app.npc.ollama-url=http://127.0.0.1:9",
        "app.npc.timeout=2s"})
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class NpcBondsDbTest {

    @Autowired
    NpcBonds bonds;

    @Autowired
    JdbcClient db;

    @org.springframework.boot.test.web.server.LocalServerPort
    int port;

    record Member(UUID id, String cookie) {
    }

    Member newMember() {
        ApiClient api = new ApiClient(port);
        String cookie = api.newSession();
        return new Member(UUID.fromString((String) api.send("GET", "/api/v1/me", null, cookie).child("player").get("id")), cookie);
    }

    @Test
    @DisplayName("섬 하루 1번 · 실제 하루 +15 까지 · 회원 · 주민마다 따로 · 90일 지나면 단계 하나 내려가고 다음 만남에 반영")
    void rulesInDb() {
        UUID a = newMember().id(), b = newMember().id();
        bonds.record(a, "rangi", List.of("talk"), 7);
        bonds.record(a, "rangi", List.of("talk", "praise"), 7);
        assertThat(bonds.load(a, "rangi").score()).isEqualTo(3);
        assertThat(bonds.load(a, "rangi").metCount()).isEqualTo(1);
        bonds.record(a, "rangi", List.of("companion", "companion", "companion"), 8);
        assertThat(bonds.load(a, "rangi").score()).as("하루 상한 (11단계 +15)").isEqualTo(15);
        assertThat(bonds.load(b, "rangi")).isEqualTo(NpcBondStore.Bond.NONE);
        assertThat(bonds.load(a, "mongsil")).isEqualTo(NpcBondStore.Bond.NONE);
        assertThat(bonds.stages(a)).isEqualTo(Map.of("rangi", "known"));

        db.sql("UPDATE npc_bonds SET score = 55, gain_today = 0, last_met_at = now() - INTERVAL '91 days' WHERE player_id = ?").param(a).update();
        assertThat(bonds.stages(a)).containsEntry("rangi", "known");
        bonds.record(a, "rangi", List.of("talk"), 9);
        assertThat(bonds.load(a, "rangi").score()).isEqualTo(12);

        // 9단계: 같이 하기 횟수 (점수 없이) — 0 이면 첫 같이 하기
        assertThat(bonds.load(a, "rangi").together()).isZero();
        bonds.record(a, "rangi", List.of("together", "promise"), 9);
        assertThat(bonds.load(a, "rangi").together()).isEqualTo(1);
        assertThat(bonds.load(a, "rangi").score()).as("약속 지킴 +2").isEqualTo(14);
    }

    @Test
    @DisplayName("6인방 10단계 (4번 작업 5단계): 하루 +30 · 연속 방문 · 기억 맞추기 칸 저장 · streak_days 음수 금지 · /bonds 는 4단계 이름")
    void tenRuleInDb() {
        UUID a = newMember().id();
        bonds.record(a, "seoa", List.of("talk", "companion", "companion", "companion", "companion", "companion", "companion", "recall"), 1);
        NpcBondStore.Bond b = bonds.load(a, "seoa");
        java.time.LocalDate today = java.time.LocalDate.now(NpcBondStore.SEOUL);
        assertThat(b.score()).as("하루 상한 30").isEqualTo(30);
        assertThat(b.streakDays()).isEqualTo(1);
        assertThat(b.streakDate()).isEqualTo(today);
        assertThat(b.recallDate()).isEqualTo(today);
        assertThat(bonds.stages(a)).containsEntry("seoa", "known"); // Lv3 → known

        // 어제까지 이틀 연속 → 오늘 3일째 +3 (대화 +2 와 함께)
        db.sql("UPDATE npc_bonds SET streak_days = 2, streak_date = ?, gain_today = 0, gain_date = ? WHERE player_id = ? AND npc_code = 'seoa'")
                .params(java.sql.Date.valueOf(today.minusDays(1)), java.sql.Date.valueOf(today.minusDays(1)), a).update();
        bonds.record(a, "seoa", List.of("talk", "recall"), 2);
        b = bonds.load(a, "seoa");
        assertThat(b.streakDays()).isEqualTo(3);
        assertThat(b.score()).as("대화 2 + 연속 3, 기억 맞추기는 오늘 이미 받음").isEqualTo(35);

        db.sql("UPDATE npc_bonds SET score = 200 WHERE player_id = ? AND npc_code = 'seoa'").param(a).update();
        assertThat(bonds.stages(a)).containsEntry("seoa", "close"); // Lv7 → close
        assertThat(bonds.load(newMember().id(), "seoa")).isEqualTo(NpcBondStore.Bond.NONE);
        org.assertj.core.api.Assertions.assertThatThrownBy(() ->
                db.sql("UPDATE npc_bonds SET streak_days = -1 WHERE player_id = ?").param(a).update())
                .as("ck_npc_bonds_streak").isInstanceOf(RuntimeException.class);
    }

    @Test
    @DisplayName("GET /api/v1/npcs/bonds: 손님 401 · 회원은 주민마다 단계 (처음엔 new) · 말을 걸면 대답에도 bond")
    void bondsApi() {
        ApiClient api = new ApiClient(port);
        assertThat(api.send("GET", "/api/v1/npcs/bonds", null, null).code()).isEqualTo("AUTH_REQUIRED");
        Member me = newMember();
        var res = api.send("GET", "/api/v1/npcs/bonds", null, me.cookie());
        assertThat(res.status()).isEqualTo(200);
        Map<String, String> fresh = new java.util.LinkedHashMap<>();
        NpcNotes.NPCS.forEach(code -> fresh.put(code, "new")); // 주민 모두 (people 폴더, 8단계)
        assertThat(res.body()).containsEntry("bonds", fresh);
        bonds.record(me.id(), "mongsil", List.of("companion", "companion"), 1);
        fresh.put("mongsil", "known");
        assertThat(api.send("GET", "/api/v1/npcs/bonds", null, me.cookie()).body()).containsEntry("bonds", fresh);
    }
}
