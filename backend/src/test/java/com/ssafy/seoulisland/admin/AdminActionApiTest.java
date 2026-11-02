package com.ssafy.seoulisland.admin;

import static org.assertj.core.api.Assertions.assertThat;

import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.AdminFixtures.Who;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;
import java.net.URI;
import java.time.LocalDate;
import java.time.ZoneId;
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

/** 유저 한 화면의 바로 조치: 우편 · 섬에서 내보내기 · 닉네임 초기화 · 주민 별명 초기화 · 감사 로그 거르기 (F-3 · F-7). */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AdminActionApiTest {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    @Value("${local.server.port}")
    int port;

    @Autowired
    JdbcTemplate jdbc;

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

    private ApiClient api() {
        return new ApiClient(port);
    }

    private AdminFixtures fx() {
        return new AdminFixtures(api(), jdbc);
    }

    private Res mail(Who admin, Who target, Map<String, Object> body, String key) {
        Map<String, String> headers = new HashMap<>(fx().headers(admin));
        if (key != null) {
            headers.put("Idempotency-Key", key);
        }
        return api().sendWithHeaders("POST", "/api/v1/admin/players/" + target.playerId() + "/mail", body, headers);
    }

    private long balance(Who who) {
        return jdbc.queryForObject("SELECT coin_balance FROM players WHERE id = ?", Long.class, who.playerId());
    }

    private long count(String sql, Object... args) {
        return jdbc.queryForObject(sql, Long.class, args);
    }

    private static String key() {
        return "k-" + UUID.randomUUID();
    }

    private final class Listener extends TextWebSocketHandler {
        final BlockingQueue<JsonNode> inbox = new LinkedBlockingQueue<>();

        Listener open(String cookie) throws Exception {
            WebSocketHttpHeaders headers = new WebSocketHttpHeaders();
            headers.add("Cookie", cookie);
            WebSocketSession session = new StandardWebSocketClient()
                    .execute(this, headers, URI.create("ws://localhost:" + port + "/ws/island")).get(5, TimeUnit.SECONDS);
            sockets.add(session);
            session.sendMessage(new TextMessage(JSON.writeValueAsString(Map.of("t", "hello", "name", "주민", "look", Map.of(), "pl", "world"))));
            return this;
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

        @Override
        protected void handleTextMessage(WebSocketSession s, TextMessage message) {
            inbox.add(JSON.readTree(message.getPayload()));
        }
    }

    @Test
    @DisplayName("우편: 메일 한 통 + 감사 로그, 냥 첨부는 원장으로 한 번만 (같은 키 다시 눌러도)")
    void 우편과_첨부() {
        Who admin = fx().admin();
        Who target = fx().member();
        long before = balance(target);

        Res plain = mail(admin, target, Map.of("title", "안내", "body", "점검이 끝났어요", "reason", "CS 답변"), key());
        assertThat(plain.status()).as(plain.body().toString()).isEqualTo(201);
        assertThat(balance(target)).isEqualTo(before);
        Res zero = mail(admin, target,
                Map.of("title", "안내", "body", "첨부 없음", "coin", 0, "reason", "CS 답변"), key());
        assertThat(zero.status()).as(zero.body().toString()).isEqualTo(201);
        assertThat(balance(target)).isEqualTo(before);

        String k = key();
        Map<String, Object> gift = Map.of("title", "보상", "body", "불편을 드려 죄송해요", "coin", 3_000, "reason", "버그 보상");
        Res first = mail(admin, target, gift, k);
        assertThat(first.status()).isEqualTo(201);
        assertThat(first.body().get("balanceAfter")).isEqualTo(Long.toString(before + 3_000));
        Res again = mail(admin, target, gift, k);
        assertThat(again.status()).isEqualTo(201);
        assertThat(again.body().get("transactionId")).isEqualTo(first.body().get("transactionId"));

        assertThat(balance(target)).isEqualTo(before + 3_000);
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE player_id = ? AND reason_type = 'ADMIN_ADJUSTMENT'",
                target.playerId())).isEqualTo(1);
        assertThat(count("SELECT count(*) FROM player_mail WHERE player_id = ? AND kind = 'ADMIN_NOTICE'", target.playerId()))
                .isEqualTo(3);
        assertThat(jdbc.queryForObject("SELECT body FROM player_mail WHERE player_id = ? ORDER BY id DESC LIMIT 1", String.class,
                target.playerId())).contains("불편을 드려").contains("+3,000냥");
        assertThat(jdbc.queryForList("SELECT reason FROM admin_actions WHERE admin_player_id = ? AND action = 'MAIL_SEND' ORDER BY created_at",
                String.class, admin.playerId())).containsExactly("CS 답변", "CS 답변", "버그 보상");
        // 같은 키로 다른 내용은 거절
        assertThat(mail(admin, target, Map.of("title", "보상", "body", "x", "coin", 4_000, "reason", "버그 보상"), k).code())
                .isEqualTo("IDEMPOTENCY_KEY_REUSED");
    }

    @Test
    @DisplayName("우편: signed 64-bit 첨부를 받고 키 · 사유 · 제목이 없거나 음수 첨부면 거절")
    void 우편_검증과_범위() {
        Who admin = fx().admin();
        Who target = fx().member();
        String amountToMax = Long.toString(Long.MAX_VALUE - balance(target));
        Res large = mail(admin, target, Map.of("title", "t", "body", "b", "coin", amountToMax, "reason", "운영 확인"), key());
        assertThat(large.status()).isEqualTo(201);
        assertThat(large.body().get("balanceAfter")).isEqualTo(Long.toString(Long.MAX_VALUE));
        assertThat(mail(admin, target, Map.of("title", "t", "body", "b", "coin", -5, "reason", "운영 확인"), key()).code())
                .isEqualTo("INVALID_AMOUNT");
        Res noKey = mail(admin, target, Map.of("title", "t", "body", "b", "reason", "운영 확인"), null);
        assertThat(noKey.code()).isEqualTo("INVALID_REQUEST");
        assertThat(noKey.details().get("field")).isEqualTo("Idempotency-Key");
        assertThat(mail(admin, target, Map.of("title", "t", "body", "b", "reason", " "), key()).status()).isEqualTo(400);
        assertThat(mail(admin, target, Map.of("title", "", "body", "b", "reason", "운영 확인"), key()).status()).isEqualTo(400);
        assertThat(count("SELECT count(*) FROM player_mail WHERE player_id = ?", target.playerId())).isOne();
        assertThat(count("SELECT count(*) FROM admin_actions WHERE admin_player_id = ?", admin.playerId())).isOne();
    }

    @Test
    @DisplayName("내보내기: 섬에 있으면 이유와 함께 bye(admin_kick), 감사 로그 한 줄. 다시 들어올 수 있다. 없으면 200 changed:false (시도 기록)")
    void 내보내기() throws Exception {
        Who admin = fx().admin();
        Who target = fx().member();
        String path = "/api/v1/admin/players/" + target.playerId() + "/kick";

        Res offline = fx().call(admin, "POST", path, Map.of("reason", "도배"));
        assertThat(offline.status()).isEqualTo(200);
        assertThat(offline.body().get("changed")).isEqualTo(false);
        assertThat(offline.body().get("online")).isEqualTo(false);

        Listener island = new Listener().open(target.cookie());
        island.await("welcome");
        Res detail = api().send("GET", "/api/v1/admin/players/" + target.playerId(), null, admin.cookie());
        Map<?, ?> live = (Map<?, ?>) detail.body().get("live");
        assertThat(live).isNotNull();
        assertThat(live.get("place")).isEqualTo("world");
        assertThat(live.get("publicId")).isEqualTo(detail.body().get("publicId"));
        // 공개 번호로도 찾는다
        assertThat(api().send("GET", "/api/v1/admin/players?q=" + live.get("publicId"), null, admin.cookie()).list("players"))
                .anySatisfy(p -> assertThat(((Map<?, ?>) p).get("id")).isEqualTo(target.playerId().toString()));

        assertThat(fx().call(admin, "POST", path, Map.of()).status()).isEqualTo(400); // 사유 필수
        Res kicked = fx().call(admin, "POST", path, Map.of("reason", "도배", "message", "잠깐 쉬어 가세요"));
        assertThat(kicked.status()).isEqualTo(200);
        assertThat(((Number) kicked.body().get("kicked")).intValue()).isEqualTo(1);
        JsonNode bye = island.await("bye");
        assertThat(bye.path("reason").asString()).isEqualTo("admin_kick");
        assertThat(bye.path("message").asString()).contains("잠깐 쉬어 가세요");
        assertThat(count("SELECT count(*) FROM admin_actions WHERE admin_player_id = ? AND action = 'PLAYER_KICK'", admin.playerId()))
                .isEqualTo(2); // 섬에 없을 때의 시도 + 실제 내보내기

        // 정지가 아니라서 바로 다시 들어온다
        Listener back = new Listener().open(target.cookie());
        back.await("welcome");
    }

    @Test
    @DisplayName("닉네임 초기화: 기본 이름으로 바뀌고 메일 · 감사 로그, 로그인 세션은 지워진다")
    void 닉네임_초기화() {
        Who admin = fx().admin();
        Who target = fx().member();
        String old = jdbc.queryForObject("SELECT nickname FROM players WHERE id = ?", String.class, target.playerId());

        Res res = fx().call(admin, "POST", "/api/v1/admin/players/" + target.playerId() + "/nickname-reset",
                Map.of("reason", "부적절한 이름"));
        assertThat(res.status()).as(res.body().toString()).isEqualTo(200);
        String now = jdbc.queryForObject("SELECT nickname FROM players WHERE id = ?", String.class, target.playerId());
        assertThat(now).startsWith("주민").isNotEqualTo(old).isEqualTo(res.body().get("nickname"));
        assertThat(jdbc.queryForObject("SELECT body FROM player_mail WHERE player_id = ? ORDER BY id DESC LIMIT 1", String.class,
                target.playerId())).contains(now);
        Map<String, Object> audit = jdbc.queryForMap("""
                SELECT reason, payload->>'before' AS before, payload->>'after' AS after FROM admin_actions
                 WHERE admin_player_id = ? AND action = 'NICKNAME_RESET'
                """, admin.playerId());
        assertThat(audit).containsEntry("reason", "부적절한 이름").containsEntry("before", old).containsEntry("after", now);
        assertThat(api().send("GET", "/api/v1/me/mail", null, target.cookie()).status()).isIn(401, 403);
        // 다시 눌러도 같은 이름 (바뀐 것 없음)
        Res again = fx().call(admin, "POST", "/api/v1/admin/players/" + target.playerId() + "/nickname-reset",
                Map.of("reason", "부적절한 이름"));
        assertThat(again.body().get("changed")).isEqualTo(false);
    }

    @Test
    @DisplayName("비밀번호 초기화: test1234 로 바뀌고 메일 · 감사 로그, 세션은 지워지며 마이페이지에서 다시 바꾼다")
    void 비밀번호_초기화_후_재설정() {
        Who admin = fx().admin();
        Who target = fx().member();

        Res res = fx().call(admin, "POST", "/api/v1/admin/players/" + target.playerId() + "/password-reset",
                Map.of("reason", "비밀번호 분실 문의"));
        assertThat(res.status()).as(res.body().toString()).isEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT title FROM player_mail WHERE player_id = ? ORDER BY id DESC LIMIT 1", String.class,
                target.playerId())).contains("비밀번호");
        assertThat(jdbc.queryForObject("SELECT reason FROM admin_actions WHERE admin_player_id = ? AND action = 'PASSWORD_RESET'",
                String.class, admin.playerId())).isEqualTo("비밀번호 분실 문의");
        assertThat(api().send("GET", "/api/v1/me/mail", null, target.cookie()).status()).isIn(401, 403);
        assertThat(api().send("POST", "/api/v1/auth/login", Map.of("loginId", target.loginId(), "password", "testpassword1"), null)
                .status()).isEqualTo(401);
        Res login = api().send("POST", "/api/v1/auth/login", Map.of("loginId", target.loginId(), "password", "test1234"), null);
        assertThat(login.status()).isEqualTo(200);

        Who again = new Who(login.cookie(), target.playerId(), target.accountId(), target.loginId());
        Res wrong = fx().call(again, "PATCH", "/api/v1/me/password", Map.of("currentPassword", "nope12345", "newPassword", "newpass123"));
        assertThat(wrong.status()).isEqualTo(400);
        Res changed = fx().call(again, "PATCH", "/api/v1/me/password", Map.of("currentPassword", "test1234", "newPassword", "newpass123"));
        assertThat(changed.status()).as(String.valueOf(changed.body())).isEqualTo(204);
        assertThat(api().send("POST", "/api/v1/auth/login", Map.of("loginId", target.loginId(), "password", "newpass123"), null)
                .status()).isEqualTo(200);
    }

    @Test
    @DisplayName("닉네임 변경: 지정한 한글 이름으로 바꾸고 메일 · 감사 로그를 남기며 세션을 지운다")
    void 닉네임_지정_변경() {
        Who admin = fx().admin();
        Who target = fx().member();
        Who other = fx().member();
        String path = "/api/v1/admin/players/" + target.playerId() + "/nickname";
        String before = jdbc.queryForObject("SELECT nickname FROM players WHERE id = ?", String.class, target.playerId());
        String taken = jdbc.queryForObject("SELECT nickname FROM players WHERE id = ?", String.class, other.playerId());

        assertThat(fx().call(admin, "PATCH", path, Map.of("nickname", "", "reason", "CS 요청")).status()).isEqualTo(400);
        assertThat(fx().call(admin, "PATCH", path, Map.of("nickname", "아홉글자닉네임초과", "reason", "CS 요청")).status()).isEqualTo(400);
        Res duplicate = fx().call(admin, "PATCH", path, Map.of("nickname", taken, "reason", "CS 요청"));
        assertThat(duplicate.status()).isEqualTo(409);
        assertThat(duplicate.code()).isEqualTo("NICKNAME_TAKEN");

        Res changed = fx().call(admin, "PATCH", path,
                Map.of("nickname", " 한주민 ", "reason", "본인 요청", "message", "요청하신 이름으로 바꿨어요"));
        assertThat(changed.status()).as(changed.body().toString()).isEqualTo(200);
        assertThat(changed.body()).containsEntry("nickname", "한주민").containsEntry("before", before).containsEntry("changed", true);
        assertThat(jdbc.queryForObject("SELECT nickname FROM players WHERE id = ?", String.class, target.playerId())).isEqualTo("한주민");
        assertThat(jdbc.queryForObject("SELECT body FROM player_mail WHERE player_id = ? ORDER BY id DESC LIMIT 1", String.class,
                target.playerId())).contains("한주민").contains("요청하신 이름");
        assertThat(jdbc.queryForMap("""
                SELECT reason, payload->>'before' AS before, payload->>'after' AS after FROM admin_actions
                 WHERE admin_player_id = ? AND action = 'ADMIN_NICKNAME_CHANGE'
                """, admin.playerId())).containsEntry("reason", "본인 요청").containsEntry("before", before).containsEntry("after", "한주민");
        assertThat(api().send("GET", "/api/v1/me/mail", null, target.cookie()).status()).isIn(401, 403);

        Res same = fx().call(admin, "PATCH", path, Map.of("nickname", "한주민", "reason", "재확인"));
        assertThat(same.body()).containsEntry("nickname", "한주민").containsEntry("changed", false);
        assertThat(count("SELECT count(*) FROM admin_actions WHERE admin_player_id = ? AND action = 'ADMIN_NICKNAME_CHANGE'", admin.playerId()))
                .isOne();
    }

    @Test
    @DisplayName("주민 별명 초기화: 별명만 지우고 몸(탈것)은 둔다, 감사 로그에 지운 주민")
    void 주민_별명_초기화() {
        Who admin = fx().admin();
        Who target = fx().member();
        jdbc.update("INSERT INTO npc_looks (player_id, npc_code, nickname, named_at) VALUES (?, 'mina', '나쁜말', now())", target.playerId());
        jdbc.update("INSERT INTO npc_looks (player_id, npc_code) VALUES (?, 'jun')", target.playerId());

        Res res = fx().call(admin, "POST", "/api/v1/admin/players/" + target.playerId() + "/npc-nicknames-reset",
                Map.of("reason", "부적절한 별명"));
        assertThat(res.status()).isEqualTo(200);
        assertThat(((Number) res.body().get("cleared")).intValue()).isEqualTo(1);
        assertThat(count("SELECT count(*) FROM npc_looks WHERE player_id = ? AND nickname IS NOT NULL", target.playerId())).isZero();
        assertThat(count("SELECT count(*) FROM npc_looks WHERE player_id = ?", target.playerId())).isEqualTo(2);
        assertThat(jdbc.queryForObject("SELECT payload->>'npcs' FROM admin_actions WHERE admin_player_id = ? AND action = 'NPC_NICKNAMES_RESET'",
                String.class, admin.playerId())).contains("mina");
    }

    @Test
    @DisplayName("유저 한 화면: 지갑 · 활동 · 신고 · 자산 칸이 온다")
    void 한_화면() {
        Who admin = fx().admin();
        Who target = fx().member();
        Res detail = api().send("GET", "/api/v1/admin/players/" + target.playerId(), null, admin.cookie());
        assertThat(detail.status()).isEqualTo(200);
        assertThat(detail.body()).containsKeys("publicId", "live", "ledger", "sessions", "records", "todayGameRewards",
                "reports", "assets");
        assertThat(detail.body().get("live")).isNull();
        assertThat((String) detail.body().get("publicId")).startsWith("m");
    }

    @Test
    @DisplayName("감사 로그 거르기: 종류 · 관리자 닉네임 · 대상 닉네임 · 기간")
    void 감사_필터() {
        Who admin = fx().admin();
        Who other = fx().admin();
        Who target = fx().member();
        mail(admin, target, Map.of("title", "t", "body", "b", "reason", "필터 테스트"), key());
        fx().call(admin, "POST", "/api/v1/admin/players/" + target.playerId() + "/npc-nicknames-reset", Map.of("reason", "필터"));
        mail(other, target, Map.of("title", "t", "body", "b", "reason", "다른 관리자"), key());
        String adminNick = jdbc.queryForObject("SELECT nickname FROM players WHERE id = ?", String.class, admin.playerId());
        String targetNick = jdbc.queryForObject("SELECT nickname FROM players WHERE id = ?", String.class, target.playerId());
        LocalDate today = LocalDate.now(ZoneId.of("Asia/Seoul"));

        List<Object> byType = api().send("GET", "/api/v1/admin/audit?action=MAIL_SEND&target=" + targetNick, null, admin.cookie())
                .list("actions");
        assertThat(byType).hasSize(2);
        List<Object> byAdmin = api().send("GET", "/api/v1/admin/audit?admin=" + adminNick + "&target=" + target.playerId(), null,
                admin.cookie()).list("actions");
        assertThat(byAdmin).hasSize(2).allSatisfy(r -> assertThat(((Map<?, ?>) r).get("targetNickname")).isEqualTo(targetNick));
        assertThat(api().send("GET", "/api/v1/admin/audit?target=" + targetNick + "&from=" + today + "&to=" + today, null,
                admin.cookie()).list("actions")).hasSize(3);
        assertThat(api().send("GET", "/api/v1/admin/audit?target=" + targetNick + "&to=" + today.minusDays(1), null,
                admin.cookie()).list("actions")).isEmpty();
        assertThat(api().send("GET", "/api/v1/admin/audit/actions", null, admin.cookie()).list("actions"))
                .contains("MAIL_SEND", "NPC_NICKNAMES_RESET");
    }
}
