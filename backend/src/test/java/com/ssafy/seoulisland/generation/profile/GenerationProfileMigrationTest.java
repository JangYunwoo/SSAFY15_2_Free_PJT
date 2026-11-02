package com.ssafy.seoulisland.generation.profile;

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
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.generation.GenerationJobRepository;
import com.ssafy.seoulisland.generation.GenerationProfiles;
import com.ssafy.seoulisland.support.PostgresInitializer;

/**
 * 8번 1단계 — 공통 생성 프로필 스키마와 검사 기준 선택.
 *
 * <p>차량 작업은 예전처럼 템플릿 기준, 물고기 같은 새 종류는 프로필 기준으로 검사된다.
 */
@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class GenerationProfileMigrationTest {

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private GenerationProfiles profiles;

    @Autowired
    private GenerationJobRepository jobs;

    @Autowired
    private TransactionTemplate tx;

    private UUID playerId;

    @BeforeEach
    void player() {
        UUID accountId = UUID.randomUUID();
        jdbc.update("INSERT INTO accounts (id, role, status) VALUES (?, 'USER', 'ACTIVE')", accountId);
        playerId = UUID.randomUUID();
        jdbc.update("INSERT INTO players (id, account_id, nickname, coin_balance) VALUES (?, ?, ?, 0)",
                playerId, accountId, "g" + playerId.toString().substring(0, 8));
    }

    @Test
    @DisplayName("차량 · 물고기 · 가구 · 치장 프로필이 들어 있고 차량은 템플릿 기준을 쓴다")
    void 기본_프로필() {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT code, creator, output_kind, enabled, limit_config_json IS NULL AS uses_template,"
                        + " vehicle_template_code FROM generation_profiles ORDER BY code");

        assertThat(rows).extracting(r -> r.get("code"))
                .contains("VEHICLE", "FISH", "FURNITURE", "COSMETIC");
        Map<String, Object> vehicle = rows.stream().filter(r -> "VEHICLE".equals(r.get("code"))).findFirst().orElseThrow();
        assertThat(vehicle.get("uses_template")).isEqualTo(true);
        assertThat(vehicle.get("vehicle_template_code")).isEqualTo("seoul-car");
        Map<String, Object> fish = rows.stream().filter(r -> "FISH".equals(r.get("code"))).findFirst().orElseThrow();
        assertThat(fish.get("creator")).isEqualTo("OPERATOR");
        assertThat(fish.get("uses_template")).isEqualTo(false);
    }

    @Test
    @DisplayName("운영자 전용 프로필에는 냥을 매길 수 없다")
    void 운영자_프로필은_무료() {
        assertThatThrownBy(() -> jdbc.update("UPDATE generation_profiles SET price = 10 WHERE code = 'FISH'"))
                .isInstanceOf(DataIntegrityViolationException.class)
                .hasMessageContaining("ck_generation_profile_operator_free");
    }

    @Test
    @DisplayName("물고기 작업은 차량 템플릿 없이 만들 수 있지만 차량 작업은 템플릿이 필수다")
    void 템플릿_필수는_차량만() {
        UUID fish = insertJob("IMAGE_TO_FISH", "FISH", false);
        assertThat(fish).isNotNull();

        assertThatThrownBy(() -> insertJob("IMAGE_TO_VEHICLE", "VEHICLE", false))
                .isInstanceOf(DataIntegrityViolationException.class)
                .hasMessageContaining("ck_generation_job_vehicle_template");
    }

    @Test
    @DisplayName("검사 기준: 차량은 템플릿 limit_config_json, 물고기는 프로필 limit_config_json")
    void 검사_기준_선택() {
        UUID vehicleJob = insertJob("IMAGE_TO_VEHICLE", "VEHICLE", true);
        UUID fishJob = insertJob("IMAGE_TO_FISH", "FISH", false);
        String templateLimits = jdbc.queryForObject(
                "SELECT limit_config_json::text FROM vehicle_templates WHERE code = 'seoul-car' AND version = 1",
                String.class);

        String vehicleLimits = tx.execute(s -> profiles.limitConfigFor(jobs.findById(vehicleJob).orElseThrow()));
        String fishLimits = tx.execute(s -> profiles.limitConfigFor(jobs.findById(fishJob).orElseThrow()));

        assertThat(vehicleLimits).isEqualToIgnoringWhitespace(templateLimits);
        assertThat(fishLimits).contains("headAxis").contains("1572864").contains("512000");
    }

    @Test
    @DisplayName("프로필이 없는 옛 차량 작업도 템플릿 기준으로 검사된다")
    void 프로필_없는_옛_작업() {
        UUID legacy = insertJob("IMAGE_TO_VEHICLE", null, true);

        String limits = tx.execute(s -> profiles.limitConfigFor(jobs.findById(legacy).orElseThrow()));

        assertThat(limits).contains("frontAxis");
    }

    private UUID insertJob(String jobType, String profileCode, boolean withTemplate) {
        UUID templateId = withTemplate ? jdbc.queryForObject(
                "SELECT id FROM vehicle_templates WHERE code = 'seoul-car' AND version = 1", UUID.class) : null;
        UUID styleId = jdbc.queryForObject(
                "SELECT id FROM asset_style_profiles WHERE code = 'seoul-island' AND version = 1", UUID.class);
        UUID jobId = UUID.randomUUID();
        // 진행 중 1인 1건 유일 인덱스를 피하려고 끝난 작업으로 넣는다
        jdbc.update("""
                INSERT INTO generation_jobs
                       (id, requester_player_id, job_type, profile_code, vehicle_template_id, style_profile_id,
                        model_name, model_version, status, finished_at)
                VALUES (?, ?, ?, ?, ?, ?, 'Hunyuan3D-2mv', 'turbo', 'FAILED', now())
                """, jobId, playerId, jobType, profileCode, templateId, styleId);
        return jobId;
    }
}
