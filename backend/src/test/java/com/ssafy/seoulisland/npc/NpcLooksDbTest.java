package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;

/**
 * 내 화면에서만 주민 꾸미기 (설계 14-3)를 실제 PostgreSQL · 서블릿으로: 내 탈것만 · 앞모습 캐릭터만 · 별명 검사 ·
 * 처음 별명 반응 한 번 · 남의 꾸밈은 안 보임 · [원래대로] · 손님 401
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "app.npc.enabled=true",
        "app.npc.ollama-url=http://127.0.0.1:9",
        "app.npc.timeout=2s",
        "app.npc-voice.url=http://127.0.0.1:9",
        "app.npc-voice.timeout=2s"})
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class NpcLooksDbTest {

    static final String CHARACTER = "{\"version\":2,\"kind\":\"inflate\",\"view\":\"front\",\"puff\":\"normal\"}";
    static final String SIDE = "{\"version\":2,\"kind\":\"inflate\",\"view\":\"side\",\"puff\":\"normal\"}";

    @LocalServerPort
    int port;

    @Autowired
    JdbcTemplate jdbc;

    UUID vehicle(UUID owner, String mesh) {
        UUID op = UUID.randomUUID(), id = UUID.randomUUID();
        jdbc.update("INSERT INTO business_operations(id, actor_player_id, operation_type, idempotency_key, request_hash, status) VALUES (?, ?, 'SEED', ?, ?, 'COMMITTED')",
                op, owner, "seed-" + op, "0".repeat(64));
        jdbc.update("INSERT INTO drawn_vehicles(id, owner_player_id, name, generator_version, mesh_json, look_json, model_code, business_operation_id) VALUES (?, ?, '콩콩이', 2, CAST(? AS jsonb), '{\"regions\":{\"0\":\"#ff8800\"}}', 'open-common', ?)",
                id, owner, mesh, op);
        return id;
    }

    static Map<String, Object> look(UUID vehicle, String nickname) {
        Map<String, Object> m = new HashMap<>();
        m.put("vehicleId", vehicle == null ? null : vehicle.toString());
        m.put("nickname", nickname);
        return m;
    }

    @Test
    @DisplayName("끝 기준: 내 캐릭터 탈것 + 별명 저장 · 처음 별명만 반응 · 남의 탈것 404 · 옆모습 400 · 별명 400 · 남에게 안 보임 · 원래대로 · 손님 401")
    @SuppressWarnings("unchecked")
    void myLooksOnly() {
        ApiClient api = new ApiClient(port);
        assertThat(api.send("GET", "/api/v1/npcs/looks", null, null).status()).isEqualTo(401);
        AdminFixtures fx = new AdminFixtures(api, jdbc);
        AdminFixtures.Who me = fx.member(), other = fx.member();
        UUID mine = vehicle(me.playerId(), CHARACTER), side = vehicle(me.playerId(), SIDE), theirs = vehicle(other.playerId(), CHARACTER);
        UUID boat = vehicle(me.playerId(), CHARACTER); // 앞모습으로 그린 보트 — 주민 몸으로는 못 씀
        jdbc.update("UPDATE drawn_vehicles SET vehicle_type = 'BOAT' WHERE id = ?", boat);

        // 고를 수 있는 몸: 내 앞모습 캐릭터만
        Res cands = fx.call(me, "GET", "/api/v1/npcs/looks/vehicles", null);
        assertThat(cands.status()).isEqualTo(200);
        assertThat(cands.list("items")).hasSize(1);
        assertThat(((Map<?, ?>) cands.list("items").get(0)).get("id")).isEqualTo(mine.toString());

        // 남의 탈것 · 옆모습 · 나쁜 별명 · 모르는 주민
        assertThat(fx.call(me, "PUT", "/api/v1/npcs/rangi/look", look(theirs, null)).code()).isEqualTo("DRAWN_VEHICLE_NOT_FOUND");
        assertThat(fx.call(me, "PUT", "/api/v1/npcs/rangi/look", look(boat, null)).code()).as("보트").isEqualTo("DRAWN_VEHICLE_NOT_FOUND");
        assertThat(fx.call(me, "PUT", "/api/v1/npcs/rangi/look", look(side, null)).code()).isEqualTo("NPC_LOOK_NOT_CHARACTER");
        assertThat(fx.call(me, "PUT", "/api/v1/npcs/rangi/look", look(null, "가나다라마바사아자차카타파")).code()).isEqualTo("INVALID_NPC_NICKNAME");
        assertThat(fx.call(me, "PUT", "/api/v1/npcs/nobody/look", look(null, "콩이")).code()).isEqualTo("NPC_NOT_FOUND");

        // 저장 → 처음 별명이라 반응
        Res first = fx.call(me, "PUT", "/api/v1/npcs/rangi/look", look(mine, "  콩이 "));
        assertThat(first.status()).isEqualTo(200);
        assertThat(first.child("look")).containsEntry("nickname", "콩이").containsEntry("vehicleId", mine.toString());
        assertThat(String.valueOf(first.child("reaction").get("speech"))).contains("콩이");
        // 별명을 바꿔도 · 원래대로 뒤 다시 붙여도 반응은 한 번
        assertThat(fx.call(me, "PUT", "/api/v1/npcs/rangi/look", look(mine, "콩콩")).body().get("reaction")).isNull();

        Res list = fx.call(me, "GET", "/api/v1/npcs/looks", null);
        List<Object> looks = list.list("looks");
        assertThat(looks).hasSize(1);
        assertThat((Map<String, Object>) looks.get(0)).containsEntry("code", "rangi").containsEntry("nickname", "콩콩").containsEntry("vehicleId", mine.toString());
        // 다른 회원에게는 안 보임
        assertThat(fx.call(other, "GET", "/api/v1/npcs/looks", null).list("looks")).isEmpty();

        // 탈것을 지우면 몸만 빠짐
        jdbc.update("UPDATE drawn_vehicles SET deleted_at = now() WHERE id = ?", mine);
        Map<?, ?> after = (Map<?, ?>) fx.call(me, "GET", "/api/v1/npcs/looks", null).list("looks").get(0);
        assertThat(after.get("vehicleId")).isNull();
        assertThat(after.get("nickname")).isEqualTo("콩콩");

        assertThat(fx.call(me, "DELETE", "/api/v1/npcs/rangi/look", null).status()).isEqualTo(204);
        assertThat(fx.call(me, "GET", "/api/v1/npcs/looks", null).list("looks")).isEmpty();
        assertThat(fx.call(me, "PUT", "/api/v1/npcs/rangi/look", look(null, "콩이")).body().get("reaction")).isNull();
    }
}
