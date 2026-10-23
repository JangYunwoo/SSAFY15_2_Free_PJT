package com.ssafy.seoulisland.racing;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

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

/** 17단계: 트랙·모드·규칙별 랭킹(전체/친구/나 · 동점 · 페이지 · 기록 갱신) · 카트 고스트 저장/검증/조회 · 도로 레이스 등급 규칙. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class RaceBoardApiTest {
    @LocalServerPort int port;
    @Autowired JdbcClient db;
    @Autowired JsonMapper json;
    final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();

    record Who(UUID id, String cookie, String nickname) {
    }

    record Res(int status, JsonNode body) {
    }

    Res send(String method, String path, String key, Object body, String cookie) throws Exception {
        var b = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path)).timeout(Duration.ofSeconds(30))
                .header("Content-Type", "application/json")
                .method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body)));
        if (key != null) b.header("Idempotency-Key", key);
        if (cookie != null) b.header("Cookie", cookie);
        var res = http.send(b.build(), HttpResponse.BodyHandlers.ofString());
        return new Res(res.statusCode(), res.body().isBlank() ? json.createObjectNode() : json.readTree(res.body()));
    }

    Who join(String prefix) throws Exception {
        String uid = prefix + UUID.randomUUID().toString().replace("-", "").substring(0, 7);
        send("POST", "/api/v1/auth/signup", null, Map.of("loginId", "b" + uid, "password", "testpassword1", "nickname", uid), null);
        var res = http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/auth/login"))
                .header("Content-Type", "application/json").POST(HttpRequest.BodyPublishers.ofString(
                        json.writeValueAsString(Map.of("loginId", "b" + uid, "password", "testpassword1")))).build(), HttpResponse.BodyHandlers.ofString());
        String cookie = res.headers().allValues("Set-Cookie").stream().filter(v -> v.startsWith("SEOULISLAND_SESSION="))
                .map(v -> v.substring(0, v.indexOf(';'))).findFirst().orElseThrow();
        return new Who(UUID.fromString(json.readTree(res.body()).path("player").path("id").asString()), cookie, uid);
    }

    /** 이 트랙 타임어택 완주 기록 (테스트마다 새 트랙을 쓰지 못하므로 다른 테스트 기록과 섞여도 상대 순서만 본다). */
    UUID kart(Who w, String track, String mode, String finish, String lap) throws Exception {
        UUID id = UUID.randomUUID();
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("raceId", id.toString()); m.put("vehicleId", null); m.put("trackId", track); m.put("mode", mode);
        m.put("difficulty", "NORMAL"); m.put("inputMode", "KEYBOARD"); m.put("finishRank", 1);
        m.put("finishTime", new BigDecimal(finish)); m.put("bestLapTime", new BigDecimal(lap)); m.put("completedLaps", 3);
        m.put("checkpointCount", 24); m.put("driftCount", 1); m.put("boostCount", 1); m.put("offroadTime", 0); m.put("dnf", false);
        KartTickets.issue(db, w.id(), id, track, mode, finish);
        Res r = send("POST", "/api/v1/kart-races", UUID.randomUUID().toString(), m, w.cookie());
        assertThat(r.status()).as(r.body().toString()).isEqualTo(200);
        return id;
    }

    JsonNode board(Who w, String query) throws Exception {
        Res r = send("GET", "/api/v1/race-boards/" + query, null, null, w.cookie());
        assertThat(r.status()).as(r.body().toString()).isEqualTo(200);
        return r.body();
    }

    List<String> names(JsonNode page) {
        List<String> out = new ArrayList<>();
        page.path("rows").forEach(r -> out.add(r.path("nickname").asString()));
        return out;
    }

    @Test
    void 카트_랭킹_전체_친구_나_동점_페이지_갱신() throws Exception {
        // 다른 테스트와 섞이지 않게 아주 느린 기록대(250초대)를 쓴다
        Who a = join("a"), b = join("b"), c = join("c");
        db.sql("INSERT INTO friendships(requester_id, addressee_id, status, accepted_at) VALUES (?, ?, 'ACCEPTED', now())").params(a.id(), b.id()).update();
        kart(a, "speed", "TIME_ATTACK", "259", "80");
        kart(b, "speed", "TIME_ATTACK", "255", "80");
        kart(c, "speed", "TIME_ATTACK", "255", "80"); // b 와 동점 · 나중
        kart(a, "speed", "GRAND_PRIX", "100", "30"); // 다른 모드 보드에만
        JsonNode all = board(a, "kart?track=speed&mode=TIME_ATTACK&scope=all&size=50");
        List<String> order = names(all).stream().filter(n -> n.equals(a.nickname()) || n.equals(b.nickname()) || n.equals(c.nickname())).toList();
        assertThat(order).containsExactly(b.nickname(), c.nickname(), a.nickname());
        JsonNode rowB = find(all, b), rowC = find(all, c);
        assertThat(rowB.path("rank").asInt()).isEqualTo(rowC.path("rank").asInt()); // 동점 = 같은 순위
        assertThat(rowB.has("playerId")).isFalse(); // 닉네임 · 기록 · 차량만
        assertThat(rowB.path("vehicle").asString()).isEqualTo("기본 카트");
        // 기록 갱신: a 가 더 빨라지면 a 줄은 하나 그대로, 위로
        kart(a, "speed", "TIME_ATTACK", "254", "79");
        JsonNode again = board(a, "kart?track=speed&mode=TIME_ATTACK&scope=all&size=50");
        assertThat(names(again).stream().filter(n -> n.equals(a.nickname())).count()).isEqualTo(1);
        assertThat(find(again, a).path("rank").asInt()).isLessThan(find(again, b).path("rank").asInt());
        assertThat(again.path("mine").path("time").asDouble()).isEqualTo(254.0);
        // 친구: 나와 친구만, 친구끼리 순위
        JsonNode friends = board(a, "kart?track=speed&mode=TIME_ATTACK&scope=friends");
        assertThat(names(friends)).containsExactly(a.nickname(), b.nickname());
        assertThat(friends.path("rows").get(0).path("rank").asInt()).isEqualTo(1);
        assertThat(friends.path("total").asLong()).isEqualTo(2);
        // 나: 내 줄 하나 (전체 순위)
        JsonNode me = board(a, "kart?track=speed&mode=TIME_ATTACK&scope=me");
        assertThat(me.path("rows").size()).isEqualTo(1);
        assertThat(me.path("rows").get(0).path("me").asBoolean()).isTrue();
        assertThat(me.path("rows").get(0).path("rank").asInt()).isEqualTo(find(again, a).path("rank").asInt());
        // 페이지: size 1 → 친구 보드 2쪽
        JsonNode p1 = board(a, "kart?track=speed&mode=TIME_ATTACK&scope=friends&size=1&page=1");
        assertThat(names(p1)).containsExactly(b.nickname());
        // 그랑프리 보드는 따로
        assertThat(names(board(a, "kart?track=speed&mode=GRAND_PRIX&scope=me"))).containsExactly(a.nickname());
        // 잘못된 보드 키 · 크기 → 400
        assertThat(send("GET", "/api/v1/race-boards/kart?track=moon", null, null, a.cookie()).status()).isEqualTo(400);
        assertThat(send("GET", "/api/v1/race-boards/kart?track=speed&size=500", null, null, a.cookie()).status()).isEqualTo(400);
        assertThat(send("GET", "/api/v1/race-boards/kart?track=speed", null, null, null).status()).isEqualTo(401);
    }

    JsonNode find(JsonNode page, Who w) {
        for (JsonNode r : page.path("rows")) if (r.path("nickname").asString().equals(w.nickname())) return r;
        throw new AssertionError("no row " + w.nickname());
    }

    static Map<String, Object> ghost(int finishTick, String checksum) {
        List<List<Number>> inputs = List.of(List.of(1, 1, 0, 0, 0, 0), List.of(240, 1, 0, 0.5, 1, 0), List.of(480, 1, 0, 0, 0, 0));
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("simVersion", 1); m.put("hz", 120); m.put("seed", 7); m.put("checksum", checksum); m.put("finishTick", finishTick); m.put("inputs", inputs);
        return m;
    }

    @Test
    void 고스트_저장_검증_조회() throws Exception {
        Who a = join("g");
        UUID ta = kart(a, "technical", "TIME_ATTACK", "62", "20"); // 62초 = 7440 tick
        UUID gp = kart(a, "technical", "GRAND_PRIX", "61", "20");
        Res ok = send("PUT", "/api/v1/kart-races/" + ta + "/ghost", null, ghost(7440, "a1b2c3d4"), a.cookie());
        assertThat(ok.status()).as(ok.body().toString()).isEqualTo(200);
        assertThat(ok.body().path("replay").asBoolean()).isFalse();
        assertThat(send("PUT", "/api/v1/kart-races/" + ta + "/ghost", null, ghost(7440, "a1b2c3d4"), a.cookie()).body().path("replay").asBoolean()).isTrue();
        assertThat(send("PUT", "/api/v1/kart-races/" + ta + "/ghost", null, ghost(7440, "ffffffff"), a.cookie()).status()).isEqualTo(409);
        // 벌점 2초 1번 = 60초 + 2초 → 7200 tick 도 맞음 · 61초(7320)는 기록과 안 맞음
        UUID ta2 = kart(a, "technical", "TIME_ATTACK", "62", "20");
        assertThat(send("PUT", "/api/v1/kart-races/" + ta2 + "/ghost", null, ghost(7200, "a1b2c3d4"), a.cookie()).status()).isEqualTo(200);
        UUID ta3 = kart(a, "technical", "TIME_ATTACK", "62", "20");
        assertThat(send("PUT", "/api/v1/kart-races/" + ta3 + "/ghost", null, ghost(7320, "a1b2c3d4"), a.cookie()).status()).isEqualTo(400);
        // 그랑프리 기록 · 남의/없는 기록 · 범위 밖 입력
        assertThat(send("PUT", "/api/v1/kart-races/" + gp + "/ghost", null, ghost(7320, "a1b2c3d4"), a.cookie()).status()).isEqualTo(400);
        Who other = join("o");
        assertThat(send("PUT", "/api/v1/kart-races/" + ta + "/ghost", null, ghost(7440, "a1b2c3d4"), other.cookie()).status()).isEqualTo(404);
        Map<String, Object> bad = ghost(7440, "a1b2c3d4");
        bad.put("inputs", List.of(List.of(5, 2, 0, 0, 0, 0)));
        UUID ta4 = kart(a, "technical", "TIME_ATTACK", "62", "20");
        assertThat(send("PUT", "/api/v1/kart-races/" + ta4 + "/ghost", null, bad, a.cookie()).status()).isEqualTo(400);
        // 조회: 내 고스트 · 보드에 고스트 표시
        Res mine = send("GET", "/api/v1/kart-ghosts?track=technical&from=me", null, null, a.cookie());
        assertThat(mine.status()).isEqualTo(200);
        assertThat(mine.body().path("checksum").asString()).isEqualTo("a1b2c3d4");
        assertThat(mine.body().path("inputs").size()).isEqualTo(3);
        assertThat(mine.body().path("simVersion").asInt()).isEqualTo(1);
        assertThat(send("GET", "/api/v1/kart-ghosts?track=technical&from=me", null, null, other.cookie()).status()).isEqualTo(404);
        JsonNode me = board(a, "kart?track=technical&mode=TIME_ATTACK&scope=me");
        assertThat(me.path("rows").get(0).path("ghost").asBoolean()).isTrue();
    }

    @Test
    void 도로_레이스_일반_랭킹은_일반_등급만() throws Exception {
        Who rich = join("r"), basic = join("s");
        UUID op = UUID.randomUUID();
        db.sql("INSERT INTO business_operations(id, actor_player_id, operation_type, idempotency_key, request_hash, status) VALUES (?, ?, 'TEST', ?, ?, 'COMMITTED')")
                .params(op, rich.id(), op.toString(), "0".repeat(64)).update();
        db.sql("INSERT INTO player_vehicle_models(player_id, model_code, price_paid, business_operation_id) VALUES (?, 'kei-elite', 6400, ?)").params(rich.id(), op).update();
        road(rich, "kei-elite", 1);   // 빠른 최상급
        road(basic, "open-common", 3);
        List<String> std = names(board(basic, "road?course=hongdae&rule=STANDARD&size=50"));
        List<String> open = names(board(basic, "road?course=hongdae&rule=OPEN&size=50"));
        assertThat(std).contains(basic.nickname()).doesNotContain(rich.nickname());
        assertThat(open).contains(basic.nickname(), rich.nickname());
        assertThat(open.indexOf(rich.nickname())).isLessThan(open.indexOf(basic.nickname()));
        JsonNode richRow = board(rich, "road?course=hongdae&rule=OPEN&scope=me").path("rows").get(0);
        assertThat(richRow.path("vehicle").asString()).isNotBlank();
    }

    void road(Who w, String model, long step) throws Exception {
        List<BigDecimal> splits = new ArrayList<>();
        for (int i = 1; i <= 6; i++) splits.add(BigDecimal.valueOf(i * step));
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("raceId", UUID.randomUUID().toString()); m.put("courseId", "hongdae"); m.put("vehicleModelCode", model);
        m.put("finished", true); m.put("finishTime", splits.get(5)); m.put("splits", splits); m.put("returns", 0); m.put("offCourseTime", 0);
        KartTickets.issueRoad(db, w.id(), UUID.fromString((String) m.get("raceId")), "hongdae", splits.get(5));
        Res r = send("POST", "/api/v1/road-races", UUID.randomUUID().toString(), m, w.cookie());
        assertThat(r.status()).as(r.body().toString()).isEqualTo(200);
    }
}
