package com.ssafy.seoulisland.customization;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.customization.CustomizationDtos.ActivateRequest;
import com.ssafy.seoulisland.customization.CustomizationDtos.ActivateResponse;
import com.ssafy.seoulisland.customization.CustomizationDtos.BaseVehicleResponse;
import com.ssafy.seoulisland.customization.CustomizationDtos.CloneRequest;
import com.ssafy.seoulisland.customization.CustomizationDtos.CreateRequest;
import com.ssafy.seoulisland.customization.CustomizationDtos.CustomizationPage;
import com.ssafy.seoulisland.customization.CustomizationDtos.CustomizationResponse;
import com.ssafy.seoulisland.customization.CustomizationDtos.PatchRequest;
import com.ssafy.seoulisland.customization.CustomizationDtos.StockDecal;
import com.ssafy.seoulisland.customization.CustomizationDtos.TemplateRef;
import com.ssafy.seoulisland.customization.CustomizationDtos.TemplateResponse;
import com.ssafy.seoulisland.customization.CustomizationStore.Preset;
import com.ssafy.seoulisland.customization.CustomizationStore.Vehicle;
import com.ssafy.seoulisland.customization.CustomizationValidator.Validated;
import com.ssafy.seoulisland.customization.IdempotentOperations.Reply;
import com.ssafy.seoulisland.customization.IdempotentOperations.Result;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.vehicle.VehicleCapacityPolicy;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/**
 * 기준 차량 · 템플릿 · preset CRUD · 장착 preset (docs/api/vehicle-customization-api.md §2~§4.7).
 *
 * <p>서버 JSON 행이 정본이다. 서버는 렌더링하지 않고 검증·저장만 한다.
 * 버전 비교는 본문 {@code version} 하나로 통일한다 (DELETE 는 {@code ?version=}).
 */
@Service("vehicleCustomizationService")
public class CustomizationService {

    static final String OP_BASE_VEHICLE = "BASE_VEHICLE_GRANT";
    static final String OP_CREATE = "CUSTOMIZATION_CREATE";
    static final String OP_CLONE = "CUSTOMIZATION_CLONE";
    static final String OP_APPLY_LICENSE = "DESIGN_LICENSE_APPLY";

    /**
     * 차의 장착 꾸미기(색 · 보조색 · 마감)가 바뀜: 다른 preset 장착 · 장착 중인 preset 수정 · 만들며 장착.
     * 섬이 커밋 뒤에 그 차 카드를 다시 확인해 보낸다 (다른 주민 화면의 차체색).
     */
    public record CustomizationChanged(UUID vehicleAssetId) {
    }

    private final JdbcClient db;
    private final CustomizationStore store;
    private final CustomizationValidator validator;
    private final CustomizationContract contract;
    private final IdempotentOperations operations;
    private final JsonMapper json;
    private final VehicleCapacityPolicy capacity;
    private final ApplicationEventPublisher events;
    private final CustomizationChassisGuard chassis;

    public CustomizationService(JdbcClient db, CustomizationStore store, CustomizationValidator validator,
            CustomizationContract contract, IdempotentOperations operations, JsonMapper json,
            VehicleCapacityPolicy capacity, ApplicationEventPublisher events, CustomizationChassisGuard chassis) {
        this.db = db;
        this.chassis = chassis;
        this.events = events;
        this.capacity = capacity;
        this.store = store;
        this.validator = validator;
        this.contract = contract;
        this.operations = operations;
        this.json = json;
    }

    // --- 기준 차량 ------------------------------------------------------------

