package com.ssafy.seoulisland.customization;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

import com.ssafy.seoulisland.config.GenerationProperties;
import com.ssafy.seoulisland.customization.CustomizationDtos.CustomizationResponse;
import com.ssafy.seoulisland.customization.CustomizationDtos.DecalFile;
import com.ssafy.seoulisland.customization.CustomizationDtos.Preview;
import com.ssafy.seoulisland.customization.CustomizationDtos.PreviewSide;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.storage.ObjectStorage;
import com.ssafy.seoulisland.storage.StorageProperties;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/**
 * 차량·preset·decal 참조 행 접근과 {@link CustomizationResponse} 조립.
 *
 * <p>모든 조회는 <b>요청한 사람 소유</b>로 범위를 좁힌다. 남의 차·preset 은 "없음"과 구분되지 않는다
 * ({@code 404 RESOURCE_NOT_FOUND}).
 *
 * <p>잠금 순서는 players → vehicle_instances → vehicle_customizations 다. 차량 거래(구매)도
 * owned_assets → vehicle_instances 순으로 잡으므로 서로를 기다리며 교착하지 않는다.
 *
 * <p>호출자의 트랜잭션 안에서만 쓴다. {@code appearance_config_json} 은 읽지도 쓰지도 않는다 (레거시).
 */
@Component
public class CustomizationStore {

    /** 절차형 기준 차량 외형. GLB 는 생성 차량이다. */
    public static final String PROCEDURAL = "PROCEDURAL";
    public static final String GLB = "GLB";

    /** 기본 preset (docs/api/vehicle-customization-api.md §2) */
    static final String DEFAULT_BODY_COLOR = "#FF8FA3";
    static final String DEFAULT_SECONDARY_COLOR = "#FFFFFF";
    static final String DEFAULT_FINISH = "matte";
    static final String DEFAULT_NAME = "기본 꾸미기";

    /** 차량 한 대와 템플릿. */
    public record Vehicle(UUID id, UUID ownerId, String assetType, String lifecycleStatus,
            String appearanceKind, UUID activeCustomizationId, String templateCode, int templateVersion,
            String modelCode) {

        public boolean procedural() {
            return PROCEDURAL.equals(appearanceKind);
        }
    }

    public record Preset(UUID id, UUID vehicleAssetId, UUID ownerId, String name, String templateCode,
            int templateVersion, JsonNode data, String source, long version, Instant createdAt, Instant updatedAt) {
    }

    private final JdbcClient db;
    private final JsonMapper json;
    private final ObjectStorage storage;
    private final StorageProperties storageProperties;
    private final GenerationProperties generation;
    private final CustomizationContract contract;
    private final CustomizationChassisGuard chassis;

    public CustomizationStore(JdbcClient db, JsonMapper json, ObjectStorage storage,
            StorageProperties storageProperties, GenerationProperties generation, CustomizationContract contract,
            CustomizationChassisGuard chassis) {
        this.chassis = chassis;
        this.db = db;
        this.json = json;
        this.storage = storage;
        this.storageProperties = storageProperties;
        this.generation = generation;
        this.contract = contract;
    }

    // --- 차량 ----------------------------------------------------------------

    private static final String VEHICLE_SELECT = """
            SELECT a.id, a.owner_player_id, a.asset_type, a.lifecycle_status,
                   vi.appearance_kind, vi.active_customization_id, vt.code AS template_code, vt.version AS template_version,
                   vi.model_code
              FROM owned_assets a
              JOIN vehicle_instances vi ON vi.owned_asset_id = a.id
              JOIN vehicle_templates vt ON vt.id = vi.vehicle_template_id
             WHERE a.id = ? AND a.owner_player_id = ? AND a.asset_type = 'VEHICLE'
            """;

    /** 내 차. 없거나 남의 것이거나 차가 아니면 404. */
    public Vehicle requireVehicle(UUID playerId, UUID vehicleAssetId) {
        return findVehicle(playerId, vehicleAssetId).orElseThrow(ApiV1Exception::notFound);
    }

