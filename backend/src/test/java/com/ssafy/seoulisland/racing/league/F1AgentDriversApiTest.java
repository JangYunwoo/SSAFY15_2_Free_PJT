package com.ssafy.seoulisland.racing.league;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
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

import com.ssafy.seoulisland.agent.AgentAccounts;
import com.ssafy.seoulisland.game.xp.F1RaceXp;
import com.ssafy.seoulisland.support.PostgresInitializer;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** F1 "AI로 채우기" = 에이전트: 받아 간 회원만 판에 넣기 · 방장이 보낸 에이전트 순위 기록 · 경험치 · 쉬는 시간. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class F1AgentDriversApiTest {
    @LocalServerPort int port;
    @Autowired JdbcClient db;
    @Autowired JsonMapper json;
    @Autowired RacingAgentDrivers drivers;
    @Autowired AgentAccounts agentAccounts;
    @Autowired F1RaceXp f1Xp;
    final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();

    record Who(UUID id, String nick, String loginId, String cookie, String csrfHeader, String csrfToken) {}
    record Res(int status, JsonNode body) {}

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

    Who join() throws Exception {
        String uid = "a" + UUID.randomUUID().toString().replace("-", "").substring(0, 7);
        String login = "k" + uid;
        send("POST", "/api/v1/auth/signup", Map.of("loginId", login, "password", "testpassword1", "nickname", uid), null);
        var res = http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/auth/login")).header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(Map.of("loginId", login, "password", "testpassword1")))).build(), HttpResponse.BodyHandlers.ofString());
        String cookie = res.headers().allValues("Set-Cookie").stream().filter(v -> v.startsWith("SEOULISLAND_SESSION=")).map(v -> v.substring(0, v.indexOf(';'))).findFirst().orElseThrow();
        UUID id = UUID.fromString(json.readTree(res.body()).path("player").path("id").asString());
        var csrf = http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/auth/csrf")).header("Cookie", cookie).GET().build(), HttpResponse.BodyHandlers.ofString());
        JsonNode c = json.readTree(csrf.body());
        return new Who(id, uid, login, cookie, c.path("headerName").asString(), c.path("token").asString());
    }

    /** 에이전트 계정 (카드가 있는 회원) */
    Who agent() throws Exception {
        Who a = join();
        db.sql("INSERT INTO agent_cards(login_id,nickname,card) VALUES (?,?,CAST('{}' AS jsonb))").params(a.loginId(), a.nick()).update();
        return a;
    }

    UUID race(Who host, String track, int laps, List<UUID> agents) throws Exception {
        Map<String, Object> b = new HashMap<>();
        b.put("trackId", track);
        b.put("laps", laps);
        b.put("hostPeerId", "solo");
        b.put("agents", agents);
        Res r = send("POST", "/api/v1/racing/f1/races", b, host);
        assertThat(r.status()).as(r.body().toString()).isEqualTo(200);
        return UUID.fromString(r.body().path("raceId").asString());
    }

    void startedAgo(UUID race, int seconds) {
        db.sql("UPDATE f1_races SET created_at = now() - make_interval(secs => ?) WHERE id=?").params(seconds, race).update();
    }

    Res lap(Who who, UUID race, String key, String lap) throws Exception {
        return send("POST", "/api/v1/racing/f1/races/" + race + "/laps", Map.of("source", "SELF", "peerId", "solo", "lapKey", key, "lap", new BigDecimal(lap)), who);
    }

    Res finish(Who host, UUID race, List<Map<String, Object>> agents) throws Exception {
        return send("POST", "/api/v1/racing/f1/races/" + race + "/finish", agents == null ? null : Map.of("agents", agents), host);
    }

    int agentEntries(UUID race) {
        return db.sql("SELECT count(*) FROM f1_race_entries WHERE race_id=? AND agent").param(race).query(Integer.class).single();
    }

    @Test
    void 에이전트_받기는_에이전트만_주고_그_회원에게_묶는다() throws Exception {
        Who me = join();
        agent();
        Res none = send("GET", "/api/v1/racing/agent-drivers?count=0", null, me);
        assertThat(none.status()).isEqualTo(200);
        assertThat(none.body().path("drivers").size()).isZero();
        Res got = send("GET", "/api/v1/racing/agent-drivers?count=2", null, me);
        assertThat(got.status()).as(got.body().toString()).isEqualTo(200);
        assertThat(got.body().path("drivers").size()).isBetween(1, 2);
        for (JsonNode d : got.body().path("drivers")) {
            UUID id = UUID.fromString(d.path("id").asString());
            assertThat(agentAccounts.isAgent(id)).isTrue();
            assertThat(d.path("name").asString()).isNotBlank();
            assertThat(db.sql("SELECT holder_id FROM racing_agent_turns WHERE player_id=?").param(id).query(UUID.class).single()).isEqualTo(me.id());
        }
        // 상한 21
        assertThat(send("GET", "/api/v1/racing/agent-drivers?count=99", null, me).body().path("drivers").size()).isLessThanOrEqualTo(RacingAgentDrivers.MAX_COUNT);
    }

    @Test
    void 받아_가지_않은_계정은_판에_넣지_않는다() throws Exception {
        Who host = join(), other = join(), human = join();
        Who a = agent();
        // 사람 계정 · 남이 받아 간 에이전트 → 판은 만들어지지만 에이전트 자리는 없다
        assertThat(agentEntries(race(host, "monza", 3, List.of(human.id())))).isZero();
        assertThat(drivers.lease(a.id(), other.id(), Instant.now(), RacingAgentDrivers.FETCH_LEASE)).isTrue();
        assertThat(agentEntries(race(host, "monza", 3, List.of(a.id())))).isZero();
        // 이미 묶인 에이전트는 다른 회원이 못 묶는다
        assertThat(drivers.lease(a.id(), host.id(), Instant.now(), RacingAgentDrivers.FETCH_LEASE)).isFalse();
    }

    @Test
    void 방장이_보낸_에이전트_순위를_기록하고_경험치를_주고_쉬게_한다() throws Exception {
        Who host = join();
        Who a = agent(), b = agent();
        assertThat(drivers.lease(a.id(), host.id(), Instant.now(), RacingAgentDrivers.FETCH_LEASE)).isTrue();
        assertThat(drivers.lease(b.id(), host.id(), Instant.now(), RacingAgentDrivers.FETCH_LEASE)).isTrue();
        UUID race = race(host, "monza", 3, List.of(a.id(), b.id()));
        assertThat(agentEntries(race)).isEqualTo(2);
        startedAgo(race, 400);
        String key = "best:f1-ferrari:monza";
        for (int i = 0; i < 3; i++) assertThat(lap(host, race, key, "98.000").body().path("verified").asBoolean()).isTrue();
        Res done = finish(host, race, List.of(
                Map.of("playerId", a.id(), "position", 1, "finished", true, "time", 290),
                Map.of("playerId", b.id(), "position", 1, "finished", true), // 겹친 순위 → 미완주
                Map.of("playerId", UUID.randomUUID(), "position", 3, "finished", true)));
        assertThat(done.status()).as(done.body().toString()).isEqualTo(200);
        // 사람 결과는 그대로 (혼자 = 1위), 에이전트 줄은 응답에 없음
        assertThat(done.body().size()).isEqualTo(1);
        assertThat(done.body().get(0).path("position").asInt()).isEqualTo(1);
        record Row(boolean finished, Integer position, BigDecimal total, int points, int finishers) {}
        Row ra = db.sql("SELECT finished, position, total_time, points, finishers FROM f1_race_results WHERE race_id=? AND player_id=? AND agent")
                .params(race, a.id()).query((rs, i) -> new Row(rs.getBoolean(1), (Integer) rs.getObject(2, Integer.class), rs.getBigDecimal(3), rs.getInt(4), rs.getInt(5))).single();
        assertThat(ra.finished()).isTrue();
        assertThat(ra.position()).isEqualTo(1);
        assertThat(ra.total()).isEqualByComparingTo("290");
        assertThat(ra.points()).isZero();
        assertThat(ra.finishers()).isEqualTo(2);
        assertThat(db.sql("SELECT finished FROM f1_race_results WHERE race_id=? AND player_id=?").params(race, b.id()).query(Boolean.class).single()).isFalse();
        // 판이 끝나면 쉬는 시간 (다시 못 받음)
        assertThat(db.sql("SELECT count(*) FROM racing_agent_turns WHERE player_id IN (?, ?) AND leased_until IS NULL AND cooldown_until > now()")
                .params(a.id(), b.id()).query(Integer.class).single()).isEqualTo(2);
        assertThat(drivers.lease(a.id(), host.id(), Instant.now(), RacingAgentDrivers.FETCH_LEASE)).isFalse();
        // 굳은 판 경험치: 에이전트도 사람처럼
        f1Xp.grantSettled(Instant.now().plusSeconds(30));
        assertThat(db.sql("SELECT xp FROM game_xp_grants WHERE source_type=? AND source_id=? AND player_id=?")
                .params(F1RaceXp.SOURCE, race.toString(), a.id()).query(Integer.class).single()).isPositive();
    }

    @Test
    void 바로_끝낸_판의_에이전트_순위는_받지_않는다() throws Exception {
        Who host = join();
        Who a = agent();
        assertThat(drivers.lease(a.id(), host.id(), Instant.now(), RacingAgentDrivers.FETCH_LEASE)).isTrue();
        UUID race = race(host, "monza", 3, List.of(a.id()));
        Res done = finish(host, race, List.of(Map.of("playerId", a.id(), "position", 1, "finished", true)));
        assertThat(done.status()).isEqualTo(200);
        assertThat(db.sql("SELECT finished FROM f1_race_results WHERE race_id=? AND player_id=?").params(race, a.id()).query(Boolean.class).single()).isFalse();
    }
}