    /**
     * 꾸밀 수 있는 절차형 {@code seoul-car} 한 대를 무료로 준다. 플레이어마다 평생 한 번.
     *
     * <p>이미 받았고 아직 내 차면 그 차를 200 으로 돌려준다. 받은 차를 팔았다면 다시 받을 수 없다
     * ({@code uq_vehicle_instance_procedural_creator}).
     */
    @Transactional
    public Result grantBaseVehicle(UUID playerId, String idempotencyKey) {
        return operations.execute(playerId, OP_BASE_VEHICLE, idempotencyKey, "base-vehicle", operationId -> {
            var granted = db.sql("""
                    SELECT vi.owned_asset_id, a.owner_player_id, vi.active_customization_id
                      FROM vehicle_instances vi JOIN owned_assets a ON a.id = vi.owned_asset_id
                     WHERE vi.procedural_creator_player_id = ?
                    """).param(playerId).query((rs, n) -> new Object[] {
                            rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getObject(3, UUID.class)})
                    .optional();
            if (granted.isPresent()) {
                Object[] row = granted.get();
                if (!playerId.equals(row[1])) {
                    throw ApiV1Exception.detailed(ErrorCode.INVALID_STATE_TRANSITION,
                            "기준 차량은 한 번만 받을 수 있습니다.", "reason", "BASE_VEHICLE_ALREADY_GRANTED");
                }
                return new Reply(200, new BaseVehicleResponse((UUID) row[0], CustomizationStore.PROCEDURAL,
                        templateRef(), (UUID) row[2], false));
            }

            // 차량 보유 한도(부동산 경제 V27): 생성 차 저장과 같이 player 행을 잠근 채 센다.
            // 마지막 한 칸에 기준 차 받기와 저장이 동시에 와도 하나만 들어간다.
            db.sql("SELECT id FROM players WHERE id = ? FOR UPDATE").param(playerId).query(UUID.class).single();
            VehicleCapacityPolicy.Capacity shortage = capacity.shortage(playerId, 1);
            if (shortage != null) {
                throw ApiV1Exception.detailed(ErrorCode.VEHICLE_CAPACITY_EXCEEDED,
                        "차를 둘 자리가 없어요. 차고가 있는 부동산을 사면 늘어나요.",
                        "usedSlots", shortage.used(), "providedSlots", shortage.provided());
            }

            var template = db.sql("""
                    SELECT t.id, t.template_item_id FROM vehicle_templates t
                     WHERE t.code = ? AND t.version = ? AND t.status = 'ACTIVE'
                    """).params(contract.templateCode(), contract.templateVersion())
                    .query((rs, n) -> new UUID[] {rs.getObject(1, UUID.class), rs.getObject(2, UUID.class)})
                    .optional()
                    .orElseThrow(() -> new IllegalStateException("기준 차량 템플릿이 DB 에 없습니다: "
                            + contract.templateCode() + " v" + contract.templateVersion()));

            UUID assetId = UUID.randomUUID();
            db.sql("""
                    INSERT INTO owned_assets (id, asset_type, template_item_id, creator_player_id, owner_player_id,
                                              lifecycle_status, tradable)
                    VALUES (?, 'VEHICLE', ?, ?, ?, 'ACTIVE', FALSE)
                    """).params(assetId, template[1], playerId, playerId).update();
            db.sql("""
                    INSERT INTO vehicle_instances (owned_asset_id, vehicle_template_id, appearance_kind,
                                                   procedural_creator_player_id)
                    VALUES (?, ?, 'PROCEDURAL', ?)
                    """).params(assetId, template[0], playerId).update();
            db.sql("""
                    INSERT INTO asset_transfers (id, asset_id, from_player_id, to_player_id, transfer_type,
                                                 business_operation_id)
                    VALUES (?, ?, NULL, ?, 'CREATE', ?)
                    """).params(UUID.randomUUID(), assetId, playerId, operationId).update();
            UUID presetId = store.insertDefaultPreset(assetId, playerId, contract.templateCode(), contract.templateVersion());
            store.setActive(assetId, presetId);
            return new Reply(201, new BaseVehicleResponse(assetId, CustomizationStore.PROCEDURAL, templateRef(),
                    presetId, true));
        });
    }

    // --- 템플릿 ---------------------------------------------------------------

    @Transactional(readOnly = true)
    public TemplateResponse template(UUID playerId, UUID vehicleAssetId) {
        Vehicle vehicle = store.requireVehicle(playerId, vehicleAssetId);
        store.requireCustomizable(vehicle);
        List<StockDecal> stocks = contract.stockDecals().stream()
                .map(item -> new StockDecal(item.path("stockId").asString(), item.path("label").asString(),
                        item.path("width").asInt(), item.path("height").asInt(), item.path("tint").asString(),
                        item.path("rawRgbaSha256").asString()))
                .toList();
        return new TemplateResponse(vehicle.id(), contract.templateCode(), contract.templateVersion(),
                contract.templateManifest(), stocks);
    }

    // --- 목록 ----------------------------------------------------------------

