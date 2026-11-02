package com.ssafy.seoulisland.loan;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.CookieManager;
import java.net.CookiePolicy;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.ArrayList;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;

import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.support.LedgerInvariant;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 실제 HTTP 쿠키와 PostgreSQL 로 대출·상환·연체·압류를 확인한다. 필지는 테스트마다 새로 만든다. */
@Tag("postgres")
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles({"test", "local"})
@org.springframework.test.context.ContextConfiguration(initializers = com.ssafy.seoulisland.support.PostgresInitializer.class)
class LoanPostgresTest {
    @LocalServerPort int port;
    @Autowired JsonMapper json;
    @Autowired JdbcClient db;
    @Autowired LoanService loans;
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
        final String login = "n" + UUID.randomUUID().toString().replace("-", "").substring(0, 18);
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
        LedgerInvariant.Mark mark;
        void coins(long c) { db.sql("UPDATE players SET coin_balance=? WHERE id=?").params(c, player).update(); mark = LedgerInvariant.mark(db, player); }
        long balance() throws Exception { return call("GET", "/me/wallet", null, null, 200).path("coinBalance").asLong(); }
        JsonNode status() throws Exception { return call("GET", "/loans", null, null, 200); }
        JsonNode mortgage(UUID parcel, long loan, String key, int expected) throws Exception {
            return call("POST", "/loans/mortgage", key, Map.of("parcelId", parcel, "loanAmount", loan), expected);
        }
        JsonNode cash(UUID house, long amount, String key, int expected) throws Exception {
            return call("POST", "/loans/cash", key, Map.of("propertyId", house, "amount", amount), expected);
        }
        JsonNode repay(String loan, long amount, String key, int expected) throws Exception {
            return call("POST", "/loans/" + loan + "/repayments", key, Map.of("amount", amount), expected);
        }
    }

    UUID parcel(long price) {
        UUID id = UUID.randomUUID();
        db.sql("INSERT INTO property_parcels(id,parcel_code,name,district,property_type,property_class,base_price,furniture_allowance,sort_order) VALUES(?,?,?,?,'STUDIO','SMALL_GARAGE',?,CAST(? AS jsonb),1000)")
                .params(id, "L-" + id.toString().substring(0, 8), "대출 테스트 " + id.toString().substring(0, 4), "종로구", price, "{\"birch_stump_stool\":1}").update();
        return id;
    }

    /** 대출을 days 일 전에 빌린 것처럼 (이자 기준 시각도 같이). 기한·압류 시각은 그대로. */
    void age(String loan, int days) {
        db.sql("UPDATE loans SET created_at=created_at - make_interval(days => ?), accrued_until=accrued_until - make_interval(days => ?) WHERE id=?::uuid")
                .params(days, days, loan).update();
    }

    @Test void mortgage_buys_a_house_with_the_shortfall() throws Exception {
        User u = new User(); u.coins(600);
        UUID parcel = parcel(1500);
        assertThat(u.mortgage(parcel, 1100, "too-much", 422).path("code").asText()).isEqualTo("LOAN_LIMIT"); // 70% = 1050
        assertThat(u.mortgage(parcel, 800, "short", 422).path("code").asText()).isEqualTo("INSUFFICIENT_COIN"); // 600+800 < 1500
        u.call("POST", "/loans/mortgage", "extra", Map.of("parcelId", parcel, "loanAmount", 900, "rate", 0), 400);
        u.call("POST", "/loans/mortgage", null, Map.of("parcelId", parcel, "loanAmount", 900), 400);
        assertThat(u.balance()).isEqualTo(600);

        var bought = u.mortgage(parcel, 900, "buy", 201);
        assertThat(bought.path("coinBalance").asLong()).isZero();
        assertThat(bought.path("loan").path("kind").asText()).isEqualTo("MORTGAGE");
        assertThat(bought.path("loan").path("owed").asLong()).isEqualTo(900);
        assertThat(bought.path("loan").path("status").asText()).isEqualTo("ACTIVE");
        assertThat(u.mortgage(parcel, 900, "buy", 201)).isEqualTo(bought); // 같은 키 재전송은 한 번만
        assertThat(u.balance()).isZero();

        var ledger = u.call("GET", "/me/coin-transactions", null, null, 200).path("items");
        var reasons = new ArrayList<String>();
        ledger.forEach(t -> reasons.add(t.path("reasonType").asText() + ":" + t.path("amount").asLong()));
        assertThat(reasons).containsExactlyInAnyOrder("LOAN_DISBURSE:900", "PROPERTY_BUY:-1500");
        var mine = u.call("GET", "/me/properties", null, null, 200).path("items");
        assertThat(mine.size()).isEqualTo(1);
        var st = u.status();
        assertThat(st.path("collateral").get(0).path("outstanding").asLong()).isEqualTo(900);
        assertThat(st.path("collateral").get(0).path("cashLimit").asLong()).isEqualTo(150); // 1050 - 900
        new Browser().call("GET", "/loans", null, null, 401);
    }

    @Test void cash_loan_interest_and_repayment() throws Exception {
        User u = new User(), nobody = new User(); u.coins(1000); nobody.coins(1000);
        var bought = u.mortgage(parcel(1000), 500, "buy", 201);
        UUID house = UUID.fromString(bought.path("propertyId").asText());
        assertThat(u.cash(house, 300, "big", 422).path("details").path("limit").asLong()).isEqualTo(200); // 700 - 500
        assertThat(u.cash(house, 5, "tiny", 400).path("code").asText()).isEqualTo("INVALID_AMOUNT");
        assertThat(nobody.cash(house, 100, "not-mine", 404).path("code").asText()).isEqualTo("PROPERTY_NOT_FOUND");
        var cash = u.cash(house, 200, "cash", 201);
        String loan = cash.path("loan").path("loanId").asText();
        assertThat(cash.path("coinBalance").asLong()).isEqualTo(700); // 1000 + 500 - 1000 + 200

        age(loan, 3);
        var view = find(u.status(), loan);
        assertThat(view.path("interestLeft").asLong()).isEqualTo(6); // 200 × 1% × 3일
        assertThat(find(u.status(), loan).path("interestLeft").asLong()).isEqualTo(6); // 다시 조회해도 두 번 붙지 않음

        var part = u.repay(loan, 50, "r1", 201);
        assertThat(part.path("interestPaid").asLong()).isEqualTo(6);
        assertThat(part.path("principalPaid").asLong()).isEqualTo(44);
        assertThat(part.path("loan").path("principalLeft").asLong()).isEqualTo(156);
        assertThat(u.repay(loan, 50, "r1", 201)).isEqualTo(part);
        var rest = u.repay(loan, 10_000, "r2", 201); // 갚을 돈보다 많이 보내면 갚을 돈까지만
        assertThat(rest.path("paid").asLong()).isEqualTo(156);
        assertThat(rest.path("loan").path("status").asText()).isEqualTo("PAID");
        assertThat(u.balance()).isEqualTo(700 - 50 - 156);
        assertThat(u.repay(loan, 10, "r3", 409).path("code").asText()).isEqualTo("LOAN_CLOSED");
        assertThat(nobody.repay(loan, 10, "x", 404).path("code").asText()).isEqualTo("LOAN_NOT_FOUND");

        // 동시에 3건까지
        u.coins(0);
        var big = u.mortgage(parcel(8000), 5600, "big", 422); // 냥이 없어 30% 를 못 냄
        assertThat(big.path("code").asText()).isEqualTo("INSUFFICIENT_COIN");
        u.coins(5000);
        UUID mansion = UUID.fromString(u.mortgage(parcel(8000), 3000, "mansion", 201).path("propertyId").asText());
        u.cash(mansion, 10, "c1", 201);
        assertThat(u.cash(mansion, 10, "c2", 409).path("code").asText()).isEqualTo("TOO_MANY_LOANS"); // 집 대출 2 + 현금 1
    }

    @Test void overdue_blocks_borrowing_and_foreclosure_releases_the_house() throws Exception {
        User u = new User(), next = new User(); u.coins(500); next.coins(2000);
        UUID parcel = parcel(1500);
        var bought = u.mortgage(parcel, 1000, "buy", 201);
        String loan = bought.path("loan").path("loanId").asText();
        UUID house = UUID.fromString(bought.path("propertyId").asText());
        UUID space = UUID.fromString(bought.path("spaceId").asText());
        u.call("PUT", "/spaces/" + space + "/placements", "layout", Map.of("layoutVersion", 0, "items",
                java.util.List.of(Map.of("itemId", "birch_stump_stool", "x", 0, "z", 0, "rot", 0))), 200);

        // 기한이 지남 (유예 기간 안)
        db.sql("UPDATE loans SET created_at=now()-interval '15 days', accrued_until=now()-interval '15 days', due_at=now()-interval '1 day', foreclose_at=now()+interval '6 days' WHERE id=?::uuid")
                .param(loan).update();
        var st = u.status();
        assertThat(st.path("overdue").asBoolean()).isTrue();
        assertThat(find(st, loan).path("status").asText()).isEqualTo("OVERDUE");
        assertThat(find(st, loan).path("interestLeft").asLong()).isEqualTo(150); // 1000 × 1% × 15일
        assertThat(u.cash(house, 10, "blocked", 409).path("code").asText()).isEqualTo("LOAN_OVERDUE");
        assertThat(loans.forecloseDue()).noneMatch(f -> f.loans().contains(UUID.fromString(loan))); // 유예 중엔 압류 안 함

        // 유예도 지남 → 압류
        u.coins(0);
        db.sql("UPDATE loans SET foreclose_at=now()-interval '1 second' WHERE id=?::uuid").param(loan).update();
        var done = loans.forecloseDue();
        assertThat(done).anyMatch(f -> f.loans().contains(UUID.fromString(loan)) && f.player().equals(u.player));
        assertThat(loans.forecloseDue()).noneMatch(f -> f.loans().contains(UUID.fromString(loan))); // 두 번 압류하지 않음
        // 📱 압류 메일 한 통
        assertThat(db.sql("SELECT count(*) FROM player_mail WHERE player_id=? AND kind='LOAN_FORECLOSED' AND dedupe_key=?")
                .params(u.player, "foreclose:" + house).query(Long.class).single()).isEqualTo(1);

        assertThat(find(u.status(), loan).path("status").asText()).isEqualTo("FORECLOSED");
        assertThat(u.status().path("overdue").asBoolean()).isFalse();
        assertThat(u.call("GET", "/me/properties", null, null, 200).path("items").size()).isZero();
        u.call("GET", "/spaces/" + space + "/placements", null, null, 404);
        assertThat(db.sql("SELECT count(*) FROM placed_assets WHERE space_id=?").param(space).query(Long.class).single()).isZero();
        assertThat(u.repay(loan, 10, "late", 409).path("code").asText()).isEqualTo("LOAN_CLOSED");
        // 같은 필지를 다른 주민이 다시 산다
        var listed = next.call("GET", "/properties", null, null, 200).path("items");
        listed.forEach(x -> { if (x.path("parcelId").asText().equals(parcel.toString())) assertThat(x.path("status").asText()).isEqualTo("AVAILABLE"); });
        next.call("POST", "/property-parcels/" + parcel + "/purchase", "resale", null, 201);
        assertThat(u.balance()).isZero(); // 압류된다고 갚은 돈·냥이 돌아오지 않음
    }

    /** 빌린 지 created 일 · 기한까지 due 일 · 압류까지 foreclose 일 (음수면 지남) 으로 맞춘다. 이자는 빌린 시각부터 다시 센다. */
    void timeline(String loan, int created, int due, int foreclose) {
        db.sql("""
                UPDATE loans SET created_at=now()-make_interval(days => ?), accrued_until=now()-make_interval(days => ?), interest_left=0,
                       due_at=now()+make_interval(days => ?), foreclose_at=now()+make_interval(days => ?) WHERE id=?::uuid
                """).params(created, created, due, foreclose, loan).update();
    }

    long reminders(UUID player, String loan, String stage) {
        return db.sql("SELECT count(*) FROM player_mail WHERE player_id=? AND kind='LOAN_REMINDER' AND dedupe_key=?")
                .params(player, "loan:" + loan + ":reminder:" + stage).query(Long.class).single();
    }

    java.util.List<String> sentFor(String loan) {
        return loans.remindDue().stream().filter(r -> r.loan().toString().equals(loan)).map(LoanService.Reminder::stage).toList();
    }

    @Test void repayment_reminders_d7_d12_overdue_once_each() throws Exception {
        User u = new User(); u.coins(500);
        String loan = u.mortgage(parcel(1500), 1000, "buy", 201).path("loan").path("loanId").asText();

        assertThat(sentFor(loan)).isEmpty(); // 막 빌림 → 아직 안내 없음
        assertThat(db.sql("SELECT count(*) FROM player_mail WHERE player_id=? AND kind='LOAN_REMINDER'").param(u.player).query(Long.class).single()).isZero();

        // D7: 빌린 지 7일 (기한 7일 남음)
        timeline(loan, 7, 7, 14);
        loans.remindDue();
        assertThat(reminders(u.player, loan, "D7")).isEqualTo(1);
        assertThat(sentFor(loan)).isEmpty(); // 다음 확인 때 다시 안 보냄
        assertThat(reminders(u.player, loan, "D7")).isEqualTo(1);
        var d7 = db.sql("SELECT body, data::text FROM player_mail WHERE player_id=? AND dedupe_key=?")
                .params(u.player, "loan:" + loan + ":reminder:D7").query((rs, i) -> new String[] {rs.getString(1), rs.getString(2)}).single();
        assertThat(d7[0]).contains("1070냥").contains("은행 창구"); // 1000 + 1000 × 1% × 7일
        assertThat(json.readTree(d7[1]).path("owed").asLong()).isEqualTo(1070);

        // D12: 기한 2일 전
        timeline(loan, 12, 2, 9);
        loans.remindDue();
        assertThat(reminders(u.player, loan, "D12")).isEqualTo(1);
        assertThat(sentFor(loan)).isEmpty();
        assertThat(reminders(u.player, loan, "D7")).isEqualTo(1);

        // 연체: 기한이 지났고 압류 전
        timeline(loan, 15, -1, 6);
        loans.remindDue();
        assertThat(reminders(u.player, loan, "OVERDUE")).isEqualTo(1);
        assertThat(sentFor(loan)).isEmpty();
        String overdue = db.sql("SELECT body FROM player_mail WHERE player_id=? AND dedupe_key=?")
                .params(u.player, "loan:" + loan + ":reminder:OVERDUE").query(String.class).single();
        assertThat(overdue).contains("1150냥").contains("압류").contains("은행 창구"); // 1000 + 1000 × 1% × 15일
        assertThat(db.sql("SELECT count(*) FROM player_mail WHERE player_id=? AND kind='LOAN_REMINDER'").param(u.player).query(Long.class).single()).isEqualTo(3);

        // 압류 시각이 지나면 안내 대신 압류 (안내는 더 안 감)
        timeline(loan, 22, -8, -1);
        assertThat(sentFor(loan)).isEmpty();
    }

    @Test void reminders_skip_repaid_loans_and_do_not_backfill_missed_stages() throws Exception {
        User u = new User(); u.coins(2000);
        var bought = u.mortgage(parcel(1000), 300, "buy", 201);
        UUID house = UUID.fromString(bought.path("propertyId").asText());
        String paid = bought.path("loan").path("loanId").asText();
        String late = u.cash(house, 100, "cash", 201).path("loan").path("loanId").asText();

        u.repay(paid, 10_000, "all", 201);
        timeline(paid, 15, -1, 6); // 다 갚은 대출은 기한이 지나 보여도 안내 없음
        timeline(late, 15, -1, 6); // 서버가 꺼져 있다 켜진 듯: 지난 D7 · D12 는 몰아 보내지 않고 연체 안내만
        assertThat(sentFor(paid)).isEmpty();
        loans.remindDue();
        for (String stage : java.util.List.of("D7", "D12", "OVERDUE")) assertThat(reminders(u.player, paid, stage)).isZero();
        assertThat(reminders(u.player, late, "D7")).isZero();
        assertThat(reminders(u.player, late, "D12")).isZero();
        assertThat(reminders(u.player, late, "OVERDUE")).isEqualTo(1);
    }

    // 11번 D5: 압류 시각이 지났어도 스케줄러가 돌기 전이면 상환을 받는다 (유저에게 유리 · 돈 복사 아님). 이자는 압류 시각까지만
    @Test void repay_after_foreclose_time_before_the_sweep_is_accepted_and_stops_foreclosure() throws Exception {
        User u = new User(); u.coins(500);
        var bought = u.mortgage(parcel(1500), 1000, "buy", 201);
        String loan = bought.path("loan").path("loanId").asText();
        UUID house = UUID.fromString(bought.path("propertyId").asText());
        timeline(loan, 22, -8, -1); // 압류 시각이 하루 지남 · 스케줄러는 아직
        u.coins(5000);
        var paid = u.repay(loan, 100_000, "late-but-before-sweep", 201);
        assertThat(paid.path("interestPaid").asLong()).as("이자는 압류 시각까지 21일").isEqualTo(210);
        assertThat(paid.path("paid").asLong()).isEqualTo(1210);
        assertThat(paid.path("loan").path("status").asText()).isEqualTo("PAID");
        assertThat(loans.forecloseDue()).noneMatch(f -> f.loans().contains(UUID.fromString(loan)));
        assertThat(db.sql("SELECT lifecycle_status FROM owned_assets WHERE id=?").param(house).query(String.class).single()).isEqualTo("ACTIVE");
        assertThat(u.call("GET", "/me/properties", null, null, 200).path("items").size()).isEqualTo(1);
        assertThat(u.balance()).isEqualTo(5000 - 1210);
        LedgerInvariant.check(db, u.mark);
    }

    @Test void parallel_repayments_never_overpay() throws Exception {
        User u = new User(); u.coins(1000);
        var bought = u.mortgage(parcel(1000), 100, "buy", 201);
        String loan = bought.path("loan").path("loanId").asText();
        u.coins(1000);
        try (var pool = Executors.newFixedThreadPool(8)) {
            var gate = new CountDownLatch(1);
            var tasks = new ArrayList<Future<Long>>();
            for (int i = 0; i < 8; i++) {
                final int n = i;
                tasks.add(pool.submit(() -> {
                    gate.await();
                    try { return loans.repay(u.account, UUID.fromString(loan), 30, "p-" + n).body().path("paid").asLong(); }
                    catch (ApiProblem e) { return 0L; }
                }));
            }
            gate.countDown();
            long paid = 0;
            for (var t : tasks) paid += t.get(15, TimeUnit.SECONDS);
            assertThat(paid).isEqualTo(100);
        }
        assertThat(find(u.status(), loan).path("status").asText()).isEqualTo("PAID");
        assertThat(u.balance()).isEqualTo(900);
    }

    static JsonNode find(JsonNode status, String loan) {
        for (var l : status.path("loans")) if (l.path("loanId").asText().equals(loan)) return l;
        throw new AssertionError("대출 없음: " + loan);
    }
}
