package com.ssafy.seoulisland.minigame;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.support.PostgresInitializer;

import io.micrometer.core.instrument.MeterRegistry;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** S9: 섬 미니게임 판 티켓 · 최소 시간 · 초당 점수 · 서버 코인 · 하루 한도 · 옛 클라이언트 유예 (실제 HTTP · PostgreSQL). */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class GameTicketApiTest {
    @LocalServerPort int port;
    @Autowired JdbcClient db;
    @Autowired JsonMapper json;
    @Autowired MinigameService service;
    @Autowired MeterRegistry meters;
    final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();

    record Who(UUID id, String cookie, String csrfHeader, String csrfToken) {}
    record Res(int status, JsonNode body) {}

    Who me;

    @BeforeEach
    void join() throws Exception {
        String uid = "g" + UUID.randomUUID().toString().replace("-", "").substring(0, 7);
        send("POST", "/api/v1/auth/signup", Map.of("loginId", "k" + uid, "password", "testpassword1", "nickname", uid), null);
        var res = http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/auth/login")).header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(Map.of("loginId", "k" + uid, "password", "testpassword1")))).build(), HttpResponse.BodyHandlers.ofString());
        String cookie = res.headers().allValues("Set-Cookie").stream().filter(v -> v.startsWith("SEOULISLAND_SESSION=")).map(v -> v.substring(0, v.indexOf(';'))).findFirst().orElseThrow();
        UUID id = UUID.fromString(json.readTree(res.body()).path("player").path("id").asString());
        var csrf = http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/auth/csrf")).header("Cookie", cookie).GET().build(), HttpResponse.BodyHandlers.ofString());
        JsonNode c = json.readTree(csrf.body());
        me = new Who(id, cookie, c.path("headerName").asString(), c.path("token").asString());
        db.sql("UPDATE players SET coin_balance = 100 WHERE id = ?").param(id).update();
    }

    @AfterEach
    void resetGrace() {
        service.setLegacyUntil(LocalDate.of(2026, 11, 1));
    }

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

    UUID start(String game) throws Exception {
        Res r = send("POST", "/api/v1/games/" + game + "/start", null, me);
        assertThat(r.status()).as(r.body().toString()).isEqualTo(200);
        assertThat(r.body().path("seed").asLong()).isNotZero();
        return UUID.fromString(r.body().path("ticketId").asString());
    }

    @Test
    void cameraGameRecordsSelectedInputMode() throws Exception {
        Res r = send("POST", "/api/v1/games/kpop/start", Map.of("inputMode", "MEDIAPIPE"), me);
        assertThat(r.status()).as(r.body().toString()).isEqualTo(200);
        UUID ticket = UUID.fromString(r.body().path("ticketId").asString());
        assertThat(db.sql("SELECT input_mode FROM minigame_runs WHERE id=?").param(ticket).query(String.class).single())
                .isEqualTo("MEDIAPIPE");
    }

    UUID start(String game, String inputMode) throws Exception {
        Res r = send("POST", "/api/v1/games/" + game + "/start", Map.of("inputMode", inputMode), me);
        assertThat(r.status()).as(r.body().toString()).isEqualTo(200);
        return UUID.fromString(r.body().path("ticketId").asString());
    }

    @Test
    void 클라이언트가_선언한_입력_모드는_보상에_영향주지_않는다() throws Exception {
        UUID hand = start("fruit", "MEDIAPIPE");
        age(hand, 50);
        Res r = submit("fruit", hand, 120, null);
        assertThat(r.body().path("coins").asLong()).isEqualTo(120);
        assertThat(r.body().path("message").isNull()).isTrue();

        UUID keyboard = start("fruit", "KEYBOARD");
        age(keyboard, 50);
        assertThat(submit("fruit", keyboard, 120, null).body().path("coins").asLong()).isEqualTo(120);
        assertThat(balance()).isEqualTo(100 + 120 + 120);
    }

    @Test
    void 끝까지_해_본_게임만_played_에_나온다() throws Exception {
        UUID done = start("kpop", "KEYBOARD");
        age(done, 60);
        submit("kpop", done, 10, null);
        start("parade", "MEDIAPIPE"); // 아직 열린 판
        start("fruit", "MEDIAPIPE"); // parade 판은 ABANDONED 로 닫힘 → 해 본 판 아님
        Res r = send("GET", "/api/v1/games/played", null, me);
        assertThat(r.status()).isEqualTo(200);
        assertThat(r.body().path("games").toString()).isEqualTo("[\"kpop\"]");
    }

    /** 티켓을 받은 지 seconds 초 지난 것처럼 */
    void age(UUID ticket, int seconds) {
        db.sql("UPDATE minigame_runs SET started_at = started_at - make_interval(secs => ?) WHERE id=?").params(seconds, ticket).update();
    }

    Res submit(String game, UUID ticket, int score, Integer coins) throws Exception {
        Map<String, Object> body = new HashMap<>();
        if (ticket != null) body.put("ticketId", ticket);
        body.put("score", score);
        if (coins != null) body.put("coins", coins);
        Res r = send("POST", "/api/v1/games/" + game + "/results", body, me);
        assertThat(r.status()).as(r.body().toString()).isEqualTo(200);
        return r;
    }

    long balance() {
        return db.sql("SELECT coin_balance FROM players WHERE id=?").param(me.id()).query(Long.class).single();
    }

    @Test
    void constructionCompletesAwardsAndReplaysOnce() throws Exception {
        UUID ticket=start("construction", "KEYBOARD");
        age(ticket,100);
        var body=Map.of("ticketId",ticket,"score",415,"construction",Map.of("perfect",10,"good",3,"misses",0,"jobs",3));
        Res result=send("POST","/api/v1/games/construction/results",body,me);
        assertThat(result.status()).as(result.body().toString()).isEqualTo(200);
        assertThat(result.body().path("accepted").asBoolean()).isTrue();
        assertThat(result.body().path("coins").asInt()).isEqualTo(415);
        assertThat(balance()).isEqualTo(515);
        Res replay=send("POST","/api/v1/games/construction/results",body,me);
        assertThat(replay.body().path("reason").asString()).isEqualTo("replay");
        assertThat(balance()).isEqualTo(515);
        Res progress=send("GET","/api/v1/me/games/construction/progress",null,me);
        assertThat(progress.body().path("xp").asInt()).isEqualTo(150);
        assertThat(progress.body().path("plays").asInt()).isEqualTo(1);
    }

    @Test void constructionGoodClearsReachMaximumInSevenRunsWithoutDailyReduction() throws Exception {
        verifyConstructionPace(false,7,700);
    }

    @Test void constructionPerfectClearsReachMaximumInFiveRuns() throws Exception {
        verifyConstructionPace(true,5,705);
    }

    private void verifyConstructionPace(boolean perfect,int clears,int expectedXp) throws Exception {
        int xp=0;
        for(int run=1;run<=clears;run++) {
            int jobs=ConstructionResults.jobs(xp),p=perfect?jobs*3+1:0,g=jobs*4+1-p;
            var details=new ConstructionResults.Details(p,g,0,jobs);
            UUID ticket=start("construction","KEYBOARD");age(ticket,100);
            Res result=send("POST","/api/v1/games/construction/results",Map.of("ticketId",ticket,"score",ConstructionResults.coins(details),"construction",details),me);
            assertThat(result.body().path("accepted").asBoolean()).as(result.body().toString()).isTrue();
            xp+=100+p*5;
            Res progress=send("GET","/api/v1/me/games/construction/progress",null,me);
            assertThat(progress.body().path("xp").asInt()).isEqualTo(xp);
            assertThat(progress.body().path("plays").asInt()).isEqualTo(run);
            if(run==1)assertThat(ConstructionResults.jobs(xp)).isEqualTo(3);
            if(run==2)assertThat(ConstructionResults.jobs(xp)).isEqualTo(2);
            if(run<clears)assertThat(ConstructionResults.jobs(xp)).isGreaterThan(1);
        }
        assertThat(xp).isEqualTo(expectedXp);
        assertThat(ConstructionResults.jobs(xp)).isEqualTo(1);
    }

    @Test
    void constructionRejectsIncorrectSummaryWithoutCoinsOrMastery() throws Exception {
        assertThat(send("POST","/api/v1/games/construction/results",Map.of("score",415),me).status()).isEqualTo(400);
        for(var details:java.util.List.of(Map.of("perfect",10,"good",3,"misses",0,"jobs",3),Map.of("perfect",7,"good",2,"misses",0,"jobs",2))) {
            UUID ticket=start("construction");age(ticket,100);
            Res result=send("POST","/api/v1/games/construction/results",Map.of("ticketId",ticket,"score",450,"construction",details),me);
            assertThat(result.body().path("accepted").asBoolean()).isFalse();
            assertThat(result.body().path("reason").asString()).isEqualTo("invalid_construction");
        }
        assertThat(balance()).isEqualTo(100);
        assertThat(send("GET","/api/v1/me/games/construction/progress",null,me).body().path("xp").asInt()).isZero();
    }

    double rejected(String game, String reason) {
        var c = meters.find(MinigameService.REJECTED_METRIC).tags("game", game, "reason", reason).counter();
        return c == null ? 0 : c.count();
    }

    @Test
    void 티켓_판은_서버가_점수로_코인을_계산하고_화면이_보낸_코인은_무시한다() throws Exception {
        UUID t = start("fruit");
        age(t, 50);
        Res r = submit("fruit", t, 120, 99999);
        assertThat(r.body().path("accepted").asBoolean()).isTrue();
        assertThat(r.body().path("coins").asLong()).isEqualTo(120);
        assertThat(r.body().path("best").asInt()).isEqualTo(120);
        assertThat(r.body().path("newBest").asBoolean()).isTrue();
        assertThat(balance()).isEqualTo(220);
        assertThat(db.sql("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='GAME_REWARD' AND amount=120").param(me.id())
                .query(Long.class).single()).isEqualTo(1);
    }

    @Test
    void 인정한_판만_게임_경험치가_쌓이고_내_진행에_보인다() throws Exception {
        UUID t = start("fruit");
        age(t, 120); // 분당 상한(9) 아래로 16 을 다 받을 만큼
        submit("fruit", t, 120, null);
        submit("fruit", t, 120, null); // 재전송: 다시 안 쌓임
        UUID fast = start("fruit");
        submit("fruit", fast, 120, null); // too_fast 거절: 경험치 없음
        Res one = send("GET", "/api/v1/me/games/fruit/progress", null, me);
        assertThat(one.status()).as(one.body().toString()).isEqualTo(200);
        assertThat(one.body().path("xp").asInt()).isEqualTo(16);
        assertThat(one.body().path("plays").asInt()).isEqualTo(1);
        assertThat(one.body().path("best").asInt()).isEqualTo(120);
        assertThat(one.body().path("tier").asString()).isEqualTo("BRONZE");
        assertThat(one.body().path("nextMilestone").path("level").asInt()).isEqualTo(10);
        Res all = send("GET", "/api/v1/me/games/progress", null, me);
        assertThat(all.status()).isEqualTo(200);
        assertThat(all.body().path("items").size()).isGreaterThan(20);
        assertThat(send("GET", "/api/v1/me/games/nope/progress", null, me).status()).isEqualTo(400);
        assertThat(send("GET", "/api/v1/me/games/progress", null, null).status()).isEqualTo(401);
    }

    @Test
    void 한_티켓은_한_번만_같은_점수_재전송은_처음_결과() throws Exception {
        UUID t = start("bug");
        age(t, 45);
        assertThat(submit("bug", t, 80, null).body().path("coins").asLong()).isEqualTo(80);
        Res again = submit("bug", t, 80, null);
        assertThat(again.body().path("accepted").asBoolean()).isTrue();
        assertThat(again.body().path("reason").asString()).isEqualTo("replay");
        assertThat(balance()).isEqualTo(180);
        double before = rejected("bug", "used");
        Res other = submit("bug", t, 90, null);
        assertThat(other.body().path("accepted").asBoolean()).isFalse();
        assertThat(other.body().path("reason").asString()).isEqualTo("used");
        assertThat(other.body().path("coins").asLong()).isZero();
        assertThat(other.body().path("message").asString()).isNotBlank();
        assertThat(rejected("bug", "used")).isEqualTo(before + 1);
        assertThat(balance()).isEqualTo(180);
    }

    @Test
    void 남의_티켓_다른_게임_티켓_새_판에_밀린_티켓은_거절() throws Exception {
        UUID fish = start("fish");
        age(fish, 80);
        assertThat(submit("fruit", fish, 10, null).body().path("reason").asString()).isEqualTo("bad_ticket");
        assertThat(submit("fish", UUID.randomUUID(), 10, null).body().path("reason").asString()).isEqualTo("bad_ticket");
        start("fruit"); // 새 판을 열면 남은 티켓은 닫힘
        assertThat(submit("fish", fish, 10, null).body().path("reason").asString()).isEqualTo("abandoned");
    }

    @Test
    void 오래된_티켓은_거절() throws Exception {
        UUID t = start("fruit");
        age(t, 31 * 60);
        Res r = submit("fruit", t, 10, null);
        assertThat(r.body().path("reason").asString()).isEqualTo("expired");
        assertThat(db.sql("SELECT status FROM minigame_runs WHERE id=?").param(t).query(String.class).single()).isEqualTo("REJECTED");
    }

    @Test
    void 최소_시간보다_빨리_끝낸_판은_거절() throws Exception {
        UUID t = start("fish"); // 75초 고정 → 최소 60초
        age(t, 30);
        Res r = submit("fish", t, 40, null);
        assertThat(r.body().path("accepted").asBoolean()).isFalse();
        assertThat(r.body().path("reason").asString()).isEqualTo("too_fast");
        assertThat(balance()).isEqualTo(100);
        UUID ok = start("fish");
        age(ok, 78);
        assertThat(submit("fish", ok, 40, null).body().path("accepted").asBoolean()).isTrue();
    }

    @Test
    void 시간에_비해_너무_높은_점수는_거절() throws Exception {
        UUID t = start("stairs"); // 덤 240 + 초당 10
        age(t, 10);
        Res r = submit("stairs", t, 1000, null);
        assertThat(r.body().path("reason").asString()).isEqualTo("score_rate");
        assertThat(r.body().path("best").asInt()).isZero();
        UUID ok = start("stairs");
        age(ok, 20);
        assertThat(submit("stairs", ok, 236, null).body().path("accepted").asBoolean()).as("63층 끝 + 빠른 보너스 최고점").isTrue();
    }

    @Test
    void 오래_기다려도_게임별_절대_상한을_넘는_점수는_거절() throws Exception {
        UUID t = start("homerun");
        age(t, 250);

        Res r = submit("homerun", t, 10_000, null);

        assertThat(r.body().path("accepted").asBoolean()).isFalse();
        assertThat(r.body().path("reason").asString()).isEqualTo("score_rate");
        assertThat(r.body().path("best").asInt()).isZero();
        assertThat(balance()).isEqualTo(100);
    }

    @Test
    void 티켓_없는_유예_경로도_게임별_절대_상한을_검사한다() throws Exception {
        service.setLegacyUntil(LocalDate.now().plusDays(3));
        for (int score : new int[] { 751, 10_000 }) {
            Res rejected = submit("homerun", null, score, null);
            assertThat(rejected.body().path("accepted").asBoolean()).isFalse();
            assertThat(rejected.body().path("reason").asString()).isEqualTo("score_rate");
            assertThat(rejected.body().path("best").asInt()).isZero();
        }
        Res normal = submit("homerun", null, 750, null);
        assertThat(normal.body().path("accepted").asBoolean()).isTrue();
        assertThat(normal.body().path("reason").asString()).isEqualTo("legacy");
        assertThat(normal.body().path("best").asInt()).isEqualTo(750);
        assertThat(normal.body().path("coins").asInt()).isZero();
        assertThat(balance()).isEqualTo(100);
        assertThat(db.sql("SELECT count(*) FROM minigame_runs WHERE player_id=? AND game_id='homerun' AND score>750 AND status='REJECTED'")
                .param(me.id()).query(Integer.class).single()).isEqualTo(2);
    }

    @Test
    void 기존_비정상_인정_기록은_최고점과_재전송_보상에서_제외한다() throws Exception {
        UUID old = start("homerun");
        age(old, 60);
        db.sql("UPDATE minigame_runs SET status='ACCEPTED',score=10000,submitted_at=now() WHERE id=?").param(old).update();
        Res replay = submit("homerun", old, 10_000, null);
        assertThat(replay.body().path("accepted").asBoolean()).isFalse();
        assertThat(replay.body().path("reason").asString()).isEqualTo("score_rate");
        assertThat(replay.body().path("best").asInt()).isZero();
        assertThat(balance()).isEqualTo(100);
        UUID normal = start("homerun"); age(normal, 40);
        Res result = submit("homerun", normal, 750, null);
        assertThat(result.body().path("accepted").asBoolean()).isTrue();
        assertThat(result.body().path("best").asInt()).isEqualTo(750);
        assertThat(result.body().path("newBest").asBoolean()).isTrue();
    }

    @Test
    void 하루_게임_보상_한도로_줄인다() throws Exception {
        db.sql("INSERT INTO coin_transactions(id, player_id, amount, balance_after, reason_type) VALUES (?, ?, 2990, 3090, 'GAME_REWARD')")
                .params(UUID.randomUUID(), me.id()).update();
        UUID t = start("homerun");
        age(t, 40);
        Res r = submit("homerun", t, 500, null);
        assertThat(r.body().path("accepted").asBoolean()).isTrue();
        assertThat(r.body().path("coins").asLong()).isEqualTo(10);
        assertThat(r.body().path("capped").asBoolean()).isTrue();
        assertThat(r.body().path("best").asInt()).isEqualTo(500);
    }

    @Test
    void 티켓_없는_옛_클라이언트는_유예_동안_점수만_그_뒤_거절() throws Exception {
        service.setLegacyUntil(LocalDate.now().plusDays(3));
        Res r = submit("garden", null, 300, 300);
        assertThat(r.body().path("accepted").asBoolean()).isTrue();
        assertThat(r.body().path("reason").asString()).isEqualTo("legacy");
        assertThat(r.body().path("coins").asLong()).isZero();
        assertThat(r.body().path("best").asInt()).isEqualTo(300);
        assertThat(balance()).isEqualTo(100);

        service.setLegacyUntil(LocalDate.now().minusDays(2));
        Res late = submit("garden", null, 400, 400);
        assertThat(late.body().path("accepted").asBoolean()).isFalse();
        assertThat(late.body().path("reason").asString()).isEqualTo("no_ticket");
        assertThat(late.body().path("best").asInt()).isEqualTo(300);
        assertThat(balance()).isEqualTo(100);
    }

    @Test
    void 티켓_게임이_아니거나_점수가_이상하면_400_손님은_401() throws Exception {
        assertThat(send("POST", "/api/v1/games/survival/start", null, me).status()).isEqualTo(400);
        assertThat(send("POST", "/api/v1/games/nope/start", null, me).status()).isEqualTo(400);
        assertThat(send("POST", "/api/v1/games/fruit/results", Map.of("score", -1), me).status()).isEqualTo(400);
        assertThat(send("POST", "/api/v1/games/fruit/start", null, null).status()).isIn(401, 403);
    }
}
