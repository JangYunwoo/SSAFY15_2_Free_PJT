package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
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

import com.ssafy.seoulisland.farm.FarmInventory;
import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;

/**
 * 11단계 부탁 · 선물 · 신고 · 운영 숫자를 실제 PostgreSQL · 서블릿으로 (설계 14-2 11단계 끝 기준).
 * 냥은 기존 경제 경로(players 잔액 + coin_transactions QUEST_REWARD), 작물은 item_transactions 로 빠진다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "app.npc.enabled=true",
        "app.npc.ollama-url=http://127.0.0.1:9",
        "app.npc.timeout=2s",
        "app.npc-voice.url=http://127.0.0.1:9",
        "app.npc-voice.timeout=2s"})
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class NpcRequestsDbTest {

    @LocalServerPort
    int port;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    NpcRequestRows rows;

    @Autowired
    FarmInventory inventory;

    long coins(UUID player) {
        return jdbc.queryForObject("SELECT coin_balance FROM players WHERE id = ?", Long.class, player);
    }

    void openRequest(UUID player, String npc, String requestId, String kind, String goal) {
        jdbc.update("INSERT INTO npc_requests (player_id, npc_code, island_day, request_id, kind, goal) VALUES (?, ?, ?, ?, ?, ?)",
                player, npc, NpcState.day(Instant.now()), requestId, kind, goal);
    }

    @Test
    @DisplayName("끝 기준: 가져다주기 — 작물이 없으면 기다림 · 있으면 하나 빠지고 냥(QUEST_REWARD 원장 한 줄) + 친밀도 · 다시 눌러도 냥 한 번 · 손님 401")
    void deliverPaysOnce() {
        ApiClient api = new ApiClient(port);
        assertThat(api.send("POST", "/api/v1/npcs/mongsil/request", null, null).code()).isEqualTo("AUTH_REQUIRED");
        AdminFixtures.Who me = new AdminFixtures(api, jdbc).member();
        openRequest(me.playerId(), "mongsil", "mongsil.deliver_lettuce", "deliver", "CROP_LETTUCE");

        Res wait = api.send("POST", "/api/v1/npcs/mongsil/request", null, me.cookie());
        assertThat(wait.status()).isEqualTo(200);
        assertThat(wait.body()).containsEntry("state", "wait").containsEntry("label", "🎁 상추 1개 가져다주기");

        UUID op = UUID.randomUUID();
        jdbc.update("INSERT INTO business_operations(id, actor_player_id, operation_type, idempotency_key, request_hash, status) VALUES (?, ?, 'TEST', ?, ?, 'COMMITTED')",
                op, me.playerId(), "seed:" + op, "0".repeat(64));
        inventory.grant(me.playerId(), "CROP_LETTUCE", 2, "TEST_SEED", op, op);
        long before = coins(me.playerId());
        Res done = api.send("POST", "/api/v1/npcs/mongsil/request", null, me.cookie());
        assertThat(done.body()).containsEntry("state", "done").containsEntry("bells", 100);
        assertThat(((Number) done.body().get("coinBalance")).longValue()).isEqualTo(before + 100);
        assertThat(coins(me.playerId())).isEqualTo(before + 100);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id = ? AND reason_type = 'QUEST_REWARD' AND amount = 100",
                Long.class, me.playerId())).isEqualTo(1L);
        assertThat(inventory.quantities(me.playerId())).containsEntry("CROP_LETTUCE", 1);
        assertThat(jdbc.queryForObject("SELECT score FROM npc_bonds WHERE player_id = ? AND npc_code = 'mongsil'", Integer.class, me.playerId()))
                .as("부탁 +3").isEqualTo(3);

        assertThat(api.send("POST", "/api/v1/npcs/mongsil/request", null, me.cookie()).body()).containsEntry("state", "none");
        assertThat(coins(me.playerId())).as("냥은 한 번").isEqualTo(before + 100);
        assertThat(inventory.quantities(me.playerId())).containsEntry("CROP_LETTUCE", 1);
    }

    @Test
    @DisplayName("찾아가 전하기 SQL: 열린 tell 만 ready (다른 회원 · 다른 대상은 그대로) · 실제 하루 상한 · 단짝 선물은 한 번 (꾸미기 재고 +1)")
    void tellCapAndGift() {
        ApiClient api = new ApiClient(port);
        AdminFixtures fx = new AdminFixtures(api, jdbc);
        AdminFixtures.Who me = fx.member(), other = fx.member();
        openRequest(me.playerId(), "rangi", "rangi.tell_mongsil", "tell", "mongsil");
        openRequest(other.playerId(), "rangi", "rangi.tell_mongsil", "tell", "mongsil");
        Instant since = NpcChatService.since(Instant.now());
        assertThat(rows.progress(me.playerId(), "tell", "guide", null, since)).isEmpty();
        assertThat(rows.progress(me.playerId(), "tell", "mongsil", null, since)).containsExactly("rangi");
        assertThat(rows.progress(me.playerId(), "tell", "mongsil", null, since)).as("한 번만").isEmpty();
        assertThat(jdbc.queryForObject("SELECT state FROM npc_requests WHERE player_id = ?", String.class, other.playerId())).isEqualTo("open");

        NpcRequestStore.Row row = rows.current(me.playerId(), "rangi", NpcState.day(Instant.now()), since);
        assertThat(row.state()).isEqualTo("ready");
        long before = coins(me.playerId());
        assertThat(rows.finish(me.playerId(), row, 120, 100, since, Instant.now())).as("하루 상한 100 → 100 만").isEqualTo(new NpcRequestStore.Paid(100, before + 100));
        assertThat(rows.finish(me.playerId(), row, 120, 100, since, Instant.now())).as("두 번째는 없음").isNull();
        assertThat(coins(me.playerId())).isEqualTo(before + 100);

        jdbc.update("INSERT INTO npc_bonds (player_id, npc_code, score, met_count, last_met_at, talk_day) VALUES (?, 'kart', 100, 5, now(), -1)", me.playerId());
        Res gift = api.send("POST", "/api/v1/npcs/kart/request", null, me.cookie());
        assertThat(gift.body()).containsEntry("state", "gift").containsEntry("gift", "oak_barrel");
        assertThat(jdbc.queryForObject("SELECT quantity FROM customization_stock WHERE player_id = ? AND item_code = 'oak_barrel'", Integer.class,
                me.playerId())).isEqualTo(1);
        assertThat(api.send("POST", "/api/v1/npcs/kart/request", null, me.cookie()).body().get("state")).isNotEqualTo("gift");
        assertThat(rows.gift(me.playerId(), "kart", "oak_barrel")).isFalse();
        assertThat(jdbc.queryForObject("SELECT quantity FROM customization_stock WHERE player_id = ? AND item_code = 'oak_barrel'", Integer.class,
                me.playerId())).as("선물은 한 번").isEqualTo(1);
    }

    @Test
    @DisplayName("끝 기준: 대사 신고가 저장됨 · 관리자 목록 · 관리자 stats 가 숫자를 돌려줌 · 일반 회원 403")
    @SuppressWarnings("unchecked")
    void reportsAndStats() {
        ApiClient api = new ApiClient(port);
        AdminFixtures fx = new AdminFixtures(api, jdbc);
        AdminFixtures.Who me = fx.member(), admin = fx.admin();
        Res bad = api.send("POST", "/api/v1/npcs/rangi/report", Map.of("speech", " ", "mode", "rest"), me.cookie());
        assertThat(bad.code()).isEqualTo("INVALID_REPORT");
        Res ok = api.send("POST", "/api/v1/npcs/rangi/report",
                Map.of("speech", "어흥, 이상한 말", "mode", "rest", "note", "rangi.greet.1.0", "reason", "말이 이상해요"), me.cookie());
        assertThat(ok.status()).isEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM npc_reports WHERE player_id = ? AND note_id = 'rangi.greet.1.0' AND mode = 'rest'",
                Long.class, me.playerId())).isEqualTo(1L);

        api.send("POST", "/api/v1/npcs/rangi/request", null, me.cookie()); // 운영 숫자에 한 줄 (mode=request)
        assertThat(api.send("GET", "/api/v1/admin/npc/reports", null, me.cookie()).status()).isEqualTo(403);
        assertThat(api.send("GET", "/api/v1/admin/npc/stats", null, me.cookie()).status()).isEqualTo(403);

        Res list = api.send("GET", "/api/v1/admin/npc/reports?limit=50", null, admin.cookie());
        assertThat(list.status()).isEqualTo(200);
        assertThat((List<Map<String, Object>>) (Object) list.list("reports")).anySatisfy(r -> {
            assertThat(r).containsEntry("npc", "rangi").containsEntry("name", "김싸피").containsEntry("speech", "어흥, 이상한 말")
                    .containsEntry("noteId", "rangi.greet.1.0").containsEntry("reason", "말이 이상해요");
        });
        Res stats = api.send("GET", "/api/v1/admin/npc/stats", null, admin.cookie());
        assertThat(stats.status()).isEqualTo(200);
        assertThat(stats.body()).containsKeys("turns", "mode", "fallback", "refusals", "conversations", "latency", "npcs");
        assertThat((Map<String, Object>) stats.body().get("latency")).containsKey("request");
    }
    @Test void abandonOnlyOwnOpenRequestAndNeverPaysOrConsumes() {
        ApiClient api=new ApiClient(port); AdminFixtures fixtures=new AdminFixtures(api,jdbc);
        var me=fixtures.member(); var other=fixtures.member();
        openRequest(me.playerId(),"mongsil","mongsil.deliver_lettuce","deliver","CROP_LETTUCE");
        UUID id=jdbc.queryForObject("SELECT id FROM npc_requests WHERE player_id=?",UUID.class,me.playerId());
        long before=coins(me.playerId());
        String path="/api/v1/npcs/requests/"+id;
        assertThat(api.send("DELETE",path,null,null).status()).isEqualTo(401);
        assertThat(api.send("DELETE",path,null,other.cookie()).status()).isEqualTo(204);
        assertThat(rows.openOf(me.playerId(),Instant.now().minusSeconds(60))).hasSize(1);
        assertThat(api.send("DELETE",path,null,me.cookie()).status()).isEqualTo(204);
        assertThat(api.send("DELETE",path,null,me.cookie()).status()).isEqualTo(204);
        assertThat(rows.openOf(me.playerId(),Instant.now().minusSeconds(60))).isEmpty();
        assertThat(coins(me.playerId())).isEqualTo(before);
        assertThat(rows.open(me.playerId(),"mongsil",NpcState.day(Instant.now()),new NpcRequests.Request("test", "deliver", null, "CROP_LETTUCE", null, null, 10, "happy", "ask", "thanks"),Instant.now())).isTrue();
    }

    @Test void abandoningReadyRequestBlocksStaleFinishAndDoneRequestIsPreserved() {
        ApiClient api=new ApiClient(port); var me=new AdminFixtures(api,jdbc).member();
        openRequest(me.playerId(),"rangi","rangi.tell_mongsil","tell","mongsil");
        rows.progress(me.playerId(),"tell","mongsil",null,Instant.EPOCH);
        var stale=rows.openOf(me.playerId(),Instant.EPOCH).getFirst();
        rows.abandon(me.playerId(),stale.id());
        assertThat(rows.finish(me.playerId(),stale,100,500,Instant.EPOCH,Instant.now())).isNull();
        openRequest(me.playerId(),"rangi","rangi.tell_mongsil","tell","mongsil");
        jdbc.update("UPDATE npc_requests SET state='done' WHERE player_id=?",me.playerId());
        UUID done=jdbc.queryForObject("SELECT id FROM npc_requests WHERE player_id=?",UUID.class,me.playerId());
        rows.abandon(me.playerId(),done);
        assertThat(jdbc.queryForObject("SELECT state FROM npc_requests WHERE id=?",String.class,done)).isEqualTo("done");
    }

}