    public Optional<Vehicle> findVehicle(UUID playerId, UUID vehicleAssetId) {
        return db.sql(VEHICLE_SELECT).params(vehicleAssetId, playerId).query(CustomizationStore::vehicle).optional();
    }

    /**
     * 차량 행을 잠그고 다시 읽는다. 잠금을 얻은 뒤의 읽기라 그 사이 끝난 거래(소유자 변경)도 보인다.
     */
    public Vehicle lockVehicle(UUID playerId, UUID vehicleAssetId) {
        db.sql("SELECT owned_asset_id FROM vehicle_instances WHERE owned_asset_id = ? FOR UPDATE")
                .param(vehicleAssetId).query(UUID.class).optional();
        return requireVehicle(playerId, vehicleAssetId);
    }

    /** 꾸밀 수 있는 차인가: 절차형 + 계약 템플릿. 아니면 422 INCOMPATIBLE_TEMPLATE. */
    public void requireCustomizable(Vehicle vehicle) {
        if ("racing-f1".equals(vehicle.modelCode())
                || !vehicle.procedural()
                || !contract.templateCode().equals(vehicle.templateCode())
                || contract.templateVersion() != vehicle.templateVersion()) {
            throw ApiV1Exception.detailed(ErrorCode.INCOMPATIBLE_TEMPLATE,
                    "이 차는 꾸미기를 지원하지 않습니다.",
                    "vehicleAssetId", vehicle.id(), "appearanceKind", vehicle.appearanceKind());
        }
    }

