package com.ssafy.seoulisland.story;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.CookieManager;
import java.net.CookiePolicy;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.Map;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.simple.JdbcClient;

import com.ssafy.seoulisland.support.LedgerInvariant;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 11번 4-c (첫 집 · 장기 목표 속도 장치) 테스트 공통: 실제 HTTP 쿠키 로그인 + 실제 대출 · 상환 API + PostgreSQL.
 * 설정 값마다 스프링 컨텍스트가 달라서 테스트 클래스를 나눴다.
 */
abstract class StoryPacingFixture {
    @LocalServerPort int port;
    @Autowired JsonMapper json;
    @Autowired JdbcClient db;
    @Autowired LongGoalService longGoals;
    static final String PASSWORD = "TestPassword123!";

    class User {
        final HttpClient http = HttpClient.newBuilder().cookieHandler(new CookieManager(null, CookiePolicy.ACCEPT_ALL)).build();
        final String login = "p" + UUID.randomUUID().toString().replace("-", "").substring(0, 18);
        String token;
        UUID account, player;
        LedgerInvariant.Mark mark;

        User() throws Exception {
            csrf();
            call("POST", "/auth/signup", null, Map.of("loginId", login, "password", PASSWORD, "nickname", login.substring(0, 8)), 201);
            csrf();
            var r = call("POST", "/auth/login", null, Map.of("loginId", login, "password", PASSWORD), 200);
            player = UUID.fromString(r.path("player").path("id").asText());
            account = UUID.fromString(call("GET", "/me", null, null, 200).path("account").path("id").asText());
            csrf();
        }

        JsonNode call(String method, String path, String key, Object body, int expected) throws Exception {
            var b = HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1" + path)).timeout(java.time.Duration.ofSeconds(20));
            if (token != null) b.header("X-CSRF-TOKEN", token);
            if (key != null) b.header("Idempotency-Key", key);
            if (body != null) b.header("Content-Type", "application/json");
            var pub = body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body));
            var res = http.send(b.method(method, pub).build(), HttpResponse.BodyHandlers.ofString());
            assertThat(res.statusCode()).as("%s %s: %s", method, path, res.body()).isEqualTo(expected);
            return res.body().isBlank() ? json.createObjectNode() : json.readTree(res.body());
        }

        void csrf() throws Exception { token = call("GET", "/auth/csrf", null, null, 200).path("token").asText(); }

        void coins(long c) {
            db.sql("UPDATE players SET coin_balance=? WHERE id=?").params(c, player).update();
            mark = LedgerInvariant.mark(db, player);
        }

        long balance() { return db.sql("SELECT coin_balance FROM players WHERE id=?").param(player).query(Long.class).single(); }

        JsonNode repay(String loan, long amount, String key, int expected) throws Exception {
            return call("POST", "/loans/" + loan + "/repayments", key, Map.of("amount", amount), expected);
        }

        /** 스토리 보상 원장이 작업마다 1건 이하 + 원장 불변식. */
        void noDuplicateRewardsAndLedgerHolds() {
            assertThat(db.sql("""
                    SELECT count(*) FROM (SELECT business_operation_id FROM coin_transactions
                     WHERE player_id=? AND reason_type='MAIN_STORY_REWARD' GROUP BY business_operation_id HAVING count(*)>1) d
                    """).param(player).query(Integer.class).single()).as("스토리 보상 원장 중복 없음").isZero();
            if (mark != null) LedgerInvariant.check(db, mark);
        }
    }

    /** 펜트하우스 한 채를 준다 (DB 직접). 자산 id. */
    UUID ownPenthouse(UUID player) {
        UUID parcel = UUID.randomUUID(), asset = UUID.randomUUID();
        db.sql("""
                INSERT INTO property_parcels(id,parcel_code,name,district,property_type,property_class,base_price,sort_order,building_code,unit_label)
                VALUES (?,?,?,'송파구','PENTHOUSE','APARTMENT',8800,3000,?,'601')
                """).params(parcel, "PH-" + parcel.toString().substring(0, 8), "테스트 펜트하우스 " + parcel.toString().substring(0, 4),
                        "test-ph-" + parcel.toString().substring(0, 8)).update();
        db.sql("INSERT INTO owned_assets(id,asset_type,owner_player_id,lifecycle_status) VALUES (?,'PROPERTY',?,'ACTIVE')").params(asset, player).update();
        db.sql("INSERT INTO property_instances(owned_asset_id,parcel_id,property_type,purchase_price,income_calculated_at) VALUES (?,?,'PENTHOUSE',8800,now())")
                .params(asset, parcel).update();
        return asset;
    }

    /** 그 집 담보 ACTIVE 대출 (기한 안 지남). 대출 id. */
    UUID collateralLoan(UUID player, UUID asset, long principal) {
        UUID op = UUID.randomUUID(), loan = UUID.randomUUID();
        db.sql("INSERT INTO business_operations(id,actor_player_id,operation_type,idempotency_key,request_hash,status) VALUES (?,?,'LOAN_MORTGAGE',?,?,'COMMITTED')")
                .params(op, player, op.toString(), "0".repeat(64)).update();
        db.sql("""
                INSERT INTO loans(id,player_id,kind,collateral_asset_id,principal,principal_left,interest_left,daily_rate_bps,
                                  accrued_until,due_at,foreclose_at,business_operation_id)
                VALUES (?,?,'MORTGAGE',?,?,?,0,100,now(),now()+interval '14 days',now()+interval '21 days',?)
                """).params(loan, player, asset, principal, principal, op).update();
        return loan;
    }

    /** 펜트하우스를 가진 채 유지비 정산 1회 (기록만). */
    void premiumUpkeepSettled(UUID player) {
        UUID op = UUID.randomUUID();
        db.sql("INSERT INTO business_operations(id,actor_player_id,operation_type,idempotency_key,request_hash,status) VALUES (?,?,'UPKEEP_SETTLE',?,?,'COMMITTED')")
                .params(op, player, op.toString(), "0".repeat(64)).update();
        db.sql("""
                INSERT INTO upkeep_settlements(player_id,week_start,home_amount,vehicle_amount,total_amount,homes,vehicles,premium_apartment,balance_after,business_operation_id)
                VALUES (?,current_date,400,0,400,1,0,true,1000,?)
                """).params(player, op).update();
    }
}
