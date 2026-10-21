package com.ssafy.seoulisland.customization;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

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
import com.ssafy.seoulisland.support.S3MockInitializer;

/**
 * V28 스키마가 앱 검사와 별개로 지키는 것 (MigrationAndConstraintTest 와 같은 방식 — 실제 PostgreSQL 을 직접 두드린다).
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class VehicleCustomizationConstraintTest {

    @Autowired
    private JdbcTemplate jdbc;

    private UUID player;
    private UUID templateId;

    @BeforeEach
    void 플레이어() {
        player = newPlayer();
        templateId = jdbc.queryForObject("SELECT id FROM vehicle_templates WHERE code = 'seoul-car' AND version = 1",
                UUID.class);
    }

    @Test
    @DisplayName("기존 차량 행은 GLB 로 남고, 외형 종류는 GLB·PROCEDURAL 만 받는다")
    void 외형_종류() {
        UUID glb = vehicle(player, null);
        assertThat(jdbc.queryForObject("SELECT appearance_kind FROM vehicle_instances WHERE owned_asset_id = ?",
                String.class, glb)).isEqualTo("GLB");
        assertThatThrownBy(() -> jdbc.update("UPDATE vehicle_instances SET appearance_kind = 'PAINT' WHERE owned_asset_id = ?",
                glb)).isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    @DisplayName("기준 차량은 플레이어당 한 번 (uq_vehicle_instance_procedural_creator), GLB 에는 지급자를 둘 수 없다")
    void 기준_차량_한_번() {
        vehicle(player, "PROCEDURAL");
        assertThatThrownBy(() -> vehicle(player, "PROCEDURAL"))
                .isInstanceOf(DataIntegrityViolationException.class)
                .hasMessageContaining("uq_vehicle_instance_procedural_creator");
        UUID glb = vehicle(player, null);
        assertThatThrownBy(() -> jdbc.update(
                "UPDATE vehicle_instances SET procedural_creator_player_id = ? WHERE owned_asset_id = ?", newPlayer(), glb))
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    @DisplayName("장착 preset 은 그 차의 preset 이어야 하고, 장착 중인 preset 은 지울 수 없으며, GLB 에는 장착할 수 없다")
    void 장착_preset_FK() {
        UUID car = vehicle(player, "PROCEDURAL");
        UUID otherCar = vehicle(newPlayer(), "PROCEDURAL");
        UUID preset = preset(car, player);
        UUID foreign = preset(otherCar, ownerOf(otherCar));

        jdbc.update("UPDATE vehicle_instances SET active_customization_id = ? WHERE owned_asset_id = ?", preset, car);
        assertThatThrownBy(() -> jdbc.update("UPDATE vehicle_instances SET active_customization_id = ? WHERE owned_asset_id = ?",
                foreign, car)).isInstanceOf(DataIntegrityViolationException.class)
                .hasMessageContaining("fk_vehicle_instance_active_customization");
        assertThatThrownBy(() -> jdbc.update("DELETE FROM vehicle_customizations WHERE id = ?", preset))
                .isInstanceOf(DataIntegrityViolationException.class);

        UUID glb = vehicle(player, null);
        jdbc.update("UPDATE vehicle_instances SET appearance_kind = 'PROCEDURAL' WHERE owned_asset_id = ?", glb);
        UUID glbPreset = preset(glb, player);
        jdbc.update("UPDATE vehicle_instances SET appearance_kind = 'GLB' WHERE owned_asset_id = ?", glb);
        assertThatThrownBy(() -> jdbc.update("UPDATE vehicle_instances SET active_customization_id = ? WHERE owned_asset_id = ?",
                glbPreset, glb)).isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    @DisplayName("data_json 의 vehicleAssetId·source·템플릿은 행과 같아야 하고 version 은 1 이상")
    void preset_데이터_일치() {
        UUID car = vehicle(player, "PROCEDURAL");
        assertThatThrownBy(() -> jdbc.update("""
                INSERT INTO vehicle_customizations (vehicle_asset_id, owner_player_id, name, template_code, template_version,
                    data_json, source) VALUES (?, ?, 'x', 'seoul-car', 1, CAST(? AS jsonb), 'manual')
                """, car, player, data(UUID.randomUUID(), "manual"))).isInstanceOf(DataIntegrityViolationException.class);
        assertThatThrownBy(() -> jdbc.update("""
                INSERT INTO vehicle_customizations (vehicle_asset_id, owner_player_id, name, template_code, template_version,
                    data_json, source) VALUES (?, ?, 'x', 'seoul-car', 1, CAST(? AS jsonb), 'image')
                """, car, player, data(car, "manual"))).isInstanceOf(DataIntegrityViolationException.class);
        UUID preset = preset(car, player);
        assertThatThrownBy(() -> jdbc.update("UPDATE vehicle_customizations SET version = 0 WHERE id = ?", preset))
                .isInstanceOf(DataIntegrityViolationException.class);
        assertThatThrownBy(() -> jdbc.update("UPDATE vehicle_customizations SET name = '  ' WHERE id = ?", preset))
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    @DisplayName("preset 은 자기 owner 의 decal derivative 만 참조할 수 있다 (복합 FK)")
    void decal_참조_소유자() {
        UUID car = vehicle(player, "PROCEDURAL");
        UUID preset = preset(car, player);
        UUID stranger = newPlayer();
        UUID theirDecal = decal(stranger);
        assertThatThrownBy(() -> jdbc.update(
                "INSERT INTO vehicle_customization_decals (customization_id, decal_file_id, owner_player_id) VALUES (?, ?, ?)",
                preset, theirDecal, player)).isInstanceOf(DataIntegrityViolationException.class);
        assertThatThrownBy(() -> jdbc.update(
                "INSERT INTO vehicle_customization_decals (customization_id, decal_file_id, owner_player_id) VALUES (?, ?, ?)",
                preset, theirDecal, stranger)).isInstanceOf(DataIntegrityViolationException.class);
        UUID mine = decal(player);
        jdbc.update("INSERT INTO vehicle_customization_decals (customization_id, decal_file_id, owner_player_id) VALUES (?, ?, ?)",
                preset, mine, player);
        // 같은 원본으로 derivative 두 개는 안 된다
        UUID source = jdbc.queryForObject("SELECT source_file_id FROM customization_decal_files WHERE file_id = ?",
                UUID.class, mine);
        assertThatThrownBy(() -> jdbc.update("""
                INSERT INTO customization_decal_files (file_id, owner_player_id, source_file_id, width_px, height_px, raw_rgba_sha256)
                VALUES (?, ?, ?, 1, 1, repeat('a', 64))""", file(player, "CUSTOMIZATION_DECAL"), player, source))
                .isInstanceOf(DataIntegrityViolationException.class).hasMessageContaining("uq_customization_decal_source");
    }

    @Test
    @DisplayName("업로드 용도에 CUSTOMIZATION_DECAL·CUSTOMIZATION_PREVIEW 가 추가되고 그 밖은 거부한다")
    void 파일_용도() {
        file(player, "CUSTOMIZATION_DECAL");
        file(player, "CUSTOMIZATION_PREVIEW");
        assertThatThrownBy(() -> file(player, "CUSTOMIZATION_OTHER")).isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    @DisplayName("분석 작업: 사용자당 진행 중 1개, 상태 9개, 반쪽 lease·QUEUED lease 금지, attempt 1..3, 후보 1..5")
    void 분석_작업() {
        UUID car = vehicle(player, "PROCEDURAL");
        UUID source = file(player, "GENERATION_SOURCE");
        UUID job = job(car, source, "QUEUED");
        assertThatThrownBy(() -> job(car, source, "ANALYZING"))
                .isInstanceOf(DataIntegrityViolationException.class)
                .hasMessageContaining("uq_vehicle_image_job_active_requester");
        assertThatThrownBy(() -> jdbc.update("UPDATE vehicle_image_jobs SET status = 'SUCCEEDED' WHERE id = ?", job))
                .isInstanceOf(DataIntegrityViolationException.class);
        assertThatThrownBy(() -> jdbc.update("UPDATE vehicle_image_jobs SET leased_by = 'w' WHERE id = ?", job))
                .isInstanceOf(DataIntegrityViolationException.class);
        assertThatThrownBy(() -> jdbc.update("""
                UPDATE vehicle_image_jobs SET leased_by = 'w', lease_token_hash = repeat('a', 64),
                    lease_expires_at = now() WHERE id = ?""", job)).isInstanceOf(DataIntegrityViolationException.class);
        assertThatThrownBy(() -> jdbc.update("UPDATE vehicle_image_jobs SET attempt = 4 WHERE id = ?", job))
                .isInstanceOf(DataIntegrityViolationException.class);
        assertThatThrownBy(() -> jdbc.update("UPDATE vehicle_image_jobs SET status = 'FAILED', finished_at = now() WHERE id = ?",
                job)).as("FAILED 는 error_code 가 있어야").isInstanceOf(DataIntegrityViolationException.class);

        jdbc.update("UPDATE vehicle_image_jobs SET status = 'COMPLETED', finished_at = now() WHERE id = ?", job);
        job(car, source, "QUEUED");
        assertThatThrownBy(() -> jdbc.update("INSERT INTO vehicle_image_job_results (job_id, candidates_json) VALUES (?, '[]')",
                job)).isInstanceOf(DataIntegrityViolationException.class);
        jdbc.update("INSERT INTO vehicle_image_job_results (job_id, candidates_json) VALUES (?, '[{}]')", job);
    }

    // --- 도움 -----------------------------------------------------------------

    private UUID newPlayer() {
        UUID account = UUID.randomUUID();
        jdbc.update("INSERT INTO accounts (id, role, status) VALUES (?, 'USER', 'ACTIVE')", account);
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO players (id, account_id, nickname, coin_balance) VALUES (?, ?, ?, 0)", id, account,
                "c" + id.toString().substring(0, 8));
        return id;
    }

    private UUID vehicle(UUID owner, String kind) {
        UUID asset = jdbc.queryForObject("""
                INSERT INTO owned_assets (asset_type, owner_player_id, creator_player_id, lifecycle_status)
                VALUES ('VEHICLE', ?, ?, 'ACTIVE') RETURNING id""", UUID.class, owner, owner);
        if (kind == null) {
            jdbc.update("INSERT INTO vehicle_instances (owned_asset_id, vehicle_template_id) VALUES (?, ?)", asset, templateId);
        } else {
            jdbc.update("""
                    INSERT INTO vehicle_instances (owned_asset_id, vehicle_template_id, appearance_kind, procedural_creator_player_id)
                    VALUES (?, ?, ?, ?)""", asset, templateId, kind, owner);
        }
        return asset;
    }

    private UUID ownerOf(UUID asset) {
        return jdbc.queryForObject("SELECT owner_player_id FROM owned_assets WHERE id = ?", UUID.class, asset);
    }

    private UUID preset(UUID car, UUID owner) {
        return jdbc.queryForObject("""
                INSERT INTO vehicle_customizations (vehicle_asset_id, owner_player_id, name, template_code, template_version,
                    data_json, source) VALUES (?, ?, '기본', 'seoul-car', 1, CAST(? AS jsonb), 'manual') RETURNING id
                """, UUID.class, car, owner, data(car, "manual"));
    }

    private static String data(UUID car, String source) {
        return """
                {"version":1,"vehicleAssetId":"%s","templateCode":"seoul-car","templateVersion":1,"bodyColor":"#FF8FA3",
                 "secondaryColor":"#FFFFFF","finish":"matte","decals":[],"source":"%s"}""".formatted(car, source);
    }

    private UUID file(UUID owner, String purpose) {
        return jdbc.queryForObject("""
                INSERT INTO uploaded_files (uploader_player_id, purpose, storage_key) VALUES (?, ?, ?) RETURNING id
                """, UUID.class, owner, purpose, "uploads/test/" + UUID.randomUUID());
    }

    private UUID decal(UUID owner) {
        UUID derivative = file(owner, "CUSTOMIZATION_DECAL");
        jdbc.update("""
                INSERT INTO customization_decal_files (file_id, owner_player_id, source_file_id, width_px, height_px, raw_rgba_sha256)
                VALUES (?, ?, ?, 8, 8, repeat('b', 64))""", derivative, owner, file(owner, "GENERATION_SOURCE"));
        return derivative;
    }

    private UUID job(UUID car, UUID source, String status) {
        return jdbc.queryForObject("""
                INSERT INTO vehicle_image_jobs (requester_player_id, vehicle_asset_id, source_file_id, template_code,
                    template_version, status) VALUES (?, ?, ?, 'seoul-car', 1, ?) RETURNING id
                """, UUID.class, player, car, source, status);
    }
}