    /** 바꾸는 요청은 지금 쓸 수 있는 차에만. 정지·소각된 차는 422. */
    public void requireUsable(Vehicle vehicle) {
        if (!"ACTIVE".equals(vehicle.lifecycleStatus())) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_STATE_TRANSITION,
                    "지금 쓸 수 있는 자동차가 아닙니다.",
                    "vehicleAssetId", vehicle.id(), "lifecycleStatus", vehicle.lifecycleStatus());
        }
    }

    public void setActive(UUID vehicleAssetId, UUID customizationId) {
        db.sql("UPDATE vehicle_instances SET active_customization_id = ? WHERE owned_asset_id = ?")
                .params(customizationId, vehicleAssetId).update();
    }

    // --- preset --------------------------------------------------------------

    private static final String PRESET_SELECT = """
            SELECT c.id, c.vehicle_asset_id, c.owner_player_id, c.name, c.template_code, c.template_version,
                   c.data_json::text AS data_json, c.source, c.version, c.created_at, c.updated_at
              FROM vehicle_customizations c
              JOIN owned_assets a ON a.id = c.vehicle_asset_id
            """;

    /** 내 차에 달린 내 preset. 아니면 404. */
    public Preset requirePreset(UUID playerId, UUID customizationId) {
        return db.sql(PRESET_SELECT + " WHERE c.id = ? AND c.owner_player_id = ? AND a.owner_player_id = ?")
                .params(customizationId, playerId, playerId).query(this::preset).optional()
                .orElseThrow(ApiV1Exception::notFound);
    }

    /** preset 의 차를 먼저 잠그고(잠금 순서) preset 행을 잠근다. */
    public Preset lockPreset(UUID playerId, UUID customizationId) {
        Preset unlocked = requirePreset(playerId, customizationId);
        lockVehicle(playerId, unlocked.vehicleAssetId());
        return db.sql(PRESET_SELECT + " WHERE c.id = ? AND c.owner_player_id = ? AND a.owner_player_id = ? FOR UPDATE OF c")
                .params(customizationId, playerId, playerId).query(this::preset).optional()
                .orElseThrow(ApiV1Exception::notFound);
    }

    public List<Preset> page(UUID vehicleAssetId, UUID ownerId, Instant afterCreatedAt, UUID afterId, int limit) {
        if (afterCreatedAt == null) {
            return db.sql(PRESET_SELECT + """
                     WHERE c.vehicle_asset_id = ? AND c.owner_player_id = ?
                     ORDER BY c.created_at DESC, c.id DESC LIMIT ?
                    """).params(vehicleAssetId, ownerId, limit).query(this::preset).list();
        }
        OffsetDateTime after = afterCreatedAt.atOffset(ZoneOffset.UTC);
        return db.sql(PRESET_SELECT + """
                 WHERE c.vehicle_asset_id = ? AND c.owner_player_id = ?
                   AND (c.created_at < ? OR (c.created_at = ? AND c.id < ?))
                 ORDER BY c.created_at DESC, c.id DESC LIMIT ?
                """).params(vehicleAssetId, ownerId, after, after, afterId, limit).query(this::preset).list();
    }

    public int countPresets(UUID vehicleAssetId) {
        return db.sql("SELECT count(*) FROM vehicle_customizations WHERE vehicle_asset_id = ?")
                .param(vehicleAssetId).query(Integer.class).single();
    }

    /** 새 preset. 호출자가 data 를 이미 검증했다. */
    public UUID insertPreset(UUID vehicleAssetId, UUID ownerId, String name, ObjectNode data) {
        UUID id = UUID.randomUUID();
        Instant now = Instant.now();
        db.sql("""
                INSERT INTO vehicle_customizations
                    (id, vehicle_asset_id, owner_player_id, name, template_code, template_version, data_json, source,
                     version, created_at, updated_at, compatible_body_classes)
                VALUES (?, ?, ?, ?, ?, ?, CAST(? AS jsonb), ?, 1, ?, ?, ?)
                """).params(id, vehicleAssetId, ownerId, name,
                        data.path("templateCode").asString(), data.path("templateVersion").asInt(),
                        json.writeValueAsString(data), data.path("source").asString(),
                        utc(now), utc(now), chassis.compatibleColumn(data)).update();
        recordSnapshot(id);
        return id;
    }

    /** 이름·data 를 바꾸고 version 을 1 올린다. */
    public void updatePreset(UUID customizationId, String name, ObjectNode data) {
        db.sql("""
                UPDATE vehicle_customizations
                   SET name = ?, data_json = CAST(? AS jsonb), source = ?, template_code = ?, template_version = ?,
                       version = version + 1, updated_at = ?, compatible_body_classes = ?
                 WHERE id = ?
                """).params(name, json.writeValueAsString(data), data.path("source").asString(),
                        data.path("templateCode").asString(), data.path("templateVersion").asInt(),
                        utc(Instant.now()), chassis.compatibleColumn(data), customizationId).update();
        recordSnapshot(customizationId);
    }

    // --- 디자인 사용권 (12단계) ------------------------------------------------------

    /** 산 디자인으로 만든 preset 표시 (다시 팔 수 없음) */
    public void setLicense(UUID customizationId, UUID licenseId) {
        db.sql("UPDATE vehicle_customizations SET license_id = ? WHERE id = ?").params(licenseId, customizationId).update();
    }

    public void copyLicense(UUID from, UUID to) {
        db.sql("UPDATE vehicle_customizations SET license_id = (SELECT license_id FROM vehicle_customizations WHERE id = ?) WHERE id = ?")
                .params(from, to).update();
    }

    // --- 저장 기록 (11단계) -------------------------------------------------------

    /**
     * preset 의 지금 버전을 바꿀 수 없는 기록으로 남긴다 (같은 버전이면 한 번만). 저장 때 차의 성능 모델도 함께.
     * 데이터 해시는 정본 JSON 문자열의 SHA-256 — 같은 디자인이면 같은 값.
     */
    public void recordSnapshot(UUID customizationId) {
        db.sql("""
                SELECT c.id, c.vehicle_asset_id, c.owner_player_id, c.version, c.name, c.template_code, c.template_version,
                       c.data_json::text AS data_json, c.source
                  FROM vehicle_customizations c WHERE c.id = ?
                """).param(customizationId).query((rs, n) -> {
                    UUID vehicle = rs.getObject("vehicle_asset_id", UUID.class);
                    String data = json.writeValueAsString(json.readTree(rs.getString("data_json")));
                    CustomizationChassisGuard.ModelRef model = chassis.modelOf(vehicle);
                    db.sql("""
                            INSERT INTO vehicle_customization_snapshots (customization_id, vehicle_asset_id, owner_player_id,
                                version, name, template_code, template_version, data_json, data_sha256, source,
                                body_class, grade_code, model_code)
                            VALUES (?, ?, ?, ?, ?, ?, ?, CAST(? AS jsonb), ?, ?, ?, ?, ?)
                            ON CONFLICT (customization_id, version) WHERE customization_id IS NOT NULL DO NOTHING
                            """).params(customizationId, vehicle, rs.getObject("owner_player_id", UUID.class),
                                    rs.getLong("version"), rs.getString("name"), rs.getString("template_code"),
                                    rs.getInt("template_version"), data,
                                    RgbaImages.sha256(data.getBytes(java.nio.charset.StandardCharsets.UTF_8)),
                                    rs.getString("source"), model.bodyClass(), model.gradeCode(), model.modelCode())
                            .update();
                    return null;
                }).list();
    }

    /** 방금 만든 버전의 기록에 사진 출처를 단다 (같은 트랜잭션 안에서만 — 커밋된 기록은 고치지 않는다) */
    public void attachPhotoOrigin(UUID customizationId, long version, CustomizationDtos.PhotoOrigin origin) {
        db.sql("""
                UPDATE vehicle_customization_snapshots SET photo_job_id = ?, photo_candidate_id = ?, photo_style = ?
                 WHERE customization_id = ? AND version = ? AND photo_job_id IS NULL
                """).params(origin.jobId(), origin.candidateId(), origin.style(), customizationId, version).update();
    }

    /** preset 하나의 저장 기록 (새 버전부터) */
    public List<CustomizationDtos.SnapshotSummary> snapshots(UUID customizationId, int limit) {
        return db.sql(SNAPSHOT_SELECT + " WHERE s.customization_id = ? ORDER BY s.version DESC LIMIT ?")
                .params(customizationId, limit).query(CustomizationStore::snapshot).list();
    }

    private static final String SNAPSHOT_SELECT = """
            SELECT s.id, s.customization_id, s.version, s.name, s.body_class, s.grade_code, s.model_code, s.template_code,
                   s.template_version, s.source, s.data_sha256, s.photo_job_id, s.photo_candidate_id, s.photo_style, s.created_at
              FROM vehicle_customization_snapshots s
            """;

    private static CustomizationDtos.SnapshotSummary snapshot(ResultSet rs, int row) throws SQLException {
        UUID job = rs.getObject("photo_job_id", UUID.class);
        return new CustomizationDtos.SnapshotSummary(rs.getObject("id", UUID.class), rs.getLong("version"),
                rs.getString("name"), rs.getString("body_class"), rs.getString("grade_code"), rs.getString("model_code"),
                rs.getString("template_code"), rs.getInt("template_version"), rs.getString("source"),
                rs.getString("data_sha256"),
                job == null ? null : new CustomizationDtos.PhotoOrigin(job, rs.getString("photo_candidate_id"),
                        rs.getString("photo_style")),
                instant(rs, "created_at"));
    }

    /** 기본 preset: 분홍 차체 · 흰 보조색 · matte · decal 없음 · manual. */
    public ObjectNode defaultData(UUID vehicleAssetId, String templateCode, int templateVersion) {
        ObjectNode data = json.createObjectNode();
        data.put("version", 1);
        data.put("vehicleAssetId", vehicleAssetId.toString());
        data.put("templateCode", templateCode);
        data.put("templateVersion", templateVersion);
        data.put("bodyColor", DEFAULT_BODY_COLOR);
        data.put("secondaryColor", DEFAULT_SECONDARY_COLOR);
        data.put("finish", DEFAULT_FINISH);
        data.putArray("decals");
        data.put("source", "manual");
        return data;
    }

    public UUID insertDefaultPreset(UUID vehicleAssetId, UUID ownerId, String templateCode, int templateVersion) {
        return insertPreset(vehicleAssetId, ownerId, DEFAULT_NAME, defaultData(vehicleAssetId, templateCode, templateVersion));
    }

    /**
     * preset 을 지운다. cache PNG 는 곧 정리되게 만료시키고, 더 이상 참조가 없는 decal 은 7일 보존을 시작한다.
     * 장착 중이면 DB 의 복합 FK 가 막으므로 호출자가 먼저 확인·해제한다.
     */
    public void deletePresets(Collection<UUID> customizationIds) {
        if (customizationIds.isEmpty()) {
            return;
        }
        String in = placeholders(customizationIds.size());
        Object[] ids = customizationIds.toArray();
        Instant now = Instant.now();
        db.sql("UPDATE uploaded_files SET expires_at = ? WHERE id IN (SELECT file_id FROM vehicle_customization_artifacts"
                + " WHERE customization_id IN (" + in + "))")
                .params(prepend(utc(now), ids)).update();
        List<UUID> decals = db.sql("SELECT DISTINCT decal_file_id FROM vehicle_customization_decals WHERE customization_id IN ("
                + in + ")").params(ids).query(UUID.class).list();
        db.sql("DELETE FROM vehicle_customizations WHERE id IN (" + in + ")").params(ids).update();
        releaseDecals(decals);
    }

    // --- decal 참조 ----------------------------------------------------------

    /**
     * preset 이 참조하는 decal derivative 를 바꾼다.
     *
     * <p>모든 fileId 가 <b>내 derivative</b> 이고 아직 지워지지 않았어야 한다. 원본 업로드 id·남의 파일은
     * {@code 404 FILE_NOT_OWNED}. 참조된 derivative 는 영구(expires_at NULL)가 된다.
     */
    public void replaceDecalRefs(UUID customizationId, UUID ownerId, Set<UUID> fileIds) {
        if (!fileIds.isEmpty()) {
            List<UUID> owned = db.sql("""
                    SELECT d.file_id FROM customization_decal_files d JOIN uploaded_files u ON u.id = d.file_id
                     WHERE d.owner_player_id = ? AND u.purged_at IS NULL AND u.purpose = 'CUSTOMIZATION_DECAL'
                       AND d.file_id IN (""" + placeholders(fileIds.size()) + ") FOR UPDATE OF u")
                    .params(prepend(ownerId, fileIds.toArray())).query(UUID.class).list();
            for (UUID fileId : fileIds) {
                if (!owned.contains(fileId)) {
                    throw ApiV1Exception.detailed(ErrorCode.FILE_NOT_OWNED, "decal 파일을 찾을 수 없습니다.",
                            "fileId", fileId);
                }
            }
        }
        List<UUID> previous = db.sql("SELECT decal_file_id FROM vehicle_customization_decals WHERE customization_id = ?")
                .param(customizationId).query(UUID.class).list();
        db.sql("DELETE FROM vehicle_customization_decals WHERE customization_id = ?").param(customizationId).update();
        for (UUID fileId : fileIds) {
            db.sql("INSERT INTO vehicle_customization_decals (customization_id, decal_file_id, owner_player_id) VALUES (?, ?, ?)")
                    .params(customizationId, fileId, ownerId).update();
            db.sql("UPDATE uploaded_files SET expires_at = NULL WHERE id = ?").param(fileId).update();
        }
        List<UUID> dropped = new ArrayList<>(previous);
        dropped.removeAll(fileIds);
        releaseDecals(dropped);
    }

    /** 참조가 하나도 남지 않은 derivative 는 보존 기간(7일) 뒤 정리되게 한다. */
    public void releaseDecals(Collection<UUID> fileIds) {
        if (fileIds.isEmpty()) {
            return;
        }
        db.sql("UPDATE uploaded_files u SET expires_at = ? WHERE u.id IN (" + placeholders(fileIds.size()) + ")"
                + " AND u.expires_at IS NULL AND u.purpose = 'CUSTOMIZATION_DECAL'"
                + " AND NOT EXISTS (SELECT 1 FROM vehicle_customization_decals r WHERE r.decal_file_id = u.id)")
                .params(prepend(utc(Instant.now().plus(generation.retention())), fileIds.toArray())).update();
    }

    // --- 응답 조립 ------------------------------------------------------------

    public CustomizationResponse response(Preset preset, UUID activeCustomizationId) {
        return responses(List.of(preset), activeCustomizationId).get(0);
    }

    /** 한 페이지를 쿼리 두 번(decal·cache)으로 조립한다. */
    public List<CustomizationResponse> responses(List<Preset> presets, UUID activeCustomizationId) {
        if (presets.isEmpty()) {
            return List.of();
        }
        List<UUID> ids = presets.stream().map(Preset::id).toList();
        String in = placeholders(ids.size());
        Duration ttl = storageProperties.previewUrlTtl();
        Instant expiresAt = Instant.now().plus(ttl);

        Map<UUID, Map<UUID, DecalFile>> decalsByPreset = new HashMap<>();
        db.sql("""
                SELECT r.customization_id, d.file_id, d.width_px, d.height_px, d.raw_rgba_sha256, u.storage_key
                  FROM vehicle_customization_decals r
                  JOIN customization_decal_files d ON d.file_id = r.decal_file_id
                  JOIN uploaded_files u ON u.id = d.file_id
                 WHERE u.purged_at IS NULL AND r.customization_id IN (""" + in + ")")
                .params(ids.toArray())
                .query((rs, n) -> {
                    decalsByPreset.computeIfAbsent(rs.getObject("customization_id", UUID.class), k -> new HashMap<>())
                            .put(rs.getObject("file_id", UUID.class), new DecalFile(
                                    rs.getObject("file_id", UUID.class),
                                    storage.presignDownload(rs.getString("storage_key"), ttl).toString(),
                                    expiresAt,
                                    rs.getInt("width_px"), rs.getInt("height_px"),
                                    rs.getString("raw_rgba_sha256")));
                    return null;
                }).list();

        Map<UUID, Map<String, PreviewSide>> previews = new HashMap<>();
        Map<UUID, Preset> byId = new HashMap<>();
        presets.forEach(p -> byId.put(p.id(), p));
        db.sql("""
                SELECT a.customization_id, a.side, a.customization_version, a.template_version, a.raw_rgba_sha256,
                       a.body_class, u.storage_key
                  FROM vehicle_customization_artifacts a JOIN uploaded_files u ON u.id = a.file_id
                 WHERE u.purged_at IS NULL AND a.customization_id IN (""" + in + ")")
                .params(ids.toArray())
                .query((rs, n) -> {
                    Preset owner = byId.get(rs.getObject("customization_id", UUID.class));
                    // 현재 version·템플릿과 맞지 않는 cache 는 없는 것과 같다.
                    if (owner != null && rs.getLong("customization_version") == owner.version()
                            && rs.getInt("template_version") == owner.templateVersion()) {
                        previews.computeIfAbsent(owner.id(), k -> new HashMap<>()).put(rs.getString("side"),
                                new PreviewSide(storage.presignDownload(rs.getString("storage_key"), ttl).toString(),
                                        rs.getString("raw_rgba_sha256"), rs.getString("body_class")));
                    }
                    return null;
                }).list();

        // 맞는 차종: 저장할 때 계산해 둔 열. 이 기능 전 행(NULL)은 지금 계산
        Map<UUID, List<String>> compatible = new HashMap<>();
        db.sql("SELECT id, compatible_body_classes FROM vehicle_customizations WHERE id IN (" + in + ")")
                .params(ids.toArray())
                .query((rs, n) -> {
                    String v = rs.getString("compatible_body_classes");
                    if (v != null) {
                        compatible.put(rs.getObject("id", UUID.class), v.isEmpty() ? List.of() : List.of(v.split(",")));
                    }
                    return null;
                }).list();

        // 지금 버전의 저장 기록 (이 기능 전 preset 은 다음 저장 전까지 없음)
        Map<UUID, CustomizationDtos.SnapshotSummary> latest = new HashMap<>();
        db.sql(SNAPSHOT_SELECT + " JOIN vehicle_customizations c ON c.id = s.customization_id AND c.version = s.version"
                        + " WHERE s.customization_id IN (" + in + ")")
                .params(ids.toArray())
                .query((rs, n) -> latest.put(rs.getObject("customization_id", UUID.class), snapshot(rs, n))).list();

        List<CustomizationResponse> out = new ArrayList<>();
        for (Preset preset : presets) {
            Map<UUID, DecalFile> files = decalsByPreset.getOrDefault(preset.id(), Map.of());
            List<DecalFile> ordered = new ArrayList<>();
            for (UUID fileId : uploadRefs(preset.data())) {
                DecalFile file = files.get(fileId);
                if (file != null) {
                    ordered.add(file);
                }
            }
            Map<String, PreviewSide> sides = previews.getOrDefault(preset.id(), Map.of());
            out.add(new CustomizationResponse(
                    preset.id(), preset.vehicleAssetId(), preset.name(), preset.templateCode(),
                    preset.templateVersion(), preset.data(), preset.version(),
                    preset.id().equals(activeCustomizationId),
                    Collections.unmodifiableList(ordered),
                    new Preview(sides.get("left"), sides.get("right")),
                    preset.createdAt(), preset.updatedAt(),
                    compatible.computeIfAbsent(preset.id(), k -> chassis.compatible(preset.data())),
                    latest.get(preset.id())));
        }
        return out;
    }

    /** 장착 중인 preset 응답. 없으면 null (GLB 차 · 아직 장착 전). */
    public CustomizationResponse activeResponse(UUID ownerId, UUID vehicleAssetId) {
        Optional<Vehicle> vehicle = findVehicle(ownerId, vehicleAssetId);
        if (vehicle.isEmpty() || vehicle.get().activeCustomizationId() == null) {
            return null;
        }
        UUID activeId = vehicle.get().activeCustomizationId();
        return db.sql(PRESET_SELECT + " WHERE c.id = ? AND c.owner_player_id = ? AND a.owner_player_id = ?")
                .params(activeId, ownerId, ownerId).query(this::preset).optional()
                .map(preset -> response(preset, activeId))
                .orElse(null);
    }

    /** data 안의 upload 참조 fileId, 배열 순서대로 중복 없이. */
    public static Set<UUID> uploadRefs(JsonNode data) {
        Set<UUID> ids = new LinkedHashSet<>();
        for (JsonNode decal : data.path("decals")) {
            JsonNode ref = decal.path("ref");
            if ("upload".equals(ref.path("kind").asString(""))) {
                ids.add(UUID.fromString(ref.path("fileId").asString()));
            }
        }
        return ids;
    }

    // --- 도움 ----------------------------------------------------------------

    private static Vehicle vehicle(ResultSet rs, int row) throws SQLException {
        return new Vehicle(
                rs.getObject("id", UUID.class),
                rs.getObject("owner_player_id", UUID.class),
                rs.getString("asset_type"),
                rs.getString("lifecycle_status"),
                rs.getString("appearance_kind"),
                rs.getObject("active_customization_id", UUID.class),
                rs.getString("template_code"),
                rs.getInt("template_version"),
                rs.getString("model_code"));
    }

    private Preset preset(ResultSet rs, int row) throws SQLException {
        return new Preset(
                rs.getObject("id", UUID.class),
                rs.getObject("vehicle_asset_id", UUID.class),
                rs.getObject("owner_player_id", UUID.class),
                rs.getString("name"),
                rs.getString("template_code"),
                rs.getInt("template_version"),
                json.readTree(rs.getString("data_json")),
                rs.getString("source"),
                rs.getLong("version"),
                instant(rs, "created_at"),
                instant(rs, "updated_at"));
    }

    static Instant instant(ResultSet rs, String column) throws SQLException {
        OffsetDateTime value = rs.getObject(column, OffsetDateTime.class);
        return value == null ? null : value.toInstant();
    }

    static OffsetDateTime utc(Instant instant) {
        return instant.atOffset(ZoneOffset.UTC);
    }

    static String placeholders(int count) {
        return String.join(", ", Collections.nCopies(count, "?"));
    }

    static Object[] prepend(Object first, Object[] rest) {
        Object[] all = new Object[rest.length + 1];
        all[0] = first;
        System.arraycopy(rest, 0, all, 1, rest.length);
        return all;
    }
}
