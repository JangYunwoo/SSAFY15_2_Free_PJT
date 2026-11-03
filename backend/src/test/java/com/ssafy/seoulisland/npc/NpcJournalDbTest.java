package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.PostgresInitializer;

/** S6: npc_journal 을 실제 PostgreSQL 로 — 닉네임은 players 에서 · 나는 빼고 · 주민마다 따로 · 30일 지난 줄은 쓰기 때 지움 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "app.npc.enabled=true",
        "app.npc.ollama-url=http://127.0.0.1:9",
        "app.npc.timeout=2s"})
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class NpcJournalDbTest {

    @Autowired
    NpcJournal journal;
    @Autowired
    JdbcClient db;
    @LocalServerPort
    int port;

    @Test
    @DisplayName("쓰고 읽기: 닉네임은 players 에서 · exclude 는 빠짐 · 다른 주민 일은 안 보임 · 오래된 줄은 지워짐")
    void roundTrip() {
        ApiClient api = new ApiClient(port);
        UUID a = NpcMemoryIsolationDbTest.playerOf(api, api.newSession());
        UUID b = NpcMemoryIsolationDbTest.playerOf(api, api.newSession());
        String nickA = db.sql("SELECT nickname FROM players WHERE id = ?").param(a).query(String.class).single();
        String npc = "j" + UUID.randomUUID().toString().substring(0, 8);

        journal.record(npc, a, NpcJournalStore.GO, "경복궁");
        journal.record(npc, b, NpcJournalStore.PLAY, "카트 레이싱");
        journal.record("x" + npc, a, NpcJournalStore.REQUEST, "다른 주민 부탁");

        var seenByB = journal.recent(npc, b, 10);
        assertThat(seenByB).singleElement().satisfies(e -> {
            assertThat(e.player()).isEqualTo(a);
            assertThat(e.nickname()).isEqualTo(nickA);
            assertThat(e.kind()).isEqualTo(NpcJournalStore.GO);
            assertThat(e.subject()).isEqualTo("경복궁");
        });
        assertThat(journal.mentioned(npc, b, nickA + " 알아?", 3)).hasSize(1);

        // 31일 전 줄은 다음 쓰기 때 지워진다
        db.sql("INSERT INTO npc_journal (npc_code, player_id, kind, subject, created_at) VALUES (?, ?, 'go', '옛날', ?)")
                .params(npc, a, Timestamp.from(Instant.now().minus(NpcJournalStore.KEEP).minusSeconds(86_400))).update();
        journal.record(npc, a, NpcJournalStore.GO, "남산");
        assertThat(db.sql("SELECT count(*) FROM npc_journal WHERE npc_code = ? AND subject = '옛날'").param(npc).query(Long.class).single()).isZero();
    }
}
