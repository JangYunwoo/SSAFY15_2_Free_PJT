package com.ssafy.seoulisland.lottery;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.CookieManager;
import java.net.CookiePolicy;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.stream.IntStream;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;

import com.ssafy.seoulisland.mvp.ApiProblem;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 실제 HTTP 쿠키와 PostgreSQL 로 로또 구매·추첨·정산을 확인한다. 회차는 테스트끼리 같이 쓰므로 합계는 DB 에서 다시 계산한다. */
@Tag("postgres")
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles({"test", "local"})
@org.springframework.test.context.ContextConfiguration(initializers = com.ssafy.seoulisland.support.PostgresInitializer.class)
class LotteryPostgresTest {
    @LocalServerPort int port;
    @Autowired JsonMapper json;
    @Autowired JdbcClient db;
    @Autowired LotteryService lottery;
    static final String PASSWORD = "TestPassword123!";

    class Browser {
        final HttpClient http = HttpClient.newBuilder().cookieHandler(new CookieManager(null, CookiePolicy.ACCEPT_ALL)).build();
        String token;
        JsonNode call(String method, String path, String key, Object body, int expected) throws Exception {
            var b = HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1" + path)).timeout(java.time.Duration.ofSeconds(10));
            if (token != null) b.header("X-CSRF-TOKEN", token);
            if (key != null) b.header("Idempotency-Key", key);
            if (body != null) b.header("Content-Type", "application/json");
            var pub = body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body));
            var res = http.send(b.method(method, pub).build(), HttpResponse.BodyHandlers.ofString());
            assertThat(res.statusCode()).as("%s %s: %s", method, path, res.body()).isEqualTo(expected);
            return res.body().isBlank() ? json.createObjectNode() : json.readTree(res.body());
        }
        void csrf() throws Exception { token = call("GET", "/auth/csrf", null, null, 200).path("token").asText(); }
    }

    class User extends Browser {
        final String login = "l" + UUID.randomUUID().toString().replace("-", "").substring(0, 18);
        UUID account, player;
        User() throws Exception {
            csrf();
            call("POST", "/auth/signup", null, Map.of("loginId", login, "password", PASSWORD, "nickname", login.substring(0, 8)), 201);
            csrf();
            var r = call("POST", "/auth/login", null, Map.of("loginId", login, "password", PASSWORD), 200);
            player = UUID.fromString(r.path("player").path("id").asText());
            account = UUID.fromString(call("GET", "/me", null, null, 200).path("account").path("id").asText());
            csrf();
        }
        void give(long coins) { db.sql("UPDATE players SET coin_balance=? WHERE id=?").params(coins, player).update(); }
        long balance() throws Exception { return call("GET", "/me/wallet", null, null, 200).path("coinBalance").asLong(); }
        JsonNode status() throws Exception { return call("GET", "/lottery", null, null, 200); }
        JsonNode buy(int round, List<Integer> numbers, String key, int expected) throws Exception {
            return call("POST", "/lottery/tickets", key, Map.of("roundNo", round, "numbers", numbers), expected);
        }
    }

    @Test void buying_checks_numbers_coins_limit_and_replays() throws Exception {
        User u = new User();
        var st = u.status();
        assertThat(st.path("rules").path("ticketPrice").asLong()).isEqualTo(100);
        int round = st.path("current").path("roundNo").asInt();
        assertThat(round).isPositive();
        assertThat(st.path("current").path("seedHash").asText()).matches("[0-9a-f]{64}");
        assertThat(st.path("current").has("seed")).isFalse(); // 추첨 전에는 seed 를 숨김

        assertThat(u.buy(round, List.of(1, 2, 3, 4), "poor", 422).path("code").asText()).isEqualTo("INSUFFICIENT_COIN");
        u.give(1000);
        var first = u.buy(round, List.of(9, 2, 15, 4), "t1", 201);
        assertThat(first.path("numbers").toString()).isEqualTo("[2,4,9,15]");
        assertThat(first.path("coinBalance").asLong()).isEqualTo(900);
        assertThat(u.buy(round, List.of(9, 2, 15, 4), "t1", 201)).isEqualTo(first); // 같은 키 → 한 번만
        u.buy(round, List.of(1, 2, 3, 5), "t1", 409);                             // 같은 키 다른 요청
        for (var bad : List.of(List.of(1, 1, 2, 3), List.of(1, 2, 3), List.of(1, 2, 3, 21), List.of(0, 1, 2, 3)))
            assertThat(u.buy(round, bad, "bad-" + bad, 400).path("code").asText()).isEqualTo("INVALID_NUMBERS");
        u.call("POST", "/lottery/tickets", "extra", Map.of("roundNo", round, "numbers", List.of(1, 2, 3, 4), "price", 1), 400);
        u.call("POST", "/lottery/tickets", null, Map.of("roundNo", round, "numbers", List.of(1, 2, 3, 4)), 400);
        assertThat(u.buy(999_999, List.of(1, 2, 3, 4), "nowhere", 404).path("code").asText()).isEqualTo("ROUND_NOT_FOUND");

        for (int i = 2; i <= LotteryRules.MAX_TICKETS_PER_ROUND; i++) u.buy(round, List.of(1, 2, 3, 4 + i), "t" + i, 201);
        assertThat(u.buy(round, List.of(1, 2, 3, 4), "t6", 409).path("code").asText()).isEqualTo("TICKET_LIMIT");
        assertThat(u.balance()).isEqualTo(500);
        assertThat(u.status().path("current").path("myTickets").size()).isEqualTo(5);

        var history = u.call("GET", "/me/coin-transactions", null, null, 200).path("items");
        assertThat(history.size()).isEqualTo(5);
        history.forEach(h -> assertThat(h.path("reasonType").asText()).isEqualTo("LOTTERY_TICKET"));
        new Browser().call("GET", "/lottery", null, null, 401);
    }

    @Test void draw_pays_winners_reveals_seed_and_carries_over() throws Exception {
        User a = new User(), b = new User(), c = new User();
        int round = a.status().path("current").path("roundNo").asInt();
        var row = db.sql("SELECT id, seed, carryover FROM lottery_rounds WHERE round_no=?").param(round)
                .query((rs, i) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2), rs.getLong(3)}).single();
        UUID roundId = (UUID) row[0];
        List<Integer> win = LotteryRules.winningNumbers((String) row[1]);
        int miss = IntStream.rangeClosed(1, 20).filter(x -> !win.contains(x)).findFirst().orElseThrow();
        List<Integer> three = List.of(win.get(0), win.get(1), win.get(2), miss);
        for (User u : List.of(a, b, c)) u.give(300);
        a.buy(round, win, "jackpot", 201);
        var bTicket = b.buy(round, three, "second", 201);
        c.buy(round, IntStream.rangeClosed(1, 20).filter(x -> !win.contains(x)).limit(4).boxed().toList(), "nothing", 201);

        db.sql("UPDATE lottery_rounds SET draw_at = now() - interval '1 second' WHERE id=?").param(roundId).update();
        assertThat(b.buy(round, three, "late", 409).path("code").asText()).isEqualTo("ROUND_CLOSED");
        assertThat(b.buy(round, three, "second", 201)).isEqualTo(bTicket); // 마감 뒤에도 같은 키 재전송은 처음 응답

        var drawn = lottery.drawDue();
        assertThat(drawn).extracting(LotteryService.Drawn::roundNo).contains(round);
        assertThat(lottery.drawDue()).extracting(LotteryService.Drawn::roundNo).doesNotContain(round); // 두 번 추첨하지 않음
        // 📱 표를 산 사람마다 메일 한 통 (당첨이면 당첨금, 아니면 낙첨)
        for (User u : List.of(a, b, c)) {
            var mails = db.sql("SELECT title, data->>'prize' FROM player_mail WHERE player_id=? AND kind='LOTTERY_RESULT' AND dedupe_key=?")
                    .params(u.player, "lotto:" + roundId).query((rs, i) -> new String[] {rs.getString(1), rs.getString(2)}).list();
            assertThat(mails).hasSize(1);
            long prize = db.sql("SELECT COALESCE(SUM(prize),0) FROM lottery_tickets WHERE round_id=? AND player_id=?").params(roundId, u.player).query(Long.class).single();
            assertThat(Long.parseLong(mails.get(0)[1])).isEqualTo(prize);
            assertThat(mails.get(0)[0]).contains(prize > 0 ? "당첨!" : "결과");
        }

        var r = db.sql("SELECT sales, carryover, bank_cut, leftover, status FROM lottery_rounds WHERE id=?").param(roundId)
                .query((rs, i) -> new long[] {rs.getLong(1), rs.getLong(2), rs.getLong(3), rs.getLong(4), "DRAWN".equals(rs.getString(5)) ? 1 : 0}).single();
        assertThat(r[4]).isEqualTo(1);
        long paid = db.sql("SELECT COALESCE(SUM(prize),0) FROM lottery_tickets WHERE round_id=?").param(roundId).query(Long.class).single();
        long sold = db.sql("SELECT SUM(price) FROM lottery_tickets WHERE round_id=?").param(roundId).query(Long.class).single();
        assertThat(r[0]).isEqualTo(sold);
        assertThat(r[2] + paid + r[3]).as("판매금+이월 = 은행+지급+다음 이월").isEqualTo(r[0] + r[1]);
        long credited = db.sql("SELECT COALESCE(SUM(amount),0) FROM coin_transactions WHERE reason_type='LOTTERY_PRIZE' AND reason_id=?").param(roundId).query(Long.class).single();
        assertThat(credited).isEqualTo(paid);

        var last = a.status().path("last");
        assertThat(last.path("roundNo").asInt()).isEqualTo(round);
        assertThat(last.path("numbers").toString()).isEqualTo(json.writeValueAsString(win));
        assertThat(LotteryRules.sha256Hex(last.path("seed").asText())).isEqualTo(last.path("seedHash").asText());
        var aTicket = last.path("myTickets").get(0);
        assertThat(aTicket.path("rank").asInt()).isEqualTo(1);
        long first = aTicket.path("prize").asLong();
        assertThat(first).isPositive();
        assertThat(a.balance()).isEqualTo(200 + first);
        var bResult = b.status().path("last").path("myTickets").get(0);
        assertThat(bResult.path("rank").asInt()).isEqualTo(2);
        assertThat(b.balance()).isEqualTo(200 + bResult.path("prize").asLong());
        assertThat(c.status().path("last").path("myTickets").get(0).path("prize").asLong()).isZero();
        assertThat(c.balance()).isEqualTo(200);

        var next = a.status().path("current");
        assertThat(next.path("roundNo").asInt()).isGreaterThan(round);
        assertThat(next.path("carryover").asLong()).isGreaterThanOrEqualTo(r[3]);
    }

    @Test void parallel_purchases_respect_limit_and_balance() throws Exception {
        User u = new User();
        int round = u.status().path("current").path("roundNo").asInt();
        u.give(10_000);
        try (var pool = Executors.newFixedThreadPool(8)) {
            var gate = new CountDownLatch(1);
            var tasks = new ArrayList<Future<Integer>>();
            for (int i = 0; i < 8; i++) {
                final int n = i;
                tasks.add(pool.submit(() -> {
                    gate.await();
                    try { return lottery.buy(u.account, round, List.of(1, 2, 3, 4 + n), "p-" + n).status(); }
                    catch (ApiProblem e) { return e.status(); }
                }));
            }
            gate.countDown();
            var statuses = new ArrayList<Integer>();
            for (var t : tasks) statuses.add(t.get(15, TimeUnit.SECONDS));
            assertThat(statuses.stream().filter(s -> s == 201).count()).isEqualTo(LotteryRules.MAX_TICKETS_PER_ROUND);
            assertThat(statuses).allMatch(s -> s == 201 || s == 409);
        }
        assertThat(u.balance()).isEqualTo(10_000 - 100L * LotteryRules.MAX_TICKETS_PER_ROUND);
    }
}
