package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;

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

/** npc_memories 를 실제 PostgreSQL 로: 회원 · NPC 별로 따로 · 같은 사실 한 번 · 최근 5개 · 30분 안이면 같은 만남 · 90일 지나면 지움 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "app.npc.enabled=true",
        "app.npc.ollama-url=http://127.0.0.1:9",
        "app.npc.timeout=2s"})
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class NpcMemoriesTest {

    @Autowired
    NpcMemories memories;

    @Autowired
    JdbcClient db;

    @org.springframework.boot.test.web.server.LocalServerPort
    int port;

    UUID newPlayer() {
        ApiClient api = new ApiClient(port);
        String cookie = api.newSession();
        return UUID.fromString((String) api.send("GET", "/api/v1/me", null, cookie).child("player").get("id"));
    }

    @Test
    @DisplayName("사실은 최근 5개 · 같은 사실은 한 번 · 회원과 NPC 마다 따로")
    void factsScopedAndCapped() {
        UUID a = newPlayer(), b = newPlayer();
        for (int i = 1; i <= 7; i++) {
            memories.remember(a, "rangi", "사실" + i);
        }
        memories.remember(a, "rangi", "사실7");
        memories.remember(a, "rangi", "");

        NpcMemoryStore.Memory m = memories.load(a, "rangi");
        assertThat(m.facts()).containsExactly("사실3", "사실4", "사실5", "사실6", "사실7");
        assertThat(m.talks()).isEqualTo(1); // 30분 안에 이어 말하면 같은 만남
        assertThat(memories.load(b, "rangi")).isEqualTo(NpcMemoryStore.Memory.NONE);
        assertThat(memories.load(a, "other")).isEqualTo(NpcMemoryStore.Memory.NONE);
    }

    @Test
    @DisplayName("30분 넘게 쉬었다 오면 만남 수 +1, 90일 넘게 말이 없으면 지운다")
    void meetingsAndRetention() {
        UUID a = newPlayer(), b = newPlayer();
        memories.remember(a, "rangi", "고양이를 키운다고 했음");
        db.sql("UPDATE npc_memories SET last_talked_at = now() - INTERVAL '2 hours' WHERE player_id = ?").param(a).update();
        memories.remember(a, "rangi", "");
        assertThat(memories.load(a, "rangi").talks()).isEqualTo(2);
        assertThat(memories.load(a, "rangi").facts()).containsExactly("고양이를 키운다고 했음");

        memories.remember(b, "rangi", "오래된 이야기");
        db.sql("UPDATE npc_memories SET last_talked_at = now() - INTERVAL '91 days' WHERE player_id = ?").param(b).update();
        memories.forgetOld();
        assertThat(memories.load(b, "rangi")).isEqualTo(NpcMemoryStore.Memory.NONE);
        assertThat(memories.load(a, "rangi").talks()).isEqualTo(2);
    }
}
