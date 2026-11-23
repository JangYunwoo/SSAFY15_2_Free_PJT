package com.ssafy.seoulisland.racing.league;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.LocalDate;
import java.util.*;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.support.PostgresInitializer;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 레이싱 리그 4a: 출발 티켓 → 결과 검증 · 멱등 저장 · 차고 분배 (실제 HTTP · PostgreSQL). */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class RacingLeagueApiTest {
    @LocalServerPort int port;
    @Autowired JdbcClient db;
    @Autowired JsonMapper json;
    final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();

    record Who(UUID id, String cookie, String csrfHeader, String csrfToken) {}
    record Res(int status, JsonNode body) {}

    static final Map<String, Integer> BALANCED = Map.of("topSpeed", 40, "acceleration", 40, "cornering", 40, "braking", 40, "control", 40);
    /** 골드 남산 소파로 기준 구간 (refs.json) */
    static final double[] NAMSAN = { 8.28, 8.18, 14.42, 11.38, 11.18, 13.53, 12.59, 11.81 };

    Res send(String method, String path, Object body, Who who, String key) throws Exception {
        var b = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path)).timeout(Duration.ofSeconds(30)).header("Content-Type", "application/json")
                .method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body)));
        if (who != null) {
            b.header("Cookie", who.cookie());
            if (who.csrfHeader() != null) b.header(who.csrfHeader(), who.csrfToken());
        }
        if (key != null) b.header("Idempotency-Key", key);
        var res = http.send(b.build(), HttpResponse.BodyHandlers.ofString());
        return new Res(res.statusCode(), res.body().isBlank() ? json.createObjectNode() : json.readTree(res.body()));
    }

    static final int UNLOCKED_XP = 250;

    Who join() throws Exception {
        String uid = "r" + UUID.randomUUID().toString().replace("-", "").substring(0, 7);
        send("POST", "/api/v1/auth/signup", Map.of("loginId", "k" + uid, "password", "testpassword1", "nickname", uid), null, null);
        var res = http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/auth/login")).header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(Map.of("loginId", "k" + uid, "password", "testpassword1")))).build(), HttpResponse.BodyHandlers.ofString());
        String cookie = res.headers().allValues("Set-Cookie").stream().filter(v -> v.startsWith("SEOULISLAND_SESSION=")).map(v -> v.substring(0, v.indexOf(';'))).findFirst().orElseThrow();
        UUID id = UUID.fromString(json.readTree(res.body()).path("player").path("id").asString());
        var csrf = http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/auth/csrf")).header("Cookie", cookie).GET().build(), HttpResponse.BodyHandlers.ofString());
        JsonNode c = json.readTree(csrf.body());
        // 레이싱 레벨 잠금(racing-tiers.json unlockLevel)을 넘게: 레벨 6 = 모든 클래스
        db.sql("INSERT INTO racing_xp(player_id, xp) VALUES (?, ?)").params(id, UNLOCKED_XP).update();
        return new Who(id, cookie, c.path("headerName").asString(), c.path("token").asString());
    }

    Map<String, Object> ticket(UUID raceId, String tier, String mapId, int laps) {
        return Map.of("raceId", raceId, "tier", tier, "carId", CAR.get(tier), "carKey", "default", "stats", BALANCED, "mapId", mapId, "laps", laps, "aiCount", 5);
    }

    /** 클래스마다 그 클래스 차 (성능 모델 = 클래스 표준). */
    static final Map<String, String> CAR = Map.of("silver", "kart-red", "gold", "gt4-strada-red", "platinum", "gt3-corsa-red", "diamond", "f1-ferrari");

    /** 출발 + 티켓 출발 시각을 10분 전으로 (실제로 달린 시간처럼). */
    UUID start(Who w, String tier, String mapId, int laps) throws Exception {
        UUID raceId = UUID.randomUUID();
        Res r = send("POST", "/api/v1/racing/races/start", ticket(raceId, tier, mapId, laps), w, null);
        assertThat(r.status()).as(r.body().toString()).isEqualTo(200);
        db.sql("UPDATE racing_race_tickets SET started_at = started_at - interval '10 minutes' WHERE race_id=?").param(raceId).update();
        return raceId;
    }

    /** 남산 기준 구간 × pace 로 laps 랩 split. */
    static List<Map<String, Object>> splits(int laps, double pace) {
        List<Map<String, Object>> out = new ArrayList<>();
        double t = 0;
        for (int lap = 1; lap <= laps; lap++)
            for (int s = 0; s < 8; s++) {
                t += NAMSAN[s] * pace;
                out.add(Map.of("lap", lap, "sector", s, "t", BigDecimal.valueOf(t).setScale(3, RoundingMode.HALF_UP)));
            }
        return out;
    }

    static Map<String, Object> result(UUID raceId, List<Map<String, Object>> splits, int rank) {
        Object last = splits.get(splits.size() - 1).get("t");
        return Map.of("raceId", raceId, "dnf", false, "finishRank", rank, "finishTime", last, "splits", splits);
    }

    @Test
    void honestRaceIsStoredAndReplayed() throws Exception {
        Who w = join();
        UUID raceId = start(w, "gold", "seoul-namsan", 3);
        var body = result(raceId, splits(3, 1.1), 2);
        Res first = send("POST", "/api/v1/racing/races", body, w, "k-" + raceId);
        assertThat(first.status()).as(first.body().toString()).isEqualTo(200);
        assertThat(first.body().path("replay").asBoolean()).isFalse();
        assertThat(first.body().path("lapTimes").size()).isEqualTo(3);
        assertThat(first.body().path("records").path("newBestLap").asBoolean()).isTrue();
        Res again = send("POST", "/api/v1/racing/races", body, w, "k-" + raceId);
        assertThat(again.status()).isEqualTo(200);
        assertThat(again.body().path("replay").asBoolean()).isTrue();
        assertThat(again.body().path("finishTime").decimalValue()).isEqualByComparingTo(first.body().path("finishTime").decimalValue());
        // 같은 키 다른 본문 → 409
        Res other = send("POST", "/api/v1/racing/races", result(raceId, splits(3, 1.2), 1), w, "k-" + raceId);
        assertThat(other.status()).isEqualTo(409);
        assertThat(other.body().path("code").asString()).isEqualTo("IDEMPOTENCY_CONFLICT");
        assertThat(db.sql("SELECT count(*) FROM racing_results WHERE player_id=?").param(w.id()).query(Long.class).single()).isEqualTo(1);
        // 경험치: 순위는 서버 AI 기록과 내 완주 시간으로 (보낸 2위가 아님), 점수 = 11 - 순위, 재전송은 같은 응답 (두 번 주지 않음)
        int place = first.body().path("finishRank").asInt();
        assertThat(place).isBetween(1, 6);
        int pts = 11 - place;
        assertThat(first.body().path("xp").path("points").asInt()).isEqualTo(pts);
        assertThat(again.body().path("xp").path("points").asInt()).isEqualTo(pts);
        assertThat(db.sql("SELECT xp FROM racing_xp WHERE player_id=?").param(w.id()).query(Integer.class).single()).isEqualTo(UNLOCKED_XP + pts);
        assertThat(send("GET", "/api/v1/racing/profile", null, w, null).body().path("xp").path("xp").asInt()).isEqualTo(UNLOCKED_XP + pts);
        assertThat(first.body().path("xp").path("dailyLeft").asInt()).isEqualTo(RacingXpService.SOLO_DAILY_CAP - pts);
    }

    /** 혼자 하기: AI 없는 기본 레이스 · 아케이드도 서버가 검증한 완주면 경험치 (순위 없음 → 완주 점수 · 하루 상한). */
    @Test
    void soloRaceWithoutAiAndArcadeEarnFinishXp() throws Exception {
        Who w = join();
        // AI 0 기본 레이스
        UUID solo = UUID.randomUUID();
        Map<String, Object> t = new HashMap<>(ticket(solo, "gold", "seoul-namsan", 1));
        t.put("aiCount", 0);
        assertThat(send("POST", "/api/v1/racing/races/start", t, w, null).status()).isEqualTo(200);
        db.sql("UPDATE racing_race_tickets SET started_at = started_at - interval '10 minutes' WHERE race_id=?").param(solo).update();
        Res r = send("POST", "/api/v1/racing/races", result(solo, splits(1, 1.1), 1), w, "k-" + solo);
        assertThat(r.status()).as(r.body().toString()).isEqualTo(200);
        assertThat(r.body().has("finishRank")).isFalse(); // 순위는 서버가 정한 것만 (AI 없음 = 없음)
        assertThat(r.body().path("xp").path("points").asInt()).isEqualTo(RacingXpService.SOLO_FINISH_POINTS);
        assertThat(r.body().path("xp").path("dailyLeft").asInt()).isEqualTo(RacingXpService.SOLO_DAILY_CAP - RacingXpService.SOLO_FINISH_POINTS);
        // 재전송은 저장한 응답 (두 번 안 줌)
        assertThat(send("POST", "/api/v1/racing/races", result(solo, splits(1, 1.1), 1), w, "k-" + solo).body().path("replay").asBoolean()).isTrue();

        // 혼자 아케이드: 서버 AI 기록 없음 · 완주 점수 · 기록 · 맵 랭킹에는 안 들어감
        UUID arcade = UUID.randomUUID();
        Map<String, Object> a = new HashMap<>(ticket(arcade, "gold", "seoul-namsan", 1));
        a.put("mode", "arcade");
        Res started = send("POST", "/api/v1/racing/races/start", a, w, null);
        assertThat(started.status()).as(started.body().toString()).isEqualTo(200);
        assertThat(started.body().path("mode").asString()).isEqualTo("arcade");
        assertThat(started.body().path("ai").isMissingNode() || started.body().path("ai").isNull()).isTrue();
        db.sql("UPDATE racing_race_tickets SET started_at = started_at - interval '10 minutes' WHERE race_id=?").param(arcade).update();
        // 아이템 부스트만큼 느슨하게 (기본 레이스 최소 0.85 배보다 빠른 0.8 배도 받음)
        Res ar = send("POST", "/api/v1/racing/races", result(arcade, splits(1, 0.8), 1), w, "k-" + arcade);
        assertThat(ar.status()).as(ar.body().toString()).isEqualTo(200);
        assertThat(ar.body().path("mode").asString()).isEqualTo("arcade");
        assertThat(ar.body().path("xp").path("points").asInt()).isEqualTo(RacingXpService.SOLO_FINISH_POINTS);
        assertThat(ar.body().path("records").path("newBestLap").asBoolean()).isFalse();
        assertThat(db.sql("SELECT best_lap_time IS NULL FROM racing_results WHERE race_id=?").param(arcade).query(Boolean.class).single()).isTrue();
        assertThat(db.sql("SELECT xp FROM racing_xp WHERE player_id=?").param(w.id()).query(Integer.class).single())
                .isEqualTo(UNLOCKED_XP + 2 * RacingXpService.SOLO_FINISH_POINTS);

        // 하루 상한: 오늘 받은 점수를 상한 근처로 → 남은 만큼만
        db.sql("UPDATE racing_results SET xp_points = 10 WHERE player_id=?").param(w.id()).update();
        for (int i = 0; i < 4; i++) {
            UUID filler = UUID.randomUUID();
            db.sql("""
                    INSERT INTO racing_results(id, player_id, race_id, idempotency_key, request_hash, tier, car_id, car_key, stats, map_id, laps, ai_count,
                      dnf, lap_times, response_json, created_at, mode, xp_points)
                    VALUES (gen_random_uuid(), ?, ?, ?, 'x', 'gold', 'gt4-strada-red', 'default', '{}'::jsonb, 'seoul-namsan', 1, 0, true, '[]'::jsonb, '{}'::jsonb, now(), 'record', 10)
                    """).params(w.id(), filler, "f-" + filler).update();
        }
        // 오늘 10 × 6 = 60 → 상한
        UUID capped = UUID.randomUUID();
        Map<String, Object> c = new HashMap<>(ticket(capped, "gold", "seoul-namsan", 1));
        c.put("aiCount", 0);
        assertThat(send("POST", "/api/v1/racing/races/start", c, w, null).status()).isEqualTo(200);
        db.sql("UPDATE racing_race_tickets SET started_at = started_at - interval '10 minutes' WHERE race_id=?").param(capped).update();
        Res cr = send("POST", "/api/v1/racing/races", result(capped, splits(1, 1.1), 1), w, "k-" + capped);
        assertThat(cr.status()).as(cr.body().toString()).isEqualTo(200);
        assertThat(cr.body().path("xp").path("points").asInt()).isZero();
        assertThat(cr.body().path("xp").path("dailyLeft").asInt()).isZero();
    }

    /** 차 잠금: 레벨 1 은 카트만 → 경험치로 레벨이 오르면 골드 · 랭크로 오른 티어 · F1 성능 모델(운영자 · 보상)은 레벨과 상관없이. */
    @Autowired RacingXpService xpService;

    @Test
    void classesUnlockByRacingLevel() throws Exception {
        Who w = join();
        db.sql("DELETE FROM racing_xp WHERE player_id=?").param(w.id()).update();
        // 시연(app.racing.demo-unlock, 기본 켬)에는 레벨 1 도 모든 클래스(F1 포함)가 열린다
        assertThat(send("GET", "/api/v1/racing/profile", null, w, null).body().path("xp").path("unlocked").size()).isEqualTo(4);
        assertThat(send("POST", "/api/v1/racing/races/start", ticket(UUID.randomUUID(), "diamond", RacingLeagueData.realMapIds("diamond").get(0), 3), w, null).status()).isEqualTo(200);
        xpService.setDemoUnlock(false);
        try {
            levelLocks(w);
        } finally {
            xpService.setDemoUnlock(true);
        }
    }

    private void levelLocks(Who w) throws Exception {
        Res locked = send("POST", "/api/v1/racing/races/start", ticket(UUID.randomUUID(), "gold", "seoul-namsan", 3), w, null);
        assertThat(locked.status()).isEqualTo(403);
        assertThat(locked.body().path("code").asString()).isEqualTo("RACING_VEHICLE_LOCKED");
        assertThat(send("GET", "/api/v1/racing/profile", null, w, null).body().path("xp").path("unlocked").toString()).isEqualTo("[\"silver\"]");

        db.sql("INSERT INTO racing_xp(player_id, xp) VALUES (?, 50)").param(w.id()).update(); // 레벨 2
        assertThat(send("POST", "/api/v1/racing/races/start", ticket(UUID.randomUUID(), "gold", "seoul-namsan", 3), w, null).status()).isEqualTo(200);
        String platMap = RacingLeagueData.realMapIds("platinum").get(0), f1Map = RacingLeagueData.realMapIds("diamond").get(0);
        assertThat(send("POST", "/api/v1/racing/races/start", ticket(UUID.randomUUID(), "platinum", platMap, 3), w, null).status()).isEqualTo(403);

        // 랭크로 플래티넘까지 오른 적 있음 → 플래티넘 열림 (F1 은 아직)
        db.sql("INSERT INTO racing_profiles(player_id, tier, rp, peak_tier, updated_at) VALUES (?, 'platinum', 0, 'platinum', now())").param(w.id()).update();
        assertThat(send("POST", "/api/v1/racing/races/start", ticket(UUID.randomUUID(), "platinum", platMap, 3), w, null).status()).isEqualTo(200);
        assertThat(send("POST", "/api/v1/racing/races/start", ticket(UUID.randomUUID(), "diamond", f1Map, 3), w, null).status()).isEqualTo(403);

        // 운영자 · 보상으로 받은 F1 성능 모델 → 레벨과 상관없이 F1
        UUID op = db.sql("""
                INSERT INTO business_operations(id, actor_player_id, operation_type, idempotency_key, request_hash, status, response_status, response_body_json, completed_at)
                VALUES (gen_random_uuid(), ?, 'OPERATOR_VEHICLE_GRANT', 'operator-vehicle:racing-f1', repeat('0', 64), 'COMMITTED', 200, '{}'::jsonb, now()) RETURNING id
                """).param(w.id()).query(UUID.class).single();
        db.sql("INSERT INTO player_vehicle_models(player_id, model_code, price_paid, business_operation_id) VALUES (?, 'racing-f1', 0, ?)").params(w.id(), op).update();
        assertThat(send("POST", "/api/v1/racing/races/start", ticket(UUID.randomUUID(), "diamond", f1Map, 3), w, null).status()).isEqualTo(200);
        assertThat(send("GET", "/api/v1/racing/profile", null, w, null).body().path("xp").path("unlocked").size()).isEqualTo(4);
    }

    @Test
    void tooFastLapIsRejected() throws Exception {
        Who w = join();
        UUID raceId = start(w, "gold", "seoul-namsan", 3);
        Res r = send("POST", "/api/v1/racing/races", result(raceId, splits(3, 0.6), 1), w, "k-" + raceId);
        assertThat(r.status()).isEqualTo(409);
        assertThat(r.body().path("code").asString()).isEqualTo("RACE_TOO_FAST");
    }

    @Test
    void raceLongerThanServerClockIsRejected() throws Exception {
        Who w = join();
        UUID raceId = UUID.randomUUID();
        assertThat(send("POST", "/api/v1/racing/races/start", ticket(raceId, "gold", "seoul-namsan", 3), w, null).status()).isEqualTo(200);
        Res r = send("POST", "/api/v1/racing/races", result(raceId, splits(3, 1.1), 1), w, "k-" + raceId); // 방금 출발했는데 300초 경기
        assertThat(r.status()).isEqualTo(409);
        assertThat(r.body().path("code").asString()).isEqualTo("RACE_TOO_FAST");
    }

    @Test
    void checkpointOrderViolationIsRejected() throws Exception {
        Who w = join();
        UUID raceId = start(w, "gold", "seoul-namsan", 3);
        var s = new ArrayList<>(splits(3, 1.1));
        s.remove(10); // 2랩 2구간 건너뜀
        s.add(s.get(s.size() - 1));
        Res r = send("POST", "/api/v1/racing/races", result(raceId, s, 1), w, "k-" + raceId);
        assertThat(r.status()).isEqualTo(409);
        assertThat(r.body().path("code").asString()).isEqualTo("RACE_CHECKPOINT_ORDER");
    }

    @Test
    void seedOutsidePoolAndUnknownMapsAreNotRecordable() throws Exception {
        Who w = join();
        for (String map : List.of("random-gold-1", "random-silver-855832", "monza", "daily-gold-2020-01-01")) {
            Res r = send("POST", "/api/v1/racing/races/start", ticket(UUID.randomUUID(), "gold", map, 3), w, null);
            assertThat(r.status()).as(map).isEqualTo(400);
            assertThat(r.body().path("code").asString()).as(map).isEqualTo("RACING_MAP_NOT_RECORDABLE");
        }
        // 풀 안 시드 · 오늘의 서킷은 받는다
        assertThat(send("POST", "/api/v1/racing/races/start", ticket(UUID.randomUUID(), "silver", "random-silver-855832", 3), w, null).status()).isEqualTo(200);
        String today = LocalDate.now(RacingLeagueService.KST).toString();
        assertThat(send("POST", "/api/v1/racing/races/start", ticket(UUID.randomUUID(), "gold", "daily-gold-" + today, 3), w, null).status()).isEqualTo(200);
    }

    @Test
    void someoneElsesTicketIsRejected() throws Exception {
        Who a = join(), b = join();
        UUID raceId = start(a, "gold", "seoul-namsan", 3);
        Res r = send("POST", "/api/v1/racing/races", result(raceId, splits(3, 1.1), 1), b, "k-" + raceId);
        assertThat(r.status()).isEqualTo(409);
        assertThat(r.body().path("code").asString()).isEqualTo("RACE_NOT_STARTED");
    }

    @Test
    void badStatsAreRejected() throws Exception {
        Who w = join();
        var t = new HashMap<>(ticket(UUID.randomUUID(), "gold", "seoul-namsan", 3));
        t.put("stats", Map.of("topSpeed", 60, "acceleration", 60, "cornering", 40, "braking", 40, "control", 40)); // 합계 240
        Res r = send("POST", "/api/v1/racing/races/start", t, w, null);
        assertThat(r.status()).isEqualTo(400);
        assertThat(r.body().path("code").asString()).isEqualTo("INVALID_RACING_REQUEST");
    }

    @Test
    void classPerformanceAndAssistMustMatch() throws Exception {
        Who w = join();
        // 다른 클래스 차(GT3 차로 골드 기록) → 400
        var wrongCar = new HashMap<>(ticket(UUID.randomUUID(), "gold", "seoul-namsan", 3));
        wrongCar.put("carId", "gt3-corsa-red");
        Res r = send("POST", "/api/v1/racing/races/start", wrongCar, w, null);
        assertThat(r.status()).isEqualTo(400);
        assertThat(r.body().toString()).contains("carId");
        // 다른 클래스 보조(F1 골드에 카트 보조) → 400
        var wrongAssist = new HashMap<>(ticket(UUID.randomUUID(), "gold", "seoul-namsan", 3));
        wrongAssist.put("assistProfile", "KART_ASSISTED");
        r = send("POST", "/api/v1/racing/races/start", wrongAssist, w, null);
        assertThat(r.status()).isEqualTo(400);
        assertThat(r.body().toString()).contains("assistProfile");
        // 없는 보조 → 400
        wrongAssist.put("assistProfile", "TURBO");
        assertThat(send("POST", "/api/v1/racing/races/start", wrongAssist, w, null).status()).isEqualTo(400);
        // 그 클래스 보조 · 보조 생략(예전 클라이언트) · 내 그린 차 외형은 받는다
        var ok = new HashMap<>(ticket(UUID.randomUUID(), "gold", "seoul-namsan", 3));
        ok.put("assistProfile", "GT4_BALANCED");
        ok.put("carKey", "drawn:" + drawnVehicle(w));
        Res mine = send("POST", "/api/v1/racing/races/start", ok, w, null);
        assertThat(mine.status()).as(mine.body().toString()).isEqualTo(200);
        assertThat(send("POST", "/api/v1/racing/races/start", ticket(UUID.randomUUID(), "gold", "seoul-namsan", 3), w, null).status()).isEqualTo(200);
    }

    @Test
    void someoneElsesOrHiddenDesignIsRejected() throws Exception {
        Who a = join(), b = join();
        UUID theirs = drawnVehicle(b);
        var t = new HashMap<>(ticket(UUID.randomUUID(), "gold", "seoul-namsan", 3));
        t.put("carKey", "drawn:" + theirs);
        Res r = send("POST", "/api/v1/racing/races/start", t, a, null);
        assertThat(r.status()).isEqualTo(400);
        assertThat(r.body().toString()).contains("carKey");
        // 없는 디자인 · 랭크전도 같은 검사
        t.put("carKey", "drawn:" + UUID.randomUUID());
        assertThat(send("POST", "/api/v1/racing/races/start", t, a, null).status()).isEqualTo(400);
        Res ranked = send("POST", "/api/v1/racing/races/start", Map.of("mode", "ranked", "raceId", UUID.randomUUID(), "carId", "kart-red", "carKey", "drawn:" + theirs, "stats", BALANCED), a, null);
        assertThat(ranked.status()).isEqualTo(400);
        // 운영자가 숨긴 내 디자인 → 400
        UUID hidden = drawnVehicle(a);
        db.sql("UPDATE drawn_vehicles SET hidden_at = now() WHERE id = ?").param(hidden).update();
        t.put("carKey", "drawn:" + hidden);
        assertThat(send("POST", "/api/v1/racing/races/start", t, a, null).status()).isEqualTo(400);
    }

    @Test
    void ownedGlbVehicleCanBeUsedAsAppearanceButUnownedOrInactiveOneCannot() throws Exception {
        Who owner = join(), other = join();
        UUID asset = glbVehicle(owner);
        var ticket = new HashMap<>(ticket(UUID.randomUUID(), "gold", "seoul-namsan", 3));
        ticket.put("carKey", "asset:" + asset);
        Res mine = send("POST", "/api/v1/racing/races/start", ticket, owner, null);
        assertThat(mine.status()).as(mine.body().toString()).isEqualTo(200);
        ticket.put("raceId", UUID.randomUUID());
        Res unowned = send("POST", "/api/v1/racing/races/start", ticket, other, null);
        assertThat(unowned.status()).as(unowned.body().toString()).isEqualTo(400);
        db.sql("UPDATE owned_assets SET lifecycle_status = 'BURNED' WHERE id = ?").param(asset).update();
        ticket.put("raceId", UUID.randomUUID());
        Res inactive = send("POST", "/api/v1/racing/races/start", ticket, owner, null);
        assertThat(inactive.status()).as(inactive.body().toString()).isEqualTo(400);
    }

    UUID glbVehicle(Who owner) {
        UUID asset = UUID.randomUUID();
        UUID file = UUID.randomUUID();
        db.sql("INSERT INTO owned_assets(id, asset_type, owner_player_id, lifecycle_status) VALUES (?, 'VEHICLE', ?, 'ACTIVE')")
                .params(asset, owner.id()).update();
        db.sql("INSERT INTO vehicle_instances(owned_asset_id, vehicle_template_id, appearance_kind) SELECT ?, id, 'GLB' FROM vehicle_templates LIMIT 1")
                .param(asset).update();
        db.sql("INSERT INTO uploaded_files(id, uploader_player_id, purpose, storage_key, mime_type, size_bytes, checksum, scan_status, finalized_at) VALUES (?, ?, 'GENERATION_RESULT', ?, 'model/gltf-binary', 100, ?, 'CLEAN', now())")
                .params(file, owner.id(), "racing-test/" + file, "a".repeat(64)).update();
        db.sql("INSERT INTO asset_files(asset_id, uploaded_file_id, file_role) VALUES (?, ?, 'GLB')")
                .params(asset, file).update();
        return asset;
    }

    /** 내 그린 탈것 한 대 (DB 에 바로). */
    UUID drawnVehicle(Who owner) {
        UUID op = UUID.randomUUID();
        db.sql("INSERT INTO business_operations(id, actor_player_id, operation_type, idempotency_key, request_hash, status) VALUES (?, ?, 'SEED', ?, ?, 'COMMITTED')")
                .params(op, owner.id(), "seed-" + op, "0".repeat(64)).update();
        UUID id = UUID.randomUUID();
        db.sql("INSERT INTO drawn_vehicles(id, owner_player_id, name, generator_version, mesh_json, look_json, model_code, business_operation_id) VALUES (?, ?, '내 차', 1, '{}', '{}', 'open-common', ?)")
                .params(id, owner.id(), op).update();
        return id;
    }

    /** AI 9대 기록 판: 출발 응답에 서버 AI 기록 9개(빠른 순 · 화면 속 AI 가 따라감) · 순위 = 그 기록과 내 시간 · 랭크전 사다리 7칸을 넘어도 됨. */
    @Test
    void recordRaceSendsServerAiScheduleUpToNineCars() throws Exception {
        Who w = join();
        UUID raceId = UUID.randomUUID();
        Map<String, Object> t = new HashMap<>(ticket(raceId, "gold", "seoul-namsan", 3));
        t.put("aiCount", 9);
        Res s = send("POST", "/api/v1/racing/races/start", t, w, null);
        assertThat(s.status()).as(s.body().toString()).isEqualTo(200);
        JsonNode ai = s.body().path("ai");
        assertThat(ai.size()).isEqualTo(9);
        for (int i = 1; i < ai.size(); i++) assertThat(ai.get(i).path("time").decimalValue()).isGreaterThanOrEqualTo(ai.get(i - 1).path("time").decimalValue());
        // 같은 raceId 재시도 = 같은 기록표
        Res again = send("POST", "/api/v1/racing/races/start", t, w, null);
        assertThat(again.body().path("ai")).isEqualTo(ai);
        db.sql("UPDATE racing_race_tickets SET started_at = started_at - interval '10 minutes' WHERE race_id=?").param(raceId).update();
        var body = result(raceId, splits(3, 1.1), 1);
        Res r = send("POST", "/api/v1/racing/races", body, w, "k-" + raceId);
        assertThat(r.status()).as(r.body().toString()).isEqualTo(200);
        BigDecimal mine = r.body().path("finishTime").decimalValue();
        int faster = 0;
        for (JsonNode x : ai) if (x.path("time").decimalValue().compareTo(mine) < 0) faster++;
        assertThat(r.body().path("finishRank").asInt()).isEqualTo(faster + 1);
    }

    /** 7단계 출시 점검: 노출된(검증 통과) 모든 실제 맵에서 기록 → 맵 랭킹 → 경험치 (AI 3대 · 1랩 · 기준 구간 × 1.3). */
    @Test
    void everyExposedMapRecordsRanksAndAwardsXp() throws Exception {
        int maps = 0;
        for (String tier : RacingLeagueData.TIERS) {
            for (String mapId : RacingLeagueData.realMapIds(tier)) {
                Who w = join();
                UUID raceId = UUID.randomUUID();
                Map<String, Object> t = new HashMap<>(Map.of("raceId", raceId, "tier", tier, "carId", CAR.get(tier), "carKey", "default", "stats", BALANCED, "mapId", mapId, "laps", 1, "aiCount", 3));
                Res s = send("POST", "/api/v1/racing/races/start", t, w, null);
                assertThat(s.status()).as(tier + " " + mapId + " " + s.body()).isEqualTo(200);
                db.sql("UPDATE racing_race_tickets SET started_at = started_at - interval '20 minutes' WHERE race_id=?").param(raceId).update();
                var ref = RacingLeagueData.resolve(tier, mapId, LocalDate.now(RacingLeagueService.KST));
                List<Map<String, Object>> splits = new ArrayList<>();
                double time = 0;
                for (int i = 0; i < ref.sectorMin().size(); i++) {
                    time += ref.sectorMin().get(i).doubleValue() * 1.3;
                    splits.add(Map.of("lap", 1, "sector", i, "t", BigDecimal.valueOf(time).setScale(3, RoundingMode.HALF_UP)));
                }
                Res r = send("POST", "/api/v1/racing/races", Map.of("raceId", raceId, "dnf", false, "finishRank", 1, "finishTime", splits.get(splits.size() - 1).get("t"), "splits", splits), w, "k-" + raceId);
                assertThat(r.status()).as(tier + " " + mapId + " " + r.body()).isEqualTo(200);
                int place = r.body().path("finishRank").asInt();
                assertThat(place).as(mapId).isBetween(1, 4);
                assertThat(r.body().path("xp").path("points").asInt()).as(mapId).isEqualTo(11 - place);
                JsonNode board = send("GET", "/api/v1/racing/rankings/maps?tier=" + tier + "&mapId=" + mapId + "&scope=me&size=20", null, w, null).body();
                boolean mine = false;
                for (JsonNode row : board.path("items")) mine |= row.path("me").asBoolean();
                assertThat(mine).as("map board " + tier + "/" + mapId).isTrue();
                maps++;
            }
        }
        assertThat(maps).isGreaterThanOrEqualTo(60);
    }

    @Test
    void carBuildsRoundTrip() throws Exception {
        Who w = join();
        var stats = Map.of("topSpeed", 50, "acceleration", 30, "cornering", 40, "braking", 40, "control", 40);
        Res put = send("PUT", "/api/v1/racing/builds", Map.of("tier", "silver", "carKey", "default", "stats", stats, "source", "manual"), w, null);
        assertThat(put.status()).as(put.body().toString()).isEqualTo(200);
        send("PUT", "/api/v1/racing/builds", Map.of("tier", "silver", "carKey", "default", "stats", BALANCED, "source", "recommend"), w, null);
        Res got = send("GET", "/api/v1/racing/builds", null, w, null);
        assertThat(got.body().path("items").size()).isEqualTo(1);
        assertThat(got.body().path("items").get(0).path("source").asString()).isEqualTo("recommend");
        Res bad = send("PUT", "/api/v1/racing/builds", Map.of("tier", "silver", "carKey", "default", "stats", Map.of("topSpeed", 70), "source", "manual"), w, null);
        assertThat(bad.status()).isEqualTo(400);
        // CSRF 없이 → 403
        Res noCsrf = send("PUT", "/api/v1/racing/builds", Map.of("tier", "silver", "carKey", "default", "stats", BALANCED, "source", "manual"), new Who(w.id(), w.cookie(), null, null), null);
        assertThat(noCsrf.status()).isEqualTo(403);
    }

    @Test
    void dailyPoolIndexMatchesFrontend() {
        // node: hashString('daily:2026-10-23:silver') % 500 (frontend TrackGenerator.dailyPoolIndex)
        assertThat(RacingLeagueData.dailyPoolIndex("2026-10-23", "silver", 500)).isEqualTo(491);
        assertThat(RacingLeagueData.dailyPoolIndex("2026-10-23", "diamond", 500)).isEqualTo(406);
    }
}
