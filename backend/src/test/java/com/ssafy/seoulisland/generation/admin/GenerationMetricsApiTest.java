package com.ssafy.seoulisland.generation.admin;

import static org.assertj.core.api.Assertions.assertThat;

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

import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.AdminFixtures.Who;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

/** 8번 5단계 — 프로필별 생성 시간 평균 · p95, 실패율 · 재시도율, 지금 대기열 (관리자 운영 상태). */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class GenerationMetricsApiTest {

    @Value("${local.server.port}")
    int port;

    @Autowired
    JdbcTemplate jdbc;

    private AdminFixtures fx() {
        return new AdminFixtures(new ApiClient(port), jdbc);
    }

    @Test
    @DisplayName("관리자만 지표를 본다")
    void 관리자만() {
        assertThat(fx().call(fx().member(), "GET", "/api/v1/admin/generation/metrics", null).status()).isEqualTo(403);
    }

    @Test
    @DisplayName("프로필별로 평균 · p95 · 실패율 · 재시도율 · 대기열을 센다")
    @SuppressWarnings("unchecked")
    void 프로필별_지표() {
        String profile = "TEST_METRICS_" + UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        jdbc.update("""
                INSERT INTO generation_profiles (code, kind, job_type, name, output_kind, limit_config_json, creator, enabled)
                VALUES (?, 'VEHICLE', 'IMAGE_TO_VEHICLE', '지표 시험', 'GLB', '{}'::jsonb, 'USER', FALSE)
                """, profile);
        Who owner = fx().member();
        // 성공 4건: 접수→끝 10 · 20 · 30 · 100초, 실행 5 · 10 · 15 · 50초 (마지막은 시스템 재시도 1번)
        UUID fellBack = job(owner, profile, "SUCCEEDED", 10, 5, 0);
        UUID realModel = job(owner, profile, "SUCCEEDED", 20, 10, 0);
        // 하나는 AI 모양이 검사에서 떨어져 기본 차 모양으로 대신 줌, 하나는 AI 모양 그대로
        asset(owner, fellBack, "{\"generation\": {\"fallbackUsed\": true, \"bodySource\": \"template\"}}");
        asset(owner, realModel, "{\"generation\": {\"fallbackUsed\": false}}");
        job(owner, profile, "SUCCEEDED", 30, 15, 0);
        job(owner, profile, "SUCCEEDED", 100, 50, 1);
        job(owner, profile, "FAILED", 40, 20, 0);
        job(owner, profile, "TIMEOUT", 40, 20, 0);
        job(owner, profile, "CANCELLED", 5, 0, 0);
        job(fx().member(), profile, "QUEUED", 0, 0, 0);

        Res res = fx().call(fx().admin(), "GET", "/api/v1/admin/generation/metrics?hours=1", null);

        assertThat(res.status()).isEqualTo(200);
        assertThat(res.body().get("windowHours")).isEqualTo(1);
        Map<String, Object> m = ((List<Map<String, Object>>) (List<?>) res.list("profiles")).stream()
                .filter(p -> profile.equals(p.get("profile"))).findFirst().orElseThrow();
        assertThat(m.get("total")).isEqualTo(8);
        assertThat(m.get("succeeded")).isEqualTo(4);
        assertThat(m.get("failed")).isEqualTo(1);
        assertThat(m.get("timedOut")).isEqualTo(1);
        assertThat(m.get("cancelled")).isEqualTo(1);
        assertThat(((Number) m.get("failureRate")).doubleValue()).isEqualTo(0.3333);
        assertThat(((Number) m.get("retryRate")).doubleValue()).isEqualTo(0.125);
        assertThat(((Number) m.get("avgTotalSeconds")).doubleValue()).isEqualTo(40.0);
        assertThat(((Number) m.get("p95TotalSeconds")).doubleValue()).isCloseTo(89.5, org.assertj.core.api.Assertions.within(0.06));
        assertThat(((Number) m.get("avgRunSeconds")).doubleValue()).isEqualTo(20.0);
        assertThat(((Number) m.get("p95RunSeconds")).doubleValue()).isCloseTo(44.75, org.assertj.core.api.Assertions.within(0.06));
        assertThat(m.get("fallbackUsed")).isEqualTo(1);
        assertThat(((Number) m.get("fallbackRate")).doubleValue()).isEqualTo(0.25);
        assertThat(m.get("queued")).isEqualTo(1);
        assertThat(m.get("running")).isEqualTo(0);
        Map<String, Object> capacity = res.child("queueCapacity");
        assertThat(capacity.get("configuredMaxQueueDepth")).isNotNull();
        assertThat(capacity.get("acceptableWaitSeconds")).isEqualTo(600);
        assertThat(res.body()).containsKey("gpuMemory");
        jdbc.update("UPDATE generation_jobs SET status = 'CANCELLED', finished_at = now() WHERE profile_code = ? AND status = 'QUEUED'",
                profile);
    }

    private UUID job(Who who, String profile, String status, int totalSeconds, int runSeconds, int attempts) {
        UUID templateId = jdbc.queryForObject(
                "SELECT id FROM vehicle_templates WHERE code = 'seoul-car' AND version = 1", UUID.class);
        UUID styleId = jdbc.queryForObject(
                "SELECT id FROM asset_style_profiles WHERE code = 'seoul-island' AND version = 1", UUID.class);
        boolean terminal = !"QUEUED".equals(status);
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO generation_jobs (id, requester_player_id, job_type, profile_code, vehicle_template_id,
                       style_profile_id, model_name, model_version, status, attempt_count, created_at, started_at, finished_at)
                VALUES (?, ?, 'IMAGE_TO_VEHICLE', ?, ?, ?, 'm', 'v', ?, ?,
                        now() - make_interval(secs => ?),
                        CASE WHEN ? THEN now() - make_interval(secs => ?) END,
                        CASE WHEN ? THEN now() END)
                """, id, who.playerId(), profile, templateId, styleId, status, attempts,
                totalSeconds, terminal && runSeconds > 0, runSeconds, terminal);
        return id;
    }

    /** 성공한 작업에 저장된 자산 한 개 (worker 가 보고한 generation 메타데이터 포함) */
    private void asset(Who owner, UUID jobId, String metadata) {
        UUID fileId = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO uploaded_files (id, uploader_player_id, purpose, storage_key, mime_type, size_bytes,
                                            checksum, scan_status, finalized_at)
                VALUES (?, ?, 'GENERATION_RESULT', ?, 'model/gltf-binary', 100, ?, 'CLEAN', now())
                """, fileId, owner.playerId(), "test/metrics/" + fileId + ".glb", "a".repeat(64));
        UUID artifactId = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO generation_artifacts (id, generation_job_id, model_file_id, validation_status,
                                                  polygon_count, file_size_bytes, width_m, height_m, length_m)
                VALUES (?, ?, ?, 'PASSED', 100, 100, 1.8, 1.4, 4.3)
                """, artifactId, jobId, fileId);
        UUID assetId = UUID.randomUUID();
        jdbc.update("INSERT INTO owned_assets (id, asset_type, owner_player_id, creator_player_id, lifecycle_status)"
                + " VALUES (?, 'VEHICLE', ?, ?, 'ACTIVE')", assetId, owner.playerId(), owner.playerId());
        jdbc.update("INSERT INTO generated_assets (owned_asset_id, generation_job_id, generation_artifact_id, generation_metadata_json)"
                + " VALUES (?, ?, ?, ?::jsonb)", assetId, jobId, artifactId, metadata);
    }
}