    /**
     * preset 목록. 꾸밀 수 있는 차에 preset 이 하나도 없으면 처음 열 때 기본 preset 을 만들고 장착한다.
     * 동시에 처음 열어도 차량 행을 잠그고 다시 세므로 기본 preset 은 하나만 생긴다.
     */
    @Transactional
    public CustomizationPage list(UUID playerId, UUID vehicleAssetId, String cursor, Integer size) {
        int pageSize = size == null ? contract.presetPageDefault() : size;
        if (pageSize < 1 || pageSize > contract.presetPageMax()) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_REQUEST, "size 는 1~" + contract.presetPageMax() + " 입니다.",
                    "size", pageSize);
        }
        Cursor after = cursor == null || cursor.isBlank() ? null : Cursor.decode(cursor);

        Vehicle vehicle = store.requireVehicle(playerId, vehicleAssetId);
        store.requireCustomizable(vehicle);
        if (store.countPresets(vehicle.id()) == 0) {
            vehicle = store.lockVehicle(playerId, vehicleAssetId);
            if (store.countPresets(vehicle.id()) == 0) {
                UUID presetId = store.insertDefaultPreset(vehicle.id(), playerId, vehicle.templateCode(),
                        vehicle.templateVersion());
                store.setActive(vehicle.id(), presetId);
                vehicle = store.requireVehicle(playerId, vehicleAssetId);
            }
        }

        List<Preset> rows = store.page(vehicle.id(), playerId,
                after == null ? null : after.createdAt(), after == null ? null : after.id(), pageSize + 1);
        boolean more = rows.size() > pageSize;
        List<Preset> page = more ? rows.subList(0, pageSize) : rows;
        String next = more ? new Cursor(page.get(page.size() - 1).createdAt(), page.get(page.size() - 1).id()).encode()
                : null;
        return new CustomizationPage(store.responses(page, vehicle.activeCustomizationId()), next);
    }

    // --- 생성 · 조회 · 수정 · 삭제 · 복제 ------------------------------------

    @Transactional
    public Result create(UUID playerId, String idempotencyKey, CreateRequest request) {
        if (request == null || request.vehicleAssetId() == null) {
            throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST, "vehicleAssetId 를 입력해 주세요.");
        }
        // 순서가 고정된 맵으로 만든다. 재기동 뒤에도 같은 요청이면 같은 지문이어야 한다.
        Map<String, Object> canonical = new LinkedHashMap<>();
        canonical.put("vehicleAssetId", request.vehicleAssetId().toString());
        canonical.put("name", request.name());
        canonical.put("data", request.data());
        canonical.put("activate", Boolean.TRUE.equals(request.activate()));
        if (request.origin() != null) { // 같은 키로 다른 출처를 보내면 키 재사용(409)
            canonical.put("origin", request.origin().jobId() + "|" + request.origin().candidateId());
        }
        String fingerprint = json.writeValueAsString(canonical);
        return operations.execute(playerId, OP_CREATE, idempotencyKey, fingerprint, operationId -> {
            Vehicle vehicle = store.lockVehicle(playerId, request.vehicleAssetId());
            store.requireCustomizable(vehicle);
            store.requireUsable(vehicle);
            int existing = store.countPresets(vehicle.id());
            requireRoom(vehicle, existing);
            String name = request.name() == null ? defaultName(existing) : requireName(request.name());
            Validated validated = validator.validate(request.data(), vehicle.id(), vehicle.templateCode(),
                    vehicle.templateVersion());

            UUID presetId = store.insertPreset(vehicle.id(), playerId, name, validated.data());
            store.replaceDecalRefs(presetId, playerId, validated.uploadFileIds());
            if (request.origin() != null) {
                store.attachPhotoOrigin(presetId, 1, requirePhotoOrigin(playerId, vehicle.id(), request.origin(), validated.data()));
            }
            UUID activeId = vehicle.activeCustomizationId();
            if (Boolean.TRUE.equals(request.activate())) {
                chassis.require(validated.data(), chassis.bodyClassOf(vehicle.id())); // 지금 차종에 안 맞으면 409 (저장 전 롤백)
                store.setActive(vehicle.id(), presetId);
                activeId = presetId;
                events.publishEvent(new CustomizationChanged(vehicle.id()));
            }
            return new Reply(201, store.response(store.requirePreset(playerId, presetId), activeId));
        });
    }

    @Transactional(readOnly = true)
    public CustomizationResponse get(UUID playerId, UUID customizationId) {
        Preset preset = store.requirePreset(playerId, customizationId);
        Vehicle vehicle = store.requireVehicle(playerId, preset.vehicleAssetId());
        return store.response(preset, vehicle.activeCustomizationId());
    }

    @Transactional
    public CustomizationResponse patch(UUID playerId, UUID customizationId, PatchRequest request) {
        if (request == null || request.version() == null) {
            throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST, "version 을 입력해 주세요.");
        }
        if (request.name() == null && request.data() == null) {
            throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST, "name, data 중 하나 이상을 보내 주세요.");
        }
        Preset preset = store.lockPreset(playerId, customizationId);
        Vehicle vehicle = store.requireVehicle(playerId, preset.vehicleAssetId());
        store.requireCustomizable(vehicle);
        store.requireUsable(vehicle);
        requireVersion(preset, request.version());

        String name = request.name() == null ? preset.name() : requireName(request.name());
        ObjectNode data = (ObjectNode) preset.data();
        if (request.data() != null) {
            Validated validated = validator.validate(request.data(), vehicle.id(), vehicle.templateCode(),
                    vehicle.templateVersion());
            // 사람이 손댄 결과(mixed)는 다시 "사진 그대로(image)"가 될 수 없다.
            if ("mixed".equals(preset.source()) && "image".equals(validated.source())) {
                throw CustomizationValidator.invalid("/source", "mixed 에서 image 로 돌아갈 수 없음");
            }
            data = validated.data();
            store.replaceDecalRefs(preset.id(), playerId, validated.uploadFileIds());
            if (preset.id().equals(vehicle.activeCustomizationId())) {
                // 장착 중인 꾸미기를 고치면 지금 차종에 맞아야 한다 (안 맞으면 저장하지 않음)
                chassis.require(data, chassis.bodyClassOf(vehicle.id()));
            }
        }
        store.updatePreset(preset.id(), name, data);
        if (request.data() != null && preset.id().equals(vehicle.activeCustomizationId())) {
            events.publishEvent(new CustomizationChanged(vehicle.id()));
        }
        return store.response(store.requirePreset(playerId, preset.id()), vehicle.activeCustomizationId());
    }

    @Transactional
    public void delete(UUID playerId, UUID customizationId, Long version) {
        if (version == null) {
            throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST, "version 을 입력해 주세요.");
        }
        Preset preset = store.lockPreset(playerId, customizationId);
        Vehicle vehicle = store.requireVehicle(playerId, preset.vehicleAssetId());
        store.requireUsable(vehicle);
        requireVersion(preset, version);
        if (store.countPresets(vehicle.id()) <= 1) {
            throw ApiV1Exception.detailed(ErrorCode.LAST_CUSTOMIZATION, "마지막 꾸미기는 지울 수 없습니다.",
                    "customizationId", preset.id());
        }
        if (preset.id().equals(vehicle.activeCustomizationId())) {
            // 11단계: 장착 중인 디자인을 지우면 안전한 기본 디자인(스티커 없음 · 모든 차종에 맞음)을 새로 만들어 장착한 뒤 지운다
            UUID fallback = store.insertDefaultPreset(vehicle.id(), playerId, vehicle.templateCode(), vehicle.templateVersion());
            store.setActive(vehicle.id(), fallback);
            events.publishEvent(new CustomizationChanged(vehicle.id()));
        }
        store.deletePresets(List.of(preset.id()));
    }

    /** preset 의 저장 기록 (새 버전부터, 최대 50) */
    @Transactional(readOnly = true)
    public List<CustomizationDtos.SnapshotSummary> versions(UUID playerId, UUID customizationId) {
        Preset preset = store.requirePreset(playerId, customizationId);
        return store.snapshots(preset.id(), 50);
    }

    /**
     * 사진 출처 확인: 내 분석 작업 · 끝남(COMPLETED) · 이 차 · 실제 후보 id 이고, 디자인이 사진에서 왔을 때(image | mixed)만.
     * 아니면 400 (출처를 꾸며 넣지 못하게).
     */
    private CustomizationDtos.PhotoOrigin requirePhotoOrigin(UUID playerId, UUID vehicleAssetId,
            CustomizationDtos.Origin origin, JsonNode data) {
        if (origin.jobId() == null || origin.candidateId() == null) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_REQUEST, "origin 에는 jobId · candidateId 가 필요합니다.", "field", "origin");
        }
        String source = data.path("source").asString("");
        if (!"image".equals(source) && !"mixed".equals(source)) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_REQUEST, "사진으로 만든 디자인만 출처를 남깁니다.", "field", "origin");
        }
        String candidates = db.sql("""
                SELECT r.candidates_json::text FROM vehicle_image_jobs j JOIN vehicle_image_job_results r ON r.job_id = j.id
                 WHERE j.id = ? AND j.requester_player_id = ? AND j.vehicle_asset_id = ? AND j.status = 'COMPLETED'
                """).params(origin.jobId(), playerId, vehicleAssetId).query(String.class).optional()
                .orElseThrow(() -> ApiV1Exception.detailed(ErrorCode.INVALID_REQUEST, "그 사진 분석을 찾을 수 없습니다.", "field", "origin"));
        for (JsonNode c : json.readTree(candidates)) {
            if (origin.candidateId().equals(c.path("candidateId").asString())) {
                return new CustomizationDtos.PhotoOrigin(origin.jobId(), origin.candidateId(),
                        c.path("metrics").path("style").asString(null));
            }
        }
        throw ApiV1Exception.detailed(ErrorCode.INVALID_REQUEST, "그 분석에 없는 후보입니다.", "field", "origin");
    }

    @Transactional
    public Result clone(UUID playerId, UUID customizationId, String idempotencyKey, CloneRequest request) {
        String name = request == null ? null : request.name();
        String fingerprint = customizationId + "|" + (name == null ? "\u0000" : name);
        return operations.execute(playerId, OP_CLONE, idempotencyKey, fingerprint, operationId -> {
            Preset original = store.requirePreset(playerId, customizationId);
            Vehicle vehicle = store.lockVehicle(playerId, original.vehicleAssetId());
            store.requireCustomizable(vehicle);
            store.requireUsable(vehicle);
            requireRoom(vehicle, store.countPresets(vehicle.id()));
            String cloneName = name == null ? copyName(original.name()) : requireName(name);
            // 원본도 검증을 거쳐 저장됐지만, 그 사이 stock allowlist·템플릿이 바뀌었을 수 있어 다시 본다.
            Validated validated = validator.validate(original.data(), vehicle.id(), vehicle.templateCode(),
                    vehicle.templateVersion());
            UUID presetId = store.insertPreset(vehicle.id(), playerId, cloneName, validated.data());
            store.replaceDecalRefs(presetId, playerId, validated.uploadFileIds());
            store.copyLicense(original.id(), presetId); // 산 디자인의 복사본도 다시 팔 수 없다
            return new Reply(201, store.response(store.requirePreset(playerId, presetId),
                    vehicle.activeCustomizationId()));
        });
    }

    /**
     * 12단계: 산 디자인(사용권)을 내 차의 새 preset 으로. 판매 기록의 JSON 을 내 차 id 로 바꿔 다시 검증하고,
     * {@code activate} 면 지금 차종에 맞는지 본 뒤 장착한다. 만든 preset 에 사용권을 달아 다시 팔 수 없게 한다.
     */
    @Transactional
    public Result applyLicense(UUID playerId, UUID licenseId, String idempotencyKey, CustomizationDtos.ApplyLicenseRequest request) {
        if (request == null || request.vehicleAssetId() == null) {
            throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST, "vehicleAssetId 를 입력해 주세요.");
        }
        String fingerprint = licenseId + "|" + request.vehicleAssetId() + "|" + Boolean.TRUE.equals(request.activate());
        return operations.execute(playerId, OP_APPLY_LICENSE, idempotencyKey, fingerprint, operationId -> {
            var licensed = db.sql("""
                    SELECT s.name, s.data_json::text AS data FROM design_licenses l
                      JOIN vehicle_customization_snapshots s ON s.id = l.snapshot_id
                     WHERE l.id = ? AND l.buyer_player_id = ?
                    """).params(licenseId, playerId)
                    .query((rs, n) -> Map.entry(rs.getString("name"), rs.getString("data"))).optional()
                    .orElseThrow(ApiV1Exception::notFound);
            Vehicle vehicle = store.lockVehicle(playerId, request.vehicleAssetId());
            store.requireCustomizable(vehicle);
            store.requireUsable(vehicle);
            requireRoom(vehicle, store.countPresets(vehicle.id()));
            ObjectNode data = (ObjectNode) json.readTree(licensed.getValue());
            data.put("vehicleAssetId", vehicle.id().toString());
            Validated validated = validator.validate(data, vehicle.id(), vehicle.templateCode(), vehicle.templateVersion());
            UUID presetId = store.insertPreset(vehicle.id(), playerId, licensed.getKey(), validated.data());
            store.setLicense(presetId, licenseId);
            UUID activeId = vehicle.activeCustomizationId();
            if (Boolean.TRUE.equals(request.activate())) {
                chassis.require(validated.data(), chassis.bodyClassOf(vehicle.id()));
                store.setActive(vehicle.id(), presetId);
                activeId = presetId;
                events.publishEvent(new CustomizationChanged(vehicle.id()));
            }
            return new Reply(201, store.response(store.requirePreset(playerId, presetId), activeId));
        });
    }

    // --- 장착 ----------------------------------------------------------------

    @Transactional
    public ActivateResponse activate(UUID playerId, UUID vehicleAssetId, ActivateRequest request) {
        if (request == null || request.customizationId() == null || request.version() == null) {
            throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST, "customizationId 와 version 을 입력해 주세요.");
        }
        Vehicle vehicle = store.lockVehicle(playerId, vehicleAssetId);
        store.requireCustomizable(vehicle);
        store.requireUsable(vehicle);
        Preset preset = store.lockPreset(playerId, request.customizationId());
        if (!preset.vehicleAssetId().equals(vehicle.id())) {
            // 다른 차의 preset 은 이 차 기준으로 "없음"이다.
            throw ApiV1Exception.notFound();
        }
        requireVersion(preset, request.version());
        if (preset.templateVersion() != vehicle.templateVersion()
                || !preset.templateCode().equals(vehicle.templateCode())) {
            throw ApiV1Exception.detailed(ErrorCode.INCOMPATIBLE_TEMPLATE, "이 차의 템플릿과 맞지 않습니다.",
                    "templateCode", preset.templateCode(), "templateVersion", preset.templateVersion());
        }
        chassis.require(preset.data(), chassis.bodyClassOf(vehicle.id()));
        store.setActive(vehicle.id(), preset.id());
        events.publishEvent(new CustomizationChanged(vehicle.id()));
        return new ActivateResponse(vehicle.id(), preset.id(), preset.version(), Instant.now());
    }

    // --- 도움 ----------------------------------------------------------------

    private TemplateRef templateRef() {
        return new TemplateRef(contract.templateCode(), contract.templateVersion());
    }

    private void requireRoom(Vehicle vehicle, int existing) {
        if (existing >= contract.maxPresetsPerVehicle()) {
            throw ApiV1Exception.detailed(ErrorCode.PRESET_LIMIT,
                    "차 한 대에 꾸미기는 " + contract.maxPresetsPerVehicle() + "개까지 저장할 수 있습니다.",
                    "vehicleAssetId", vehicle.id(), "maxPresets", contract.maxPresetsPerVehicle());
        }
    }

    private static void requireVersion(Preset preset, long version) {
        if (preset.version() != version) {
            throw ApiV1Exception.detailed(ErrorCode.VERSION_CONFLICT,
                    "다른 곳에서 먼저 바뀌었습니다. 최신 상태를 다시 받아 주세요.",
                    "currentVersion", preset.version());
        }
    }

    private String requireName(String raw) {
        String name = raw.strip();
        int length = name.codePointCount(0, name.length());
        if (length < 1 || length > contract.presetNameMaxLength()) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_REQUEST,
                    "이름은 1~" + contract.presetNameMaxLength() + "자입니다.", "field", "name");
        }
        return name;
    }

    private static String defaultName(int existing) {
        return "꾸미기 " + (existing + 1);
    }

    private String copyName(String original) {
        String name = original + " 복사본";
        int max = contract.presetNameMaxLength();
        if (name.codePointCount(0, name.length()) <= max) {
            return name;
        }
        return name.substring(0, name.offsetByCodePoints(0, max)).strip();
    }

    /** 목록 커서. 클라이언트에게는 뜻 없는 문자열이다. 안에는 마지막 항목의 (created_at, id). */
    record Cursor(Instant createdAt, UUID id) {

        String encode() {
            return Base64.getUrlEncoder().withoutPadding()
                    .encodeToString((createdAt + "|" + id).getBytes(StandardCharsets.UTF_8));
        }

        static Cursor decode(String cursor) {
            try {
                if (cursor.length() > 200) {
                    throw new IllegalArgumentException("too long");
                }
                String raw = new String(Base64.getUrlDecoder().decode(cursor), StandardCharsets.UTF_8);
                int bar = raw.indexOf('|');
                return new Cursor(Instant.parse(raw.substring(0, bar)), UUID.fromString(raw.substring(bar + 1)));
            } catch (RuntimeException e) {
                throw ApiV1Exception.detailed(ErrorCode.INVALID_REQUEST, "목록 커서가 올바르지 않습니다.", "cursor", cursor);
            }
        }
    }
}
