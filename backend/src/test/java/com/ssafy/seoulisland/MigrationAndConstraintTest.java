package com.ssafy.seoulisland;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.support.PostgresInitializer;

import org.flywaydb.core.Flyway;

/**
 * 1단계 DB 기반 검증.
 *
 * <p>엔티티가 아니라 실제 PostgreSQL 스키마를 직접 두드린다. 애플리케이션 코드가
 * 실수로 제약을 우회하더라도 DB 가 막아 주는지 확인하는 것이 목적이다.
 */
@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class MigrationAndConstraintTest {

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private Flyway flyway;

    private UUID playerId;

    @BeforeEach
    void 테스트용_플레이어를_만든다() {
        // 각 테스트가 자기 플레이어를 쓰도록 매번 새로 만든다 (부분 유일 인덱스 테스트 때문)
        UUID accountId = UUID.randomUUID();
        jdbc.update("INSERT INTO accounts (id, role, status) VALUES (?, 'USER', 'ACTIVE')", accountId);
        playerId = UUID.randomUUID();
        jdbc.update("INSERT INTO players (id, account_id, nickname, coin_balance) VALUES (?, ?, ?, 0)",
                playerId, accountId, "p" + playerId.toString().substring(0, 8));
    }

    @Test
    @DisplayName("classpath 의 마이그레이션이 빈 DB 에 빠짐없이 적용된다")
    void 마이그레이션이_모두_적용된다() {
        // 단계마다 늘어나는 숫자를 손으로 적지 않는다. 파일이 정본이고, 적용 결과가 그것과
        // 같은지를 본다. 새 마이그레이션을 더할 때 이 테스트를 고치는 일이 없어야 한다.
        List<String> onClasspath = java.util.Arrays.stream(flyway.info().all())
                .filter(info -> info.getVersion() != null)
                .map(info -> info.getVersion().getVersion())
                .toList();
        List<Map<String, Object>> applied = jdbc.queryForList(
                "SELECT version, success FROM flyway_schema_history WHERE version IS NOT NULL ORDER BY installed_rank");

        assertThat(onClasspath).as("마이그레이션이 하나도 안 잡히면 이 테스트는 무의미하다").isNotEmpty();
        assertThat(applied).extracting(row -> String.valueOf(row.get("version")))
                .containsExactlyElementsOf(onClasspath);
        assertThat(applied).allSatisfy(row -> assertThat(row.get("success")).isEqualTo(Boolean.TRUE));
    }

    @Test
    @DisplayName("다시 기동해도 마이그레이션이 또 실행되지 않는다")
    void 재기동시_재실행되지_않는다() {
        int before = jdbc.queryForObject("SELECT count(*) FROM flyway_schema_history", Integer.class);

        var result = flyway.migrate();

        assertThat(result.migrationsExecuted).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM flyway_schema_history", Integer.class)).isEqualTo(before);
    }

    @Test
    @DisplayName("MVP3 테이블 15종이 모두 만들어진다")
    void 필요한_테이블이_모두_있다() {
        List<String> required = List.of(
                "uploaded_files", "generation_jobs", "generation_job_inputs", "generation_artifacts",
                "vehicle_templates", "asset_style_profiles", "owned_assets", "generated_assets",
                "asset_files", "vehicle_instances", "player_vehicle_selections", "asset_transfers",
                "business_operations", "coin_transactions", "outbox_events");

        List<String> found = jdbc.queryForList(
                "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'", String.class);

        assertThat(found).containsAll(required);
    }

    @Test
    @DisplayName("기본 차량 템플릿과 가격을 조회할 수 있다")
    void 기본_차량_템플릿을_읽는다() {
        Map<String, Object> row = jdbc.queryForMap("""
                SELECT t.code, t.version, t.status, i.code AS item_code, i.base_price,
                       t.limit_config_json ->> 'budget' AS budget
                  FROM vehicle_templates t
                  JOIN item_definitions i ON i.id = t.template_item_id
                 WHERE t.code = 'seoul-car' AND t.version = 1
                """);

        assertThat(row.get("status")).isEqualTo("ACTIVE");
        assertThat(row.get("item_code")).isEqualTo("VEHICLE_TEMPLATE_SEOUL_CAR");
        assertThat(((Number) row.get("base_price")).longValue()).as("V9: 내 차 저장은 무료").isZero();
        // 문서가 정한 유일한 수치: 폴리곤 8만 상한 (docs/mvp.md:427)
        assertThat((String) row.get("budget")).contains("\"maxPolygonCount\": 80000");

        Integer styles = jdbc.queryForObject(
                "SELECT count(*) FROM asset_style_profiles WHERE code = 'seoul-island' AND status = 'ACTIVE'",
                Integer.class);
        assertThat(styles).isEqualTo(1);
    }

    @Test
    @DisplayName("코인 잔액은 음수가 될 수 없다")
    void 코인_음수를_막는다() {
        assertThatThrownBy(() -> jdbc.update("UPDATE players SET coin_balance = -1 WHERE id = ?", playerId))
                .isInstanceOf(DataIntegrityViolationException.class)
                .hasMessageContaining("ck_player_coin_balance");
    }

    @Test
    @DisplayName("차량 템플릿은 (code, version)이 겹칠 수 없다")
    void 템플릿_중복_버전을_막는다() {
        UUID itemId = jdbc.queryForObject(
                "SELECT id FROM item_definitions WHERE code = 'VEHICLE_TEMPLATE_SEOUL_CAR'", UUID.class);

        assertThatThrownBy(() -> jdbc.update(
                "INSERT INTO vehicle_templates (template_item_id, code, version) VALUES (?, 'seoul-car', 1)", itemId))
                .isInstanceOf(DataIntegrityViolationException.class)
                .hasMessageContaining("uq_vehicle_template_code_version");
    }

    @Test
    @DisplayName("생성 작업 상태는 정해진 값만 들어간다")
    void 작업_상태_체크를_막는다() {
        assertThatThrownBy(() -> insertJob("NOT_A_STATUS"))
                .isInstanceOf(DataIntegrityViolationException.class)
                .hasMessageContaining("ck_generation_job_status");
    }

    @Test
    @DisplayName("한 사용자는 실행 중 작업을 두 개 가질 수 없다")
    void 동시_실행_작업을_막는다() {
        insertJob("QUEUED");

        assertThatThrownBy(() -> insertJob("GENERATING"))
                .isInstanceOf(DataIntegrityViolationException.class)
                .hasMessageContaining("uq_generation_job_active_requester");
    }

    @Test
    @DisplayName("같은 작업에 같은 방향 입력을 두 번 넣을 수 없다")
    void 입력_방향_중복을_막는다() {
        UUID jobId = insertJob("QUEUED");
        UUID first = insertSourceFile();
        UUID second = insertSourceFile();
        jdbc.update("INSERT INTO generation_job_inputs (generation_job_id, uploaded_file_id, view_role)"
                + " VALUES (?, ?, 'FRONT')", jobId, first);

        assertThatThrownBy(() -> jdbc.update(
                "INSERT INTO generation_job_inputs (generation_job_id, uploaded_file_id, view_role)"
                        + " VALUES (?, ?, 'FRONT')", jobId, second))
                .isInstanceOf(DataIntegrityViolationException.class)
                .hasMessageContaining("uq_generation_job_input_view");
    }

    @Test
    @DisplayName("같은 작업에 같은 파일을 두 방향으로 넣을 수 없다")
    void 입력_파일_중복을_막는다() {
        UUID jobId = insertJob("QUEUED");
        UUID fileId = insertSourceFile();
        jdbc.update("INSERT INTO generation_job_inputs (generation_job_id, uploaded_file_id, view_role)"
                + " VALUES (?, ?, 'FRONT')", jobId, fileId);

        assertThatThrownBy(() -> jdbc.update(
                "INSERT INTO generation_job_inputs (generation_job_id, uploaded_file_id, view_role)"
                        + " VALUES (?, ?, 'LEFT')", jobId, fileId))
                .isInstanceOf(DataIntegrityViolationException.class)
                .hasMessageContaining("uq_generation_job_input_file");
    }

    @Test
    @DisplayName("무결성 정보 없이 파일을 CLEAN 으로 올릴 수 없다")
    void 미검증_파일의_CLEAN_승격을_막는다() {
        UUID fileId = insertSourceFile();

        assertThatThrownBy(() -> jdbc.update("UPDATE uploaded_files SET scan_status = 'CLEAN' WHERE id = ?", fileId))
                .isInstanceOf(DataIntegrityViolationException.class)
                .hasMessageContaining("ck_uploaded_file_clean_complete");
    }

    @Test
    @DisplayName("실측값 없이 artifact 를 PASSED 로 만들 수 없다")
    void 미측정_artifact의_PASSED를_막는다() {
        UUID jobId = insertJob("VALIDATING");
        UUID modelFileId = insertResultFile(jobId);

        assertThatThrownBy(() -> jdbc.update(
                "INSERT INTO generation_artifacts (generation_job_id, model_file_id, validation_status)"
                        + " VALUES (?, ?, 'PASSED')", jobId, modelFileId))
                .isInstanceOf(DataIntegrityViolationException.class)
                .hasMessageContaining("ck_generation_artifact_passed_measured");
    }

    @Test
    @DisplayName("한 작업의 결과는 한 번만 구매된다")
    void 같은_작업의_중복_구매를_막는다() {
        UUID jobId = insertJob("SUCCEEDED");
        UUID modelFileId = insertResultFile(jobId);
        UUID artifactId = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO generation_artifacts
                       (id, generation_job_id, model_file_id, validation_status,
                        polygon_count, file_size_bytes, width_m, height_m, length_m)
                VALUES (?, ?, ?, 'PASSED', 1000, 4096, 1.8, 1.4, 4.2)
                """, artifactId, jobId, modelFileId);

        UUID firstAsset = insertOwnedAsset();
        jdbc.update("INSERT INTO generated_assets (owned_asset_id, generation_job_id, generation_artifact_id)"
                + " VALUES (?, ?, ?)", firstAsset, jobId, artifactId);

        UUID secondAsset = insertOwnedAsset();
        assertThatThrownBy(() -> jdbc.update(
                "INSERT INTO generated_assets (owned_asset_id, generation_job_id, generation_artifact_id)"
                        + " VALUES (?, ?, ?)", secondAsset, jobId, artifactId))
                .isInstanceOf(DataIntegrityViolationException.class)
                .hasMessageContaining("uq_generated_asset_job");
    }

    @Test
    @DisplayName("월드별 활성 차량은 한 대만 기록된다")
    void 월드별_활성_차량_중복을_막는다() {
        UUID worldId = jdbc.queryForObject("SELECT id FROM worlds WHERE code = 'seoul-island'", UUID.class);
        UUID firstAsset = insertOwnedAsset();
        UUID secondAsset = insertOwnedAsset();
        jdbc.update("INSERT INTO player_vehicle_selections (player_id, world_id, vehicle_asset_id)"
                + " VALUES (?, ?, ?)", playerId, worldId, firstAsset);

        assertThatThrownBy(() -> jdbc.update(
                "INSERT INTO player_vehicle_selections (player_id, world_id, vehicle_asset_id)"
                        + " VALUES (?, ?, ?)", playerId, worldId, secondAsset))
                .isInstanceOf(DataIntegrityViolationException.class)
                .hasMessageContaining("uq_player_vehicle_selection");
    }

    @Test
    @DisplayName("같은 멱등성 키를 같은 작업에 두 번 쓸 수 없다")
    void 멱등성_키_중복을_막는다() {
        String hash = "a".repeat(64);
        jdbc.update("""
                INSERT INTO business_operations (actor_player_id, operation_type, idempotency_key, request_hash)
                VALUES (?, 'VEHICLE_SAVE', 'key-1', ?)
                """, playerId, hash);

        assertThatThrownBy(() -> jdbc.update("""
                INSERT INTO business_operations (actor_player_id, operation_type, idempotency_key, request_hash)
                VALUES (?, 'VEHICLE_SAVE', 'key-1', ?)
                """, playerId, hash))
                .isInstanceOf(DataIntegrityViolationException.class)
                .hasMessageContaining("uq_business_operation_key");
    }

    @Test
    @DisplayName("lease 는 worker·토큰·만료가 함께 있어야 한다")
    void 반쪽짜리_lease를_막는다() {
        UUID jobId = insertJob("QUEUED");

        assertThatThrownBy(() -> jdbc.update("UPDATE generation_jobs SET leased_by = 'gpu-01' WHERE id = ?", jobId))
                .isInstanceOf(DataIntegrityViolationException.class)
                .hasMessageContaining("ck_generation_job_lease_complete");
    }

    // --- 도우미 -------------------------------------------------------------

    private UUID insertJob(String status) {
        UUID templateId = jdbc.queryForObject(
                "SELECT id FROM vehicle_templates WHERE code = 'seoul-car' AND version = 1", UUID.class);
        UUID styleId = jdbc.queryForObject(
                "SELECT id FROM asset_style_profiles WHERE code = 'seoul-island' AND version = 1", UUID.class);
        UUID jobId = UUID.randomUUID();
        boolean terminal = List.of("SUCCEEDED", "FAILED", "TIMEOUT", "CANCELLED").contains(status);
        jdbc.update("""
                INSERT INTO generation_jobs
                       (id, requester_player_id, job_type, vehicle_template_id, style_profile_id,
                        model_name, model_version, status, finished_at)
                VALUES (?, ?, 'IMAGE_TO_VEHICLE', ?, ?, 'Hunyuan3D-2mv', 'turbo', ?, %s)
                """.formatted(terminal ? "now()" : "NULL"), jobId, playerId, templateId, styleId, status);
        return jobId;
    }

    private UUID insertSourceFile() {
        UUID fileId = UUID.randomUUID();
        jdbc.update("INSERT INTO uploaded_files (id, uploader_player_id, purpose, storage_key)"
                + " VALUES (?, ?, 'GENERATION_SOURCE', ?)", fileId, playerId, "uploads/source/" + fileId);
        return fileId;
    }

    private UUID insertResultFile(UUID jobId) {
        UUID fileId = UUID.randomUUID();
        jdbc.update("INSERT INTO uploaded_files (id, uploader_player_id, purpose, storage_key)"
                + " VALUES (?, ?, 'GENERATION_RESULT', ?)", fileId, playerId, "uploads/result/" + jobId + "/" + fileId);
        return fileId;
    }

    private UUID insertOwnedAsset() {
        UUID assetId = UUID.randomUUID();
        jdbc.update("INSERT INTO owned_assets (id, asset_type, owner_player_id, lifecycle_status)"
                + " VALUES (?, 'VEHICLE', ?, 'ACTIVE')", assetId, playerId);
        return assetId;
    }
}
