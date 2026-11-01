package com.ssafy.seoulisland.admin;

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
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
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

/**
 * 관리자 위험 동작 재실행 안전 (9번 2-c): 같은 키 두 번 → 한 번만 반영 + 같은 응답, 같은 키 다른 본문 → 409,
 * 키 없음 → 400, 상태로 막는 동작의 두 번째 요청 → 200 changed:false (감사 · 메일 없음), 두 관리자 동시 → 한 번만.
 * 위조 요청: F1 본문의 실행자 무시 · F2 없는 대상 404 · F3 자기 제재 · F4 코인 범위 · F6 enum 밖 값 · F8 키 재사용.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AdminIdempotencyApiTest {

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

    private static String key() {
        return "k-" + UUID.randomUUID();
    }

    private long count(String sql, Object... args) {
        return jdbc.queryForObject(sql, Long.class, args);
    }

    /**
     * 표 한 줄: 키 없음 400 (쓰기 0) → 키 K 로 성공 (효과 1) → 같은 K 같은 본문 = 같은 상태 · 같은 본문 (효과 그대로)
     * → 같은 K 다른 본문 409 IDEMPOTENCY_KEY_REUSED (효과 그대로). 첫 응답을 돌려준다.
     */
    private Res once(Who admin, String path, Object body, Object otherBody, String effectSql, Object... args) {
        long before = count(effectSql, args);
        Res noKey = fx().call(admin, "POST", path, body, null);
        assertThat(noKey.status()).as("키 없음 %s %s", path, noKey.body()).isEqualTo(400);
        assertThat(noKey.code()).isEqualTo("INVALID_REQUEST");
        assertThat(noKey.details().get("field")).isEqualTo("Idempotency-Key");
        assertThat(fx().call(admin, "POST", path, body, "short").status()).as("짧은 키").isEqualTo(400);
        assertThat(count(effectSql, args)).as("키 없으면 쓰기 0 %s", path).isEqualTo(before);

        String k = key();
        Res first = fx().call(admin, "POST", path, body, k);
        assertThat(first.status()).as("첫 요청 %s %s", path, first.body()).isBetween(200, 299);
        assertThat(count(effectSql, args)).as("효과 1 %s", path).isEqualTo(before + 1);

        Res again = fx().call(admin, "POST", path, body, k);
        assertThat(again.status()).as("재전송 %s", path).isEqualTo(first.status());
        assertThat(again.body()).as("재전송은 처음 응답 그대로 %s", path).isEqualTo(first.body());
        assertThat(count(effectSql, args)).as("재전송 효과 없음 %s", path).isEqualTo(before + 1);

        Res reused = fx().call(admin, "POST", path, otherBody, k);
        assertThat(reused.status()).as("다른 본문 %s %s", path, reused.body()).isEqualTo(409);
        assertThat(reused.code()).isEqualTo("IDEMPOTENCY_KEY_REUSED");
        assertThat(count(effectSql, args)).as("다른 본문 효과 없음 %s", path).isEqualTo(before + 1);
        return first;
    }

    @Test
    @DisplayName("코인 조정 · 우편 · 제재 발급 · XP 조정: 키 필수, 같은 키 = 한 번 · 같은 응답, 다른 본문 409")
    void 재화_제재_XP() {
        Who admin = fx().admin();
        Who target = fx().member();
        String p = "/api/v1/admin/players/" + target.playerId();

        once(admin, p + "/coin-adjustments", Map.of("amount", "500", "reason", "점검 보상"), Map.of("amount", "900", "reason", "점검 보상"),
                "SELECT count(*) FROM coin_transactions WHERE player_id = ?", target.playerId());
        assertThat(count("SELECT coin_balance FROM players WHERE id = ?", target.playerId())).isGreaterThanOrEqualTo(500);
        once(admin, p + "/mail", Map.of("title", "안내", "body", "본문", "reason", "운영 안내"),
                Map.of("title", "안내", "body", "다른 본문", "reason", "운영 안내"),
                "SELECT count(*) FROM player_mail WHERE player_id = ?", target.playerId());
        once(admin, p + "/sanctions", Map.of("type", "CHAT_MUTE", "durationMinutes", 60, "reason", "도배"),
                Map.of("type", "CHAT_MUTE", "durationMinutes", 120, "reason", "도배"),
                "SELECT count(*) FROM sanctions WHERE player_id = ?", target.playerId());
        once(admin, "/api/v1/admin/progression/players/" + target.playerId() + "/adjust",
                Map.of("gameId", "garden", "delta", 40, "reason", "QA 보정"), Map.of("gameId", "garden", "delta", 41, "reason", "QA 보정"),
                "SELECT count(*) FROM admin_actions WHERE action = 'GAME_XP_ADJUST' AND target_id = ?", target.playerId().toString());
        assertThat(count("SELECT xp FROM player_game_xp WHERE player_id = ? AND game_id = 'garden'", target.playerId())).isEqualTo(40);
    }

    @Test
    @DisplayName("강제 퇴장 · 스토리 재시작 · 닉네임 · 비번 초기화: 키 필수, 같은 키 = 한 번. 섬에 없으면 200 changed:false (시도 기록)")
    void 유저_조치() {
        Who admin = fx().admin();
        Who target = fx().member();
        String p = "/api/v1/admin/players/" + target.playerId();

        Res kick = once(admin, p + "/kick", Map.of("reason", "도배"), Map.of("reason", "다른 사유"),
                "SELECT count(*) FROM admin_actions WHERE action = 'PLAYER_KICK' AND target_id = ?", target.playerId().toString());
        assertThat(kick.status()).isEqualTo(200);
        assertThat(kick.body().get("changed")).isEqualTo(false);
        assertThat(kick.body().get("online")).isEqualTo(false);

        jdbc.update("INSERT INTO main_story_progress(player_id, enrollment_type) VALUES (?, 'OPT_IN') ON CONFLICT (player_id) DO NOTHING",
                target.playerId());
        once(admin, p + "/main-story/restart", Map.of("chapter", 2, "reason", "QA 재시작"), Map.of("chapter", 3, "reason", "QA 재시작"),
                "SELECT count(*) FROM admin_actions WHERE action = 'MAIN_STORY_RESTART' AND target_id = ?", target.playerId().toString());

        Res reset = once(admin, p + "/nickname-reset", Map.of("reason", "부적절한 이름"), Map.of("reason", "다른 사유"),
                "SELECT count(*) FROM admin_actions WHERE action = 'NICKNAME_RESET' AND target_id = ?", target.playerId().toString());
        assertThat(reset.body().get("changed")).isEqualTo(true);

        long mails = count("SELECT count(*) FROM player_mail WHERE player_id = ?", target.playerId());
        once(admin, p + "/password-reset", Map.of("reason", "본인 요청"), Map.of("reason", "다른 사유"),
                "SELECT count(*) FROM admin_actions WHERE action = 'PASSWORD_RESET' AND target_id = ?", target.playerId().toString());
        assertThat(count("SELECT count(*) FROM player_mail WHERE player_id = ?", target.playerId())).as("비번 메일 한 통").isEqualTo(mails + 1);
    }

    @Test
    @DisplayName("공지 · 캠페인 · 레이스 시즌 만들기 · 티켓 메모: 키 필수, 같은 키 = 행 1개")
    void 만들기() {
        Who admin = fx().admin();
        String uid = UUID.randomUUID().toString().substring(0, 6);
        once(admin, "/api/v1/admin/announcements", Map.of("kind", "TOAST", "title", "공지 " + uid, "body", "본문"),
                Map.of("kind", "TOAST", "title", "공지 " + uid, "body", "다른 본문"),
                "SELECT count(*) FROM announcements WHERE title = ?", "공지 " + uid);
        once(admin, "/api/v1/admin/reward-campaigns",
                Map.of("title", "보상 " + uid, "amount", 100, "target", "ALL_MEMBERS", "reason", "점검 보상"),
                Map.of("title", "보상 " + uid, "amount", 200, "target", "ALL_MEMBERS", "reason", "점검 보상"),
                "SELECT count(*) FROM reward_campaigns WHERE title = ?", "보상 " + uid);
        Map<String, Object> season = new LinkedHashMap<>(Map.of("code", "i-" + uid, "name", "재실행 시즌", "tracks", List.of("technical"),
                "badgeCode", "b-" + uid, "badgeLabel", "배지", "badgeEmoji", "🏁", "rewardTop", 3, "reason", "시즌 준비"));
        Map<String, Object> otherSeason = new LinkedHashMap<>(season);
        otherSeason.put("name", "다른 이름");
        once(admin, "/api/v1/admin/race-seasons", season, otherSeason, "SELECT count(*) FROM race_seasons WHERE code = ?", "i-" + uid);

        Who member = fx().member();
        Map<String, Object> bug = new HashMap<>();
        bug.put("category", "BUG");
        bug.put("title", "멈춤 " + uid);
        bug.put("body", "차를 타면 멈춰요");
        bug.put("context", Map.of("place", "world"));
        Res ticket = api().send("POST", "/api/v1/feedback", bug, member.cookie());
        assertThat(ticket.status()).as(String.valueOf(ticket.body())).isEqualTo(201);
        UUID ticketId = UUID.fromString(String.valueOf(ticket.body().get("id")));
        once(admin, "/api/v1/admin/tickets/" + ticketId + "/notes", Map.of("isPublic", false, "body", "재현됨"),
                Map.of("isPublic", false, "body", "다른 메모"), "SELECT count(*) FROM ticket_notes WHERE ticket_id = ?", ticketId);

        // 생성 fish-jobs 도 같은 도우미: 키 없으면 본문을 보기 전에 400
        Res fish = fx().call(admin, "POST", "/api/v1/admin/generation/fish-jobs", Map.of("speciesCode", "MINNOW"), null);
        assertThat(fish.status()).isEqualTo(400);
        assertThat(fish.details().get("field")).isEqualTo("Idempotency-Key");
    }

    @Test
    @DisplayName("상태로 막는 동작: 두 번째 요청은 200 changed:false, 감사 · 메일 다시 안 씀 (해제 · 신고 처리 · 공지 취소 · 점검 끝 · 스토리 상태 · NPC 신고)")
    void 상태_두번째는_changed_false() {
        Who admin = fx().admin();
        Who target = fx().member();
        String p = "/api/v1/admin/players/" + target.playerId();

        // 제재 해제
        Res issued = fx().call(admin, "POST", p + "/sanctions", Map.of("type", "CHAT_MUTE", "durationMinutes", 60, "reason", "도배"));
        String sanctionId = String.valueOf(issued.body().get("id"));
        Res r1 = fx().call(admin, "POST", "/api/v1/admin/sanctions/" + sanctionId + "/revoke", Map.of("reason", "오해"));
        assertThat(r1.body().get("changed")).isEqualTo(true);
        long audits = count("SELECT count(*) FROM admin_actions WHERE admin_player_id = ?", admin.playerId());
        long mails = count("SELECT count(*) FROM player_mail WHERE player_id = ?", target.playerId());
        Res r2 = fx().call(admin, "POST", "/api/v1/admin/sanctions/" + sanctionId + "/revoke", Map.of("reason", "오해"));
        assertThat(r2.status()).isEqualTo(200);
        assertThat(r2.body().get("changed")).isEqualTo(false);
        assertThat(fx().call(admin, "POST", "/api/v1/admin/sanctions/" + UUID.randomUUID() + "/revoke", Map.of("reason", "없음")).status())
                .as("없는 제재는 404").isEqualTo(404);
        assertThat(count("SELECT count(*) FROM admin_actions WHERE admin_player_id = ?", admin.playerId())).isEqualTo(audits);
        assertThat(count("SELECT count(*) FROM player_mail WHERE player_id = ?", target.playerId())).isEqualTo(mails);

        // 공지 취소 · 점검 끝
        Res banner = fx().call(admin, "POST", "/api/v1/admin/announcements", Map.of("kind", "BANNER", "title", "띠 공지", "body", ""));
        String bannerId = String.valueOf(banner.body().get("id"));
        assertThat(fx().call(admin, "POST", "/api/v1/admin/announcements/" + bannerId + "/cancel", Map.of("reason", "내림")).body().get("changed"))
                .isEqualTo(true);
        audits = count("SELECT count(*) FROM admin_actions WHERE admin_player_id = ?", admin.playerId());
        Res cancel2 = fx().call(admin, "POST", "/api/v1/admin/announcements/" + bannerId + "/cancel", Map.of("reason", "내림"));
        assertThat(cancel2.status()).isEqualTo(200);
        assertThat(cancel2.body().get("changed")).isEqualTo(false);
        UUID window = UUID.randomUUID();
        jdbc.update("INSERT INTO maintenance_windows (id, starts_at, ends_at, message, created_by, ended_at, ended_by) "
                + "VALUES (?, now() - interval '1 hour', now() + interval '1 hour', '점검', ?, now(), ?)", window, admin.playerId(), admin.playerId());
        Res end2 = fx().call(admin, "POST", "/api/v1/admin/maintenance/" + window + "/end", Map.of("reason", "점검 끝"));
        assertThat(end2.status()).as(String.valueOf(end2.body())).isEqualTo(200);
        assertThat(end2.body().get("changed")).isEqualTo(false);
        assertThat(count("SELECT count(*) FROM admin_actions WHERE admin_player_id = ?", admin.playerId())).isEqualTo(audits);

        // 메인 스토리 상태 같은 값 · 닉네임 같은 값
        jdbc.update("INSERT INTO main_story_progress(player_id, enrollment_type) VALUES (?, 'OPT_IN') ON CONFLICT (player_id) DO NOTHING",
                target.playerId());
        jdbc.update("UPDATE main_story_progress SET status = 'ACTIVE' WHERE player_id = ?", target.playerId());
        Res same = fx().call(admin, "PUT", p + "/main-story/status", Map.of("active", true, "reason", "켜기"));
        assertThat(same.status()).as(String.valueOf(same.body())).isEqualTo(200);
        assertThat(same.body().get("changed")).isEqualTo(false);
        String nick = jdbc.queryForObject("SELECT nickname FROM players WHERE id = ?", String.class, target.playerId());
        assertThat(fx().call(admin, "PATCH", p + "/nickname", Map.of("nickname", nick, "reason", "그대로")).body().get("changed")).isEqualTo(false);
        assertThat(count("SELECT count(*) FROM admin_actions WHERE admin_player_id = ?", admin.playerId())).isEqualTo(audits);

        // NPC 대사 신고
        UUID npcReport = jdbc.queryForObject("INSERT INTO npc_reports (player_id, npc_code, mode, speech) VALUES (?, 'yuna', 'talk', '안녕') RETURNING id",
                UUID.class, target.playerId());
        Res n1 = fx().call(admin, "POST", "/api/v1/admin/npc/reports/" + npcReport + "/resolve", Map.of("resolution", "fixed", "reason", "고침"));
        assertThat(n1.body().get("changed")).as(String.valueOf(n1.body())).isEqualTo(true);
        audits = count("SELECT count(*) FROM admin_actions WHERE admin_player_id = ?", admin.playerId());
        Res n2 = fx().call(admin, "POST", "/api/v1/admin/npc/reports/" + npcReport + "/resolve", Map.of("resolution", "ignored", "reason", "또 처리"));
        assertThat(n2.status()).isEqualTo(200);
        assertThat(n2.body().get("changed")).isEqualTo(false);
        assertThat(n2.body().get("resolution")).isEqualTo("fixed");
        assertThat(fx().call(admin, "POST", "/api/v1/admin/npc/reports/" + UUID.randomUUID() + "/resolve",
                Map.of("resolution", "fixed", "reason", "없음")).status()).isEqualTo(404);
        assertThat(count("SELECT count(*) FROM admin_actions WHERE admin_player_id = ?", admin.playerId())).isEqualTo(audits);
    }

    @Test
    @DisplayName("제재 상태 규칙: 같은 종류 유효 제재보다 길지 않으면 409 SANCTION_ALREADY_ACTIVE, 더 길면 연장 발급. F3 자기 제재 409 · F6 enum 밖 400")
    void 제재_상태_규칙() {
        Who admin = fx().admin();
        Who target = fx().member();
        String p = "/api/v1/admin/players/" + target.playerId() + "/sanctions";
        Res first = fx().call(admin, "POST", p, Map.of("type", "CHAT_MUTE", "durationMinutes", 60, "reason", "도배"));
        assertThat(first.status()).isEqualTo(200);
        Res shorter = fx().call(admin, "POST", p, Map.of("type", "CHAT_MUTE", "durationMinutes", 30, "reason", "도배"));
        assertThat(shorter.status()).isEqualTo(409);
        assertThat(shorter.code()).isEqualTo("SANCTION_ALREADY_ACTIVE");
        assertThat(shorter.details().get("sanctionId")).isEqualTo(first.body().get("id"));
        assertThat(fx().call(admin, "POST", p, Map.of("type", "CHAT_MUTE", "durationMinutes", 60, "reason", "도배")).status())
                .as("같은 길이 = 같은 제재").isEqualTo(409);
        assertThat(fx().call(admin, "POST", p, Map.of("type", "GAME_BAN", "durationMinutes", 10, "reason", "다른 종류")).status())
                .as("다른 종류는 따로").isEqualTo(200);
        assertThat(fx().call(admin, "POST", p, Map.of("type", "CHAT_MUTE", "durationMinutes", 1440, "reason", "연장")).status())
                .as("더 길면 연장").isEqualTo(200);
        Map<String, Object> permanent = new HashMap<>(Map.of("type", "CHAT_MUTE", "reason", "영구"));
        assertThat(fx().call(admin, "POST", p, permanent).status()).as("영구는 기간 있는 것보다 길다").isEqualTo(200);
        assertThat(fx().call(admin, "POST", p, Map.of("type", "CHAT_MUTE", "durationMinutes", 525600, "reason", "1년")).status())
                .as("영구가 있으면 무엇도 더 길지 않다").isEqualTo(409);
        assertThat(fx().call(admin, "POST", p, Map.of("type", "WARNING", "reason", "경고")).status()).as("경고는 규칙 밖").isEqualTo(200);
        assertThat(fx().call(admin, "POST", p, Map.of("type", "WARNING", "reason", "경고 또")).status()).isEqualTo(200);

        // F3 자기 자신 · F6 enum 밖 값
        Res self = fx().call(admin, "POST", "/api/v1/admin/players/" + admin.playerId() + "/sanctions",
                Map.of("type", "CHAT_MUTE", "durationMinutes", 60, "reason", "자기"));
        assertThat(self.status()).isEqualTo(409);
        assertThat(self.code()).isEqualTo("SELF_SANCTION");
        long before = count("SELECT count(*) FROM sanctions WHERE player_id = ?", target.playerId());
        assertThat(fx().call(admin, "POST", p, Map.of("type", "SUPER_BAN", "reason", "없는 종류")).status()).isEqualTo(400);
        assertThat(fx().call(admin, "POST", p, Map.of("type", "CHAT_MUTE", "durationMinutes", -5, "reason", "음수")).status()).isEqualTo(400);
        assertThat(count("SELECT count(*) FROM sanctions WHERE player_id = ?", target.playerId())).isEqualTo(before);
    }

    @Test
    @DisplayName("F1 본문의 실행자 무시 · F2 없는 대상 404 (쓰기 0) · F4 코인 범위 · F6 신고 처리 enum 밖")
    void 위조_요청() {
        Who admin = fx().admin();
        Who other = fx().admin();
        Who target = fx().member();
        String p = "/api/v1/admin/players/" + target.playerId();

        // F1: 다른 관리자를 실행자로 끼워 넣어도 감사 행 실행자 = 세션
        Map<String, Object> forged = new HashMap<>(Map.of("type", "CHAT_MUTE", "durationMinutes", 60, "reason", "위조 시도"));
        forged.put("adminPlayerId", other.playerId().toString());
        forged.put("issuedBy", other.playerId().toString());
        forged.put("actor", other.playerId().toString());
        Res res = fx().call(admin, "POST", p + "/sanctions", forged);
        assertThat(res.status()).as(String.valueOf(res.body())).isEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT issued_by FROM sanctions WHERE id = ?::uuid", UUID.class, res.body().get("id")))
                .isEqualTo(admin.playerId());
        assertThat(jdbc.queryForObject("SELECT admin_player_id FROM admin_actions WHERE action = 'SANCTION_ISSUE' AND target_id = ?",
                UUID.class, target.playerId().toString())).isEqualTo(admin.playerId());
        assertThat(count("SELECT count(*) FROM admin_actions WHERE admin_player_id = ?", other.playerId())).isZero();

        // F2: 없는 대상 → 404, 쓰기 0 (키는 남지 않아 같은 키를 바른 대상에 다시 쓸 수 있다)
        String ghost = "/api/v1/admin/players/" + UUID.randomUUID();
        long[] state = {count("SELECT count(*) FROM sanctions"), count("SELECT count(*) FROM coin_transactions"),
                count("SELECT count(*) FROM admin_actions WHERE admin_player_id = ?", admin.playerId())};
        String k = key();
        assertThat(fx().call(admin, "POST", ghost + "/sanctions", Map.of("type", "CHAT_MUTE", "durationMinutes", 60, "reason", "없음"), k).status())
                .isEqualTo(404);
        assertThat(fx().call(admin, "POST", ghost + "/coin-adjustments", Map.of("amount", "10", "reason", "없음")).status()).isEqualTo(404);
        assertThat(fx().call(admin, "POST", ghost + "/kick", Map.of("reason", "없음")).status()).isEqualTo(404);
        assertThat(fx().call(admin, "POST", "/api/v1/admin/progression/players/" + UUID.randomUUID() + "/adjust",
                Map.of("gameId", "garden", "delta", 5, "reason", "없음")).status()).isEqualTo(404);
        assertThat(new long[] {count("SELECT count(*) FROM sanctions"), count("SELECT count(*) FROM coin_transactions"),
                count("SELECT count(*) FROM admin_actions WHERE admin_player_id = ?", admin.playerId())}).isEqualTo(state);
        assertThat(count("SELECT count(*) FROM business_operations WHERE actor_player_id = ? AND idempotency_key = ?", admin.playerId(), k))
                .isZero();

        // F4: 잔액 넘는 회수 · 소수 · 문자열 → 400/409, 원장 0줄
        long ledger = count("SELECT count(*) FROM coin_transactions WHERE player_id = ?", target.playerId());
        Res over = fx().call(admin, "POST", p + "/coin-adjustments", Map.of("amount", "-999999999", "reason", "회수"));
        assertThat(over.status()).isEqualTo(409);
        assertThat(over.code()).isEqualTo("INSUFFICIENT_COIN");
        assertThat(fx().call(admin, "POST", p + "/coin-adjustments", Map.of("amount", "1.5", "reason", "소수")).status()).isEqualTo(400);
        assertThat(fx().call(admin, "POST", p + "/coin-adjustments", Map.of("amount", "abc", "reason", "문자열")).status()).isEqualTo(400);
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE player_id = ?", target.playerId())).isEqualTo(ledger);

        // F6: 신고 처리 enum 밖
        Res report = api().send("POST", "/api/v1/player-reports", Map.of("targetPlayerId", target.playerId(), "reason", "SPAM"),
                fx().member().cookie());
        assertThat(report.status()).as(String.valueOf(report.body())).isBetween(200, 201);
        String reportId = String.valueOf(report.body().get("id"));
        assertThat(fx().call(admin, "POST", "/api/v1/admin/player-reports/" + reportId + "/resolve",
                Map.of("action", "ADMIN", "reason", "없는 처리")).status()).isEqualTo(400);
    }

    @Autowired
    com.ssafy.seoulisland.admin.feedback.TicketAdminController ticketAdmin;

    @Test
    @DisplayName("티켓 auto-fix: 같은 지시로 이미 맡긴 진행 중 티켓은 200 changed:false (GitLab · 감사 없음). qa-todo/run 실행 중이면 409 ASSET_BUSY")
    void 자동_작업_qatodo() {
        Who admin = fx().admin();
        Who member = fx().member();
        Map<String, Object> bug = new HashMap<>();
        bug.put("category", "BUG");
        bug.put("title", "자동 작업 대상");
        bug.put("body", "로그인 버튼이 안 눌려요");
        bug.put("context", Map.of("place", "world"));
        UUID ticket = UUID.fromString(String.valueOf(api().send("POST", "/api/v1/feedback", bug, member.cookie()).body().get("id")));
        int iid = 900_000 + (int) (Math.random() * 99_999);
        String instruction = "로그인 버튼 클릭 영역을 고쳐 주세요";
        jdbc.update("UPDATE feedback_tickets SET status = 'IN_PROGRESS', gitlab_issue_iid = ? WHERE id = ?", iid, ticket);
        jdbc.update("INSERT INTO ticket_notes (id, ticket_id, author_player_id, public, body) VALUES (?, ?, ?, false, ?)",
                UUID.randomUUID(), ticket, admin.playerId(), "🤖 자동 작업 맡김 (#" + iid + ")\n" + instruction);
        long audits = count("SELECT count(*) FROM admin_actions WHERE admin_player_id = ?", admin.playerId());
        Res same = fx().call(admin, "POST", "/api/v1/admin/tickets/" + ticket + "/auto-fix", Map.of("instruction", instruction, "reason", "재현 확인"));
        assertThat(same.status()).as(String.valueOf(same.body())).isEqualTo(200);
        assertThat(same.body().get("changed")).isEqualTo(false);
        // 지시를 바꾼 "다시 맡기기" 는 상태로 막지 않는다 (테스트 설정은 GitLab 이 꺼져 있어 그 다음 단계에서 409)
        Res other = fx().call(admin, "POST", "/api/v1/admin/tickets/" + ticket + "/auto-fix", Map.of("instruction", "다른 지시로 다시 해 주세요", "reason", "재현 확인"));
        assertThat(other.code()).isEqualTo("GITLAB_OFF");
        assertThat(count("SELECT count(*) FROM admin_actions WHERE admin_player_id = ?", admin.playerId())).isEqualTo(audits);

        ticketAdmin.qaTodoRunning.set(true);
        try {
            Res busy = fx().call(admin, "POST", "/api/v1/admin/qa-todo/run", Map.of());
            assertThat(busy.status()).isEqualTo(409);
            assertThat(busy.code()).isEqualTo("ASSET_BUSY");
        } finally {
            ticketAdmin.qaTodoRunning.set(false);
        }
        assertThat(count("SELECT count(*) FROM admin_actions WHERE admin_player_id = ?", admin.playerId())).isEqualTo(audits);
    }

    // ---------- 두 관리자 동시 ----------

    /** 다른 관리자 둘이 같은 순간에 보낸다 (각자 새 키). */
    private List<Res> race(Who a, Who b, String method, String path, Object body) throws Exception {
        CountDownLatch ready = new CountDownLatch(2);
        CountDownLatch go = new CountDownLatch(1);
        Map<String, String> ha = fx().headers(a);
        Map<String, String> hb = fx().headers(b);
        ha.put("Idempotency-Key", key());
        hb.put("Idempotency-Key", key());
        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            List<Callable<Res>> jobs = List.of(
                    () -> { ready.countDown(); go.await(); return api().sendWithHeaders(method, path, body, ha); },
                    () -> { ready.countDown(); go.await(); return api().sendWithHeaders(method, path, body, hb); });
            List<Future<Res>> futures = new ArrayList<>();
            for (Callable<Res> j : jobs) {
                futures.add(pool.submit(j));
            }
            assertThat(ready.await(10, TimeUnit.SECONDS)).isTrue();
            go.countDown();
            List<Res> out = new ArrayList<>();
            for (Future<Res> f : futures) {
                out.add(f.get(30, TimeUnit.SECONDS));
            }
            return out;
        } finally {
            pool.shutdownNow();
        }
    }

    private static long changed(List<Res> rs) {
        return rs.stream().filter(r -> r.status() == 200 && !Boolean.FALSE.equals(r.body().get("changed"))).count();
    }

    @Test
    @DisplayName("두 관리자 동시: 제재 발급 · 해제 · 신고 처리 → 성공 1, 나머지 409 또는 changed:false, 유효 제재 1개")
    void 두_관리자_동시() throws Exception {
        Who a = fx().admin();
        Who b = fx().admin();

        Who t1 = fx().member();
        List<Res> issue = race(a, b, "POST", "/api/v1/admin/players/" + t1.playerId() + "/sanctions",
                Map.of("type", "GAME_BAN", "durationMinutes", 60, "reason", "동시 정지"));
        assertThat(issue).extracting(Res::status).containsExactlyInAnyOrder(200, 409);
        assertThat(issue).filteredOn(r -> r.status() == 409).extracting(Res::code).containsExactly("SANCTION_ALREADY_ACTIVE");
        assertThat(count("SELECT count(*) FROM sanctions WHERE player_id = ? AND revoked_at IS NULL", t1.playerId())).isEqualTo(1);

        String sanctionId = String.valueOf(issue.stream().filter(r -> r.status() == 200).findFirst().orElseThrow().body().get("id"));
        long mails = count("SELECT count(*) FROM player_mail WHERE player_id = ?", t1.playerId());
        List<Res> revoke = race(a, b, "POST", "/api/v1/admin/sanctions/" + sanctionId + "/revoke", Map.of("reason", "동시 해제"));
        assertThat(revoke).extracting(Res::status).containsOnly(200);
        assertThat(changed(revoke)).isEqualTo(1);
        assertThat(count("SELECT count(*) FROM admin_actions WHERE action = 'SANCTION_REVOKE' AND target_id = ?", t1.playerId().toString()))
                .isEqualTo(1);
        assertThat(count("SELECT count(*) FROM player_mail WHERE player_id = ?", t1.playerId())).as("해제 메일 한 통").isEqualTo(mails + 1);

        Who t2 = fx().member();
        Res report = api().send("POST", "/api/v1/player-reports", Map.of("targetPlayerId", t2.playerId(), "reason", "SPAM"),
                fx().member().cookie());
        String reportId = String.valueOf(report.body().get("id"));
        List<Res> resolve = race(a, b, "POST", "/api/v1/admin/player-reports/" + reportId + "/resolve",
                Map.of("action", "CHAT_MUTE", "durationMinutes", 60, "reason", "동시 처리", "group", false));
        assertThat(resolve).extracting(Res::status).containsOnly(200);
        assertThat(changed(resolve)).isEqualTo(1);
        Res late = resolve.stream().filter(r -> Boolean.FALSE.equals(r.body().get("changed"))).findFirst().orElseThrow();
        assertThat(late.body().get("status")).isEqualTo("RESOLVED");
        assertThat(late.body().get("sanctionId")).isNotNull();
        assertThat(count("SELECT count(*) FROM sanctions WHERE player_id = ?", t2.playerId())).isEqualTo(1);
        assertThat(count("SELECT count(*) FROM admin_actions WHERE action = 'REPORT_RESOLVE' AND target_id = ?", reportId)).isEqualTo(1);
    }

    @Test
    @DisplayName("두 관리자 동시 강제 퇴장: 한 번만 내보내고 다른 쪽은 changed:false")
    void 두_관리자_동시_퇴장() throws Exception {
        Who a = fx().admin();
        Who b = fx().admin();
        Who target = fx().member();
        Listener island = new Listener().open(target.cookie());
        island.await("welcome");

        List<Res> kick = race(a, b, "POST", "/api/v1/admin/players/" + target.playerId() + "/kick", Map.of("reason", "동시 퇴장"));
        assertThat(kick).extracting(Res::status).containsOnly(200);
        assertThat(changed(kick)).isEqualTo(1);
        assertThat(kick).extracting(r -> ((Number) r.body().get("kicked")).intValue()).containsExactlyInAnyOrder(1, 0);
        assertThat(island.await("bye").path("reason").asString()).isEqualTo("admin_kick");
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
}
