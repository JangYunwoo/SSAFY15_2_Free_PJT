package com.ssafy.seoulisland.admin;

import static org.assertj.core.api.Assertions.assertThat;

import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.AdminFixtures.Who;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import tools.jackson.databind.json.JsonMapper;

/**
 * 감사 로그 일관성 (9번 2-b): 요청 ID · IP 자동 채움, 사유 2~500자, 사유를 받게 바뀐 API 7개,
 * 민감정보가 payload · reason 에 없음, 본문의 실행자 위조 무시(F1), 감사 화면의 requestId.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AdminAuditApiTest {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    @Value("${local.server.port}")
    int port;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    AdminAuditLog audit;

    private ApiClient api() {
        return new ApiClient(port);
    }

    private AdminFixtures fx() {
        return new AdminFixtures(api(), jdbc);
    }

    private long rows(Who admin) {
        return jdbc.queryForObject("SELECT count(*) FROM admin_actions WHERE admin_player_id = ?", Long.class, admin.playerId());
    }

    private static void reasonRejected(Res res) {
        assertThat(res.status()).as(String.valueOf(res.body())).isEqualTo(400);
        assertThat(res.code()).isEqualTo("INVALID_REQUEST");
        assertThat(res.details()).containsEntry("field", "reason");
    }

    @Test
    @DisplayName("요청 안 기록: request_id = 응답 헤더 X-Request-Id, IP 는 X-Forwarded-For 첫 값 · 감사 화면에 requestId")
    void 요청_ID_와_IP() throws Exception {
        Who admin = fx().admin();
        Map<String, String> headers = new HashMap<>(fx().headers(admin));
        headers.put("Idempotency-Key", "k-" + UUID.randomUUID());
        HttpRequest.Builder req = HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/admin/announcements"))
                .timeout(Duration.ofSeconds(30))
                .header("Content-Type", "application/json")
                .header("X-Forwarded-For", "203.0.113.7, 10.0.0.1")
                .POST(HttpRequest.BodyPublishers.ofString(JSON.writeValueAsString(Map.of("kind", "BANNER", "title", "요청 ID 확인",
                        "body", "본문", "endsAt", Instant.now().plus(1, ChronoUnit.HOURS).toString()))));
        headers.forEach(req::header);
        HttpResponse<String> res = HttpClient.newHttpClient().send(req.build(), HttpResponse.BodyHandlers.ofString());
        assertThat(res.statusCode()).as(res.body()).isEqualTo(200);
        String requestId = res.headers().firstValue("X-Request-Id").orElseThrow();

        Map<String, Object> row = jdbc.queryForMap(
                "SELECT request_id, request_ip, payload::text AS payload FROM admin_actions WHERE admin_player_id = ? AND action = 'ANNOUNCE'",
                admin.playerId());
        assertThat(row.get("request_id")).isEqualTo(requestId);
        assertThat(row.get("request_ip")).isEqualTo("203.0.113.7");
        // ANNOUNCE 는 본문 앞 100자를 after 에
        assertThat((String) row.get("payload")).contains("\"after\"").contains("본문");

        Res list = fx().call(admin, "GET", "/api/v1/admin/audit?adminId=" + admin.playerId(), null);
        assertThat(list.status()).isEqualTo(200);
        @SuppressWarnings("unchecked")
        Map<String, Object> first = (Map<String, Object>) list.list("actions").get(0);
        assertThat(first).containsEntry("requestId", requestId);
    }

    @Test
    @DisplayName("더 보기: limit · offset 으로 끊어 읽고, 다음 장이 있으면 hasMore, 겹치거나 빠지는 줄이 없다")
    @SuppressWarnings("unchecked")
    void 더_보기() {
        Who admin = fx().admin();
        for (int i = 0; i < 5; i++) {
            jdbc.update("INSERT INTO admin_actions (admin_player_id, action, reason, created_at) VALUES (?, 'TEST_PAGE', '쪽', now() - make_interval(secs => ?))",
                    admin.playerId(), i);
        }
        String base = "/api/v1/admin/audit?action=TEST_PAGE&adminId=" + admin.playerId();
        Res first = fx().call(admin, "GET", base + "&limit=2", null);
        Res second = fx().call(admin, "GET", base + "&limit=2&offset=2", null);
        Res last = fx().call(admin, "GET", base + "&limit=2&offset=4", null);
        assertThat(first.body().get("hasMore")).isEqualTo(true);
        assertThat(second.body().get("hasMore")).isEqualTo(true);
        assertThat(last.body().get("hasMore")).isEqualTo(false);
        java.util.List<Object> ids = new java.util.ArrayList<>();
        for (Res r : java.util.List.of(first, second, last)) {
            for (Object row : r.list("actions")) ids.add(((Map<String, Object>) row).get("id"));
        }
        assertThat(ids).hasSize(5).doesNotHaveDuplicates();
    }

    @Test
    @DisplayName("요청 밖(스케줄러) 기록은 request_id · IP 가 NULL 이어도 성공")
    void 요청_밖은_NULL() {
        Who admin = fx().admin();
        UUID id = audit.record(admin.playerId(), "TEST_SCHEDULER", "TEST", "x", "스케줄러 기록", Map.of());
        Map<String, Object> row = jdbc.queryForMap("SELECT request_id, request_ip FROM admin_actions WHERE id = ?", id);
        assertThat(row.get("request_id")).isNull();
        assertThat(row.get("request_ip")).isNull();
    }

    @Test
    @DisplayName("레이스 시즌 만들기 · 켜기 · 끝내기: 사유 없음 400 + 기록 0, 사유 있음 → 그 사유로 1행 · 전/후 상태")
    void 레이스_시즌_사유() {
        Who admin = fx().admin();
        String code = "rs-" + UUID.randomUUID().toString().substring(0, 8);
        Map<String, Object> season = new LinkedHashMap<>(Map.of("code", code, "name", "사유 시즌",
                "tracks", List.of(com.ssafy.seoulisland.kart.KartTracks.DEFAULT_TRACK), "badgeCode", code, "badgeLabel", "배지",
                "badgeEmoji", "🏁"));
        reasonRejected(fx().call(admin, "POST", "/api/v1/admin/race-seasons", season));
        season.put("reason", "a");
        reasonRejected(fx().call(admin, "POST", "/api/v1/admin/race-seasons", season));
        assertThat(rows(admin)).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM race_seasons WHERE code = ?", Long.class, code)).isZero();

        season.put("reason", "가을 대회 준비");
        Res created = fx().call(admin, "POST", "/api/v1/admin/race-seasons", season);
        assertThat(created.status()).as(String.valueOf(created.body())).isEqualTo(200);
        String id = String.valueOf(created.body().get("id"));
        assertThat(reasonOf(admin, "RACE_SEASON_CREATE")).isEqualTo("가을 대회 준비");

        jdbc.update("UPDATE race_seasons SET status = 'ENDED', ended_at = now() WHERE status = 'ACTIVE'");
        reasonRejected(fx().call(admin, "POST", "/api/v1/admin/race-seasons/" + id + "/activate", null));
        reasonRejected(fx().call(admin, "POST", "/api/v1/admin/race-seasons/" + id + "/activate", Map.of("reason", " ")));
        assertThat(jdbc.queryForObject("SELECT status FROM race_seasons WHERE id = ?::uuid", String.class, id)).isEqualTo("SCHEDULED");
        assertThat(fx().call(admin, "POST", "/api/v1/admin/race-seasons/" + id + "/activate", Map.of("reason", "시즌 시작")).status())
                .isEqualTo(200);
        assertThat(reasonOf(admin, "RACE_SEASON_ACTIVATE")).isEqualTo("시즌 시작");
        assertThat(payloadOf(admin, "RACE_SEASON_ACTIVATE")).contains("\"before\"").contains("SCHEDULED").contains("ACTIVE");

        reasonRejected(fx().call(admin, "POST", "/api/v1/admin/race-seasons/" + id + "/end", Map.of("reason", "x")));
        assertThat(jdbc.queryForObject("SELECT status FROM race_seasons WHERE id = ?::uuid", String.class, id)).isEqualTo("ACTIVE");
        assertThat(fx().call(admin, "POST", "/api/v1/admin/race-seasons/" + id + "/end", Map.of("reason", "시즌 마감")).status())
                .isEqualTo(200);
        assertThat(reasonOf(admin, "RACE_SEASON_END")).isEqualTo("시즌 마감");
        assertThat(rows(admin)).isEqualTo(3);
    }

    @Test
    @DisplayName("공지 내리기 · 점검 끝: 사유 없음 400 + 그대로, 사유 있음 → 그 사유로 1행 (F1: 본문의 실행자 id 무시)")
    void 공지_점검_사유() {
        Who admin = fx().admin();
        Who other = fx().admin();
        Res banner = fx().call(admin, "POST", "/api/v1/admin/announcements", Map.of("kind", "BANNER", "title", "사유 배너",
                "body", "", "endsAt", Instant.now().plus(1, ChronoUnit.HOURS).toString()));
        String bannerId = String.valueOf(banner.body().get("id"));
        long before = rows(admin);
        reasonRejected(fx().call(admin, "POST", "/api/v1/admin/announcements/" + bannerId + "/cancel", null));
        assertThat(rows(admin)).isEqualTo(before);
        assertThat(jdbc.queryForObject("SELECT cancelled_at IS NULL FROM announcements WHERE id = ?::uuid", Boolean.class, bannerId)).isTrue();
        // 본문에 다른 관리자를 실행자로 끼워도 세션 관리자로 남는다
        Res cancelled = fx().call(admin, "POST", "/api/v1/admin/announcements/" + bannerId + "/cancel",
                Map.of("reason", "오타 수정", "adminPlayerId", other.playerId().toString(), "actor", other.playerId().toString()));
        assertThat(cancelled.status()).as(String.valueOf(cancelled.body())).isEqualTo(200);
        assertThat(reasonOf(admin, "ANNOUNCE_CANCEL")).isEqualTo("오타 수정");
        assertThat(rows(other)).isZero();

        jdbc.update("UPDATE maintenance_windows SET ended_at = now() WHERE ended_at IS NULL");
        Res scheduled = fx().call(admin, "POST", "/api/v1/admin/maintenance", Map.of(
                "startsAt", Instant.now().plus(1, ChronoUnit.DAYS).toString(),
                "endsAt", Instant.now().plus(2, ChronoUnit.DAYS).toString(), "message", "정기 점검"));
        assertThat(scheduled.status()).as(String.valueOf(scheduled.body())).isEqualTo(200);
        String windowId = String.valueOf(scheduled.body().get("id"));
        reasonRejected(fx().call(admin, "POST", "/api/v1/admin/maintenance/" + windowId + "/end", Map.of()));
        assertThat(jdbc.queryForObject("SELECT ended_at IS NULL FROM maintenance_windows WHERE id = ?::uuid", Boolean.class, windowId)).isTrue();
        assertThat(fx().call(admin, "POST", "/api/v1/admin/maintenance/" + windowId + "/end", Map.of("reason", "예약 취소")).status())
                .isEqualTo(200);
        assertThat(reasonOf(admin, "MAINTENANCE_END")).isEqualTo("예약 취소");
    }

    @Test
    @DisplayName("디자인 대상 지급: 사유 없음 400 + 지급 0, 사유 있음 → 그 사유로 1행")
    void 디자인_대상_사유() {
        Who admin = fx().admin();
        Who owner = fx().member();
        Function<Map<String, Object>, Res> provision = body -> {
            Map<String, String> headers = new HashMap<>(fx().headers(admin));
            headers.put("Idempotency-Key", UUID.randomUUID().toString());
            return api().sendWithHeaders("POST", "/api/v1/admin/players/" + owner.playerId() + "/design-targets", body, headers);
        };
        reasonRejected(provision.apply(Map.of("templateId", "vehicle-l3-v1")));
        reasonRejected(provision.apply(Map.of("templateId", "vehicle-l3-v1", "reason", "ㅇ")));
        assertThat(jdbc.queryForObject("SELECT count(*) FROM design_targets WHERE player_id = ?", Long.class, owner.playerId())).isZero();
        assertThat(rows(admin)).isZero();
        Res ok = provision.apply(Map.of("templateId", "vehicle-l3-v1", "reason", "QA 차 대상 지급"));
        assertThat(ok.status()).as(String.valueOf(ok.body())).isEqualTo(201);
        assertThat(reasonOf(admin, "DESIGN_TARGET_PROVISION")).isEqualTo("QA 차 대상 지급");
    }

    @Test
    @DisplayName("티켓 자동 작업: 사유 없음 · 1자는 400 + 기록 0 (사유를 넣으면 사유 검사는 지나간다)")
    void 자동_작업_사유() {
        Who admin = fx().admin();
        UUID ticket = UUID.randomUUID();
        reasonRejected(fx().call(admin, "POST", "/api/v1/admin/tickets/" + ticket + "/auto-fix", Map.of("instruction", "로그인 버튼이 안 눌리는 문제를 고쳐 주세요")));
        reasonRejected(fx().call(admin, "POST", "/api/v1/admin/tickets/" + ticket + "/auto-fix",
                Map.of("instruction", "로그인 버튼이 안 눌리는 문제를 고쳐 주세요", "reason", "a")));
        Res passed = fx().call(admin, "POST", "/api/v1/admin/tickets/" + ticket + "/auto-fix",
                Map.of("instruction", "로그인 버튼이 안 눌리는 문제를 고쳐 주세요", "reason", "재현 확인함"));
        // 테스트 설정은 GitLab 이 꺼져 있다 → 사유 검사 다음 단계(GITLAB_OFF · 없는 티켓)에서 멈춘다
        assertThat(passed.code()).isNotEqualTo("INVALID_REQUEST");
        assertThat(rows(admin)).isZero();
    }

    @Test
    @DisplayName("사유가 501자면 400 (사유 검사가 모든 쓰기에 같다)")
    void 사유_길이_상한() {
        Who admin = fx().admin();
        Who target = fx().member();
        reasonRejected(fx().call(admin, "PUT", "/api/v1/admin/players/" + target.playerId() + "/beta-tester",
                Map.of("betaTester", true, "reason", "가".repeat(501))));
        assertThat(rows(admin)).isZero();
        assertThat(fx().call(admin, "PUT", "/api/v1/admin/players/" + target.playerId() + "/beta-tester",
                Map.of("betaTester", true, "reason", "가".repeat(500))).status()).isEqualTo(200);
    }

    @Test
    @DisplayName("민감정보: 비밀번호 초기화 · 개인정보 펼치기 기록에 새 비번 · 로그인 id 원문이 없다")
    void 민감정보_없음() {
        Who admin = fx().admin();
        Who target = fx().member();
        Res reset = fx().call(admin, "POST", "/api/v1/admin/players/" + target.playerId() + "/password-reset", Map.of("reason", "본인 요청"));
        assertThat(reset.status()).as(String.valueOf(reset.body())).isEqualTo(200);
        Map<String, Object> pw = jdbc.queryForMap(
                "SELECT reason, payload::text AS payload FROM admin_actions WHERE admin_player_id = ? AND action = 'PASSWORD_RESET'",
                admin.playerId());
        assertThat(pw.get("reason") + " " + pw.get("payload")).doesNotContain(AdminActionService.RESET_PASSWORD);

        Res reveal = fx().call(admin, "POST", "/api/v1/admin/players/" + target.playerId() + "/identity", null);
        assertThat(reveal.status()).isEqualTo(200);
        Map<String, Object> pii = jdbc.queryForMap(
                "SELECT reason, payload::text AS payload FROM admin_actions WHERE admin_player_id = ? AND action = 'PII_REVEAL'",
                admin.playerId());
        assertThat(pii.get("reason")).isEqualTo("CS 조회");
        assertThat(pii.get("reason") + " " + pii.get("payload")).doesNotContain(target.loginId());
    }

    @Test
    @DisplayName("QA 체크리스트 결과 · 내부 메모도 감사에 남는다 (사유는 비우면 기본 문구, 적으면 2자 이상)")
    void QA_보드_기록() {
        Who admin = fx().admin();
        String rel = "v-audit-" + UUID.randomUUID().toString().substring(0, 6);
        String path = "/api/v1/admin/qa-checklist/" + rel + "/items/login";
        Res first = fx().call(admin, "PUT", path, Map.of("status", "PASS"));
        assertThat(first.status()).as(String.valueOf(first.body())).isEqualTo(200);
        assertThat(fx().call(admin, "PUT", path, Map.of("status", "FAIL", "memo", "버튼 안 눌림", "reason", "재검사")).status()).isEqualTo(200);
        reasonRejected(fx().call(admin, "PUT", path, Map.of("status", "SKIP", "reason", "a")));
        List<Map<String, Object>> sets = jdbc.queryForList(
                "SELECT reason, payload::text AS payload FROM admin_actions WHERE admin_player_id = ? AND action = 'QA_CHECK_SET' ORDER BY created_at",
                admin.playerId());
        assertThat(sets).hasSize(2);
        assertThat(sets.get(0).get("reason")).isEqualTo("QA 체크리스트");
        assertThat(sets.get(1).get("reason")).isEqualTo("재검사");
        assertThat((String) sets.get(1).get("payload")).contains("\"before\"").contains("PASS").contains("FAIL");

        Res ticket = fx().call(admin, "POST", path + "/ticket", Map.of());
        assertThat(ticket.status()).as(String.valueOf(ticket.body())).isEqualTo(200);
        String ticketId = String.valueOf(ticket.body().get("ticketId"));
        Res note = fx().call(admin, "POST", "/api/v1/admin/tickets/" + ticketId + "/notes", Map.of("isPublic", false, "body", "내부 메모"));
        assertThat(note.status()).isEqualTo(200);
        assertThat(reasonOf(admin, "TICKET_NOTE")).isEqualTo("QA 보드 메모");
        assertThat(payloadOf(admin, "TICKET_NOTE")).doesNotContain("내부 메모");
    }

    private String reasonOf(Who admin, String action) {
        return jdbc.queryForObject("SELECT reason FROM admin_actions WHERE admin_player_id = ? AND action = ? ORDER BY created_at DESC LIMIT 1",
                String.class, admin.playerId(), action);
    }

    private String payloadOf(Who admin, String action) {
        return jdbc.queryForObject("SELECT payload::text FROM admin_actions WHERE admin_player_id = ? AND action = ? ORDER BY created_at DESC LIMIT 1",
                String.class, admin.playerId(), action);
    }
}
