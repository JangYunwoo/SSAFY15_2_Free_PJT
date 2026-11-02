package com.ssafy.seoulisland.admin.ops;

import static org.assertj.core.api.Assertions.assertThat;

import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.AdminFixtures.Who;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 점검 만료 자동 종료 · autoEnd:false · 연장 검사 (9번 2-d, F12). */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class MaintenanceApiTest {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    @Value("${local.server.port}")
    int port;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    NoticeService notices;

    @Autowired
    MaintenanceGate gate;

    @AfterEach
    void cleanup() {
        jdbc.update("UPDATE maintenance_windows SET ended_at = now() WHERE ended_at IS NULL");
        gate.refresh();
    }

    private ApiClient api() {
        return new ApiClient(port);
    }

    private AdminFixtures fx() {
        return new AdminFixtures(api(), jdbc);
    }

    /** 이미 시작했고 예상 종료가 지난 점검을 DB 에 바로 넣는다 */
    private UUID expired(Who admin, boolean autoEnd) { // 5초 작업이 테스트 밖에서도 돌 수 있어 "막힘" 단계는 확인하지 않는다
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO maintenance_windows (id, starts_at, ends_at, message, created_by, began_at, auto_end)
                VALUES (?, now() - interval '2 hours', now() - interval '1 second', '점검', ?, now() - interval '2 hours', ?)
                """, id, admin.playerId(), autoEnd);
        gate.refresh();
        return id;
    }

    @Test
    @DisplayName("예상 종료가 지난 자동 종료 점검은 다음 5초 작업에서 닫히고(EXPIRED · 종료자 없음) 요청이 통과한다")
    void 자동_종료() {
        Who admin = fx().admin();
        Who member = fx().member();
        UUID id = expired(admin, true);

        notices.tick();

        assertThat(jdbc.queryForObject("SELECT end_reason FROM maintenance_windows WHERE id = ?", String.class, id)).isEqualTo("EXPIRED");
        assertThat(jdbc.queryForObject("SELECT ended_by IS NULL FROM maintenance_windows WHERE id = ?", Boolean.class, id)).isTrue();
        assertThat(gate.active()).isEmpty();
        assertThat(api().send("GET", "/api/v1/me/mail", null, member.cookie()).status()).isEqualTo(200);

        Res list = fx().call(admin, "GET", "/api/v1/admin/maintenance", null);
        @SuppressWarnings("unchecked")
        Map<String, Object> row = (Map<String, Object>) list.list("maintenance").stream()
                .filter(m -> id.toString().equals(((Map<?, ?>) m).get("id"))).findFirst().orElseThrow();
        assertThat(row).containsEntry("endReason", "EXPIRED").containsEntry("autoEnd", true).containsEntry("endedBy", null);
    }

    @Test
    @DisplayName("autoEnd:false 로 만든 점검은 예상 종료가 지나도 닫히지 않고, 관리자가 끝내면 MANUAL · 종료자 기록")
    void 손으로만() {
        Who admin = fx().admin();
        Res created = fx().call(admin, "POST", "/api/v1/admin/maintenance",
                Map.of("endsAt", Instant.now().plus(1, ChronoUnit.HOURS).toString(), "message", "긴 배포", "autoEnd", false));
        assertThat(created.status()).isEqualTo(200);
        assertThat(created.body()).containsEntry("autoEnd", false);
        String id = String.valueOf(created.body().get("id"));
        jdbc.update("UPDATE maintenance_windows SET starts_at = now() - interval '2 hours', ends_at = now() - interval '1 second' WHERE id = ?::uuid", id);

        notices.tick();
        assertThat(jdbc.queryForObject("SELECT ended_at IS NULL FROM maintenance_windows WHERE id = ?::uuid", Boolean.class, id)).isTrue();
        assertThat(gate.active()).isPresent();

        Res ended = fx().call(admin, "POST", "/api/v1/admin/maintenance/" + id + "/end", Map.of("reason", "배포 끝"));
        assertThat(ended.body()).containsEntry("endReason", "MANUAL").containsEntry("endedBy", admin.playerId().toString());
    }

    @Test
    @DisplayName("기본은 autoEnd:true")
    void 기본_자동() {
        Who admin = fx().admin();
        Res created = fx().call(admin, "POST", "/api/v1/admin/maintenance",
                Map.of("startsAt", Instant.now().plus(2, ChronoUnit.HOURS).toString(),
                        "endsAt", Instant.now().plus(3, ChronoUnit.HOURS).toString(), "message", "예약 점검"));
        assertThat(created.body()).containsEntry("autoEnd", true);
    }

    @Test
    @DisplayName("연장: 늦추면 감사 before/after · 같은 시각 두 번째는 200 changed:false · 줄이기 · 지난 시각 · 24시간 넘게 · 사유 없음 400 · 끝난 점검 409 · 없는 점검 404")
    void 연장() {
        Who admin = fx().admin();
        Instant ends = Instant.now().plus(1, ChronoUnit.HOURS).truncatedTo(ChronoUnit.SECONDS);
        Res created = fx().call(admin, "POST", "/api/v1/admin/maintenance",
                Map.of("startsAt", Instant.now().plus(10, ChronoUnit.MINUTES).toString(), "endsAt", ends.toString(), "message", "연장할 점검"));
        String id = String.valueOf(created.body().get("id"));
        String path = "/api/v1/admin/maintenance/" + id + "/extend";

        Instant later = ends.plus(30, ChronoUnit.MINUTES);
        Res ok = fx().call(admin, "POST", path, Map.of("endsAt", later.toString(), "reason", "작업이 길어짐"));
        assertThat(ok.status()).isEqualTo(200);
        assertThat(ok.body()).containsEntry("changed", true).containsEntry("endsAt", later.toString());
        JsonNode payload = JSON.readTree(jdbc.queryForObject(
                "SELECT payload::text FROM admin_actions WHERE admin_player_id = ? AND action = 'MAINTENANCE_EXTEND'", String.class,
                admin.playerId()));
        assertThat(payload.path("before").path("endsAt").asString()).isEqualTo(ends.toString());
        assertThat(payload.path("after").path("endsAt").asString()).isEqualTo(later.toString());

        Res same = fx().call(admin, "POST", path, Map.of("endsAt", later.toString(), "reason", "작업이 길어짐"));
        assertThat(same.status()).isEqualTo(200);
        assertThat(same.body()).containsEntry("changed", false);

        assertThat(fx().call(admin, "POST", path, Map.of("endsAt", ends.toString(), "reason", "줄이기")).status()).as("줄이기").isEqualTo(400);
        assertThat(fx().call(admin, "POST", path, Map.of("endsAt", Instant.now().minus(1, ChronoUnit.MINUTES).toString(), "reason", "과거"))
                .status()).as("지난 시각").isEqualTo(400);
        assertThat(fx().call(admin, "POST", path, Map.of("endsAt", Instant.now().plus(25, ChronoUnit.HOURS).toString(), "reason", "너무 김"))
                .status()).as("24시간 넘게").isEqualTo(400);
        assertThat(fx().call(admin, "POST", path, Map.of("endsAt", later.plus(1, ChronoUnit.HOURS).toString())).status()).as("사유 없음").isEqualTo(400);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM admin_actions WHERE admin_player_id = ? AND action = 'MAINTENANCE_EXTEND'",
                Long.class, admin.playerId())).isEqualTo(1);

        assertThat(fx().call(admin, "POST", "/api/v1/admin/maintenance/" + UUID.randomUUID() + "/extend",
                Map.of("endsAt", later.plus(1, ChronoUnit.HOURS).toString(), "reason", "없는 점검")).status()).isEqualTo(404);

        Res endRes = fx().call(admin, "POST", "/api/v1/admin/maintenance/" + id + "/end", Map.of("reason", "점검 끝"));
        assertThat(endRes.status()).as(String.valueOf(endRes.body())).isEqualTo(200);
        Res endedExtend = fx().call(admin, "POST", path, Map.of("endsAt", later.plus(1, ChronoUnit.HOURS).toString(), "reason", "끝난 뒤"));
        assertThat(endedExtend.status()).as(String.valueOf(endedExtend.body())).isEqualTo(409);
        assertThat(endedExtend.code()).isEqualTo("MAINTENANCE_ENDED");
    }

    @Test
    @DisplayName("F12: 예상 종료가 시작보다 앞이면 400, 만들어지지 않음 · 일반 회원 연장 403")
    void 시작보다_앞() {
        Who admin = fx().admin();
        Instant start = Instant.now().plus(2, ChronoUnit.HOURS);
        Res bad = fx().call(admin, "POST", "/api/v1/admin/maintenance",
                Map.of("startsAt", start.toString(), "endsAt", start.minus(1, ChronoUnit.MINUTES).toString(), "message", "거꾸로"));
        assertThat(bad.status()).isEqualTo(400);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM maintenance_windows WHERE created_by = ?", Long.class, admin.playerId())).isZero();

        Res created = fx().call(admin, "POST", "/api/v1/admin/maintenance",
                Map.of("startsAt", start.toString(), "endsAt", start.plus(1, ChronoUnit.HOURS).toString(), "message", "정상"));
        Who member = fx().member();
        assertThat(fx().call(member, "POST", "/api/v1/admin/maintenance/" + created.body().get("id") + "/extend",
                Map.of("endsAt", start.plus(2, ChronoUnit.HOURS).toString(), "reason", "회원 위조")).status()).isEqualTo(403);
    }
}
