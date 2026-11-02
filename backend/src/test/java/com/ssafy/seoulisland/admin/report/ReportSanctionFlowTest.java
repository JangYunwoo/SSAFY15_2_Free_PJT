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
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import com.ssafy.seoulisland.admin.sanction.SanctionCache;
import com.ssafy.seoulisland.island.IslandChatLog;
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

/**
 * 신고 → 관리자 검토 → 채팅 금지 → 만료 해제 전체 흐름 (12번 작업 추가할일 4).
 * 테스트 계정 두 개(말한 사람 · 신고자)와 관리자로 실제 웹소켓 · REST 를 그대로 거친다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class ReportSanctionFlowTest {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    @Value("${local.server.port}")
    int port;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    SanctionCache sanctionCache;

    @Autowired
    IslandChatLog chatLog;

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

    @Test
    @DisplayName("신고 → 서버가 붙인 증거 검토 → 동시 처리해도 제재 하나 → 채팅 막힘 → 만료 뒤 다시 말함")
    void 신고부터_만료까지() throws Exception {
        Who speaker = fx().member();
        Who reporter = fx().member();
        Who admin = fx().admin();
        Listener a = new Listener().open(speaker.cookie());
        String speakerPublicId = a.await("welcome").path("you").asString();
        Listener b = new Listener().open(reporter.cookie());
        b.await("welcome");

        a.chat("너 진짜 별로야");
        long at = b.awaitChat("너 진짜 별로야").path("at").asLong();

        // 1) 신고: 글 내용 · 채널은 클라이언트가 보내도 받지 않는다
        Map<String, Object> body = new HashMap<>();
        body.put("targetPublicId", speakerPublicId);
        body.put("reason", "ABUSE");
        body.put("note", "기분 나빠요");
        body.put("messageAt", at);
        body.put("messageText", "지어낸 말");
        body.put("channel", "BATTLE");
        Res sent = report(reporter, body);
        assertThat(sent.status()).isEqualTo(201);
        String id = String.valueOf(sent.body().get("id"));

        // 2) 관리자 검토: 원문 · 문맥 · 신고자 · 대상 · 채널 · 시각을 서버가 붙였다
        Res detail = fx().call(admin, "GET", "/api/v1/admin/player-reports/" + id, null);
        assertThat(detail.status()).isEqualTo(200);
        JsonNode ev = JSON.valueToTree(detail.body().get("evidence"));
        assertThat(ev.path("selected").path("text").asString()).isEqualTo("너 진짜 별로야");
        assertThat(ev.path("target").path("playerId").asString()).isEqualTo(speaker.playerId().toString());
        assertThat(ev.path("channel").asString()).isEqualTo("ISLAND");
        assertThat(ev.path("matchId").isNull()).isTrue();
        assertThat(ev.path("capturedAt").asString()).isNotBlank();
        assertThat(ev.path("context").toString()).contains("너 진짜 별로야");
        assertThat(ev.toString()).doesNotContain("지어낸 말");
        assertThat(detail.body().get("reporterId")).isEqualTo(reporter.playerId().toString());

        // 3) 두 관리자 창에서 동시에 채팅 금지 → 하나만 처리, 제재 하나 (늦은 쪽은 200 changed:false, 9번 2-c)
        Map<String, Object> mute = Map.of("action", "CHAT_MUTE", "durationMinutes", 1, "reason", "신고 확인: 비하");
        CountDownLatch go = new CountDownLatch(1);
        Callable<Integer> resolve = () -> {
            go.await();
            Res r = fx().call(admin, "POST", "/api/v1/admin/player-reports/" + id + "/resolve", mute);
            return Boolean.FALSE.equals(r.body().get("changed")) ? -r.status() : r.status();
        };
        List<Integer> statuses = new ArrayList<>();
        try (var pool = Executors.newFixedThreadPool(2)) {
            var f1 = pool.submit(resolve);
            var f2 = pool.submit(resolve);
            go.countDown();
            statuses.add(f1.get(20, TimeUnit.SECONDS));
            statuses.add(f2.get(20, TimeUnit.SECONDS));
        }
        assertThat(statuses).containsExactlyInAnyOrder(200, -200);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM sanctions WHERE player_id = ?", Integer.class, speaker.playerId())).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM admin_actions WHERE action = 'REPORT_RESOLVE' AND target_id = ?", Integer.class, id)).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM admin_actions WHERE action = 'SANCTION_ISSUE' AND target_id = ?",
                Integer.class, speaker.playerId().toString())).isEqualTo(1);

        // 4) 채팅 금지: 말하면 본인에게만 안내, 신고자에게는 안 감
        Thread.sleep(600);
        a.chat("이제 안 될까");
        assertThat(a.await("muted").path("message").asString()).contains("채팅");
        assertThat(b.inbox.stream().anyMatch(m -> "이제 안 될까".equals(m.path("text").asString()))).isFalse();

        // 5) 만료: 기간이 지나면 저절로 풀린다 (끝 시각만 과거로 당김)
        jdbc.update("UPDATE sanctions SET starts_at = now() - interval '2 minutes', ends_at = now() - interval '1 second' WHERE player_id = ?",
                speaker.playerId());
        sanctionCache.recompute(speaker.playerId());
        Thread.sleep(600);
        a.chat("다시 말할 수 있어요");
        b.awaitChat("다시 말할 수 있어요");
    }

    @Test
    @DisplayName("배틀 채팅 신고: 채널 BATTLE 과 경기 번호를 서버 기록 장소에서 붙인다")
    void 배틀_채널과_경기번호() {
        Who speaker = fx().member();
        Who reporter = fx().member();
        long at = System.currentTimeMillis();
        chatLog.record(new IslandChatLog.Line(speaker.playerId(), speaker.playerId().toString(), "배틀러", "battle:room-42", "팀킬할게", at));
        Map<String, Object> body = new HashMap<>();
        body.put("targetPlayerId", speaker.playerId());
        body.put("reason", "ABUSE");
        body.put("messageAt", at);
        Res sent = report(reporter, body);
        assertThat(sent.status()).isEqualTo(201);
        JsonNode ev = JSON.readTree(jdbc.queryForObject("SELECT evidence::text FROM player_reports WHERE id = ?::uuid", String.class, sent.body().get("id")));
        assertThat(ev.path("channel").asString()).isEqualTo("BATTLE");
        assertThat(ev.path("matchId").asString()).isEqualTo("room-42");
        assertThat(ev.path("selected").path("text").asString()).isEqualTo("팀킬할게");
    }

    @Test
    @DisplayName("채널 이름: 섬 · 집 안 · 배틀 · 모름")
    void 채널_이름() {
        assertThat(PlayerReportService.channel("world")).isEqualTo("ISLAND");
        assertThat(PlayerReportService.channel("space:" + UUID.randomUUID())).isEqualTo("HOME");
        assertThat(PlayerReportService.channel("battle:abc")).isEqualTo("BATTLE");
        assertThat(PlayerReportService.channel(null)).isEqualTo("UNKNOWN");
    }
}
