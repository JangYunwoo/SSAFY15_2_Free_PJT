package com.ssafy.seoulisland.kart;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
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
import tools.jackson.databind.node.ObjectNode;

/**
 * 실제 HTTP · 세션 · PostgreSQL 로 카트 레이스 저장 · 보상 · 재전송 · 충돌 · 최고 기록을 확인한다.
 * 동시성은 {@link KartRacePostgresTest}.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class KartRaceApiTest {
    @LocalServerPort int port;
    @Autowired JdbcClient db;
    @Autowired JsonMapper json;

    final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();
    String cookie;
    UUID player;

    record Res(int status, JsonNode body) {
        String code() { return body.path("code").asString(); }
    }

    @BeforeEach
    void login() throws Exception {
        String uid = UUID.randomUUID().toString().replace("-", "").substring(0, 8);
        Res signup = send("POST", "/api/v1/auth/signup", null, json.writeValueAsString(
                Map.of("loginId", "k" + uid, "password", "testpassword1", "nickname", uid)), null);
        assertThat(signup.status()).isEqualTo(201);
        var req = HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/auth/login"))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(
                        Map.of("loginId", "k" + uid, "password", "testpassword1")))).build();
        var res = http.send(req, HttpResponse.BodyHandlers.ofString());
        cookie = res.headers().allValues("Set-Cookie").stream().filter(v -> v.startsWith("SEOULISLAND_SESSION="))
                .map(v -> v.substring(0, v.indexOf(';'))).findFirst().orElseThrow();
        player = UUID.fromString(json.readTree(res.body()).path("player").path("id").asString());
        db.sql("UPDATE players SET coin_balance = 1000 WHERE id = ?").param(player).update();
    }

    Res send(String method, String path, String key, String body, String sessionCookie) throws Exception {
        var b = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path)).timeout(Duration.ofSeconds(30))
                .header("Content-Type", "application/json")
                .method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(body));
        if (key != null) b.header("Idempotency-Key", key);
        if (sessionCookie != null) b.header("Cookie", sessionCookie);
        var res = http.send(b.build(), HttpResponse.BodyHandlers.ofString());
        return new Res(res.statusCode(), res.body().isBlank() ? json.createObjectNode() : json.readTree(res.body()));
    }

    Res post(String key, Object body) throws Exception {
        if (body instanceof Map<?, ?> m && m.get("raceId") instanceof String id) { // 출발 티켓 (서버가 출발을 기록한 판만 결과를 받음)
            try { KartTickets.issue(db, player, UUID.fromString(id), (String) m.get("trackId"), (String) m.get("mode"), m.get("finishTime")); }
            catch (IllegalArgumentException ignored) { /* 형식이 틀린 raceId 검사용 본문 */ }
        }
        return send("POST", "/api/v1/kart-races", key, body instanceof String s ? s : json.writeValueAsString(body), cookie);
    }

    static Map<String, Object> race(UUID raceId, int rank, String finish, String lap) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("raceId", raceId.toString());
        m.put("vehicleId", null);
        m.put("difficulty", "BEGINNER");
        m.put("inputMode", "HAND");
        m.put("finishRank", rank);
        m.put("finishTime", new BigDecimal(finish));
        m.put("bestLapTime", new BigDecimal(lap));
        m.put("completedLaps", 3);
        m.put("checkpointCount", 24);
        m.put("driftCount", 9);
        m.put("boostCount", 7);
        m.put("offroadTime", new BigDecimal("1.45"));
        m.put("dnf", false);
        return m;
    }

    static Map<String, Object> dnfRace(UUID raceId, int laps, int checkpoints, String lap) {
        Map<String, Object> m = race(raceId, 1, "1", "1");
        m.put("dnf", true);
        m.put("finishRank", null);
        m.put("finishTime", null);
        m.put("completedLaps", laps);
        m.put("checkpointCount", checkpoints);
        m.put("bestLapTime", lap == null ? null : new BigDecimal(lap));
        return m;
    }

    static JsonNode ok(Res r) {
        assertThat(r.status()).as(r.body().toString()).isEqualTo(200);
        return r.body();
    }

    long balance() {
        return db.sql("SELECT coin_balance FROM players WHERE id=?").param(player).query(Long.class).single();
    }

    long count(String sql) {
        return db.sql(sql).param(player).query(Long.class).single();
    }

    long races() { return count("SELECT count(*) FROM kart_races WHERE player_id=?"); }

    long ledger() {
        return count("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='GAME_REWARD'");
    }

    static ObjectNode withoutReplay(JsonNode body) {
        ObjectNode copy = (ObjectNode) body.deepCopy();
        copy.remove("replay");
        return copy;
    }

    @Test
    void 첫_저장과_같은_키_재전송() throws Exception {
        UUID raceId = UUID.randomUUID();
        String key = UUID.randomUUID().toString();
        Instant before = Instant.now();
        Res first = post(key, race(raceId, 2, "118.42", "37.81"));
        assertThat(first.status()).as(first.body().toString()).isEqualTo(200);
        JsonNode b = first.body();
        assertThat(b.path("raceId").asString()).isEqualTo(raceId.toString());
        assertThat(b.path("replay").asBoolean()).isFalse();
        assertThat(b.path("result").path("dnf").asBoolean()).isFalse();
        assertThat(b.path("result").path("finishRank").asInt()).isEqualTo(2);
        assertThat(b.path("result").path("finishTime").asDouble()).isEqualTo(118.42);
        assertThat(b.path("result").path("bestLapTime").asDouble()).isEqualTo(37.81);
        assertThat(b.path("result").path("completedLaps").asInt()).isEqualTo(3);
        assertThat(b.path("result").path("checkpointCount").asInt()).isEqualTo(24);
        // 13번 정할 것 #10: 혼자 그랑프리는 순위 코인 없이 시간 보너스만 (ceil(150 - 118.42) = 32)
        assertThat(b.path("reward").path("awardedCoins").asLong()).isEqualTo(32);
        assertThat(b.path("reward").path("totalCoins").asLong()).isEqualTo(1032);
        assertThat(b.path("records").path("bestFinishTime").asDouble()).isEqualTo(118.42);
        assertThat(b.path("records").path("bestLapTime").asDouble()).isEqualTo(37.81);
        assertThat(b.path("records").path("newBestFinish").asBoolean()).isTrue();
        assertThat(b.path("records").path("newBestLap").asBoolean()).isTrue();
        assertThat(Instant.parse(b.path("createdAt").asString())).isAfterOrEqualTo(before.minusSeconds(5));
        assertThat(balance()).isEqualTo(1032);
        assertThat(races()).isEqualTo(1);
        assertThat(ledger()).isEqualTo(1);

        var tx = db.sql("""
                SELECT t.amount, t.leg_type, t.reason_type, o.operation_type, o.status, o.request_hash = r.request_hash
                FROM coin_transactions t JOIN business_operations o ON o.id = t.business_operation_id
                JOIN kart_races r ON r.business_operation_id = o.id AND r.id = t.reason_id WHERE t.player_id=?
                """).param(player).query((rs, i) -> new Object[] {rs.getLong(1), rs.getString(2), rs.getString(3),
                rs.getString(4), rs.getString(5), rs.getBoolean(6)}).single();
        assertThat(tx).containsExactly(32L, "PRIMARY", "GAME_REWARD", "KART_RACE", "COMMITTED", true);
        // 공통 숙련 경험치: 완주 6 + 개인 최고 4, 클라이언트 AI 순위는 쓰지 않음
        assertThat(xpGrants()).containsExactly("COMPLETE:10");

        // 같은 키 + 같은 본문 (숫자 표기만 다름) → 저장된 응답 그대로, replay 만 true
        Res again = post(key, race(raceId, 2, "118.420", "37.810"));
        assertThat(again.status()).isEqualTo(200);
        assertThat(again.body().path("replay").asBoolean()).isTrue();
        assertThat(withoutReplay(again.body())).isEqualTo(withoutReplay(b));
        assertThat(balance()).isEqualTo(1032);
        assertThat(races()).isEqualTo(1);
        assertThat(ledger()).isEqualTo(1);

        // 같은 raceId + 새 키 + 같은 본문 → replay
        Res otherKey = post(UUID.randomUUID().toString(), race(raceId, 2, "118.42", "37.81"));
        assertThat(otherKey.status()).isEqualTo(200);
        assertThat(otherKey.body().path("replay").asBoolean()).isTrue();
        assertThat(withoutReplay(otherKey.body())).isEqualTo(withoutReplay(b));

        // 같은 키 + 다른 본문 → 409
        Res diff = post(key, race(raceId, 1, "118.42", "37.81"));
        assertThat(diff.status()).isEqualTo(409);
        assertThat(diff.code()).isEqualTo("IDEMPOTENCY_CONFLICT");
        assertThat(diff.body().path("message").asString()).isEqualTo("race identity already has a different payload");

        // 같은 키 + 다른 raceId → 409
        Res otherRace = post(key, race(UUID.randomUUID(), 2, "118.42", "37.81"));
        assertThat(otherRace.status()).isEqualTo(409);
        assertThat(otherRace.code()).isEqualTo("IDEMPOTENCY_CONFLICT");

        // 같은 raceId + 새 키 + 다른 본문 → 409
        Res sameRace = post(UUID.randomUUID().toString(), race(raceId, 2, "118.43", "37.81"));
        assertThat(sameRace.status()).isEqualTo(409);
        assertThat(sameRace.code()).isEqualTo("IDEMPOTENCY_CONFLICT");

        assertThat(balance()).isEqualTo(1032);
        assertThat(races()).isEqualTo(1);
        assertThat(ledger()).isEqualTo(1);
        // 처음 저장한 정본은 그대로
        assertThat(json.readTree(db.sql("SELECT response_json::text FROM kart_races WHERE player_id=?").param(player)
                .query(String.class).single())).isEqualTo(b);
        // 재전송 · 다른 키 재전송에도 경험치는 한 번
        assertThat(xpGrants()).containsExactly("COMPLETE:10");
    }

    java.util.List<String> xpGrants() {
        return db.sql("SELECT outcome || ':' || xp FROM game_xp_grants WHERE player_id=? AND source_type='KART_RACE' AND game_id='kart'")
                .param(player).query(String.class).list();
    }

    @Test
    void DNF는_0코인_원장_없음() throws Exception {
        Res r = post(UUID.randomUUID().toString(), dnfRace(UUID.randomUUID(), 1, 12, "40.5"));
        assertThat(r.status()).as(r.body().toString()).isEqualTo(200);
        assertThat(r.body().path("reward").path("awardedCoins").asLong()).isZero();
        assertThat(r.body().path("reward").path("totalCoins").asLong()).isEqualTo(1000);
        assertThat(r.body().path("result").path("finishRank").isNull()).isTrue();
        assertThat(r.body().path("result").path("finishTime").isNull()).isTrue();
        assertThat(r.body().path("records").path("bestFinishTime").isNull()).isTrue();
        assertThat(r.body().path("records").path("bestLapTime").isNull()).isTrue();
        assertThat(r.body().path("records").path("newBestFinish").asBoolean()).isFalse();
        assertThat(r.body().path("records").path("newBestLap").asBoolean()).isFalse();
        assertThat(balance()).isEqualTo(1000);
        assertThat(races()).isEqualTo(1);
        assertThat(ledger()).isZero();
        assertThat(count("SELECT count(*) FROM business_operations WHERE actor_player_id=? AND operation_type='KART_RACE' AND status='COMMITTED'"))
                .isEqualTo(1);
        assertThat(xpGrants()).containsExactly("LOSS:1"); // 미완주(패배)도 정상 참여 소량
    }

    @Test
    void 최고_기록() throws Exception {
        JsonNode a = ok(post("a", race(UUID.randomUUID(), 3, "100", "33")));
        assertThat(a.path("records").path("newBestFinish").asBoolean()).isTrue();
        assertThat(a.path("records").path("newBestLap").asBoolean()).isTrue();

        // 느린 완주, 더 빠른 랩
        JsonNode slower = ok(post("b", race(UUID.randomUUID(), 3, "110", "32")));
        assertThat(slower.path("records").path("newBestFinish").asBoolean()).isFalse();
        assertThat(slower.path("records").path("newBestLap").asBoolean()).isTrue();
        assertThat(slower.path("records").path("bestFinishTime").asDouble()).isEqualTo(100.0);
        assertThat(slower.path("records").path("bestLapTime").asDouble()).isEqualTo(32.0);

        // 동률은 먼저 세운 기록이 이긴다
        JsonNode tie = ok(post("c", race(UUID.randomUUID(), 3, "100.000", "32.000")));
        assertThat(tie.path("records").path("newBestFinish").asBoolean()).isFalse();
        assertThat(tie.path("records").path("newBestLap").asBoolean()).isFalse();

        // DNF 는 랩이 빨라도 기록에서 빠진다
        JsonNode dnf = ok(post("d", dnfRace(UUID.randomUUID(), 2, 20, "20")));
        assertThat(dnf.path("records").path("newBestLap").asBoolean()).isFalse();
        assertThat(dnf.path("records").path("bestLapTime").asDouble()).isEqualTo(32.0);
        assertThat(dnf.path("records").path("bestFinishTime").asDouble()).isEqualTo(100.0);

        // 난이도 · 입력 방식과 상관없는 전체 기록
        Map<String, Object> expert = race(UUID.randomUUID(), 1, "99.999", "31.5");
        expert.put("difficulty", "EXPERT");
        expert.put("inputMode", "MIXED");
        expert.put("vehicleId", UUID.randomUUID().toString());
        JsonNode best = ok(post("e", expert));
        assertThat(best.path("records").path("newBestFinish").asBoolean()).isTrue();
        assertThat(best.path("records").path("newBestLap").asBoolean()).isTrue();
        assertThat(best.path("records").path("bestFinishTime").asDouble()).isEqualTo(99.999);
        assertThat(races()).isEqualTo(5);
    }

    @Test
    void 요청_오류() throws Exception {
        UUID raceId = UUID.randomUUID();
        Res noKey = post(null, race(raceId, 1, "90", "30"));
        assertThat(noKey.status()).isEqualTo(400);
        assertThat(noKey.code()).isEqualTo("INVALID_IDEMPOTENCY_KEY");
        assertThat(post("bad key!", race(raceId, 1, "90", "30")).status()).isEqualTo(400);

        Map<String, Object> bad = race(raceId, 5, "90", "30");
        bad.put("checkpointCount", 23);
        Res invalid = post("k1", bad);
        assertThat(invalid.status()).isEqualTo(400);
        assertThat(invalid.code()).isEqualTo("INVALID_RACE_RESULT");
        assertThat(invalid.body().path("fieldErrors").findValuesAsString("field")).contains("finishRank", "checkpointCount");

        Map<String, Object> badEnum = race(raceId, 1, "90", "30");
        badEnum.put("difficulty", "HARD");
        assertThat(post("k2", badEnum).code()).isEqualTo("INVALID_RACE_RESULT");

        Map<String, Object> coins = new HashMap<>(race(raceId, 1, "90", "30"));
        coins.put("coins", 99999);
        Res extra = post("k3", coins);
        assertThat(extra.status()).isEqualTo(400);
        assertThat(extra.code()).isEqualTo("INVALID_RACE_RESULT");

        Res malformed = post("k4", "{\"raceId\":");
        assertThat(malformed.status()).isEqualTo(400);
        assertThat(malformed.code()).isEqualTo("INVALID_RACE_RESULT");
        Res typed = post("k5", "{\"raceId\":\"" + raceId + "\",\"finishRank\":\"first\"}");
        assertThat(typed.code()).isEqualTo("INVALID_RACE_RESULT");
        Res dup = post("k6", "{\"dnf\":false,\"dnf\":true}");
        assertThat(dup.code()).isEqualTo("INVALID_RACE_RESULT");

        assertThat(races()).isZero();
        assertThat(balance()).isEqualTo(1000);
        // 실패한 요청은 키를 쓰지 않는다 → 같은 키로 올바른 요청이 통과한다
        assertThat(post("k1", race(raceId, 1, "90", "30")).status()).isEqualTo(200);
    }

    static Map<String, Object> on(Map<String, Object> m, String track, String mode) {
        m.put("trackId", track);
        m.put("mode", mode);
        return m;
    }

    @Test
    void 트랙_모드별_기록과_타임어택_보상_0() throws Exception {
        // 초보 그랑프리 (예전 형식 · trackId/mode 없음)
        JsonNode rookie = ok(post("r1", race(UUID.randomUUID(), 1, "100", "33")));
        assertThat(rookie.path("reward").path("awardedCoins").asLong()).isEqualTo(50);
        assertThat(rookie.path("result").path("trackId").asString()).isEqualTo("rookie");
        // 스피드 그랑프리: 초보 기록과 따로 → 느려도 새 기록
        JsonNode speed = ok(post("s1", on(race(UUID.randomUUID(), 2, "120", "39"), "speed", "GRAND_PRIX")));
        assertThat(speed.path("records").path("newBestFinish").asBoolean()).isTrue();
        assertThat(speed.path("records").path("bestFinishTime").asDouble()).isEqualTo(120.0);
        assertThat(speed.path("reward").path("awardedCoins").asLong()).isEqualTo(30);
        // 스피드 타임어택: 그랑프리 기록과도 따로 · 코인 0 · 원장 행 없음
        long before = balance();
        JsonNode ta = ok(post("t1", on(race(UUID.randomUUID(), 1, "130", "40"), "speed", "TIME_ATTACK")));
        assertThat(ta.path("records").path("newBestFinish").asBoolean()).isTrue();
        assertThat(ta.path("reward").path("awardedCoins").asLong()).isZero();
        assertThat(ta.path("result").path("mode").asString()).isEqualTo("TIME_ATTACK");
        assertThat(balance()).isEqualTo(before);
        // 같은 raceId 재전송은 replay · 트랙만 바꾸면 409
        UUID id = UUID.randomUUID();
        ok(post("t2", on(race(id, 1, "125", "40"), "speed", "TIME_ATTACK")));
        assertThat(ok(post("t2", on(race(id, 1, "125", "40"), "speed", "TIME_ATTACK"))).path("replay").asBoolean()).isTrue();
        assertThat(post("t2", on(race(id, 1, "125", "40"), "technical", "TIME_ATTACK")).status()).isEqualTo(409);
        assertThat(post(UUID.randomUUID().toString(), on(race(id, 1, "125", "40"), "technical", "TIME_ATTACK")).status()).isEqualTo(409);
        // 타임어택 2위 · 없는 트랙 · 연습 · 최소 랩 위반은 400
        assertThat(post("x1", on(race(UUID.randomUUID(), 2, "125", "40"), "speed", "TIME_ATTACK")).code()).isEqualTo("INVALID_RACE_RESULT");
        assertThat(post("x2", on(race(UUID.randomUUID(), 1, "125", "40"), "moon", "GRAND_PRIX")).code()).isEqualTo("INVALID_RACE_RESULT");
        assertThat(post("x3", on(race(UUID.randomUUID(), 1, "125", "40"), "speed", "PRACTICE")).code()).isEqualTo("INVALID_RACE_RESULT");
        assertThat(post("x4", on(race(UUID.randomUUID(), 1, "30", "7"), "speed", "GRAND_PRIX")).code()).isEqualTo("INVALID_RACE_RESULT");
        assertThat(count("SELECT count(*) FROM kart_races WHERE player_id=? AND track_id='speed' AND mode='TIME_ATTACK'")).isEqualTo(2);

        // 내 트랙·모드별 기록 목록
        Res records = send("GET", "/api/v1/kart-races/records", null, null, cookie);
        assertThat(records.status()).isEqualTo(200);
        JsonNode rows = records.body().path("records");
        assertThat(rows.size()).isEqualTo(3);
        assertThat(rows.get(0).path("trackId").asString()).isEqualTo("rookie");
        assertThat(rows.get(1).path("mode").asString()).isEqualTo("GRAND_PRIX");
        assertThat(rows.get(2).path("trackId").asString()).isEqualTo("speed");
        assertThat(rows.get(2).path("mode").asString()).isEqualTo("TIME_ATTACK");
        assertThat(rows.get(2).path("bestFinishTime").asDouble()).isEqualTo(125.0);
        assertThat(rows.get(2).path("races").asInt()).isEqualTo(2);
        assertThat(send("GET", "/api/v1/kart-races/records", null, null, null).status()).isEqualTo(401);
    }

    @Test
    void 비회원은_401() throws Exception {
        Res r = send("POST", "/api/v1/kart-races", "guest-key", json.writeValueAsString(race(UUID.randomUUID(), 1, "90", "30")), null);
        assertThat(r.status()).isEqualTo(401);
        assertThat(r.code()).isEqualTo("AUTH_REQUIRED");
    }

    // ---- 출발 티켓: 콘솔에서 결과만 만들어 보내 냥을 받는 것 막기 ----

    Res raw(String key, Object body) throws Exception {
        return send("POST", "/api/v1/kart-races", key, json.writeValueAsString(body), cookie);
    }

    Res start(UUID raceId, String track, String mode) throws Exception {
        return send("POST", "/api/v1/kart-races/start", null,
                json.writeValueAsString(Map.of("raceId", raceId.toString(), "trackId", track, "mode", mode)), cookie);
    }

    @Test
    void soloGrandPrixIgnoresClientRankAndCapsClientTimeWithServerClock() throws Exception {
        // 13번 7장 · 정할 것 #10: 순위를 4위로 보내든 1위로 보내든 같은 냥 (AI 상대 순위는 서버가 모름)
        UUID first = UUID.randomUUID(), fourth = UUID.randomUUID();
        ok(start(first, "rookie", "GRAND_PRIX"));
        db.sql("UPDATE kart_race_tickets SET started_at = started_at - interval '94 seconds' WHERE race_id=?").param(first).update();
        long one = ok(raw("rank1-" + first, race(first, 1, "90", "30"))).path("reward").path("awardedCoins").asLong();
        ok(start(fourth, "rookie", "GRAND_PRIX"));
        db.sql("UPDATE kart_race_tickets SET started_at = started_at - interval '94 seconds' WHERE race_id=?").param(fourth).update();
        long four = ok(raw("rank4-" + fourth, race(fourth, 4, "90", "30"))).path("reward").path("awardedCoins").asLong();
        assertThat(one).isEqualTo(four).isEqualTo(60);

        // 시간을 줄여 보내도 (서버가 잰 100초 판에 81초) 보너스는 서버 시계 하한 100 - 3 - 3 = 94초 기준 → 56 (화면 값이면 69)
        UUID shaved = UUID.randomUUID();
        ok(start(shaved, "rookie", "GRAND_PRIX"));
        db.sql("UPDATE kart_race_tickets SET started_at = started_at - interval '100 seconds' WHERE race_id=?").param(shaved).update();
        JsonNode r = ok(raw("shaved-" + shaved, race(shaved, 1, "81", "27")));
        assertThat(r.path("reward").path("awardedCoins").asLong()).isBetween(55L, 56L);
        assertThat(r.path("result").path("finishTime").asDouble()).as("기록은 화면 값 그대로").isEqualTo(81.0);
    }

    @Test
    void forgedResultWithoutStartIsRejectedAndPaysNothing() throws Exception {
        long before = balance();
        Res r = raw(UUID.randomUUID().toString(), race(UUID.randomUUID(), 1, "90", "30"));
        assertThat(r.status()).isEqualTo(409);
        assertThat(r.code()).isEqualTo("RACE_NOT_STARTED");
        assertThat(balance()).isEqualTo(before);
        assertThat(races()).isZero();
        assertThat(ledger()).isZero();
    }

    @Test
    void resultFasterThanServerClockIsRejected() throws Exception {
        UUID id = UUID.randomUUID();
        ok(start(id, "rookie", "GRAND_PRIX"));
        long before = balance();
        Res r = raw(UUID.randomUUID().toString(), race(id, 1, "90", "30")); // 방금 출발했는데 90초 완주
        assertThat(r.status()).isEqualTo(409);
        assertThat(r.code()).isEqualTo("RACE_TOO_FAST");
        assertThat(balance()).isEqualTo(before);
        assertThat(races()).isZero();
    }

    @Test
    void startedRaceIsPaidOnceAndTicketCannotBeReused() throws Exception {
        UUID id = UUID.randomUUID();
        ok(start(id, "rookie", "GRAND_PRIX"));
        ok(start(id, "rookie", "GRAND_PRIX")); // 같은 판 재시도는 그대로
        db.sql("UPDATE kart_race_tickets SET started_at = started_at - interval '93 seconds' WHERE race_id=?").param(id).update();
        long before = balance();
        ok(raw("k-" + id, race(id, 1, "90", "30")));
        assertThat(balance()).isGreaterThan(before);
        long after = balance();
        // 다른 키로 같은 판을 다른 결과로 다시 → 409 · 냥 그대로
        assertThat(raw("k2-" + id, race(id, 1, "80", "25")).status()).isEqualTo(409);
        assertThat(balance()).isEqualTo(after);
    }

    @Test
    void resultMuchShorterThanServerClockIsRejected() throws Exception {
        UUID id = UUID.randomUUID();
        ok(start(id, "rookie", "GRAND_PRIX"));
        db.sql("UPDATE kart_race_tickets SET started_at = started_at - interval '5 minutes' WHERE race_id=?").param(id).update();
        long before = balance();
        Res r = raw(UUID.randomUUID().toString(), race(id, 1, "90", "30")); // 5분 전에 출발했는데 90초 완주 (카운트다운 3 + 여유 20 을 넘게 남음)
        assertThat(r.status()).isEqualTo(409);
        assertThat(r.code()).isEqualTo("RACE_TOO_SLOW");
        assertThat(balance()).isEqualTo(before);
        assertThat(races()).isZero();
    }

    @Test
    void honestTimingWithCountdownAndLateRetryIsAccepted() throws Exception {
        UUID id = UUID.randomUUID();
        ok(start(id, "rookie", "GRAND_PRIX"));
        // 출발(go) → 카운트다운 3초 → 90초 완주 → 보내는 데 15초 (느린 네트워크 · 결과 화면 재시도)
        db.sql("UPDATE kart_race_tickets SET started_at = started_at - interval '108 seconds' WHERE race_id=?").param(id).update();
        String key = "late-" + id;
        Res first = raw(key, race(id, 1, "90", "30"));
        ok(first);
        // 응답을 못 받아 한참 뒤 같은 키로 다시 → 티켓 검사 전에 저장된 응답(replay)
        db.sql("UPDATE kart_race_tickets SET started_at = started_at - interval '10 minutes' WHERE race_id=?").param(id).update();
        Res again = raw(key, race(id, 1, "90", "30"));
        ok(again);
        assertThat(again.body().path("replay").asBoolean()).isTrue();
        assertThat(ledger()).isEqualTo(1);
    }

    @Test
    void dailyGameRewardCapClampsKartReward() throws Exception {
        db.sql("INSERT INTO coin_transactions(player_id, amount, balance_after, reason_type) VALUES (?, 2990, 2990, 'GAME_REWARD')").param(player).update();
        long before = balance();
        Res r = post(UUID.randomUUID().toString(), race(UUID.randomUUID(), 1, "90", "30")); // 원래 시간 보너스 60
        ok(r);
        assertThat(r.body().path("reward").path("awardedCoins").asLong()).isEqualTo(10);
        assertThat(balance()).isEqualTo(before + 10);
        // 한도를 다 채운 뒤 완주는 기록만 (200 · 0 코인 · 원장 없음)
        JsonNode none = ok(post(UUID.randomUUID().toString(), race(UUID.randomUUID(), 1, "90", "30")));
        assertThat(none.path("reward").path("awardedCoins").asLong()).isZero();
        assertThat(balance()).isEqualTo(before + 10);
        assertThat(ledger()).isEqualTo(2);
    }

    @Test
    void startingAgainVoidsPreviousUnusedTicket() throws Exception {
        UUID first = UUID.randomUUID(), second = UUID.randomUUID();
        ok(start(first, "rookie", "GRAND_PRIX"));
        ok(start(second, "rookie", "GRAND_PRIX"));
        db.sql("UPDATE kart_race_tickets SET started_at = started_at - interval '93 seconds' WHERE player_id=?").param(player).update();
        assertThat(raw(UUID.randomUUID().toString(), race(first, 1, "90", "30")).code()).isEqualTo("RACE_NOT_STARTED");
        ok(raw(UUID.randomUUID().toString(), race(second, 1, "90", "30")));
    }

    @Test
    void ticketMustMatchTrackAndMode() throws Exception {
        UUID id = UUID.randomUUID();
        ok(start(id, "rookie", "TIME_ATTACK"));
        db.sql("UPDATE kart_race_tickets SET started_at = started_at - interval '93 seconds' WHERE race_id=?").param(id).update();
        assertThat(raw(UUID.randomUUID().toString(), race(id, 1, "90", "30")).code()).isEqualTo("RACE_NOT_STARTED"); // 그랑프리로 보냄
    }
}
