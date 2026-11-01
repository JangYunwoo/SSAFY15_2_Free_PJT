package com.ssafy.seoulisland.racing.events;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.KartTickets;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 19단계: 일일·주간 대회(타임어택 기록 · 끝난 뒤 보상 한 번) · 시즌(운영자 켜기·끝내기 · 결과 보존 · 배지) (HTTP · PostgreSQL). */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class RaceEventApiTest {
    @LocalServerPort int port;
    @Autowired JdbcClient db;
    @Autowired JsonMapper json;
    @Autowired RaceCupService cups;
    final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();

    record Who(UUID id, UUID account, String cookie, String nickname) {
    }

    record Res(int status, JsonNode body) {
    }

    @AfterEach
    void clock() { cups.clock = Instant::now; }

    Res send(String method, String path, Object body, String cookie, String key) throws Exception {
        return send(method, path, body, cookie, key, null);
    }

    /** 운영자 경로는 CSRF 토큰도 (세션 저장소) */
    Res admin(String method, String path, Object body, Who w) throws Exception {
        String token = send("GET", "/api/v1/auth/csrf", null, w.cookie(), null).body().path("token").asString();
        // 9번 2-c: 관리자 위험 쓰기는 Idempotency-Key 필수 (요청마다 새 키)
        return send(method, path, body, w.cookie(), path.startsWith("/api/v1/admin/") && !"GET".equals(method) ? "t-" + UUID.randomUUID() : null, token);
    }

    Res send(String method, String path, Object body, String cookie, String key, String csrf) throws Exception {
        var b = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path)).timeout(Duration.ofSeconds(30)).header("Content-Type", "application/json")
                .method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body)));
        if (cookie != null) b.header("Cookie", cookie);
        if (key != null) b.header("Idempotency-Key", key);
        if (csrf != null) b.header("X-CSRF-TOKEN", csrf);
        var res = http.send(b.build(), HttpResponse.BodyHandlers.ofString());
        return new Res(res.statusCode(), res.body().isBlank() ? json.createObjectNode() : json.readTree(res.body()));
    }

    Who join() throws Exception {
        String uid = "e" + UUID.randomUUID().toString().replace("-", "").substring(0, 7);
        send("POST", "/api/v1/auth/signup", Map.of("loginId", "r" + uid, "password", "testpassword1", "nickname", uid), null, null);
        var res = http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/auth/login")).header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(Map.of("loginId", "r" + uid, "password", "testpassword1")))).build(), HttpResponse.BodyHandlers.ofString());
        String cookie = res.headers().allValues("Set-Cookie").stream().filter(v -> v.startsWith("SEOULISLAND_SESSION=")).map(v -> v.substring(0, v.indexOf(';'))).findFirst().orElseThrow();
        JsonNode me = json.readTree(res.body());
        UUID id = UUID.fromString(me.path("player").path("id").asString());
        UUID account = db.sql("SELECT account_id FROM players WHERE id=?").param(id).query(UUID.class).single();
        db.sql("UPDATE players SET coin_balance = 100 WHERE id = ?").param(id).update();
        return new Who(id, account, cookie, uid);
    }

    void timeAttack(Who w, String track, String time) throws Exception {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("raceId", UUID.randomUUID().toString()); m.put("vehicleId", null); m.put("trackId", track); m.put("mode", "TIME_ATTACK");
        m.put("difficulty", "NORMAL"); m.put("inputMode", "KEYBOARD"); m.put("finishRank", 1); m.put("finishTime", new BigDecimal(time));
        m.put("bestLapTime", new BigDecimal("20")); m.put("completedLaps", 3); m.put("checkpointCount", 24); m.put("driftCount", 0);
        m.put("boostCount", 0); m.put("offroadTime", 0); m.put("dnf", false);
        KartTickets.issue(db, w.id(), UUID.fromString((String) m.get("raceId")), track, "TIME_ATTACK", time);
        assertThat(send("POST", "/api/v1/kart-races", m, w.cookie(), UUID.randomUUID().toString()).status()).isEqualTo(200);
    }

    long coins(Who w) { return db.sql("SELECT coin_balance FROM players WHERE id=?").param(w.id()).query(Long.class).single(); }

    JsonNode cup(JsonNode list, String kind) {
        for (JsonNode c : list) if (c.path("kind").asString().equals(kind)) return c;
        throw new AssertionError(kind);
    }

    @Test
    void 일일_대회는_그날_타임어택_기록으로_순위_끝나면_보상_한_번() throws Exception {
        Who a = join(), b = join();
        LocalDate today = Instant.now().atZone(RaceCupService.SEOUL).toLocalDate();
        RaceCupService.Cup daily = RaceCupService.daily(today);
        timeAttack(a, daily.trackId(), "60.5");
        timeAttack(b, daily.trackId(), "59.5");
        JsonNode open = cup(send("GET", "/api/v1/race-cups", null, a.cookie(), null).body().path("open"), "DAILY");
        assertThat(open.path("key").asString()).isEqualTo(daily.key());
        assertThat(open.path("ended").asBoolean()).isFalse();
        assertThat(open.path("claimable").asBoolean()).isFalse();
        int rankA = open.path("mine").path("rank").asInt();
        assertThat(rankA).isPositive();
        // 아직 열린 대회는 못 받음
        assertThat(send("POST", "/api/v1/race-cups/" + daily.key() + "/claim", null, a.cookie(), null).status()).isEqualTo(422);
        // 다음 날 = 끝난 대회
        cups.clock = () -> daily.endsAt().plusSeconds(60);
        long before = coins(a);
        Res first = send("POST", "/api/v1/race-cups/" + daily.key() + "/claim", null, a.cookie(), null);
        assertThat(first.status()).as(first.body().toString()).isEqualTo(200);
        long reward = RaceCupService.reward(rankA);
        assertThat(first.body().path("awardedCoins").asLong()).isEqualTo(reward);
        assertThat(coins(a)).isEqualTo(before + reward);
        Res again = send("POST", "/api/v1/race-cups/" + daily.key() + "/claim", null, a.cookie(), null);
        assertThat(again.body().path("replay").asBoolean()).isTrue();
        assertThat(coins(a)).isEqualTo(before + reward);
        // b 가 더 빨라서 a 보다 순위가 높음
        JsonNode prev = cup(send("GET", "/api/v1/race-cups", null, b.cookie(), null).body().path("previous"), "DAILY");
        assertThat(prev.path("key").asString()).isEqualTo(daily.key());
        assertThat(prev.path("mine").path("rank").asInt()).isLessThan(rankA);
        assertThat(prev.path("claimable").asBoolean()).isTrue();
        // 기록 없는 사람 · 이상한 키
        Who c = join();
        assertThat(send("POST", "/api/v1/race-cups/" + daily.key() + "/claim", null, c.cookie(), null).status()).isEqualTo(422);
        assertThat(send("POST", "/api/v1/race-cups/daily-2026/claim", null, a.cookie(), null).status()).isEqualTo(400);
        // 주간 키는 되돌려 읽어도 같음
        RaceCupService.Cup weekly = RaceCupService.weekly(today);
        assertThat(RaceCupService.parse(weekly.key())).isEqualTo(weekly);
        assertThat(RaceCupService.parse(daily.key())).isEqualTo(daily);
    }

    /** 13번 10장 #3: 컵 보상 = SEASON_REWARD (하루 한도 밖 · 안 잡아먹음), 본문의 순위 · 금액은 무시, 동시 요청도 한 번만 */
    @Test
    void 컵_보상은_시즌_보상이라_하루_한도_밖이고_위조_본문과_동시_요청에도_한_번만() throws Exception {
        Who a = join(), b = join();
        LocalDate day = Instant.now().atZone(RaceCupService.SEOUL).toLocalDate().minusDays(3);
        RaceCupService.Cup daily = RaceCupService.daily(day);
        timeAttack(a, daily.trackId(), "61.5");
        timeAttack(b, daily.trackId(), "58.5");
        // 기록을 그 대회 날로 옮김 (3일 전 · 끝난 대회)
        db.sql("UPDATE kart_races SET created_at = ? WHERE player_id IN (?, ?) AND track_id = ? AND mode = 'TIME_ATTACK'")
                .params(daily.startsAt().plusSeconds(3600).atOffset(java.time.ZoneOffset.UTC), a.id(), b.id(), daily.trackId()).update();
        int rankA = cups.standings(daily).stream().filter(s -> s.player().equals(a.id())).findFirst().orElseThrow().rank();
        long expected = RaceCupService.reward(rankA);
        assertThat(expected).as("a 는 b 보다 느려 1위가 아니다").isLessThan(RaceCupService.reward(1));
        // 오늘 게임 보상 한도를 다 쓴 상태
        db.sql("INSERT INTO coin_transactions(player_id, amount, balance_after, reason_type) VALUES (?, 3000, 3100, 'GAME_REWARD')").param(a.id()).update();
        db.sql("UPDATE players SET coin_balance = 3100 WHERE id = ?").param(a.id()).update();
        long before = coins(a);
        Map<String, Object> forged = Map.of("rank", 1, "awardedCoins", 99999, "amount", 99999, "playerId", b.id().toString());
        var pool = java.util.concurrent.Executors.newFixedThreadPool(4);
        try {
            var go = new java.util.concurrent.CountDownLatch(1);
            List<java.util.concurrent.Future<Res>> calls = new java.util.ArrayList<>();
            for (int i = 0; i < 4; i++) calls.add(pool.submit(() -> { go.await(); return send("POST", "/api/v1/race-cups/" + daily.key() + "/claim", forged, a.cookie(), null); }));
            go.countDown();
            int fresh = 0;
            for (var f : calls) {
                Res r = f.get(60, java.util.concurrent.TimeUnit.SECONDS);
                assertThat(r.status()).as(r.body().toString()).isEqualTo(200);
                assertThat(r.body().path("awardedCoins").asLong()).isEqualTo(expected);
                if (!r.body().path("replay").asBoolean()) fresh++;
            }
            assertThat(fresh).isEqualTo(1);
        } finally {
            pool.shutdownNow();
        }
        assertThat(coins(a)).as("하루 한도를 다 써도 컵 보상은 그대로 · 한 번만").isEqualTo(before + expected);
        assertThat(db.sql("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='SEASON_REWARD'").param(a.id()).query(Long.class).single()).isEqualTo(1);
        assertThat(db.sql("SELECT COALESCE(SUM(amount),0) FROM coin_transactions WHERE player_id=? AND reason_type='GAME_REWARD'").param(a.id()).query(Long.class).single())
                .as("GAME_REWARD 합계(하루 한도 계산)는 그대로").isEqualTo(3000);
        assertThat(coins(b)).as("본문에 남의 id 를 넣어도 b 는 받지 않음").isEqualTo(100);
    }

    @Test
    void 시즌은_운영자가_켜고_끝내며_결과와_배지가_남는다() throws Exception {
        Who admin = join(), a = join(), b = join();
        Map<String, Object> body = Map.of("code", "s-" + admin.nickname().substring(1), "name", "가을 시즌", "tracks", List.of("technical"),
                "badgeCode", "autumn-" + admin.nickname().substring(1), "badgeLabel", "가을 레이서", "badgeEmoji", "🍁", "rewardTop", 1, "reason", "가을 시즌 준비");
        // 운영자가 아니면 403
        assertThat(admin("POST", "/api/v1/admin/race-seasons", body, a).status()).isIn(403, 401);
        db.sql("UPDATE accounts SET role='ADMIN' WHERE id=?").param(admin.account()).update();
        // 다른 테스트에서 켜 둔 시즌이 있으면 정리
        db.sql("UPDATE race_seasons SET status='ENDED', ended_at=now() WHERE status='ACTIVE'").update();
        Res created = admin("POST", "/api/v1/admin/race-seasons", body, admin);
        assertThat(created.status()).as(created.body().toString()).isEqualTo(200);
        UUID id = UUID.fromString(created.body().path("id").asString());
        assertThat(created.body().path("status").asString()).isEqualTo("SCHEDULED");
        assertThat(admin("POST", "/api/v1/admin/race-seasons/" + id + "/activate", Map.of("reason", "시즌 시작"), admin).body().path("status").asString()).isEqualTo("ACTIVE");
        // 두 번째 시즌은 켤 수 없음 (하나만)
        Map<String, Object> other = new LinkedHashMap<>(body); other.put("code", "x-" + admin.nickname().substring(1));
        UUID id2 = UUID.fromString(admin("POST", "/api/v1/admin/race-seasons", other, admin).body().path("id").asString());
        assertThat(admin("POST", "/api/v1/admin/race-seasons/" + id2 + "/activate", Map.of("reason", "시즌 시작"), admin).status()).isEqualTo(422);
        timeAttack(a, "technical", "70");
        timeAttack(b, "technical", "65");
        timeAttack(a, "rookie", "20"); // 시즌 트랙이 아님 → 시즌 순위에 안 들어감
        JsonNode current = send("GET", "/api/v1/race-seasons/current", null, a.cookie(), null).body();
        assertThat(current.path("season").path("id").asString()).isEqualTo(id.toString());
        assertThat(current.path("mine").path("time").asDouble()).isEqualTo(70.0);
        long racesBefore = db.sql("SELECT count(*) FROM kart_races").query(Long.class).single();
        JsonNode ended = admin("POST", "/api/v1/admin/race-seasons/" + id + "/end", Map.of("reason", "시즌 마감"), admin).body();
        assertThat(ended.path("status").asString()).isEqualTo("ENDED");
        assertThat(admin("POST", "/api/v1/admin/race-seasons/" + id + "/end", Map.of("reason", "시즌 마감"), admin).status()).isEqualTo(422);
        // 결과 보존 · 기록 그대로 · 1위(b)만 배지
        JsonNode results = send("GET", "/api/v1/race-seasons/" + id + "/results", null, a.cookie(), null).body();
        assertThat(results.path("results").get(0).path("nickname").asString()).isEqualTo(b.nickname());
        assertThat(db.sql("SELECT count(*) FROM kart_races").query(Long.class).single()).isEqualTo(racesBefore);
        assertThat(send("GET", "/api/v1/me/race-badges", null, b.cookie(), null).body().path("badges").get(0).path("emoji").asString()).isEqualTo("🍁");
        assertThat(send("GET", "/api/v1/me/race-badges", null, a.cookie(), null).body().path("badges").size()).isZero();
        // 랭킹 줄에 배지
        JsonNode board = send("GET", "/api/v1/race-boards/kart?track=technical&mode=TIME_ATTACK&scope=me", null, b.cookie(), null).body();
        assertThat(board.path("rows").get(0).path("badge").asString()).isEqualTo("🍁");
        assertThat(send("GET", "/api/v1/race-seasons/current", null, a.cookie(), null).body().path("season").isNull()).isTrue();
    }
}
