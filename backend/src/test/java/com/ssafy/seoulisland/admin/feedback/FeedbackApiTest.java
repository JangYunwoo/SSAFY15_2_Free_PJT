package com.ssafy.seoulisland.admin.feedback;

import static org.assertj.core.api.Assertions.assertThat;

import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.AdminFixtures.Who;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

/** 🐞 버그 · 의견 접수와 QA 보드 · 체크리스트 (admin-console §2, server-scale-and-admin F-1). */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class FeedbackApiTest {

    // 1x1 PNG
    private static final byte[] PNG = java.util.Base64.getDecoder().decode(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==");

    @Value("${local.server.port}")
    int port;

    @Autowired
    JdbcTemplate jdbc;

    private ApiClient api() {
        return new ApiClient(port);
    }

    private AdminFixtures fx() {
        return new AdminFixtures(api(), jdbc);
    }

    private Res submit(Who who, Map<String, Object> body) {
        return api().send("POST", "/api/v1/feedback", body, who.cookie());
    }

    private static Map<String, Object> bug(String title) {
        Map<String, Object> b = new HashMap<>();
        b.put("category", "BUG");
        b.put("title", title);
        b.put("body", "차를 타면 멈춰요");
        b.put("context", Map.of("build", "abc123 2026-10-24", "place", "world", "x", 12.345, "z", -3.0, "fps", 58));
        return b;
    }

    private UUID ticketId(Res r) {
        assertThat(r.status()).as(String.valueOf(r.body())).isEqualTo(201);
        return UUID.fromString(String.valueOf(r.body().get("id")));
    }

    @Test
    @DisplayName("회원만 보낼 수 있다: 로그인 없으면 401")
    void 회원만() {
        assertThat(api().send("POST", "/api/v1/feedback", bug("x"), null).status()).isEqualTo(401);
        assertThat(api().send("GET", "/api/v1/me/feedback", null, null).status()).isEqualTo(401);
        assertThat(api().send("POST", "/api/v1/feedback/screenshots", Map.of("contentType", "image/png", "sizeBytes", 10), null).status())
                .isEqualTo(401);
    }

    @Test
    @DisplayName("한 시간에 5건까지, 6번째는 429 (DB 로 센다)")
    void 시간당_5건() {
        Who m = fx().member();
        for (int i = 0; i < 5; i++) {
            ticketId(submit(m, bug("버그 " + i)));
        }
        Res sixth = submit(m, bug("여섯 번째"));
        assertThat(sixth.status()).isEqualTo(429);
        assertThat(sixth.code()).isEqualTo("FEEDBACK_RATE_LIMITED");
        Res mine = api().send("GET", "/api/v1/me/feedback", null, m.cookie());
        assertThat(mine.list("items")).hasSize(5);
        assertThat(((Number) mine.body().get("remainingThisHour")).intValue()).isZero();
        // 한 시간이 지나면 다시 된다
        jdbc.update("UPDATE feedback_tickets SET created_at = now() - interval '61 minutes' WHERE player_id = ?", m.playerId());
        ticketId(submit(m, bug("한 시간 뒤")));
    }

    @Test
    @DisplayName("자동 첨부: 서버가 다시 가린다 · 한 줄 500자 · 최근 20줄 · 모르는 칸은 버림")
    void 콘솔_가리기() {
        Who m = fx().member();
        List<String> errors = new ArrayList<>();
        for (int i = 0; i < 25; i++) {
            errors.add("line" + i + " GET https://api.example.com/x?token=abc&user=1 session=SESS123 mail me@example.com " + "y".repeat(800));
        }
        Map<String, Object> body = bug("오류");
        body.put("context", Map.of("build", "b1", "errors", errors, "cookie", "secret-cookie", "x", 1.0));
        UUID id = ticketId(submit(m, body));
        String ctx = jdbc.queryForObject("SELECT context::text FROM feedback_tickets WHERE id = ?", String.class, id);
        assertThat(ctx).doesNotContain("cookie").doesNotContain("abc&user").doesNotContain("SESS123").doesNotContain("me@example.com");
        Integer lines = jdbc.queryForObject("SELECT jsonb_array_length(context->'errors') FROM feedback_tickets WHERE id = ?", Integer.class, id);
        assertThat(lines).isEqualTo(20);
        assertThat(jdbc.queryForObject("SELECT context->'errors'->>0 FROM feedback_tickets WHERE id = ?", String.class, id))
                .startsWith("line5 ").contains("https://api.example.com/x?***");
        Integer longest = jdbc.queryForObject(
                "SELECT max(length(e)) FROM feedback_tickets, jsonb_array_elements_text(context->'errors') e WHERE id = ?", Integer.class, id);
        assertThat(longest).isLessThanOrEqualTo(500);
    }

    @Test
    @DisplayName("스크린샷: PNG/JPEG · 2MB 만, 올린 뒤 티켓에 붙고 관리자가 본다. 남의 것 · 두 번 붙이기는 안 됨")
    void 스크린샷() {
        Who m = fx().member();
        assertThat(api().send("POST", "/api/v1/feedback/screenshots", Map.of("contentType", "image/gif", "sizeBytes", 10), m.cookie()).status())
                .isEqualTo(400);
        assertThat(api().send("POST", "/api/v1/feedback/screenshots", Map.of("contentType", "image/png", "sizeBytes", 3_000_000), m.cookie()).status())
                .isEqualTo(400);
        Res ticket = api().send("POST", "/api/v1/feedback/screenshots", Map.of("contentType", "image/png", "sizeBytes", PNG.length), m.cookie());
        assertThat(ticket.status()).isEqualTo(201);
        String shotId = String.valueOf(ticket.body().get("screenshotId"));
        Map<String, Object> body = bug("화면");
        body.put("screenshotId", shotId);
        // 아직 안 올림 → 409
        assertThat(submit(m, body).status()).isEqualTo(409);
        @SuppressWarnings("unchecked")
        Map<String, String> headers = (Map<String, String>) ticket.body().get("requiredHeaders");
        assertThat(api().uploadTo(String.valueOf(ticket.body().get("uploadUrl")), String.valueOf(ticket.body().get("method")), headers, PNG))
                .isEqualTo(200);
        // 남의 스크린샷은 못 붙인다
        Who other = fx().member();
        assertThat(submit(other, body).status()).isEqualTo(404);
        UUID id = ticketId(submit(m, body));
        // 같은 스크린샷을 두 번 붙일 수 없다
        assertThat(submit(m, body).status()).isEqualTo(409);

        Who admin = fx().admin();
        Res detail = fx().call(admin, "GET", "/api/v1/admin/tickets/" + id, null);
        assertThat(detail.status()).isEqualTo(200);
        assertThat(String.valueOf(detail.body().get("screenshotUrl"))).startsWith("http");
        assertThat(detail.child("context").get("build")).isEqualTo("abc123 2026-10-24");
    }

    @Test
    @DisplayName("상태: NEW 로 되돌리기 409 · DUPLICATE 는 원본 필수 · 자기 자신 409 · RESOLVED 면 메일")
    void 상태_옮기기() {
        Who m = fx().member();
        Who admin = fx().admin();
        UUID a = ticketId(submit(m, bug("원본")));
        UUID b = ticketId(submit(m, bug("중복")));
        String path = "/api/v1/admin/tickets/";

        Res triaged = fx().call(admin, "PATCH", path + a, Map.of("status", "TRIAGED", "priority", "P1", "assignee", admin.playerId().toString()));
        assertThat(triaged.status()).as(String.valueOf(triaged.body())).isEqualTo(200);
        assertThat(triaged.body().get("priority")).isEqualTo("P1");
        assertThat(triaged.body().get("assignee")).isNotNull();
        assertThat(fx().call(admin, "PATCH", path + a, Map.of("status", "NEW")).status()).isEqualTo(409);
        assertThat(fx().call(admin, "PATCH", path + b, Map.of("status", "DUPLICATE")).code()).isEqualTo("DUPLICATE_TARGET_REQUIRED");
        assertThat(fx().call(admin, "PATCH", path + b, Map.of("duplicateOf", b.toString())).status()).isEqualTo(409);
        assertThat(fx().call(admin, "PATCH", path + b, Map.of("priority", "P9")).status()).isEqualTo(400);
        assertThat(fx().call(admin, "PATCH", path + b, Map.of("assignee", m.playerId().toString())).status())
                .as("담당은 관리자만").isEqualTo(400);

        Res dup = fx().call(admin, "PATCH", path + b, Map.of("duplicateOf", a.toString()));
        assertThat(dup.status()).isEqualTo(200);
        assertThat(dup.body().get("status")).isEqualTo("DUPLICATE");
        assertThat(fx().call(admin, "GET", path + a, null).list("duplicates")).hasSize(1);
        // 중복의 중복은 안 됨
        UUID c = ticketId(submit(m, bug("셋째")));
        assertThat(fx().call(admin, "PATCH", path + c, Map.of("duplicateOf", b.toString())).status()).isEqualTo(409);
        // 중복에서 나가면 원본 연결이 풀린다
        Res reopened = fx().call(admin, "PATCH", path + b, Map.of("status", "IN_PROGRESS"));
        assertThat(reopened.body().get("duplicateOf")).isNull();

        assertThat(fx().call(admin, "PATCH", path + a, Map.of("status", "RESOLVED")).status()).isEqualTo(200);
        assertThat(fx().call(admin, "PATCH", path + a, Map.of("status", "RESOLVED")).status()).isEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM player_mail WHERE player_id = ? AND kind = 'TICKET_REPLY'", Integer.class,
                m.playerId())).as("해결 메일은 한 번").isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM admin_actions WHERE action = 'TICKET_UPDATE' AND target_id = ?", Integer.class,
                a.toString())).isEqualTo(3);
        // 보드 목록 · 거르기
        Res board = fx().call(admin, "GET", "/api/v1/admin/tickets?priority=P1&assignee=me", null);
        assertThat(board.list("tickets")).anySatisfy(t -> assertThat(((Map<?, ?>) t).get("id")).isEqualTo(a.toString()));
        assertThat(board.child("counts")).containsKey("RESOLVED");
    }

    @Test
    @DisplayName("공개 답장은 폰 메일로 가고 내 문의에 보인다. 내부 메모는 유저에게 안 보인다")
    void 답장() {
        Who m = fx().member();
        Who admin = fx().admin();
        UUID id = ticketId(submit(m, bug("질문")));
        String notes = "/api/v1/admin/tickets/" + id + "/notes";
        assertThat(fx().call(admin, "POST", notes, Map.of("isPublic", false, "body", "재현됨, 카트 쪽 같음")).status()).isEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM player_mail WHERE player_id = ? AND kind = 'TICKET_REPLY'", Integer.class,
                m.playerId())).isZero();
        Res pub = fx().call(admin, "POST", notes, Map.of("isPublic", true, "body", "고쳤어요! 다음 배포에 들어가요."));
        assertThat(pub.status()).isEqualTo(200);
        assertThat(pub.list("notes")).hasSize(2);
        assertThat(jdbc.queryForObject("SELECT body FROM player_mail WHERE player_id = ? AND kind = 'TICKET_REPLY'", String.class,
                m.playerId())).contains("고쳤어요");
        Res mine = api().send("GET", "/api/v1/me/feedback", null, m.cookie());
        @SuppressWarnings("unchecked")
        Map<String, Object> item = (Map<String, Object>) mine.list("items").get(0);
        assertThat((List<?>) item.get("replies")).hasSize(1);
        assertThat(String.valueOf(item.get("replies"))).doesNotContain("재현됨");
        assertThat(fx().call(admin, "POST", notes, Map.of("isPublic", true, "body", " ")).status()).isEqualTo(400);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM admin_actions WHERE action = 'TICKET_REPLY' AND target_id = ?", Integer.class,
                id.toString())).isEqualTo(1);
    }

    @Test
    @DisplayName("관리자 API 는 일반 회원 403")
    void 관리자_가드() {
        Who m = fx().member();
        UUID id = ticketId(submit(m, bug("내 버그")));
        assertThat(fx().call(m, "GET", "/api/v1/admin/tickets", null).status()).isEqualTo(403);
        assertThat(fx().call(m, "PATCH", "/api/v1/admin/tickets/" + id, Map.of("status", "RESOLVED")).status()).isEqualTo(403);
        assertThat(fx().call(m, "POST", "/api/v1/admin/tickets/" + id + "/notes", Map.of("isPublic", true, "body", "x")).status()).isEqualTo(403);
    }

    @Test
    @DisplayName("QA 체크리스트: 통과 · 실패 · 메모, 실패는 버튼 하나로 티켓 (두 번 눌러도 하나)")
    void 체크리스트() {
        Who admin = fx().admin();
        String rel = "v" + UUID.randomUUID().toString().substring(0, 6);
        String base = "/api/v1/admin/qa-checklist/" + rel + "/items/";
        assertThat(fx().call(admin, "PUT", base + "entry.login", Map.of("status", "PASS")).status()).isEqualTo(200);
        assertThat(fx().call(admin, "PUT", base + "entry.signup", Map.of("status", "FAIL", "memo", "가입 버튼 안 눌림")).status()).isEqualTo(200);
        assertThat(fx().call(admin, "PUT", base + "entry.signup", Map.of("status", "MAYBE")).status()).isEqualTo(400);
        Res t1 = fx().call(admin, "POST", base + "entry.signup/ticket", Map.of("title", "가입 안 됨"));
        Res t2 = fx().call(admin, "POST", base + "entry.signup/ticket", Map.of());
        assertThat(t1.body().get("created")).isEqualTo(true);
        assertThat(t2.body().get("created")).isEqualTo(false);
        assertThat(t2.body().get("ticketId")).isEqualTo(t1.body().get("ticketId"));
        Res list = fx().call(admin, "GET", "/api/v1/admin/qa-checklist?release=" + rel, null);
        assertThat(list.list("results")).hasSize(2);
        assertThat(list.list("releases")).contains(rel);
        Res ticket = fx().call(admin, "GET", "/api/v1/admin/tickets/" + t1.body().get("ticketId"), null);
        assertThat(ticket.body().get("status")).isEqualTo("TRIAGED");
        assertThat(ticket.child("context").get("source")).isEqualTo("QA_CHECKLIST");
        assertThat(String.valueOf(ticket.body().get("body"))).contains("가입 버튼 안 눌림");
    }
}
