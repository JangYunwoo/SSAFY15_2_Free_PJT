package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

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
 * 4단계 부탁 · 보상 정합성 (docs/qa/npc-eval): 완료는 서버만 정하고 보상은 정확히 한 번.
 * 연타 · 두 탭 동시 · 재접속 · 응답 유실 뒤 재시도 · LLM 꺼짐 · 다른 플레이어 부탁 · 보상 도중 실패(되돌림) · 서버 재시작(DB 정본).
 * Ollama 는 아무도 듣지 않는 주소 (LLM 이 꺼져도 부탁 · 보상은 그대로여야 한다).
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "app.npc.enabled=true",
        "app.npc.ollama-url=http://127.0.0.1:9",
        "app.npc.timeout=2s",
        "app.npc.chat-limit=1000",
        "app.npc-voice.url=http://127.0.0.1:9",
        "app.npc-voice.timeout=2s"})
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class NpcRequestIntegrityDbTest {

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

    long rewards(UUID player) {
        return jdbc.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id = ? AND reason_type = 'QUEST_REWARD'", Long.class, player);
    }

    void openRequest(UUID player, String npc, String requestId, String kind, String goal, String state) {
        jdbc.update("INSERT INTO npc_requests (player_id, npc_code, island_day, request_id, kind, goal, state) VALUES (?, ?, ?, ?, ?, ?, ?)",
                player, npc, NpcState.day(Instant.now()), requestId, kind, goal, state);
    }

    void grant(UUID player, String item, int n) {
        UUID op = UUID.randomUUID();
        jdbc.update("INSERT INTO business_operations(id, actor_player_id, operation_type, idempotency_key, request_hash, status) VALUES (?, ?, 'TEST', ?, ?, 'COMMITTED')",
                op, player, "seed:" + op, "0".repeat(64));
        inventory.grant(player, item, n, "TEST_SEED", op, op);
    }

    /** 같은 순간에 n 번 누름 (탭 · 창마다 다른 세션 쿠키) */
    List<Res> together(List<String> cookies, String npc) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(cookies.size());
        CountDownLatch go = new CountDownLatch(1);
        List<Future<Res>> out = new ArrayList<>();
        for (String c : cookies) {
            Callable<Res> press = () -> {
                go.await();
                return new ApiClient(port).send("POST", "/api/v1/npcs/" + npc + "/request", null, c);
            };
            out.add(pool.submit(press));
        }
        go.countDown();
        List<Res> res = new ArrayList<>();
        for (Future<Res> f : out) {
            res.add(f.get(30, TimeUnit.SECONDS));
        }
        pool.shutdown();
        return res;
    }

    @Test
    @DisplayName("두 탭 · 여러 창에서 같은 순간 완료 8번: done 은 한 번 · 냥 원장 한 줄 · 잔액 한 번 · 500 없음")
    void 동시_완료() throws Exception {
        ApiClient api = new ApiClient(port);
        AdminFixtures.Who me = new AdminFixtures(api, jdbc).member();
        openRequest(me.playerId(), "rangi", "rangi.tell_mongsil", "tell", "mongsil", "ready");
        // 다른 창(새 로그인)들 + 같은 탭 연타
        List<String> cookies = new ArrayList<>(List.of(me.cookie(), me.cookie(), me.cookie(), me.cookie()));
        for (int i = 0; i < 4; i++) {
            cookies.add(api.send("POST", "/api/v1/auth/login", Map.of("loginId", me.loginId(), "password", "testpassword1"), null).cookie());
        }
        long before = coins(me.playerId());
        List<Res> res = together(cookies, "rangi");

        assertThat(res).allMatch(r -> r.status() == 200);
        assertThat(res).filteredOn(r -> "done".equals(r.body().get("state"))).hasSize(1);
        int bells = ((Number) res.stream().filter(r -> "done".equals(r.body().get("state"))).findFirst().orElseThrow().body().get("bells")).intValue();
        assertThat(bells).isPositive();
        assertThat(rewards(me.playerId())).isEqualTo(1L);
        assertThat(coins(me.playerId())).isEqualTo(before + bells);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM business_operations WHERE actor_player_id = ? AND idempotency_key LIKE 'npc-request:%'",
                Long.class, me.playerId())).isEqualTo(1L);
    }

    @Test
    @DisplayName("응답 유실 뒤 재시도 · 재접속 뒤 다시 완료: 두 번째부터는 none (냥 그대로)")
    void 재시도_재접속() {
        ApiClient api = new ApiClient(port);
        AdminFixtures.Who me = new AdminFixtures(api, jdbc).member();
        openRequest(me.playerId(), "kpop", "kpop.tell_karaoke", "tell", "karaoke", "ready");
        Res first = api.send("POST", "/api/v1/npcs/kpop/request", null, me.cookie());
        assertThat(first.body()).containsEntry("state", "done");
        long after = coins(me.playerId());
        // 화면이 대답을 못 받았다고 치고 같은 쿠키로 다시 · 새로 로그인해서 다시
        assertThat(api.send("POST", "/api/v1/npcs/kpop/request", null, me.cookie()).body().get("state")).isNotEqualTo("done");
        String again = api.send("POST", "/api/v1/auth/login", Map.of("loginId", me.loginId(), "password", "testpassword1"), null).cookie();
        assertThat(api.send("POST", "/api/v1/npcs/kpop/request", null, again).body().get("state")).isNotEqualTo("done");
        assertThat(coins(me.playerId())).isEqualTo(after);
        assertThat(rewards(me.playerId())).isEqualTo(1L);
    }

    @Test
    @DisplayName("다른 플레이어는 내 부탁을 끝내지 못한다 (API · 저장소 둘 다)")
    void 다른_플레이어() {
        ApiClient api = new ApiClient(port);
        AdminFixtures fx = new AdminFixtures(api, jdbc);
        AdminFixtures.Who me = fx.member(), other = fx.member();
        openRequest(me.playerId(), "fish", "fish.tell_karaoke", "tell", "karaoke", "ready");
        long mine = coins(me.playerId()), theirs = coins(other.playerId());
        Res r = api.send("POST", "/api/v1/npcs/fish/request", null, other.cookie());
        assertThat(r.body().get("state")).isNotEqualTo("done");
        Instant since = NpcChatService.since(Instant.now());
        NpcRequestStore.Row row = rows.current(me.playerId(), "fish", NpcState.day(Instant.now()), since);
        assertThat(rows.finish(other.playerId(), row, 100, 800, since, Instant.now())).as("남의 부탁 id 로 끝내기").isNull();
        assertThat(jdbc.queryForObject("SELECT state FROM npc_requests WHERE id = ?", String.class, row.id())).isEqualTo("ready");
        assertThat(coins(me.playerId())).isEqualTo(mine);
        assertThat(coins(other.playerId())).isEqualTo(theirs);
    }

    @Test
    @DisplayName("보상 도중 실패(작물 모자람)면 통째로 되돌아감 · 서버 재시작 뒤에도 DB 상태 그대로 (새 저장소 객체)")
    void 되돌림_재시작() {
        ApiClient api = new ApiClient(port);
        AdminFixtures.Who me = new AdminFixtures(api, jdbc).member();
        openRequest(me.playerId(), "mongsil", "mongsil.deliver_lettuce", "deliver", "CROP_LETTUCE", "open");
        long before = coins(me.playerId());
        assertThat(api.send("POST", "/api/v1/npcs/mongsil/request", null, me.cookie()).body()).containsEntry("state", "wait");
        assertThat(jdbc.queryForObject("SELECT state FROM npc_requests WHERE player_id = ? AND npc_code = 'mongsil'", String.class, me.playerId()))
                .isEqualTo("open");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM business_operations WHERE actor_player_id = ? AND idempotency_key LIKE 'npc-request:%'",
                Long.class, me.playerId())).as("실패한 지급의 작업 줄도 되돌아감").isZero();
        assertThat(coins(me.playerId())).isEqualTo(before);

        grant(me.playerId(), "CROP_LETTUCE", 1);
        assertThat(api.send("POST", "/api/v1/npcs/mongsil/request", null, me.cookie()).body()).containsEntry("state", "done");
        NpcRequestRows restarted = new NpcRequestRows(jdbcClient, inventory, catalog, income, softCap);
        Instant since = NpcChatService.since(Instant.now());
        NpcRequestStore.Row row = restarted.current(me.playerId(), "mongsil", NpcState.day(Instant.now()), since);
        assertThat(row.done()).isTrue();
        assertThat(restarted.finish(me.playerId(), row, 100, 800, since, Instant.now())).isNull();
        assertThat(rewards(me.playerId())).isEqualTo(1L);
        // 13번 9-3: 주민 부탁 수입도 수입 원장(income_events NPC_REQUEST, 반복 감소 없음)에 한 번만
        assertThat(jdbc.queryForObject("SELECT count(*) FROM income_events WHERE player_id = ? AND content_key = 'NPC_REQUEST' AND fatigue_bps = 10000",
                Long.class, me.playerId())).isEqualTo(1L);
    }

    @Autowired
    org.springframework.jdbc.core.simple.JdbcClient jdbcClient;
    @Autowired
    com.ssafy.seoulisland.mvp.CustomizationCatalog catalog;
    @Autowired
    com.ssafy.seoulisland.economy.IncomeFatigue income;
    @Autowired
    com.ssafy.seoulisland.economy.DailyActiveIncomeSoftCap softCap;

    @Test
    @DisplayName("LLM 이 꺼져 있어도 대화(노트) · 부탁 받기 · 상태 확인이 된다")
    void LLM_꺼짐() {
        ApiClient api = new ApiClient(port);
        AdminFixtures.Who me = new AdminFixtures(api, jdbc).member();
        assertThat(api.send("POST", "/api/v1/npcs/claw/chat", Map.of("message", "안녕", "history", List.of()), me.cookie()).body())
                .containsEntry("mode", "rest");
        Res asked = api.send("POST", "/api/v1/npcs/claw/request", null, me.cookie());
        assertThat(asked.status()).isEqualTo(200);
        assertThat(asked.body().get("state")).isIn("asked", "none");
        Res mode = api.send("GET", "/api/v1/npcs/claw/mode", null, me.cookie());
        assertThat(mode.status()).isEqualTo(200);
    }
}
