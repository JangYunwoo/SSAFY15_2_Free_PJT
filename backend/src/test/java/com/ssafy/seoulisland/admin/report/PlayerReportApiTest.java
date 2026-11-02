package com.ssafy.seoulisland.admin.report;

import static org.assertj.core.api.Assertions.assertThat;

import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.AdminFixtures.Who;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;
import java.net.URI;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.handler.TextWebSocketHandler;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 🚨 주민 신고 (S4): 회원만 · 시간당 10건 · 자기 자신 · 10분 합치기 · 채팅 증거 · 신고함 원클릭 제재. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class PlayerReportApiTest {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    @Value("${local.server.port}")
    int port;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    AutomaticChatReportService automaticReports;

    @Test
    void 웹소켓_욕설은_자동신고되고_수신자와_재접속자에게는_검열문구만_보인다() throws Exception {
        Who author = fx().member();
        Who reader = fx().member();
        Listener a = new Listener().open(author.cookie());
        a.await("welcome");
        Listener r = new Listener().open(reader.cookie());
        r.await("welcome");
        String original = "너 ㅅ1ㅂ 뭐야";
        a.chat(original);
        String censored = "너 ** 뭐야";
        a.awaitChat(censored);
        r.awaitChat(censored);
        Map<String, Object> report = jdbc.queryForMap("SELECT type, source, evidence::text AS evidence FROM player_reports WHERE target_player_id = ?", author.playerId());
        assertThat(report.get("type")).isEqualTo("ABUSE");
        assertThat(report.get("source")).isEqualTo("PROFANITY");
        assertThat(report.get("evidence").toString()).contains(original);
        Listener later = new Listener().open(fx().member().cookie());
        assertThat(later.await("welcome").path("chat").toString()).contains(censored).doesNotContain(original);
    }

    @Test
    void 자동신고는_관리자_신고함에서_원문과_검열본을_보여주고_기각시_감사로그를_남긴다() {
        Who author = fx().member();
        Who admin = fx().admin();
        UUID id = UUID.randomUUID();
        var line = new com.ssafy.seoulisland.island.IslandChatLog.Line(author.playerId(), "m-auto", "작성자", "world", "욕설 증거", System.currentTimeMillis());
        automaticReports.report(id, line, "** 증거");
        automaticReports.report(id, line, "** 증거");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM player_reports WHERE id = ?", Integer.class, id)).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT reporter_player_id FROM player_reports WHERE id = ?", UUID.class, id)).isNull();
        Res list = fx().call(admin, "GET", "/api/v1/admin/player-reports?reason=ABUSE", null);
        assertThat(list.list("groups").toString()).contains(id.toString(), "욕설 필터 자동 신고");
        Res detail = fx().call(admin, "GET", "/api/v1/admin/player-reports/" + id, null);
        assertThat(detail.status()).isEqualTo(200);
        assertThat(detail.body().get("source")).isEqualTo("PROFANITY");
        assertThat(detail.body().get("evidence").toString()).contains("욕설 증거", "** 증거", "PROFANITY_RULE");
        Res done = fx().call(admin, "POST", "/api/v1/admin/player-reports/" + id + "/resolve",
                Map.of("action", "DISMISS", "reason", "자동 신고 확인"));
        assertThat(done.status()).isEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM admin_actions WHERE action = 'REPORT_DISMISS' AND target_id = ?",
                Integer.class, id.toString())).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM player_mail WHERE player_id = ? AND data ->> 'type' = 'REPORT_HANDLED'",
                Integer.class, author.playerId())).isZero();
    }

    @Test
    void profanityReportKeepsOriginalAndPublicCensoredText() {
        var author = fx().member();
        var id = UUID.randomUUID();
        var line = new com.ssafy.seoulisland.island.IslandChatLog.Line(author.playerId(), "m-fallback", "검증주민", "world", "ㅅㅂ", System.currentTimeMillis());
        automaticReports.report(id, line, "**");
        assertThat(jdbc.queryForObject("SELECT status FROM player_reports WHERE id = ?", String.class, id)).isEqualTo("OPEN");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM sanctions WHERE report_id = ?", Integer.class, id)).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM admin_actions WHERE target_id = ?", Integer.class, id.toString())).isZero();
        var evidence = JSON.readTree(jdbc.queryForObject("SELECT evidence::text FROM player_reports WHERE id = ?", String.class, id));
        assertThat(evidence.path("moderation").path("provider").asString()).isEqualTo("PROFANITY");
        assertThat(evidence.path("moderation").path("basis").asString()).isEqualTo("PROFANITY_RULE");
        assertThat(evidence.path("moderation").path("messageId").asString()).isEqualTo(id.toString());
        assertThat(evidence.path("chat").get(0).path("text").asString()).isEqualTo("ㅅㅂ");
        assertThat(evidence.path("publicChat").get(0).path("text").asString()).isEqualTo("**");
    }

    @Test
    void adminCanResolveProfanityReportWithWarning() {
        var author = fx().member();
        var admin = fx().admin();
        var id = UUID.randomUUID();
        var line = new com.ssafy.seoulisland.island.IslandChatLog.Line(
                author.playerId(), "m-warning", "경고대상", "world", "ㅅㅂ", System.currentTimeMillis());
        automaticReports.report(id, line, "**");

        Res done = fx().call(admin, "POST", "/api/v1/admin/player-reports/" + id + "/resolve",
                Map.of("action", "WARNING", "reason", "관리자 확인 후 경고"));

        assertThat(done.status()).isEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT status FROM player_reports WHERE id = ?", String.class, id))
                .isEqualTo("RESOLVED");
        assertThat(jdbc.queryForObject("SELECT type FROM sanctions WHERE report_id = ?", String.class, id))
                .isEqualTo("WARNING");
        assertThat(jdbc.queryForObject(
                "SELECT count(*) FROM admin_actions WHERE action = 'REPORT_RESOLVE' AND target_id = ?",
                Integer.class, id.toString())).isEqualTo(1);
        assertThat(jdbc.queryForObject(
                "SELECT count(*) FROM admin_actions WHERE action = 'SANCTION_ISSUE' AND target_id = ?",
                Integer.class, author.playerId().toString())).isEqualTo(1);
    }

    @Test
    void 외부모델없이_정상채팅은_전달하고_욕설은_검열신고한다() throws Exception {
        Who author = fx().member();
        Listener sender = new Listener().open(author.cookie());
        sender.await("welcome");
        Listener reader = new Listener().open(fx().member().cookie());
        reader.await("welcome");
        sender.chat("로컬 규칙 정상 채팅");
        sender.awaitChat("로컬 규칙 정상 채팅");
        reader.awaitChat("로컬 규칙 정상 채팅");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM player_reports WHERE target_player_id = ?", Integer.class, author.playerId())).isZero();
        Thread.sleep(550);
        sender.chat("ㅅㅂ");
        String censored = "**";
        sender.awaitChat(censored);
        reader.awaitChat(censored);
        var evidence = JSON.readTree(jdbc.queryForObject("SELECT evidence::text FROM player_reports WHERE target_player_id = ?", String.class, author.playerId()));
        assertThat(evidence.path("moderation").path("provider").asString()).isEqualTo("PROFANITY");
        assertThat(evidence.path("chat").get(0).path("text").asString()).isEqualTo("ㅅㅂ");
    }

    @Test
    void 기존_LAYA_신고는_관리자_화면에서_자동_신고로_보인다() {
        Who author = fx().member();
        Who admin = fx().admin();
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO player_reports (id, reporter_player_id, target_player_id, type, source, evidence) VALUES (?, NULL, ?, 'ABUSE', 'LAYA', '{}'::jsonb)", id, author.playerId());
        Res detail = fx().call(admin, "GET", "/api/v1/admin/player-reports/" + id, null);
        assertThat(detail.status()).isEqualTo(200);
        assertThat(detail.body().get("source")).isEqualTo("LAYA");
        assertThat(detail.body().get("reporterName")).isEqualTo("자동 신고");
        Res list = fx().call(admin, "GET", "/api/v1/admin/player-reports?status=ALL", null);
        assertThat(list.status()).isEqualTo(200);
        assertThat(String.valueOf(list.body())).contains("자동 신고").doesNotContain("Laya");
    }

    private final List<WebSocketSession> sockets = new ArrayList<>();

    @AfterEach
    void cleanup() throws Exception {
        for (WebSocketSession s : sockets) {
            if (s.isOpen()) {
                s.sendMessage(new TextMessage("{\"t\":\"bye\"}"));
                s.close();
            }
        }
    }

    private AdminFixtures fx() {
        return new AdminFixtures(new ApiClient(port), jdbc);
    }

    private final class Listener extends TextWebSocketHandler {
        final BlockingQueue<JsonNode> inbox = new LinkedBlockingQueue<>();
        WebSocketSession session;

        Listener open(String cookie) throws Exception {
            WebSocketHttpHeaders headers = new WebSocketHttpHeaders();
            headers.add("Cookie", cookie);
            session = new StandardWebSocketClient().execute(this, headers, URI.create("ws://localhost:" + port + "/ws/island"))
                    .get(5, TimeUnit.SECONDS);
            sockets.add(session);
            session.sendMessage(new TextMessage(JSON.writeValueAsString(Map.of("t", "hello", "name", "주민", "look", Map.of(), "pl", "world"))));
            return this;
        }

        void chat(String text) throws Exception {
            session.sendMessage(new TextMessage(JSON.writeValueAsString(Map.of("t", "chat", "text", text))));
        }

        JsonNode await(String type) throws Exception {
            long until = System.currentTimeMillis() + 8_000;
            while (System.currentTimeMillis() < until) {
                JsonNode m = inbox.poll(100, TimeUnit.MILLISECONDS);
                if (m != null && type.equals(m.path("t").asString())) {
                    return m;
                }
            }
            throw new AssertionError(type + " 메시지가 오지 않았어요");
        }

        /** 내가 보낸 채팅이 돌아올 때까지 (서버가 받았다는 뜻) */
        JsonNode awaitChat(String text) throws Exception {
            long until = System.currentTimeMillis() + 8_000;
            while (System.currentTimeMillis() < until) {
                JsonNode m = inbox.poll(100, TimeUnit.MILLISECONDS);
                if (m != null && "chat".equals(m.path("t").asString()) && text.equals(m.path("text").asString())) {
                    return m;
                }
            }
            throw new AssertionError("채팅 " + text + " 가 오지 않았어요");
        }

        @Override
        protected void handleTextMessage(WebSocketSession s, TextMessage message) {
            inbox.add(JSON.readTree(message.getPayload()));
        }
    }

    private Res report(Who reporter, Map<String, Object> body) {
        return fx().call(reporter, "POST", "/api/v1/player-reports", body);
    }

    private Res reportPlayer(Who reporter, Who target, String reason, String note) {
        Map<String, Object> body = new HashMap<>();
        body.put("targetPlayerId", target.playerId());
        body.put("reason", reason);
        body.put("note", note);
        return report(reporter, body);
    }

    @Test
    @DisplayName("채팅 증거: 대상의 최근 줄 + 신고자 주변 대화(제3자는 주민A), 닉네임 · 공개 번호 · 장소를 서버가 복사한다")
    void 증거() throws Exception {
        Who target = fx().member();
        Who reporter = fx().member();
        Who other = fx().member();
        Listener t = new Listener().open(target.cookie());
        String targetPublicId = t.await("welcome").path("you").asString();
        Listener r = new Listener().open(reporter.cookie());
        r.await("welcome");
        Listener o = new Listener().open(other.cookie());
        o.await("welcome");

        t.chat("나쁜 말 하나");
        t.awaitChat("나쁜 말 하나");
        Thread.sleep(600); // 채팅 간격 0.5초
        t.chat("나쁜 말 둘");
        t.awaitChat("나쁜 말 둘");
        o.chat("그만해요");
        o.awaitChat("그만해요");
        r.chat("신고할게요");
        r.awaitChat("신고할게요");

        Res res = report(reporter, Map.of("targetPublicId", targetPublicId, "reason", "ABUSE", "note", "욕했어요"));
        assertThat(res.status()).isEqualTo(201);
        assertThat(res.body().get("merged")).isEqualTo(false);
        String id = String.valueOf(res.body().get("id"));

        JsonNode ev = JSON.readTree(jdbc.queryForObject("SELECT evidence::text FROM player_reports WHERE id = ?::uuid", String.class, id));
        assertThat(ev.path("target").path("playerId").asString()).isEqualTo(target.playerId().toString());
        assertThat(ev.path("target").path("publicId").asString()).isEqualTo(targetPublicId);
        assertThat(ev.path("target").path("place").asString()).isEqualTo("world");
        assertThat(ev.path("target").path("nickname").asString()).isNotBlank();
        assertThat(ev.path("chat")).hasSize(2);
        assertThat(ev.path("chat").get(0).path("text").asString()).isEqualTo("나쁜 말 하나");
        List<String> context = new ArrayList<>();
        ev.path("context").forEach(l -> context.add(l.path("who").asString() + ":" + l.path("name").asString() + ":" + l.path("text").asString()));
        assertThat(context).contains("REPORTER:신고자:신고할게요");
        assertThat(context).anyMatch(l -> l.matches("OTHER:주민[A-Z]+:그만해요")); // 제3자는 별명으로만
        assertThat(context.toString()).doesNotContain(other.loginId());
        assertThat(jdbc.queryForObject("SELECT place FROM player_reports WHERE id = ?::uuid", String.class, id)).isEqualTo("world");
    }

    @Test
    @DisplayName("채팅 줄 신고: messageAt 이 서버 버퍼의 대상 줄과 맞으면 그 서버 기록을, 안 맞으면 아무 글도 증거로 쓰지 않는다")
    void 고른_채팅_증거() throws Exception {
        Who target = fx().member();
        Who reporter = fx().member();
        Listener t = new Listener().open(target.cookie());
        String targetPublicId = t.await("welcome").path("you").asString();
        Listener r = new Listener().open(reporter.cookie());
        r.await("welcome");
        t.chat("고른 줄");
        long at = r.awaitChat("고른 줄").path("at").asLong();

        Map<String, Object> body = new HashMap<>();
        body.put("targetPublicId", targetPublicId);
        body.put("reason", "ABUSE");
        body.put("messageAt", at);
        body.put("messageText", "클라이언트가 지어낸 말"); // 받지 않는 필드
        Res ok = report(reporter, body);
        assertThat(ok.status()).isEqualTo(201);
        JsonNode ev = JSON.readTree(jdbc.queryForObject("SELECT evidence::text FROM player_reports WHERE id = ?::uuid", String.class, ok.body().get("id")));
        assertThat(ev.path("selected").path("text").asString()).isEqualTo("고른 줄");
        assertThat(ev.path("selected").path("who").asString()).isEqualTo("TARGET");
        assertThat(ev.toString()).doesNotContain("클라이언트가 지어낸 말");

        // 다른 시각 → 서버 버퍼에 없으니 고른 줄 없음 (합쳐진 신고의 증거도 새로 복사)
        body.put("messageAt", at + 1);
        Res miss = report(reporter, body);
        assertThat(miss.body().get("merged")).isEqualTo(true);
        JsonNode ev2 = JSON.readTree(jdbc.queryForObject("SELECT evidence::text FROM player_reports WHERE id = ?::uuid", String.class, ok.body().get("id")));
        assertThat(ev2.has("selected")).isFalse();
        assertThat(ev2.path("selectedNote").asString()).isEqualTo("SELECTED_NOT_IN_BUFFER");
        assertThat(ev2.toString()).doesNotContain("클라이언트가 지어낸 말");
    }

    @Test
    @DisplayName("버퍼가 비어 있어도 신고는 받는다 (NO_CHAT_IN_BUFFER), 손님 · 없는 번호는 404")
    void 빈_증거와_대상() {
        Who target = fx().member();
        Who reporter = fx().member();
        Res res = reportPlayer(reporter, target, "INAPPROPRIATE", "");
        assertThat(res.status()).isEqualTo(201);
        String ev = jdbc.queryForObject("SELECT evidence::text FROM player_reports WHERE id = ?::uuid", String.class, res.body().get("id"));
        assertThat(ev).contains("NO_CHAT_IN_BUFFER");

        assertThat(report(reporter, Map.of("targetPublicId", "gnobody", "reason", "ABUSE")).status()).isEqualTo(404);
        assertThat(reportPlayer(reporter, target, "WHATEVER", "").status()).isEqualTo(400);
    }

    @Test
    @DisplayName("자기 자신은 409, 로그인 안 하면 401")
    void 자기_자신() {
        Who me = fx().member();
        Res self = reportPlayer(me, me, "SPAM", "");
        assertThat(self.status()).isEqualTo(409);
        assertThat(self.code()).isEqualTo("SELF_REPORT");
        Res anon = new ApiClient(port).send("POST", "/api/v1/player-reports", Map.of("targetPlayerId", me.playerId(), "reason", "SPAM"), null);
        assertThat(anon.status()).isIn(401, 403);
    }

    @Test
    @DisplayName("10분 안에 같은 사람을 다시 신고하면 합쳐지고 수에 안 센다")
    void 합치기() {
        Who target = fx().member();
        Who reporter = fx().member();
        Res a = reportPlayer(reporter, target, "SPAM", "도배");
        Res b = reportPlayer(reporter, target, "ABUSE", "또 해요");
        assertThat(b.status()).isEqualTo(201);
        assertThat(b.body().get("merged")).isEqualTo(true);
        assertThat(b.body().get("id")).isEqualTo(a.body().get("id"));
        Map<String, Object> row = jdbc.queryForMap("SELECT count(*) OVER () AS n, repeat_count, description FROM player_reports WHERE reporter_player_id = ?",
                reporter.playerId());
        assertThat(((Number) row.get("n")).intValue()).isEqualTo(1);
        assertThat(row.get("repeat_count")).isEqualTo(2);
        assertThat(row.get("description")).isEqualTo("도배 / 또 해요");
    }

    @Test
    @DisplayName("시간당 10건 넘으면 429")
    void 시간당_한도() {
        Who reporter = fx().member();
        Who target = fx().member();
        for (int i = 0; i < PlayerReportService.PER_HOUR; i++) {
            jdbc.update("INSERT INTO player_reports (reporter_player_id, target_player_id, type, status) VALUES (?, ?, 'OTHER', 'DISMISSED')",
                    reporter.playerId(), target.playerId());
        }
        Res res = reportPlayer(reporter, target, "OTHER", "");
        assertThat(res.status()).isEqualTo(429);
        assertThat(res.code()).isEqualTo("REPORT_RATE_LIMITED");
    }

    @Test
    @DisplayName("신고함: 대상별 묶음 · 원클릭 채팅 금지 = 제재(reportId) + 같은 대상 묶어 닫기 + 감사 + 신고자 메일")
    void 원클릭_제재() {
        Who admin = fx().admin();
        Who target = fx().member();
        Who r1 = fx().member();
        Who r2 = fx().member();
        String id1 = String.valueOf(reportPlayer(r1, target, "ABUSE", "욕").body().get("id"));
        String id2 = String.valueOf(reportPlayer(r2, target, "SPAM", "").body().get("id"));

        Res list = fx().call(admin, "GET", "/api/v1/admin/player-reports?status=OPEN", null);
        assertThat(list.status()).isEqualTo(200);
        @SuppressWarnings("unchecked")
        Map<String, Object> group = list.list("groups").stream().map(g -> (Map<String, Object>) g)
                .filter(g -> target.playerId().toString().equals(g.get("targetId"))).findFirst().orElseThrow();
        assertThat(group.get("count")).isEqualTo(2);
        Res filtered = fx().call(admin, "GET", "/api/v1/admin/player-reports?status=OPEN&reason=SPAM", null);
        assertThat(filtered.list("groups").toString()).contains(id2).doesNotContain(id1);

        Res detail = fx().call(admin, "GET", "/api/v1/admin/player-reports/" + id1, null);
        assertThat(detail.status()).isEqualTo(200);
        assertThat(detail.body().get("evidence")).isNotNull();

        Map<String, Object> body = new HashMap<>();
        body.put("action", "CHAT_MUTE");
        body.put("durationMinutes", 60);
        body.put("reason", "신고 확인: 욕설");
        body.put("group", true);
        Res done = fx().call(admin, "POST", "/api/v1/admin/player-reports/" + id1 + "/resolve", body);
        assertThat(done.status()).isEqualTo(200);
        assertThat(done.body().get("handled")).isEqualTo(2);
        String sanctionId = String.valueOf(done.body().get("sanctionId"));

        assertThat(jdbc.queryForObject("SELECT report_id::text FROM sanctions WHERE id = ?::uuid", String.class, sanctionId)).isEqualTo(id1);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM player_reports WHERE target_player_id = ? AND status = 'RESOLVED' AND resolution_sanction_id = ?::uuid",
                Integer.class, target.playerId(), sanctionId)).isEqualTo(2);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM admin_actions WHERE action = 'REPORT_RESOLVE' AND target_id IN (?, ?)",
                Integer.class, id1, id2)).isEqualTo(2);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM admin_actions WHERE action = 'SANCTION_ISSUE' AND target_id = ?",
                Integer.class, target.playerId().toString())).isEqualTo(1);
        for (Who r : List.of(r1, r2)) {
            Map<String, Object> mail = jdbc.queryForMap("SELECT title, body FROM player_mail WHERE player_id = ? AND data ->> 'type' = 'REPORT_HANDLED'", r.playerId());
            assertThat(String.valueOf(mail.get("body"))).contains("조치했어요").doesNotContain("채팅");
        }

        // 두 번째 요청 (9번 2-c): 200 changed:false + 이미 처리한 결과, 제재 · 감사 그대로
        Res again = fx().call(admin, "POST", "/api/v1/admin/player-reports/" + id1 + "/resolve", body);
        assertThat(again.status()).isEqualTo(200);
        assertThat(again.body().get("changed")).isEqualTo(false);
        assertThat(again.body().get("sanctionId")).isEqualTo(sanctionId);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM admin_actions WHERE action = 'SANCTION_ISSUE' AND target_id = ?",
                Integer.class, target.playerId().toString())).isEqualTo(1);
    }

    @Test
    @DisplayName("기각: 제재 없이 DISMISSED · 신고자 메일 · 감사")
    void 기각() {
        Who admin = fx().admin();
        Who target = fx().member();
        Who reporter = fx().member();
        String id = String.valueOf(reportPlayer(reporter, target, "OTHER", "").body().get("id"));
        Res done = fx().call(admin, "POST", "/api/v1/admin/player-reports/" + id + "/resolve", Map.of("action", "DISMISS", "reason", "문제 없음"));
        assertThat(done.status()).isEqualTo(200);
        assertThat(done.body().get("sanctionId")).isNull();
        assertThat(jdbc.queryForObject("SELECT status FROM player_reports WHERE id = ?::uuid", String.class, id)).isEqualTo("DISMISSED");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM sanctions WHERE player_id = ?", Integer.class, target.playerId())).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM admin_actions WHERE action = 'REPORT_DISMISS' AND target_id = ?", Integer.class, id)).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM player_mail WHERE player_id = ? AND data ->> 'type' = 'REPORT_HANDLED'",
                Integer.class, reporter.playerId())).isEqualTo(1);
        assertThat(fx().call(admin, "POST", "/api/v1/admin/player-reports/" + id + "/resolve", Map.of("action", "DISMISS")).status()).isEqualTo(400);
    }

    @Test
    @DisplayName("일반 회원은 신고함 403")
    void 관리자만() {
        Who member = fx().member();
        assertThat(fx().call(member, "GET", "/api/v1/admin/player-reports", null).status()).isEqualTo(403);
        assertThat(fx().call(member, "GET", "/api/v1/admin/player-reports/" + UUID.randomUUID(), null).status()).isEqualTo(403);
        assertThat(fx().call(member, "POST", "/api/v1/admin/player-reports/" + UUID.randomUUID() + "/resolve",
                Map.of("action", "DISMISS", "reason", "x")).status()).isEqualTo(403);
    }
}
