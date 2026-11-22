package com.ssafy.seoulisland.racing.league;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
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

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 6번 작업 2장: 레이싱 방 다인 생애 (실제 HTTP 회원 여러 명 · PostgreSQL 결과).
 * 입장 → 출발 → 완주 → 결과 → 재도전, 끊김 20초 안 재접속은 같은 자리 · 같은 구간, 20초 넘으면 DNF,
 * 대기실 이탈 · 경주 중 방장 이탈(경주 계속) · 전원 이탈 방 정리, 빈자리 AI(key = ai:slot)는 결과 · 보상에 없음.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class RacingRoomLifecycleTest {
    @LocalServerPort int port;
    @Autowired JdbcClient db;
    @Autowired JsonMapper json;
    @Autowired RacingRoomService rooms;
    final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();

    record Who(UUID id, String cookie, String csrfHeader, String csrfToken) {}
    record Res(int status, JsonNode body) {}

    static final Map<String, Integer> BALANCED = Map.of("topSpeed", 40, "acceleration", 40, "cornering", 40, "braking", 40, "control", 40);

    Res send(String method, String path, Object body, Who who) throws Exception {
        var b = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path)).timeout(Duration.ofSeconds(30)).header("Content-Type", "application/json")
                .method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body)));
        if (who != null) {
            b.header("Cookie", who.cookie());
            b.header(who.csrfHeader(), who.csrfToken());
        }
        var res = http.send(b.build(), HttpResponse.BodyHandlers.ofString());
        return new Res(res.statusCode(), res.body().isBlank() ? json.createObjectNode() : json.readTree(res.body()));
    }

    Who member() throws Exception {
        String uid = "q" + UUID.randomUUID().toString().replace("-", "").substring(0, 7);
        send("POST", "/api/v1/auth/signup", Map.of("loginId", "k" + uid, "password", "testpassword1", "nickname", uid), null);
        var res = http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/auth/login")).header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(Map.of("loginId", "k" + uid, "password", "testpassword1")))).build(), HttpResponse.BodyHandlers.ofString());
        String cookie = res.headers().allValues("Set-Cookie").stream().filter(v -> v.startsWith("SEOULISLAND_SESSION=")).map(v -> v.substring(0, v.indexOf(';'))).findFirst().orElseThrow();
        UUID id = UUID.fromString(json.readTree(res.body()).path("player").path("id").asString());
        var csrf = http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/auth/csrf")).header("Cookie", cookie).GET().build(), HttpResponse.BodyHandlers.ofString());
        JsonNode c = json.readTree(csrf.body());
        db.sql("INSERT INTO racing_xp(player_id, xp) VALUES (?, ?)").params(id, RacingRoomApiTest.UNLOCKED_XP).update();
        return new Who(id, cookie, c.path("headerName").asString(), c.path("token").asString());
    }

    UUID open(Who host, int capacity, boolean aiFill) throws Exception {
        Map<String, Object> body = new HashMap<>(Map.of("kind", "ARCADE", "tier", "silver", "mapId", RacingRoomMatchTest.MAP, "laps", 1,
                "capacity", capacity, "carId", "kart-red", "carKey", "default", "stats", BALANCED));
        body.put("aiFill", aiFill);
        Res r = send("POST", "/api/v1/racing/rooms", body, host);
        assertThat(r.status()).as(r.body().toString()).isEqualTo(200);
        return UUID.fromString(r.body().path("id").asString());
    }

    void enter(UUID room, Who who) throws Exception {
        Res r = send("POST", "/api/v1/racing/rooms/" + room + "/join", Map.of("carId", "kart-blue", "carKey", "default", "stats", BALANCED), who);
        assertThat(r.status()).as(r.body().toString()).isEqualTo(200);
    }

    Res leave(UUID room, Who who) throws Exception {
        return send("POST", "/api/v1/racing/rooms/" + room + "/leave", null, who);
    }

    /** 모두 붙고 준비 · 불러오기 → 신호 → 경주 */
    RacingRoomMatch start(UUID room, Who host, Who... guests) {
        RacingRoomMatch m = rooms.room(room);
        long now = System.currentTimeMillis();
        synchronized (m) {
            m.attach(host.id(), "s-" + host.id(), now);
            for (Who g : guests) { m.attach(g.id(), "s-" + g.id(), now); m.ready(g.id(), true); }
            m.start(host.id(), now);
            m.loaded(host.id(), now);
            for (Who g : guests) m.loaded(g.id(), now);
            m.tick(m.startAt);
        }
        assertThat(m.phase).isEqualTo("racing");
        return m;
    }

    record Step(long t, UUID who, int slot, double[] r) {}

    /** 보고를 시간 순으로 넣는다. 받지 않은 보고 수. */
    int feed(RacingRoomMatch m, List<Step> steps) {
        steps.sort(Comparator.comparingLong(Step::t));
        int snaps = 0;
        for (Step s : steps) {
            RacingRoomMatch.Racer r = m.players.get(s.who());
            if (m.position(s.who(), s.slot(), r.lastSeq + 1, new double[] { s.r()[2], 0, s.r()[3] }, new double[] { 0, 0, 0, 1 },
                    new double[] { s.r()[4], 0, s.r()[5] }, 0, s.t()) != null) snaps++;
            m.tick(s.t());
        }
        return snaps;
    }

    List<Step> lap(RacingRoomMatch m, Who who, long start, double pace) {
        int slot = m.players.get(who.id()).slot;
        List<Step> out = new ArrayList<>();
        for (double[] r : RacingRoomApiTest.drive(m.ref, slot, start, pace, m.laps)) out.add(new Step((long) r[0], who.id(), slot, r));
        return out;
    }

    void settled(RacingRoomMatch m, int rows) throws InterruptedException {
        rooms.settle(m);
        long until = System.currentTimeMillis() + 10_000;
        while (m.results.size() < rows && System.currentTimeMillis() < until) Thread.sleep(50);
        assertThat(m.results).hasSize(rows);
    }

    int saved(UUID room) {
        return db.sql("SELECT count(*) FROM racing_results WHERE room_id=?").param(room).query(Integer.class).single();
    }

    @Test
    void 두_명과_AI_가_달리고_결과_뒤_재도전_AI_는_결과_보상에_없다() throws Exception {
        Who a = member(), b = member();
        UUID first = open(a, 4, true);
        enter(first, b);
        RacingRoomMatch m = start(first, a, b);
        assertThat(m.ai).hasSize(2);
        List<Step> steps = new ArrayList<>(lap(m, a, m.startAt, 1.05));
        steps.addAll(lap(m, b, m.startAt, 1.2));
        assertThat(feed(m, steps)).isZero();
        // 아무도 운전하지 않는 AI: 사람이 다 들어온 뒤 BOT_GRACE_MS 를 기다렸다가 미완주로 끝 (2026-11-22)
        assertThat(m.phase).isEqualTo("racing");
        synchronized (m) { m.tick(m.humansDoneAt + RacingRoomMatch.BOT_GRACE_MS); }
        assertThat(m.phase).isEqualTo("finished");
        assertThat(m.players.get(a.id()).rank).isEqualTo(1);
        settled(m, 2);
        assertThat(m.results.keySet()).containsExactlyInAnyOrder(a.id().toString(), b.id().toString()).noneMatch(k -> k.startsWith("ai:"));
        assertThat(m.ai).allMatch(r -> r.key().startsWith("ai:") && r.dnf);
        assertThat(saved(first)).isEqualTo(2);
        // ai_count 열은 "상대 차 수" (field - 1, RacingRoomApiTest 와 같음): 사람 1 + AI 2
        assertThat(db.sql("SELECT ai_count FROM racing_results WHERE room_id=? AND player_id=?").params(first, a.id()).query(Integer.class).single()).isEqualTo(3);
        // AI 몫 경험치 · 보상 줄 없음: 이 판 경험치는 사람 두 명만
        assertThat(db.sql("SELECT count(DISTINCT player_id) FROM racing_results WHERE room_id=?").param(first).query(Integer.class).single()).isEqualTo(2);

        // 재도전: 끝난 방에서 바로 새 방 (b 방장, AI 없음)
        UUID again = open(b, 2, false);
        enter(again, a);
        RacingRoomMatch m2 = start(again, b, a);
        List<Step> s2 = new ArrayList<>(lap(m2, a, m2.startAt, 1.3));
        s2.addAll(lap(m2, b, m2.startAt, 1.1));
        assertThat(feed(m2, s2)).isZero();
        settled(m2, 2);
        assertThat(m2.players.get(b.id()).rank).isEqualTo(1);
        assertThat(db.sql("SELECT count(*) FROM racing_results WHERE player_id=?").param(a.id()).query(Integer.class).single()).isEqualTo(2);
    }

    @Test
    void 끊겨도_20초_안에_다시_붙으면_같은_자리_같은_구간으로_이어서_완주() throws Exception {
        Who a = member(), b = member();
        UUID room = open(a, 2, false);
        enter(room, b);
        RacingRoomMatch m = start(room, a, b);
        int slot = m.players.get(b.id()).slot;
        List<Step> bs = lap(m, b, m.startAt, 1.2);
        int half = bs.size() / 2;
        long cut = bs.get(half - 1).t();
        feed(m, new ArrayList<>(bs.subList(0, half)));
        int splits = m.players.get(b.id()).splits.size();
        assertThat(splits).isPositive();
        m.detach(b.id(), "s-" + b.id(), cut);
        m.tick(cut + 10_000);
        assertThat(m.players.get(b.id()).dnf).isFalse();
        m.attach(b.id(), "s-again", cut + 10_000);
        assertThat(m.players.get(b.id()).slot).isEqualTo(slot);
        assertThat(m.players.get(b.id()).splits).hasSize(splits);
        List<Step> rest = new ArrayList<>();
        for (Step s : bs.subList(half, bs.size())) rest.add(new Step(s.t() + 10_000, s.who(), s.slot(), s.r()));
        rest.addAll(lap(m, a, m.startAt, 1.05));
        assertThat(feed(m, rest)).isZero();
        assertThat(m.players.get(b.id()).finished).isTrue();
        assertThat(m.phase).isEqualTo("finished");
        settled(m, 2);
        assertThat(m.results.get(b.id().toString()).get("dnf")).isEqualTo(false);
    }

    @Test
    void 끊기고_20초가_지나면_DNF_다시_붙을_수_없다() throws Exception {
        Who a = member(), b = member();
        UUID room = open(a, 2, false);
        enter(room, b);
        RacingRoomMatch m = start(room, a, b);
        m.detach(b.id(), "s-" + b.id(), m.startAt + 500);
        m.tick(m.startAt + 500 + RacingRoomMatch.RECONNECT_MS + 1);
        assertThat(m.players.get(b.id()).dnf).isTrue();
        assertThatThrownBy(() -> m.attach(b.id(), "late", m.startAt + 25_000)).hasMessageContaining("재접속");
        assertThat(feed(m, lap(m, a, m.startAt + 21_000, 1.05))).isZero();
        assertThat(m.phase).isEqualTo("finished");
        settled(m, 2);
        assertThat(m.results.get(b.id().toString()).get("dnf")).isEqualTo(true);
        assertThat(db.sql("SELECT dnf FROM racing_results WHERE room_id=? AND player_id=?").params(room, b.id()).query(Boolean.class).single()).isTrue();
    }

    @Test
    void 대기실_이탈_경주중_방장_이탈은_계속_전원_이탈은_방_정리() throws Exception {
        Who a = member(), b = member(), c = member();
        UUID room = open(a, 4, true);
        enter(room, b);
        enter(room, c);
        assertThat(leave(room, c).status()).isLessThan(300);
        assertThat(send("GET", "/api/v1/racing/rooms/me", null, c).status()).isEqualTo(204);
        assertThat(rooms.room(room).racers()).hasSize(2);
        RacingRoomMatch m = start(room, a, b);
        // 방장 a 가 경주 중 나감 → a DNF · a 브라우저가 몰던 AI 도 DNF, b 는 계속 달려 완주
        assertThat(leave(room, a).status()).isLessThan(300);
        assertThat(m.players.get(a.id()).dnf).isTrue();
        assertThat(m.ai).allMatch(r -> r.dnf);
        assertThat(m.phase).isEqualTo("racing");
        assertThat(feed(m, lap(m, b, m.startAt, 1.2))).isZero();
        assertThat(m.phase).isEqualTo("finished");
        assertThat(m.players.get(b.id()).rank).isEqualTo(1);
        settled(m, 2);
        assertThat(m.results.keySet()).noneMatch(k -> k.startsWith("ai:"));
        // 남은 b 도 나가면 다음 tick 에 방이 닫힌다
        assertThat(leave(room, b).status()).isLessThan(300);
        rooms.tick();
        assertThatThrownBy(() -> rooms.room(room)).isInstanceOf(RacingLeagueException.class);
        assertThat(send("GET", "/api/v1/racing/rooms/me", null, b).status()).isEqualTo(204);
    }
}
