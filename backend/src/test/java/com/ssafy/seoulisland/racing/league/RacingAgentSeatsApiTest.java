package com.ssafy.seoulisland.racing.league;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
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
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.support.PostgresInitializer;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 레이싱 센터 혼자 하기 AI 자리 = 에이전트: 서버가 앉히고, 서버 AI 기록으로 순위 · 경험치를 남기고, 쉬게 한다. 결과 상한 · 절반. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class RacingAgentSeatsApiTest {
    @LocalServerPort int port;
    @Autowired JdbcClient db;
    @Autowired JsonMapper json;
    @Autowired RacingAgentResults results;
    @Autowired PlatformTransactionManager txManager;
    final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();

    record Who(UUID id, String nick, String loginId, String cookie, String csrfHeader, String csrfToken) {}
    record Res(int status, JsonNode body) {}

    static final Map<String, Integer> BALANCED = Map.of("topSpeed", 40, "acceleration", 40, "cornering", 40, "braking", 40, "control", 40);
    static final double[] NAMSAN = { 8.28, 8.18, 14.42, 11.38, 11.18, 13.53, 12.59, 11.81 };

    Res send(String method, String path, Object body, Who who, String key) throws Exception {
        var b = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path)).timeout(Duration.ofSeconds(30)).header("Content-Type", "application/json")
                .method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body)));
        if (who != null) {
            b.header("Cookie", who.cookie());
            b.header(who.csrfHeader(), who.csrfToken());
        }
        if (key != null) b.header("Idempotency-Key", key);
        var res = http.send(b.build(), HttpResponse.BodyHandlers.ofString());
        return new Res(res.statusCode(), res.body().isBlank() ? json.createObjectNode() : json.readTree(res.body()));
    }

    Who join() throws Exception {
        String uid = "g" + UUID.randomUUID().toString().replace("-", "").substring(0, 7);
        String login = "k" + uid;
        send("POST", "/api/v1/auth/signup", Map.of("loginId", login, "password", "testpassword1", "nickname", uid), null, null);
        var res = http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/auth/login")).header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(Map.of("loginId", login, "password", "testpassword1")))).build(), HttpResponse.BodyHandlers.ofString());
        String cookie = res.headers().allValues("Set-Cookie").stream().filter(v -> v.startsWith("SEOULISLAND_SESSION=")).map(v -> v.substring(0, v.indexOf(';'))).findFirst().orElseThrow();
        UUID id = UUID.fromString(json.readTree(res.body()).path("player").path("id").asString());
        var csrf = http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/auth/csrf")).header("Cookie", cookie).GET().build(), HttpResponse.BodyHandlers.ofString());
        JsonNode c = json.readTree(csrf.body());
        db.sql("INSERT INTO racing_xp(player_id, xp) VALUES (?, 250) ON CONFLICT DO NOTHING").param(id).update();
        return new Who(id, uid, login, cookie, c.path("headerName").asString(), c.path("token").asString());
    }

    Who agent() throws Exception {
        Who a = join();
        db.sql("INSERT INTO agent_cards(login_id,nickname,card) VALUES (?,?,CAST('{}' AS jsonb))").params(a.loginId(), a.nick()).update();
        return a;
    }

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

    @Test
    void AI_자리에_에이전트가_앉고_서버_기록으로_결과와_경험치를_남긴다() throws Exception {
        Who me = join();
        agent();
        agent();
        UUID raceId = UUID.randomUUID();
        Map<String, Object> ticket = Map.of("raceId", raceId, "tier", "gold", "carId", "gt4-strada-red", "carKey", "default", "stats", BALANCED,
                "mapId", "seoul-namsan", "laps", 3, "aiCount", 5);
        Res s = send("POST", "/api/v1/racing/races/start", ticket, me, null);
        assertThat(s.status()).as(s.body().toString()).isEqualTo(200);
        JsonNode agents = s.body().path("agents");
        assertThat(agents.size()).isBetween(1, 5);
        List<UUID> seated = new ArrayList<>();
        JsonNode ai = s.body().path("ai");
        for (int i = 0; i < agents.size(); i++) {
            assertThat(ai.get(i).path("agent").asString()).isEqualTo(agents.get(i).path("id").asString());
            assertThat(ai.get(i).path("name").asString()).isEqualTo(agents.get(i).path("name").asString());
            seated.add(UUID.fromString(agents.get(i).path("id").asString()));
        }
        // 같은 판 재요청 = 같은 에이전트
        assertThat(send("POST", "/api/v1/racing/races/start", ticket, me, null).body().path("agents").size()).isEqualTo(agents.size());
        db.sql("UPDATE racing_race_tickets SET started_at = started_at - interval '10 minutes' WHERE race_id=?").param(raceId).update();
        var sp = splits(3, 1.1);
        Res r = send("POST", "/api/v1/racing/races", Map.of("raceId", raceId, "dnf", false, "finishRank", 1, "finishTime", sp.get(sp.size() - 1).get("t"), "splits", sp), me, "k-" + raceId);
        assertThat(r.status()).as(r.body().toString()).isEqualTo(200);
        BigDecimal mine = r.body().path("finishTime").decimalValue();
        for (int i = 0; i < seated.size(); i++) {
            UUID a = seated.get(i);
            BigDecimal t = ai.get(i).path("time").decimalValue();
            int place = 1;
            for (JsonNode o : ai) if (o.path("time").decimalValue().compareTo(t) < 0) place++;
            if (mine.compareTo(t) < 0) place++;
            Integer saved = db.sql("SELECT place FROM racing_agent_results WHERE race_id=? AND player_id=? AND source='SOLO'").params(raceId, a).query(Integer.class).single();
            assertThat(saved).isEqualTo(place);
            assertThat(db.sql("SELECT count(*) FROM racing_xp WHERE player_id=?").param(a).query(Integer.class).single()).isEqualTo(1);
            assertThat(db.sql("SELECT cooldown_until > now() AND leased_until IS NULL FROM racing_agent_turns WHERE player_id=?").param(a).query(Boolean.class).single()).isTrue();
        }
        // 사람 기록표 · 랭킹에는 에이전트가 없다
        assertThat(db.sql("SELECT count(*) FROM racing_results WHERE race_id=?").param(raceId).query(Integer.class).single()).isEqualTo(1);
    }

    int rec(TransactionTemplate tx, RacingAgentResults.Entry e) {
        Integer n = tx.execute(st -> results.record(e));
        return n == null ? -1 : n;
    }

    @Test
    void 에이전트_결과는_한_번만이고_가상_경주는_절반_혼자_하기는_하루_상한() throws Exception {
        Who a = agent();
        TransactionTemplate tx = new TransactionTemplate(txManager);
        UUID race = UUID.randomUUID();
        var first = new RacingAgentResults.Entry(a.id(), race, RacingAgentResults.SOLO, "gold", "seoul-namsan", 3, 1, 4, true, new BigDecimal("300"), false);
        assertThat(rec(tx, first)).isEqualTo(10);
        assertThat(rec(tx, first)).isZero(); // 같은 판 두 번
        // 가상 경주 1위 = 10점의 절반
        var virtual = new RacingAgentResults.Entry(a.id(), UUID.randomUUID(), RacingAgentResults.VIRTUAL, "gold", "seoul-namsan", 3, 1, 4, true, new BigDecimal("300"), true);
        assertThat(rec(tx, virtual)).isEqualTo(5);
        // 하루 상한 60 (혼자 하기 + 가상 경주)
        int total = 15;
        for (int i = 0; i < 10; i++) {
            var e = new RacingAgentResults.Entry(a.id(), UUID.randomUUID(), RacingAgentResults.SOLO, "gold", "seoul-namsan", 3, 1, 4, true, new BigDecimal("300"), false);
            total += rec(tx, e);
        }
        assertThat(total).isEqualTo(RacingXpService.SOLO_DAILY_CAP);
        // 방 결과는 상한 없음 (사람 방처럼)
        var room = new RacingAgentResults.Entry(a.id(), UUID.randomUUID(), RacingAgentResults.ROOM, "gold", "seoul-namsan", 3, 2, 4, true, new BigDecimal("300"), false);
        assertThat(rec(tx, room)).isEqualTo(9);
    }
}
